import {tUsdmUnit} from "./meetup-currency.js";
import {randomUUID} from "node:crypto";
import {mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync} from "node:fs";
import {applyParamsToScript,collateral,core,deserializeAddress,getUtxoMinLovelace,guard,mConStr0,mConStr1,mConStr2,output,
  referenceInput,resolvePlutusScriptAddress,spend,TxBuilder,toUtxo,validity,type BuiltTx,type UTxO} from "@meshsdk/core";
import {bundledBlueprint,findValidator,LANGUAGE_VERSION} from "./contract.js";
import {Demeter} from "./demeter.js";
import {defaultCapacity,minCapacity,maxCapacity,validCapacity,matchSessions,openings,type Session} from "./match.js";
import {createPlan} from "./plans.js";
import {chainTime,launchSettings,ProtocolSettings,settingsRefFor,type SettingsDeployment} from "./settings.js";

import {buildMeetup,isMeetupAction,meetupView,UserError,type MeetupAction,type MeetupTerms,type MeetupEvent} from "./meetup.js";
export {UserError};

const slots:Session[]=["early","late"];
const reserve=3000000n;
const feeFloat=2000000n;
export const pilotFeeBps=100 as const;
const lovelace=(u:UTxO)=>BigInt(u.output.amount.find(a=>a.unit==="lovelace")!.quantity);
const ada=(value:bigint)=>(Number(value)/1000000).toFixed(2);
type Ref=UTxO["input"];
type Terms=Parameters<typeof createPlan>[1];
type FeeContract="fixed"|"sized"|"bundled"|"party"|"meetup";
const validators:Record<FeeContract,string>={meetup:"meetup_escrow.spend",fixed:"paid_commitment.spend",sized:"sized_commitment.spend",bundled:"bundled_commitment.spend",party:"party_commitment.spend"};
type Event=MeetupEvent & {
  action:MeetupAction|"setup"|"create"|"join"|"settle"|"refund"|"fundFees"|"collectFees"; feeBps?:100; balanceRef?:Ref; feeContract?:FeeContract; hash:string; created:number;
  address:string; observed?:number; proof:Ref[]; parent?:string;
  deployment?:SettingsDeployment; terms?:Terms; quantity?:number; together?:boolean; choices?:Session[]; consumed?:string[];
};
type Request={
  action:string; feeContract?:FeeContract; address:string; utxos:string[]; collateralUtxos?:string[]; terms:Terms; parent:string;
  meetupTerms?:MeetupTerms; support?:number; quantity?:number; together?:boolean; choices:Session[]; slot:Session; target:string; targets?:string[]; ticket:string; witnesses:string;
};
type Draft={built:BuiltTx; event:Event; summary:string; ttl:number};
function check(ok:unknown,message:string):asserts ok {if(!ok)throw new UserError(message);}
const id=(r:Ref)=>r.txHash+"#"+r.outputIndex;
const planContract=(plan?:Event):FeeContract=>plan?.feeContract??((plan?.terms?.capacity??defaultCapacity)===defaultCapacity?"fixed":"sized");
const ref=(r:Ref)=>mConStr0([r.txHash,BigInt(r.outputIndex)]);
const amount=(terms:Terms)=>BigInt(terms.price)*1000000n;
const key=(addr:string)=>deserializeAddress(addr).pubKeyHash;
const network="preprod";
export function walletAddress(hex:string){
  check(typeof hex==="string" && /^(?:[024]0[0-9a-f]{112}|60[0-9a-f]{56})$/i.test(hex),
    "Use a Preprod wallet with a payment key address.");
  return core.Address.fromBytes(hex as Parameters<typeof core.Address.fromBytes>[0]).toBech32();
}
export function scriptFor(deployment:SettingsDeployment,feeBps=0,contract:FeeContract|"usdm"="fixed"){
  check(bundledBlueprint,"Compile the Pledge blueprint first.");
  const settings=settingsRefFor(deployment,0);
  return {version:LANGUAGE_VERSION,code:applyParamsToScript(findValidator(bundledBlueprint,feeBps!==100?"commitment.spend":contract==="usdm"?"meetup_usdm.spend":validators[contract]),
    feeBps===100?[settings.policyId,settings.tokenName,deployment.authKeyHash]:[settings.policyId,settings.tokenName])};
}

