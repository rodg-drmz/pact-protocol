import {randomUUID} from "node:crypto";
import {mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync} from "node:fs";
import {applyParamsToScript,core,deserializeAddress,guard,mConStr0,mConStr1,output,
  referenceInput,spend,TxBuilder,toUtxo,validity,type BuiltTx,type UTxO} from "@meshsdk/core";
import {bundledBlueprint,findValidator,LANGUAGE_VERSION} from "./contract.js";
import {Demeter} from "./demeter.js";
import {matchSessions,type Session} from "./match.js";
import {createPlan} from "./plans.js";
import {chainTime,launchSettings,ProtocolSettings,settingsRefFor,type SettingsDeployment} from "./settings.js";

const slots:Session[]=["early","late"];
const reserve=3000000n;
type Ref=UTxO["input"];
type Terms=Parameters<typeof createPlan>[1];
type Event={
  action:"setup"|"create"|"join"|"settle"|"refund"; hash:string; created:number;
  address:string; observed?:number; proof:Ref[]; parent?:string;
  deployment?:SettingsDeployment; terms?:Terms; choices?:Session[]; consumed?:string[];
};
type Request={
  action:string; address:string; utxos:string[]; terms:Terms; parent:string;
  choices:Session[]; slot:Session; target:string; ticket:string; witnesses:string;
};
type Draft={built:BuiltTx; event:Event; summary:string; ttl:number};
export class UserError extends Error {}
function check(ok:unknown,message:string):asserts ok {if(!ok)throw new UserError(message);}
const id=(r:Ref)=>r.txHash+"#"+r.outputIndex;
const ref=(r:Ref)=>mConStr0([r.txHash,BigInt(r.outputIndex)]);
const amount=(terms:Terms)=>BigInt(terms.price)*1000000n;
const key=(addr:string)=>deserializeAddress(addr).pubKeyHash;
const network="preprod";
export function walletAddress(hex:string){
  check(typeof hex==="string" && /^(?:[024]0[0-9a-f]{112}|60[0-9a-f]{56})$/i.test(hex),
    "Use a Preprod wallet with a payment key address.");
  return core.Address.fromBytes(hex as Parameters<typeof core.Address.fromBytes>[0]).toBech32();
}
export function scriptFor(deployment:SettingsDeployment){
  check(bundledBlueprint,"Compile the Pledge blueprint first.");
  const settings=settingsRefFor(deployment,0);
  return {version:LANGUAGE_VERSION,code:applyParamsToScript(findValidator(bundledBlueprint,"commitment.spend"),
    [settings.policyId,settings.tokenName])};
}