// Only recognize bookings made through this coordinator. Each reference commits to
// the exact transaction body, including the datum, amount and destination.
function deposits(plan:Event, events:Event[]) {
  return events.filter(e=>e.action==="join" && e.parent===plan.hash).flatMap(e=>
    e.proof.map(input=>({ref:id(input),address:e.address,choices:e.choices!,quantity:e.together===false?1:e.quantity??1})));
}
const recentlyPending=(e:Event)=>!e.observed && Date.now()-e.created<360000;
export function allocation(plan:Event,events:Event[],live:Map<string,UTxO>,pending:Event[]=[]){
  const available=slots.filter((_,i)=>live.has(id(plan.proof[i])));
  const seats=deposits(plan,events).filter(s=>live.has(s.ref));
  const offers=(items:typeof seats)=>items.map(s=>({ref:s.ref,quantity:s.quantity,accepts:s.choices.filter(choice=>available.includes(choice))}))
    .filter(o=>o.accepts.length);
  const capacity=plan.terms?.capacity??defaultCapacity;
  const confirmed=offers(seats);
  const room=openings([...confirmed,...offers(deposits(plan,pending))],available,capacity);
  const joinable=available.filter(slot=>room[slot]>0);
  return {available,joinable,seats,room,rosters:matchSessions(confirmed,capacity)};
}

function checkRoom(choices:Session[], quantity:number, together:boolean, room:ReturnType<typeof openings>){
  const limit=choices.length===1?room[choices[0]]:together?Math.max(room.early,room.late):room.eitherSplit;
  check(choices.every(s=>room[s]>0) && quantity<=limit,
    "There are too few available seats for this selection. A group has filled or closed. Refresh availability.");
}

export class Pilot {
  private drafts=new Map<string,Draft>();
  private active=new Set<string>();
  constructor(private provider:Demeter,private dir:string){
    mkdirSync(dir,{recursive:true,mode:0o700});
  }
  private read():Event[]{
    return readdirSync(this.dir).filter(n=>/^[a-f0-9]{64}\.json$/.test(n))
      .map(n=>JSON.parse(readFileSync(this.dir+"/"+n,"utf8")) as Event)
      .sort((a,b)=>a.created-b.created);
  }
  private save(e:Event){
    const path=this.dir+"/"+e.hash+".json";
    writeFileSync(path+".tmp",JSON.stringify(e),{mode:0o600});
    renameSync(path+".tmp",path);
  }
  inviteTerms(hash:string){
    if(!/^[a-f0-9]{64}$/.test(hash))return;
    let contents:string;
    try{contents=readFileSync(this.dir+"/"+hash+".json","utf8");}
    catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return;throw error;}
    const event=JSON.parse(contents) as Event;
    if(event.hash===hash && event.action==="meetupCreate" && event.observed && event.meetupTerms){
      const closed=this.read().some(e=>e.parent===hash && e.observed && ["meetupConfirm","meetupCancel","meetupReturn"].includes(e.action));
      return {terms:event.meetupTerms,acceptsDeposits:!closed && event.meetupTerms.closes>Date.now()};
    }
    if(event.hash===hash && event.action==="create" && event.observed && event.terms)
      return {terms:event.terms,acceptsDeposits:event.feeBps===100 && planContract(event)==="party"};
  }
  verification(){
    const events=this.read().filter(e=>e.observed);
    const launch=events.find(e=>e.action==="setup" && e.deployment);
    if(!launch?.deployment)return null;
    const deployment=launch.deployment, settings=settingsRefFor(deployment,0);
    const contract=resolvePlutusScriptAddress(scriptFor(deployment,100,"party"),0);
    const plans=events.filter(e=>e.action==="create" && e.terms);
    function example(plan:Event){
      const joins=events.filter(e=>e.parent===plan.hash && e.action==="join");
      const spends=events.filter(e=>e.parent===plan.hash && (e.action==="settle" || e.action==="refund"));
      const spendFor=(seat:Event)=>spends.find(e=>seat.proof.some(r=>e.consumed?.includes(id(r))));
      const seat=joins.find(j=>spendFor(j)?.action==="settle")??joins.find(j=>spendFor(j))??joins[0];
      const outcome=seat && spendFor(seat);
      const script=scriptFor(deployment,plan.feeBps??0,planContract(plan));
      return {title:plan.terms!.title,creation:plan.hash,deposit:seat?.hash,
        outcome:outcome?{action:outcome.action,hash:outcome.hash}:undefined,
        contract:resolvePlutusScriptAddress(script,0)};
    }
    const pick=(party:boolean)=>plans.filter(p=>(planContract(p)==="party")===party).reverse()
      .map(example).sort((a,b)=>Number(!!b.outcome)-Number(!!a.outcome) || Number(!!b.deposit)-Number(!!a.deposit))[0];
    return {contract,policy:settings.policyId,settings:settings.address,launch:launch.hash,current:pick(true),earlier:pick(false)};
  }
  private async ledger(recoveryTargets?:Ref[]){
    const records=this.read();
    const now=await chainTime(this.provider);
    check(Number.isFinite(now)&&Math.abs(now-Date.now())<300000,"Demeter tip is stale. Check the Preprod port.");
    const pending=records.filter(e=>!e.observed);
    if(pending.length){
      const found=new Set((await this.provider.byRef(pending.flatMap(e=>e.proof))).map(u=>id(u.input)));
      for(const e of pending)if(e.proof.every(r=>found.has(id(r)))){
        e.observed=Date.now();
        this.save(e);
      }
    }
    const events=records.filter(e=>e.observed);
    const setup=events.find(e=>e.action==="setup");
    const deployment=setup?.deployment,treasury=setup?.address;
    const builder=new TxBuilder({provider:this.provider,network});
    const escrow=deployment?builder.scriptAddress(scriptFor(deployment,100)):undefined;
    const legacy=deployment?builder.scriptAddress(scriptFor(deployment)):undefined;
    const sizedEscrow=deployment?builder.scriptAddress(scriptFor(deployment,100,"sized")):undefined;
    const bundledEscrow=deployment?builder.scriptAddress(scriptFor(deployment,100,"bundled")):undefined;
    const partyEscrow=deployment?builder.scriptAddress(scriptFor(deployment,100,"party")):undefined;
    const usdmEscrow=deployment?builder.scriptAddress(scriptFor(deployment,100,"usdm")):undefined;
    const meetupEscrow=deployment?builder.scriptAddress(scriptFor(deployment,100,"meetup")):undefined;
    // Each confirmed record already identifies its exact on-chain outputs.
    // Query those references directly; an address scan can time out on Preprod.
    const refs=recoveryTargets??events.flatMap(e=>[
      ...(e.action==="create" || e.action==="join" || e.action==="meetupCreate" || e.action==="meetupJoin"?e.proof:[]),
      ...(e.balanceRef?[e.balanceRef]:[])
    ]);
    const rows:UTxO[]=[];
    for(let start=0;start<refs.length;start+=100)
      rows.push(...await this.provider.byRef(refs.slice(start,start+100)));
    const scripts=new Set([legacy,escrow,sizedEscrow,bundledEscrow,partyEscrow,meetupEscrow,usdmEscrow]);
    const live=new Map(rows.filter(u=>scripts.has(u.output.address)).map(u=>[id(u.input),u]));
    // A valid external join may have advanced the marker beyond our local receipts.
    if (!recoveryTargets) {
      const missing=events.filter(e=>e.action==="meetupCreate" &&
        !events.some(f=>f.parent===e.hash && ["meetupConfirm","meetupCancel","meetupReturn"].includes(f.action)) &&
        ![...live.values()].some(u=>u.output.amount.some(a=>a.unit===e.unit)));
      for (const address of new Set(missing.map(e=>e.meetupTerms?.currency==="tUSDM"?usdmEscrow:meetupEscrow))) {
        if (address) for (const u of await this.provider.fetchAddressUTxOs(address)) live.set(id(u.input),u);
      }
    }
    const balances=events.flatMap(e=>e.balanceRef?[live.get(id(e.balanceRef))]:[]).filter((u):u is UTxO=>!!u);
    return {now,events,records,deployment,builder,escrow,sizedEscrow,bundledEscrow,partyEscrow,meetupEscrow,usdmEscrow,legacy,live,treasury,balances};
  }
  async status(){
    const {now,events,records,deployment,escrow,sizedEscrow,bundledEscrow,partyEscrow,meetupEscrow,usdmEscrow,live,treasury,balances}=await this.ledger();
    const plans=events.filter(e=>e.action==="create").map(e=>{
      const {available,joinable,seats,room,rosters}=allocation(e,events,live,records.filter(recentlyPending));
      const pastSeats=deposits(e,events).filter(s=>!live.has(s.ref)).map(s=>{
        const spent=events.find(r=>r.parent===e.hash&&r.consumed?.includes(s.ref));
        const session=spent?.action==="settle"?slots.find((_,i)=>spent.consumed?.includes(id(e.proof[i]))):undefined;
        return {ref:s.ref,quantity:s.quantity,owner:key(s.address),outcome:spent?.action,receipt:spent?.hash,session};
      });
      return {hash:e.hash,feeBps:e.feeBps??0,partySeats:planContract(e)==="party",room,bundleRecovery:e.feeBps===100 && ["bundled","party"].includes(planContract(e)),terms:e.terms,venue:e.address,hostKey:key(e.address),expired:e.terms!.closes<=now,pastSeats,
        slots:slots.map((slot,i)=>({slot,open:available.includes(slot),joinable:e.feeBps===100 && planContract(e)==="party" && joinable.includes(slot),ref:id(e.proof[i]),roster:rosters[slot]})),
        seats:seats.map(s=>({ref:s.ref,quantity:s.quantity,choices:s.choices,owner:key(s.address)}))};
    });
    const account=(address?:string)=>{
      const balance=balances.find(u=>u.output.address===address);
      return balance?String(lovelace(balance)-feeFloat):null;
    };
    const feeAccounts={meetup:account(meetupEscrow),fixed:account(escrow),sized:account(sizedEscrow),bundled:account(bundledEscrow),party:account(partyEscrow)};
    const meetups=events.filter(e=>e.action==="meetupCreate").map(e=>meetupView(e,records,live,now));
    return {meetups,meetupEscrow,usdmEscrow,escrow:partyEscrow,feeBps:pilotFeeBps,treasury,capacityRange:{min:minCapacity,max:maxCapacity},feeAccounts,feeBalance:feeAccounts.fixed,policy:deployment?settingsRefFor(deployment,0).policyId:null,plans,
      receipts:records.map(({action,hash,observed,created,parent,consumed})=>({action,hash,observed,created,parent,consumed}))};
  }
  private async canPayFeeDirectly(address:string,fee:bigint){
    const {coinsPerUtxoSize}=await this.provider.fetchProtocolParameters();
    const minimum=getUtxoMinLovelace({address,amount:[{unit:"lovelace",quantity:fee.toString()}]},coinsPerUtxoSize);
    return fee>=minimum;
  }
  private async walletInputs(cbors:string[], allowUsdm=false){
    const candidates=cbors.flatMap(c=>{
      check(typeof c==="string","Invalid wallet input.");
      try{
        const input=toUtxo(c);
        return (Object.keys(input.value).length===1 || (allowUsdm && tUsdmUnit in input.value)) && !input.datum && !input.script?[input]:[];
      }catch{return [];} // An unsupported output cannot fund this transaction.
    });
    const funding=await this.provider.byRef(candidates.map(({txHash,outputIndex})=>({txHash,outputIndex})));
    return funding.filter(u=>candidates.some(x=>id(x)===id(u.input)&&x.address===u.output.address)
      &&((u.output.amount.length===1&&u.output.amount[0].unit==="lovelace") || (allowUsdm && u.output.amount.some(a=>a.unit===tUsdmUnit)))&&!u.output.plutusData&&!u.output.dataHash);
  }
  private async reservedCollateral(cbors:string[]=[]){
    check(Array.isArray(cbors)&&cbors.length<=3,"The wallet returned an unexpected collateral selection.");
    const selected=cbors.length?await this.walletInputs(cbors):[];
    check(selected.length===cbors.length,"The wallet’s reserved collateral is unavailable on Preprod. Refresh the wallet and try again.");
    return selected;
  }
  async prepare(req:Request){
    const address=walletAddress(req.address);
    check(Array.isArray(req.utxos)&&req.utxos.length>0&&req.utxos.length<=200,"Use a funded Preprod test wallet with at most 200 inputs.");
    const parentMeetup=isMeetupAction(req.action) && req.action!=="meetupCreate" ? this.inviteTerms(req.parent) : undefined;
    const stable=isMeetupAction(req.action) && (req.action==="meetupCreate"?req.meetupTerms?.currency==="tUSDM":parentMeetup && "currency" in parentMeetup.terms && parentMeetup.terms.currency==="tUSDM");
    const eligible=await this.walletInputs(req.utxos,!!stable);
    check(eligible.length,stable?"No eligible Preprod funds found. Check your wallet network, test ADA and tUSDM.":"No ADA-only wallet inputs found on Preprod. Check the wallet network and funding.");
    const reserved=await this.reservedCollateral(req.collateralUtxos);
    const reservedRefs=new Set(reserved.map(u=>id(u.input)));
    const funding=eligible.filter(u=>!reservedRefs.has(id(u.input)));
    check(funding.length,"The wallet needs a fee input in addition to its reserved collateral.");
    const collateralInputs=reserved.map(utxo=>collateral({utxo}));
    const wallet={getChangeAddress:async()=>address,getUtxos:async()=>funding};
    const provider=this.provider;
    let recoveryTargets:Ref[]|undefined;
    if(req.action==="refund"){
      const targets=req.targets??[req.target];
      check(Array.isArray(targets)&&targets.length>=1&&targets.length<=maxCapacity+2&&new Set(targets).size===targets.length,"Select distinct deposits or reserves from this pledge.");
      recoveryTargets=targets.map(target=>{
        const match=typeof target==="string" && /^([0-9a-f]{64})#(0|[1-9]\d{0,4})$/.exec(target);
        check(match && Number(match[2])<=65535,"Select the unspent deposit or reserve you want to recover.");
        return {txHash:match[1],outputIndex:Number(match[2])};
      });
    }
    const {now,events,records,deployment,builder,escrow:fixedEscrow,sizedEscrow,bundledEscrow,partyEscrow,meetupEscrow,usdmEscrow,legacy,live,treasury,balances:allBalances}=await this.ledger(recoveryTargets);
    const input={provider,network,wallet} as const;
    const buildOpts={payer:wallet};
    const action=req.action;
    check(isMeetupAction(action)||action==="setup"||action==="create"||action==="join"||action==="settle"||action==="refund"||action==="fundFees"||action==="collectFees","Unknown action.");
    const event:Event={action,address,hash:"",proof:[],created:Date.now()};
    let built:BuiltTx,summary:string,labels:string[]=[];
    const until=now+240000;
    if(isMeetupAction(action)){
      const addressOfEscrow=stable?usdmEscrow:meetupEscrow;
      check(deployment && treasury && addressOfEscrow,"Launch and confirm Settings first.");
      const result=await buildMeetup({action,now,address,provider,wallet,eligible:funding,reserved,treasury,deployment,escrow:addressOfEscrow,
        script:scriptFor(deployment,100,stable?"usdm":"meetup"),terms:req.meetupTerms!,quantity:req.quantity,support:req.support,
        plan:events.find(e=>e.action==="meetupCreate" && e.hash===req.parent),records,live,
        balance:allBalances.find(u=>u.output.address===meetupEscrow),balancePending:records.some(e=>e.feeContract==="meetup" && e.balanceRef && recentlyPending(e))});
      ({built,summary,labels}=result);
      Object.assign(event,result.event);
      event.feeContract="meetup";
      event.feeBps=100;
    }else if(action==="setup"){
      check(!records.some(e=>e.action==="setup"),"A Settings launch is already recorded. Check its hash first.");
      const setup=await launchSettings({...input,applyDelay:0});
      built=setup.built;
      event.deployment=setup.deployment;
      summary="Launch Pledge Settings. This wallet controls the pause key. Settings policy "+settingsRefFor(setup.deployment,0).policyId;
    }else{
      const parent=events.find(e=>e.action==="create" && e.hash===req.parent);
      const feeAction=action==="fundFees" || action==="collectFees";
      if(feeAction)check(req.feeContract===undefined || Object.hasOwn(validators,req.feeContract),"Unknown fee balance.");
      const capacity=(action==="create"?req.terms?.capacity:parent?.terms?.capacity)??defaultCapacity;
      check(validCapacity(capacity),`Choose between ${minCapacity} and ${maxCapacity} seats per session.`);
      const contract=feeAction?(req.feeContract??"fixed"):action==="create"?"party":planContract(parent);
      const escrow={fixed:fixedEscrow,sized:sizedEscrow,bundled:bundledEscrow,party:partyEscrow,meetup:meetupEscrow}[contract];
      const balances=allBalances.filter(u=>u.output.address===escrow);
      event.feeContract=contract;
      check(deployment&&escrow&&treasury&&legacy,"Launch and confirm Settings first.");
      const paidScript=scriptFor(deployment,100,contract);
      const balancePending=records.some(e=>e.balanceRef && (e.feeContract??"fixed")===contract && !e.observed && Date.now()-e.created<360000);
      const settings=new ProtocolSettings({...input,deployment});
      const state=action==="refund"?undefined:await settings.fetch();
      check(!state?.state.paused,"Pledge is paused. Expired refunds remain available.");
      if(action==="fundFees" || action==="collectFees"){
        check(key(address)===deployment.authKeyHash,"Use the wallet that launched Pledge Settings.");
        const balance=balances[0];
        const createBalance=output({label:"balance",address:escrow,value:{lovelace:feeFloat},datum:{type:"inline",data:mConStr2([])}});
        labels=["balance"];
        if(action==="fundFees"){
          check(contract==="party" || contract==="meetup","This earlier escrow is archived. New fee balances are closed.");
          check(!balance && !balancePending,"A protocol fee balance already exists or is awaiting confirmation.");
          built=await builder.build([createBalance,guard.pubKey({address}),validity({from:now,until})],buildOpts);
          summary="Open a reusable protocol fee balance with 2 tADA from the Settings wallet. This float stays at the validator when fees are collected.";
        }else{
          check(balance && lovelace(balance)>feeFloat,"No accrued protocol fees to collect.");
          const earned=lovelace(balance)-feeFloat;
          built=await builder.build([...collateralInputs,spend.plutus({utxo:balance,script:paidScript,redeemer:{data:mConStr2([])}}),
            guard.pubKey({address}),createBalance,validity({from:now,until})],buildOpts);
          event.consumed=[id(balance.input)];
          summary="Collect "+ada(earned)+" tADA in protocol fees through wallet change. Keep the 2 tADA float at the validator. Network fee is separate.";
        }
      }else if(action==="create"){
        let plan;
        try{plan=createPlan(address,req.terms,now);}catch{throw new UserError("Check the activity, times, deadline and price.");}
        check(plan.price>=5&&plan.closes>now+300000,"Use at least 5 tADA and close more than five minutes from now.");
        const {title,place,category,price,early,late,closes}=plan;
        check(key(address)===deployment.authKeyHash || balances.length || await this.canPayFeeDirectly(treasury,BigInt(capacity)*amount(plan)/100n),
          "This session’s fee is below Cardano’s output minimum. Open the matching fee balance with the Settings wallet under Network & receipts first.");
        event.terms={title,place,category,price,early,late,closes,capacity};
        event.feeBps=pilotFeeBps;
        const seedBalance=!balances.length && !balancePending && key(address)===deployment.authKeyHash;
        const sessionFields=[key(address),amount(plan),closes,capacity];
        labels=slots;
        built=await builder.build([...slots.map(label=>output({label,address:escrow,value:{lovelace:reserve},
          datum:{type:"inline",data:mConStr0(sessionFields)}})),
          ...(seedBalance?[output({label:"balance",address:escrow,value:{lovelace:feeFloat},datum:{type:"inline",data:mConStr2([])}})]:[]),
          validity({from:now,until:Math.min(until,closes-2000)})],buildOpts);
        summary="Lock two 3 tADA reserves for "+title+" ("+capacity+" seats per session). Successful payouts send 1% of deposits to the Settings wallet and return the reserve to the host. Host "+address+(seedBalance?". This first launch also funds the protocol’s reusable 2 tADA balance from the Settings wallet.":"");
      }else{
        const plan=parent;
        check(plan?.terms,"Select a confirmed activity.");
        const t=plan.terms,price=amount(t);
        const script=plan.feeBps===100?paidScript:scriptFor(deployment);
        const planEscrow=plan.feeBps===100?escrow:legacy;
        event.parent=plan.hash;
        const {available,seats,room,rosters}=allocation(plan,events,live,records.filter(recentlyPending));
        const end=Math.min(until,t.closes-2000);
        if(action!=="refund")check(end>Date.now()+45000,"Too close to the deadline. Refresh for recovery.");
        if(action==="join"){
          check(plan.feeBps===100 && contract==="party","This pledge is archived and closed to new deposits.");
          check(plan.feeBps===100,"This earlier pledge is closed to new deposits. Its original recovery deadline still applies.");
          const choices=req.choices;
          check(Array.isArray(choices)&&choices.length>=1&&choices.length<=2&&new Set(choices).size===choices.length
            &&choices.every(s=>slots.includes(s)),"A group has filled or closed. Refresh the ledger before joining.");
          const quantity=req.quantity===undefined?1:req.quantity;
          const together=req.together===undefined?true:req.together;
          check(Number.isInteger(quantity) && quantity>=1 && quantity<=capacity,"Choose a whole seat count within the session capacity.");
          check(typeof together==="boolean","Choose whether your seats must stay together.");
          check(quantity===1 || contract==="party","This earlier pledge supports one seat per wallet. Create a new pledge for party seats.");
          checkRoom(choices,quantity,together,room);
          check(!records.some(e=>e.action==="join"&&e.parent===plan.hash&&key(e.address)===key(address)
            &&(e.observed||Date.now()-e.created<360000)),"This address has already joined or has a pending deposit.");
          const chosen=choices.map(s=>plan.proof[slots.indexOf(s)]);
          event.choices=choices;
          event.quantity=quantity;
          event.together=together;
          const perOutput=together?quantity:1;
          labels=Array.from({length:together?1:quantity},(_,i)=>"deposit"+i);
          built=await builder.build([
            ...chosen.map((r,i)=>referenceInput({label:"session"+i,utxo:live.get(id(r))!})),
            ...labels.map(label=>output({label,address:planEscrow,value:{lovelace:price*BigInt(perOutput)},
            datum:{type:"inline",data:mConStr1([key(address),chosen.map(ref),key(plan.address),price,t.closes])}})),
            validity({from:now,until:end})],buildOpts);
          summary="Lock "+(t.price*quantity)+" tADA for "+quantity+" seat(s) at "+t.title+(quantity>1?(together?" in one session":" with independent seat assignments"):"")+". Seats required per session: "+capacity+". Host wallet "+plan.address+". Approved outputs "+chosen.map(id).join(", ");
        }else if(action==="settle"){
          const slot=req.slot;
          check(available.includes(slot)&&rosters[slot].length>0,"This group is no longer complete.");
          const session=plan.proof[slots.indexOf(slot)];
          event.consumed=[id(session),...rosters[slot]];
          const gross=BigInt(capacity)*price,fee=plan.feeBps===100?gross/100n:0n;
          const sameWallet=key(plan.address)===deployment.authKeyHash;
          const direct=fee>0n && !sameWallet && await this.canPayFeeDirectly(treasury,fee);
          const balance=fee>0n && !sameWallet && !direct?balances[0]:undefined;
          check(!fee || sameWallet || direct || balance,"The protocol fee balance is awaiting confirmation. Refresh and try again.");
          const hostTotal=reserve+gross-fee;
          labels=balance?["payout","balance"]:direct?["payout","fee"]:["payout"];
          built=await builder.build([
            ...collateralInputs,
            ...event.consumed.map((r,i)=>spend.plutus({label:"input"+i,utxo:live.get(r)!,script,redeemer:{data:mConStr0([ref(session)])}})),
            ...(balance?[spend.plutus({utxo:balance,script,redeemer:{data:mConStr0([ref(session)])}})]:[]),
            referenceInput({label:"settings",utxo:state!.utxo}),validity({from:now,until:end}),
            output({label:"payout",address:plan.address,value:{lovelace:hostTotal+(sameWallet?fee:0n)}}),
            ...(direct?[output({label:"fee",address:treasury,value:{lovelace:fee}})]:[]),
            ...(balance?[output({label:"balance",address:escrow,value:{lovelace:lovelace(balance)+fee},datum:{type:"inline",data:mConStr2([])}})]:[])],buildOpts);
          summary=ada(gross-fee)+" tADA to the host from deposits, plus the 3 tADA reserve. Protocol fee "+ada(fee)+" tADA."+
            (balance?" Credited to the Settings wallet’s fee balance.":direct?" Paid directly to the Settings wallet.":sameWallet && fee?" Host and protocol use the same wallet and receive one combined output.":"")+
            " Host wallet "+plan.address+". The host arranges the venue separately.";
        }else{
          check(now>=t.closes,"Wait for the Preprod tip to reach the deadline.");
          check(recoveryTargets,"Choose an output to recover.");
          check(recoveryTargets.length===1 || (plan.feeBps===100 && ["bundled","party"].includes(contract)),"This pledge’s original contract requires a separate transaction for each recovery.");
          const claims=recoveryTargets.map(target=>{
            const r=id(target),utxo=live.get(r);
            const seat=seats.find(e=>e.ref===r);
            const owner=seat?.address??(plan.proof.some(a=>id(a)===r)?plan.address:undefined);
            check(owner&&utxo&&utxo.output.address===planEscrow,"A selected deposit or reserve is no longer available for this pledge. Refresh availability.");
            return {utxo,owner,value:seat?price*BigInt(seat.quantity):reserve,kind:seat?"deposit":"reserve"};
          });
          const owner=claims[0].owner;
          check(claims.every(c=>key(c.owner)===key(owner)),"Only funds belonging to the same payment key can be recovered together.");
          const value=claims.reduce((sum,c)=>sum+c.value,0n);
          event.consumed=recoveryTargets.map(id);
          labels=["return"];
          built=await builder.build([...claims.map(c=>spend.plutus({utxo:c.utxo,script,redeemer:{data:mConStr1([])}})),
            ...collateralInputs,
            guard.pubKey({address:owner}),validity({from:now,until}),
            output({label:"return",address:owner,value:{lovelace:value}})],buildOpts);
          summary="Return "+Number(value)/1e6+" tADA to original owner "+owner+". Includes "+claims.map(c=>Number(c.value)/1e6+" tADA "+c.kind).join(" + ")+". No protocol fee.";
        }
        summary+=" Deadline "+new Date(t.closes).toISOString();
      }
    }
    event.hash=built.txHash;
    const outputs=labels.length?labels.map(label=>built.outputs.find(o=>o.label===label)):
      built.outputs.filter(o=>o.address===settingsRefFor(event.deployment!,0).address);
    check(outputs.length>0&&outputs.every(Boolean),"Missing required transaction output.");
    event.proof=outputs.map(o=>({txHash:event.hash,outputIndex:o!.outputIndex}));
    const balanceOutput=built.outputs.find(o=>o.label==="balance");
    if(balanceOutput){
      event.balanceRef={txHash:event.hash,outputIndex:balanceOutput.outputIndex};
    }
    const ticket=randomUUID();
    for(const [k,d] of this.drafts)if(d.ttl<Date.now())this.drafts.delete(k);
    check(this.drafts.size<32,"Too many open reviews. Wait two minutes.");
    this.drafts.set(ticket,{event,built,summary,ttl:Date.now()+120000});
    return {ticket,tx:built.tx,hash:event.hash,summary,...(stable?{settlementAsset:tUsdmUnit}:{}),fee:String(built.fee),collateral:String(built.collateral?.total??0n),
      outputs:built.outputs.map(o=>({address:o.address,lovelace:String(o.value.lovelace),change:!!o.change,
        ...(stable?{assets:Object.entries(o.value).filter(([unit])=>unit!=="lovelace").map(([unit,amount])=>({unit,quantity:String(amount)}))}:{})}))};
  }
  async submit(req:Request){
    const draft=this.drafts.get(req.ticket);
    this.drafts.delete(req.ticket);
    check(draft&&draft.ttl>Date.now(),"Review expired. Build a new transaction.");
    const {built,event}=draft;
    check(typeof req.witnesses==="string"&&/^[\da-f]+$/i.test(req.witnesses),"Invalid signature response.");
    await built.addWitnesses(req.witnesses);
    check(!built.missing.length&&built.signedTx,"Missing signatures. Use the original wallet.");
    const lock=isMeetupAction(event.action) && event.parent?"meetup:"+event.parent:event.action==="setup"?"setup":event.action+(event.parent??event.address);
    check(!this.active.has(lock),"Submission already in progress.");
    this.active.add(lock);
    try{
      const records=this.read();
      check(!records.some(e=>e.hash===event.hash || (event.action==="setup"&&e.action==="setup") ||
        (event.action==="join"&&e.action==="join"&&e.parent===event.parent&&key(e.address)===key(event.address)
          &&(e.observed||Date.now()-e.created<360000))),"Already submitted. Check the receipt.");
      if(isMeetupAction(event.action) && event.consumed?.[0]){
        const tip=event.consumed[0];
        check(!records.some(e=>e.parent===event.parent && recentlyPending(e) && e.consumed?.includes(tip)),
          "Another Meetup transaction is confirming. Refresh the invite and review again.");
        const input=built.inputs.find(i=>id(i)===tip);
        check(input && (await this.provider.byRef([{txHash:input.txHash,outputIndex:input.outputIndex}])).length===1,
          "The Meetup changed while your wallet was open. Refresh and review again.");
      }
      if(event.action==="join"){
        const {events,records:latest,live,now}=await this.ledger();
        const plan=events.find(e=>e.hash===event.parent);
        check(plan?.terms && plan.terms.closes>now,"Pledging has closed.");
        const {room}=allocation(plan,events,live,latest.filter(recentlyPending));
        checkRoom(event.choices!,event.quantity??1,event.together??true,room);
      }
      if(event.action==="refund"){
        const claimed=new Set(event.consumed);
        check(!records.some(e=>e.action==="refund" && e.parent===event.parent &&
          (e.observed || Date.now()-e.created<360000) && e.consumed?.some(r=>claimed.has(r))),
          "A recovery for these funds is already recorded. Check its receipt and refresh availability.");
        const inputs=built.inputs.filter(i=>claimed.has(id(i)));
        const live=await this.provider.byRef(inputs.map(({txHash,outputIndex})=>({txHash,outputIndex})));
        check(live.length===claimed.size,"A selected deposit or reserve has already been spent. Refresh availability before reviewing again.");
      }
      // Save public references before attempting delivery. Never retry ambiguous submissions.
      this.save(event);
      const result=await this.provider.submitTx(built.signedTx);
      check(result===event.hash,"Unexpected hash. Verify the transaction in the explorer.");
      return {hash:result};
    }finally{this.active.delete(lock);}
  }
}