// Only recognize bookings made through this coordinator. Each reference commits to
// the exact transaction body, including the datum, amount and destination.
export function allocation(plan:Event,events:Event[],live:Map<string,UTxO>){
  const available=slots.filter((_,i)=>live.has(id(plan.proof[i])));
  const seats=events.filter(e=>e.action==="join"&&e.parent===plan.hash&&live.has(id(e.proof[0])));
  const offers=seats.map(e=>({ref:id(e.proof[0]),accepts:e.choices!.filter(s=>available.includes(s))}))
    .filter(o=>o.accepts.length);
  const joinable=available.filter(slot=>offers.length<available.length*4 &&
    offers.filter(o=>o.accepts.length===1 && o.accepts[0]===slot).length<4);
  return {available,joinable,seats,rosters:matchSessions(offers)};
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
  private async ledger(){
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
    const deployment=events.find(e=>e.action==="setup")?.deployment;
    const builder=new TxBuilder({provider:this.provider,network});
    const escrow=deployment?builder.scriptAddress(scriptFor(deployment)):undefined;
    const rows=escrow?await this.provider.fetchAddressUTxOs(escrow):[];
    const live=new Map(rows.map(u=>[id(u.input),u]));
    return {now,events,records,deployment,builder,escrow,live};
  }
  async status(){
    const {now,events,records,deployment,escrow,live}=await this.ledger();
    const plans=events.filter(e=>e.action==="create").map(e=>{
      const {available,joinable,seats,rosters}=allocation(e,events,live);
      const pastSeats=events.filter(s=>s.action==="join"&&s.parent===e.hash&&!live.has(id(s.proof[0]))).map(s=>{
        const spent=events.find(r=>r.parent===e.hash&&r.consumed?.includes(id(s.proof[0])));
        const session=spent?.action==="settle"?slots.find((_,i)=>spent.consumed?.includes(id(e.proof[i]))):undefined;
        return {owner:key(s.address),outcome:spent?.action,receipt:spent?.hash,session};
      });
      return {hash:e.hash,terms:e.terms,venue:e.address,expired:e.terms!.closes<=now,pastSeats,
        slots:slots.map((slot,i)=>({slot,open:available.includes(slot),joinable:joinable.includes(slot),ref:id(e.proof[i]),roster:rosters[slot]})),
        seats:seats.map(s=>({ref:id(s.proof[0]),choices:s.choices,owner:key(s.address)}))};
    });
    return {escrow,policy:deployment?settingsRefFor(deployment,0).policyId:null,plans,
      receipts:records.map(({action,hash,observed,created,parent,consumed})=>({action,hash,observed,created,parent,consumed}))};
  }
  async prepare(req:Request){
    const address=walletAddress(req.address);
    check(Array.isArray(req.utxos)&&req.utxos.length>0&&req.utxos.length<=200,"Use a funded Preprod test wallet with at most 200 inputs.");
    const inputs=req.utxos.map(c=>{check(typeof c==="string","Invalid wallet input.");return toUtxo(c);});
    const funding=await this.provider.byRef(inputs.map(({txHash,outputIndex})=>({txHash,outputIndex})));
    const eligible=funding.filter(u=>inputs.some(x=>id(x)===id(u.input)&&x.address===u.output.address)
      &&u.output.amount.length===1&&u.output.amount[0].unit==="lovelace"&&!u.output.plutusData&&!u.output.dataHash);
    check(eligible.length,"No ADA-only wallet inputs found on Preprod. Check the wallet network and funding.");
    const wallet={getChangeAddress:async()=>address,getUtxos:async()=>eligible};
    const provider=this.provider;
    const {now,events,records,deployment,builder,escrow,live}=await this.ledger();
    const input={provider,network,wallet} as const;
    const buildOpts={payer:wallet};
    const action=req.action;
    check(action==="setup"||action==="create"||action==="join"||action==="settle"||action==="refund","Unknown action.");
    const event:Event={action,address,hash:"",proof:[],created:Date.now()};
    let built:BuiltTx,summary:string,labels:string[]=[];
    const until=now+240000;
    if(action==="setup"){
      check(!records.some(e=>e.action==="setup"),"A Settings launch is already recorded. Check its hash first.");
      const setup=await launchSettings({...input,applyDelay:0});
      built=setup.built;
      event.deployment=setup.deployment;
      summary="Launch Pledge Settings. This wallet controls the pause key. Settings policy "+settingsRefFor(setup.deployment,0).policyId;
    }else{
      check(deployment&&escrow,"Launch and confirm Settings first.");
      const script=scriptFor(deployment);
      const settings=new ProtocolSettings({...input,deployment});
      const state=action==="refund"?undefined:await settings.fetch();
      check(!state?.state.paused,"Pledge is paused. Expired refunds remain available.");
      if(action==="create"){
        let plan;
        try{plan=createPlan(address,req.terms,now);}catch{throw new UserError("Check the activity, times, deadline and price.");}
        check(plan.price>=5&&plan.closes>now+300000,"Use at least 5 tADA and close more than five minutes from now.");
        const {title,place,category,price,early,late,closes}=plan;
        event.terms={title,place,category,price,early,late,closes};
        labels=slots;
        built=await builder.build([...slots.map(label=>output({label,address:escrow,value:{lovelace:reserve},
          datum:{type:"inline",data:mConStr0([key(address),amount(plan),closes])}})),
          validity({from:now,until:Math.min(until,closes-2000)})],buildOpts);
        summary="Lock two 3 tADA session reserves for "+title+". Venue "+address;
      }else{
        const plan=events.find(e=>e.action==="create"&&e.hash===req.parent);
        check(plan?.terms,"Select a confirmed activity.");
        const t=plan.terms,price=amount(t);
        event.parent=plan.hash;
        const {available,joinable,seats,rosters}=allocation(plan,events,live);
        const end=Math.min(until,t.closes-2000);
        if(action!=="refund")check(end>Date.now()+45000,"Too close to the deadline. Refresh for recovery.");
        if(action==="join"){
          const choices=req.choices;
          check(Array.isArray(choices)&&choices.length>=1&&choices.length<=2&&new Set(choices).size===choices.length
            &&choices.every(s=>joinable.includes(s)),"A group has filled or closed. Refresh the ledger before joining.");
          check(!records.some(e=>e.action==="join"&&e.parent===plan.hash&&key(e.address)===key(address)
            &&(e.observed||Date.now()-e.created<360000)),"This address has already joined or has a pending deposit.");
          const chosen=choices.map(s=>plan.proof[slots.indexOf(s)]);
          event.choices=choices;
          labels=["deposit"];
          built=await builder.build([
            ...chosen.map((r,i)=>referenceInput({label:"session"+i,utxo:live.get(id(r))!})),
            output({label:"deposit",address:escrow,value:{lovelace:price},
            datum:{type:"inline",data:mConStr1([key(address),chosen.map(ref),key(plan.address),price,t.closes])}}),
            validity({from:now,until:end})],buildOpts);
          summary="Lock "+t.price+" tADA once for "+t.title+". Venue "+plan.address+". Approved outputs "+chosen.map(id).join(", ");
        }else if(action==="settle"){
          const slot=req.slot;
          check(available.includes(slot)&&rosters[slot].length===4,"This group is no longer complete.");
          const session=plan.proof[slots.indexOf(slot)];
          event.consumed=[id(session),...rosters[slot]];
          labels=["payout"];
          built=await builder.build([
            ...event.consumed.map((r,i)=>spend.plutus({label:"input"+i,utxo:live.get(r)!,script,redeemer:{data:mConStr0([ref(session)])}})),
            referenceInput({label:"settings",utxo:state!.utxo}),validity({from:now,until:end}),
            output({label:"payout",address:plan.address,value:{lovelace:reserve+4n*price}})],buildOpts);
          summary="Pay "+(3+t.price*4)+" tADA to "+plan.address+" for "+t.title+" from "+event.consumed.join(", ");
        }else{
          check(now>=t.closes,"Wait for the Preprod tip to reach the deadline.");
          const r=req.target;
          const seat=seats.find(e=>id(e.proof[0])===r);
          const owner=seat?.address??(plan.proof.some(a=>id(a)===r)?plan.address:undefined);
          const utxo=live.get(r);
          check(owner&&utxo,"No unspent deposit or reserve found.");
          const value=seat?price:reserve;
          event.consumed=[r];
          labels=["return"];
          built=await builder.build([spend.plutus({utxo,script,redeemer:{data:mConStr1([])}}),
            guard.pubKey({address:owner}),validity({from:t.closes,until}),
            output({label:"return",address:owner,value:{lovelace:value}})],buildOpts);
          summary="Return "+Number(value)/1e6+" tADA to original owner "+owner+". Requires the owner’s signature.";
        }
        summary+=" Deadline "+new Date(t.closes).toISOString();
      }
    }
    event.hash=built.txHash;
    const outputs=labels.length?labels.map(label=>built.outputs.find(o=>o.label===label)):
      built.outputs.filter(o=>o.address===settingsRefFor(event.deployment!,0).address);
    check(outputs.length>0&&outputs.every(Boolean),"Missing required transaction output.");
    event.proof=outputs.map(o=>({txHash:event.hash,outputIndex:o!.outputIndex}));
    const ticket=randomUUID();
    for(const [k,d] of this.drafts)if(d.ttl<Date.now())this.drafts.delete(k);
    check(this.drafts.size<32,"Too many open reviews. Wait two minutes.");
    this.drafts.set(ticket,{event,built,summary,ttl:Date.now()+120000});
    return {ticket,tx:built.tx,hash:event.hash,summary,fee:String(built.fee),collateral:String(built.collateral?.total??0n),
      outputs:built.outputs.map(o=>({address:o.address,lovelace:String(o.value.lovelace),change:!!o.change}))};
  }
  async submit(req:Request){
    const draft=this.drafts.get(req.ticket);
    this.drafts.delete(req.ticket);
    check(draft&&draft.ttl>Date.now(),"Review expired. Build a new transaction.");
    const {built,event}=draft;
    check(typeof req.witnesses==="string"&&/^[\da-f]+$/i.test(req.witnesses),"Invalid signature response.");
    await built.addWitnesses(req.witnesses);
    check(!built.missing.length&&built.signedTx,"Missing signatures. Use the original wallet.");
    const lock=event.action==="setup"?"setup":event.action+(event.parent??event.address);
    check(!this.active.has(lock),"Submission already in progress.");
    this.active.add(lock);
    try{
      const records=this.read();
      check(!records.some(e=>e.hash===event.hash || (event.action==="setup"&&e.action==="setup") ||
        (event.action==="join"&&e.action==="join"&&e.parent===event.parent&&key(e.address)===key(event.address)
          &&(e.observed||Date.now()-e.created<360000))),"Already submitted. Check the receipt.");
      if(event.action==="join"){
        const {events,live}=await this.ledger();
        const plan=events.find(e=>e.hash===event.parent);
        check(plan && event.choices!.every(s=>allocation(plan,events,live).joinable.includes(s)),
          "A selected time has filled or closed. No transaction sent.");
      }
      // Save public references before attempting delivery. Never retry ambiguous submissions.
      this.save(event);
      const result=await this.provider.submitTx(built.signedTx);
      check(result===event.hash,"Unexpected hash. Verify the transaction in the explorer.");
      return {hash:result};
    }finally{this.active.delete(lock);}
  }
}
