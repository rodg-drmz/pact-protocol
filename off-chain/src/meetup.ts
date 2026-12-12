import {meetupCurrency,returnAda,tUsdmUnit} from "./meetup-currency.js";
import {meetupScheduleIssue} from "./meetup-schedule.js";
import {
  applyParamsToScript, builtinByteString, collateral, deserializeAddress, deserializeDatum, getUtxoMinLovelace,
  guard, mConStr, mConStr0, mConStr1, mConStr2, mPubKeyAddress, mint, output, outputReference,
  pubKeyAddress, referenceInput, resolveScriptHash, serializeAddressObj, spend, stringToHex,
  TxBuilder, validity, type NetworkInput, type TxWallet, type UTxO,
} from "@meshsdk/core";
import {bundledBlueprint, findValidator, LANGUAGE_VERSION, type GiftCardProvider} from "./contract.js";
import {categories} from "./plans.js";
import {ProtocolSettings, settingsRefFor, type SettingsDeployment} from "./settings.js";

export class UserError extends Error {}
function requireThat(ok: unknown, message: string): asserts ok { if (!ok) throw new UserError(message); }
export const meetupActions = ["meetupCreate","meetupJoin","meetupCancel","meetupConfirm","meetupReturn"] as const;
export type MeetupAction = typeof meetupActions[number];
export const isMeetupAction = (action: string): action is MeetupAction => meetupActions.some(a=>a===action);
export type MeetupTerms = {
  kind:"meetup"; currency?:"tADA"|"tUSDM"; title:string; place:string; category:string; price:number; capacity:number;
  threshold:"attendance"|"funding"; target:number; early:number; closes:number; confirmBy:number;
};
type Ref = UTxO["input"];
export type Entry = {address:string; seats:number; amount:number};
export type MeetupEvent = {
  action:string; hash:string; address:string; parent?:string; proof:Ref[]; observed?:number;
  meetupTerms?:MeetupTerms; seed?:Ref; unit?:string; roster?:Entry[];
};
type Launch = MeetupEvent & {meetupTerms:MeetupTerms; seed:Ref; unit:string};
const marker=stringToHex("Meetup"), reserve=3_000_000n, float=2_000_000n;
const lovelace=(n:number)=>BigInt(n)*1_000_000n;
const key=(address:string)=>deserializeAddress(address).pubKeyHash;
const refId=(r:Ref)=>r.txHash+"#"+r.outputIndex;
const integer=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max;

function validateTerms(t:MeetupTerms, now:number):MeetupTerms {
  requireThat(t && (t.currency===undefined || t.currency==="tADA" || t.currency==="tUSDM"),"Choose tADA or Preprod tUSDM.");
  const currency=meetupCurrency(t);
  requireThat(t && t.kind==="meetup" && [t.title,t.place].every(s=>typeof s==="string" && s.trim() && s.length<=64) &&
    categories.includes(t.category) && integer(t.price,5,1000) && integer(t.capacity,1,30),`Choose a name, location, 1–30 seats and a seat price of 5–1,000 ${currency}.`);
  requireThat(t.threshold==="attendance"?integer(t.target,1,t.capacity):t.threshold==="funding" && integer(t.target,5,100000),
    `Choose a minimum within capacity, or a funding goal of 5–100,000 ${currency}.`);
  const issue=meetupScheduleIssue(t,now);
  if (issue) throw new UserError(issue.message);
  return {kind:"meetup",...(currency==="tUSDM"?{currency}:{}),title:t.title.trim(),place:t.place.trim(),category:t.category,price:t.price,capacity:t.capacity,
    threshold:t.threshold,target:t.target,early:t.early,closes:t.closes,confirmBy:t.confirmBy};
}

function markerScript(seed:Ref) {
  if (!bundledBlueprint) throw new Error("Missing blueprint.");
  return {version:LANGUAGE_VERSION,code:applyParamsToScript(findValidator(bundledBlueprint,"gift_card.mint"),
    [builtinByteString(marker),outputReference(seed.txHash,seed.outputIndex)],"JSON")};
}
function addressData(address:string) {
  const a=deserializeAddress(address);
  return mPubKeyAddress(a.pubKeyHash,a.stakeCredentialHash||a.stakeScriptCredentialHash||undefined,!!a.stakeScriptCredentialHash);
}
type Node = {fields:Node[];list:Node[];bytes:string;int:bigint;constructor:number|bigint};
function addressFromData(a:Node) {
  const [payment,staking]=a.fields;
  const stake=staking.fields[0]?.fields[0];
  return serializeAddressObj(pubKeyAddress(payment.fields[0].bytes,stake?.fields[0].bytes,Number(stake?.constructor)===1),0);
}
function entriesOf(u:UTxO):Entry[] {
  const state=deserializeDatum<Node>(u.output.plutusData!);
  return state.fields[1].list.map(e=>({address:addressFromData(e.fields[0]),seats:Number(e.fields[1].int),amount:Number(e.fields[2].int)}));
}
const entryData=(e:Entry)=>mConStr0([addressData(e.address),e.seats,e.amount]);
function totals(entries:Entry[]) {
  return {seats:entries.reduce((n,e)=>n+e.seats,0),gross:entries.reduce((n,e)=>n+e.amount,0),
    sponsors:entries.filter(e=>e.seats===0).length};
}
function stateOutput(launch:Launch,entries:Entry[],address:string) {
  const t=launch.meetupTerms,{seats,gross,sponsors}=totals(entries);
  const rules=mConStr0([launch.unit.slice(0,56),addressData(launch.address),lovelace(t.price),
    t.threshold==="attendance"?t.target:0,t.threshold==="funding"?lovelace(t.target):0n,t.capacity,t.closes,t.confirmBy]);
  const value:Record<string,bigint> = {lovelace:reserve,[launch.unit]:1n};
  if (t.currency==="tUSDM") {
    value.lovelace+=returnAda*BigInt(entries.length);
    if (gross) value[tUsdmUnit]=BigInt(gross);
  } else value.lovelace+=BigInt(gross);
  return output({label:"meetup",address,value,
    datum:{type:"inline",data:mConStr0([rules,entries.map(entryData),seats,gross,sponsors])}});
}
export function meetupView(plan:MeetupEvent, records:MeetupEvent[], live:Map<string,UTxO>, now:number) {
  const launch=plan as Launch,t=launch.meetupTerms;
  const events=records.filter(e=>e.parent===plan.hash && e.observed);
  const final=events.find(e=>["meetupConfirm","meetupCancel","meetupReturn"].includes(e.action));
  const tip=[...live.values()].find(u=>u.output.amount.some(a=>a.unit===launch.unit && a.quantity==="1"));
  const entries=tip?entriesOf(tip):final?.roster??[];
  const {seats,gross,sponsors}=totals(entries);
  const qualifies=t.threshold==="attendance"?seats>=t.target:gross>=t.target*1e6;
  const phase=final?(final.action==="meetupConfirm"?"confirmed":final.action==="meetupCancel"?"cancelled":"returned"):
    !tip?"unavailable":now<t.closes?"open":!qualifies||now>=t.confirmBy?"returnable":"confirmable";
  return {hash:plan.hash,terms:t,venue:plan.address,hostKey:key(plan.address),feeBps:100,entries,seats,gross,sponsors,
    qualifies,phase,receipt:final?.hash,stateRef:tip?refId(tip.input):undefined};
}

type BuildInput={
  action:MeetupAction; terms:MeetupTerms; quantity?:number; support?:number; address:string;
  eligible:UTxO[]; reserved?:UTxO[]; wallet:TxWallet; deployment:SettingsDeployment; treasury:string; provider:GiftCardProvider & {fetchProtocolParameters():ReturnType<GiftCardProvider["fetchProtocolParameters"]>}; network?:NetworkInput;
  script:{code:string;version:typeof LANGUAGE_VERSION}; escrow:string; balance?:UTxO; balancePending:boolean;
  plan?:MeetupEvent; records:MeetupEvent[]; live:Map<string,UTxO>; now:number;
};
export async function buildMeetup(c:BuildInput) {
  const {action,now,address,script,escrow,provider,wallet,deployment,treasury}=c;
  const network=c.network??"preprod";
  const builder=new TxBuilder({provider,network}),opts={payer:wallet};
  const collateralInputs=(c.reserved??[]).map(utxo=>collateral({utxo}));
  const until=now+240000;
  const event:Partial<MeetupEvent>&{consumed?:string[]}={};
  const same=(a:string,b:string)=>key(a)===key(b);
  const direct=async(fee:bigint)=>fee>=getUtxoMinLovelace({address:treasury,amount:[{unit:"lovelace",quantity:String(fee)}]},
    (await provider.fetchProtocolParameters()).coinsPerUtxoSize);
  const settings=new ProtocolSettings({provider,wallet,network,deployment});
  if(action==="meetupCreate") {
    const t=validateTerms(c.terms,now);
    requireThat(!(await settings.fetch()).state.paused,"Pledge is paused. Try publishing after payouts resume.");
    requireThat(c.eligible.length,"Use a funded wallet input to launch a Meetup.");
    const adaIn=(u:UTxO)=>BigInt(u.output.amount.find(a=>a.unit==="lovelace")?.quantity??0);
    const seedInput=c.eligible.reduce((largest,u)=>adaIn(u)>adaIn(largest)?u:largest);
    const seed=seedInput.input;
    const policy=markerScript(seed),unit=resolveScriptHash(policy.code,policy.version)+marker;
    const stable=t.currency==="tUSDM";
    const firstBalance=!stable&&!c.balance&&!c.balancePending&&same(address,treasury);
    const minimumGross=t.threshold==="attendance"?t.price*t.target:t.target;
    requireThat(stable||same(address,treasury)||c.balance||await direct(lovelace(minimumGross)/100n),
      "The Settings wallet must open the Meetup fee balance for a goal this small. See Network & receipts.");
    const launch={meetupTerms:t,address,seed,unit} as Launch;
    const built=await builder.build([...collateralInputs,spend.pubKey({utxo:seedInput}),
      guard.pubKey({address}),mint.plutus({script:policy,assets:{[marker]:1n},redeemer:{data:mConStr0([])}}),stateOutput(launch,[],escrow),
      ...(firstBalance?[output({label:"balance",address:escrow,value:{lovelace:float},datum:{type:"inline",data:mConStr2([])}})]:[]),
      validity({from:now,until:Math.min(until,t.closes-2000)})],opts);
    return {built,event:{...event,meetupTerms:t,seed,unit},labels:["meetup"],summary:
      `Publish ${t.title} with one event reserve of 3 tADA. ${t.capacity} seats maximum at ${t.price} ${meetupCurrency(t)} per seat. Goal: ${t.target} ${t.threshold==="attendance"?"seats":meetupCurrency(t)}. Registration closes ${new Date(t.closes).toISOString()}. Confirm by ${new Date(t.confirmBy).toISOString()}. Cancelling returns every contribution.`+
      (firstBalance?" Also open a reusable 2 tADA protocol fee balance from the Settings wallet.":"")};
  }
  requireThat(c.plan?.meetupTerms,"Open a confirmed Meetup invite.");
  const plan=c.plan as Launch,t=plan.meetupTerms,view=meetupView(plan,c.records,c.live,now);
  const stable=t.currency==="tUSDM", currency=meetupCurrency(t);
  const tip=view.stateRef && c.live.get(view.stateRef);
  requireThat(tip,"This Meetup has already closed or its current output is unavailable. Refresh the invite.");
  event.parent=plan.hash; event.consumed=[refId(tip.input)];
  const spendState=(data:ReturnType<typeof mConStr>)=>spend.plutus({utxo:tip,script,redeemer:{data}});
  if(action==="meetupJoin") {
    requireThat(view.phase==="open" && t.closes>now+45000,"Registration has closed or is about to close.");
    requireThat(!(await settings.fetch()).state.paused,"Pledge is paused. Try again when payouts resume.");
    const seats=c.quantity;
    requireThat(seats!==undefined && integer(seats,0,t.capacity-view.seats),"There are too few seats left. Refresh the invite.");
    const sponsorship=seats===0;
    requireThat(!sponsorship || (view.sponsors<10 && integer(c.support??0,5,10000)),`Choose 5–10,000 ${currency} for an available sponsor pledge.`);
    const entry={address,seats,amount:(sponsorship?c.support!:seats*t.price)*1e6};
    if (stable) {
      const tokens=c.eligible.flatMap(u=>u.output.amount).filter(a=>a.unit===tUsdmUnit)
        .reduce((total,a)=>total+BigInt(a.quantity),0n);
      requireThat(tokens>=BigInt(entry.amount),`This pledge requires ${entry.amount/1e6} Preprod tUSDM from the supported token policy.`);
      const minimum=getUtxoMinLovelace({address,amount:[{unit:"lovelace",quantity:String(returnAda)},{unit:tUsdmUnit,quantity:String(entry.amount)}]},(await provider.fetchProtocolParameters()).coinsPerUtxoSize);
      requireThat(returnAda>=minimum,"The token return amount is below the current ledger minimum. Joining is unavailable.");
    }
    const built=await builder.build([...collateralInputs,spendState(mConStr0([entryData(entry)])),guard.pubKey({address}),
      stateOutput(plan,[entry,...view.entries],escrow),validity({from:now,until:Math.min(until,t.closes-2000)})],opts);
    return {built,event,labels:["meetup"],summary:`Pledge ${entry.amount/1e6} ${currency} ${sponsorship?"as a sponsor without a seat":"for "+seats+" seat(s)"} at ${t.title}.${stable?" Add 2 tADA for this contribution. It returns to you on payout or refund.":""} Refund address: ${address}. The host can cancel and return this contribution before payout.`};
  }
  const burn=mint.plutus({script:markerScript(plan.seed),assets:{[marker]:-1n},redeemer:{data:mConStr1([])}});
  event.roster=view.entries;
  if(action==="meetupConfirm") {
    requireThat(same(address,plan.address),"Only the host can confirm this Meetup.");
    requireThat(view.phase==="confirmable" && t.confirmBy>now+15000,"Confirmation requires a reached goal after registration closes and before the confirmation deadline.");
    const state=await settings.fetch();
    requireThat(!state.state.paused,"Payouts are paused. The host can still cancel and return funds.");
    const gross=BigInt(view.gross),fee=gross/100n,combined=same(plan.address,treasury);
    if (stable) {
      const hostAmount=combined?gross:gross-fee;
      const payouts=[output({label:"host",address:plan.address,value:{lovelace:reserve,[tUsdmUnit]:hostAmount}})];
      let feeAda=0n;
      if (!combined) {
        feeAda=getUtxoMinLovelace({address:treasury,amount:[{unit:"lovelace",quantity:String(returnAda)},{unit:tUsdmUnit,quantity:String(fee)}]},(await provider.fetchProtocolParameters()).coinsPerUtxoSize);
        payouts.push(output({address:treasury,value:{lovelace:feeAda,[tUsdmUnit]:fee}}));
      }
      const built=await builder.build([...collateralInputs,spendState(mConStr1([])),burn,guard.pubKey({address:plan.address}),
        referenceInput({utxo:state.utxo}),...payouts,...view.entries.map(e=>output({address:e.address,value:{lovelace:returnAda}})),
        validity({from:now,until:Math.min(until,t.confirmBy-2000)})],opts);
      return {built,event,labels:["host"],summary:`Confirm ${t.title}. Host proceeds ${Number(gross-fee)/1e6} tUSDM plus the 3 tADA reserve. Pledge earns ${Number(fee)/1e6} tUSDM. Each contribution gets its 2 tADA back.`+
        (combined?" Your host and treasury shares arrive together.":` Your wallet adds ${Number(feeAda)/1e6} tADA to deliver the treasury output.`)};
    }
    const useBalance=!combined && !(await direct(fee));
    requireThat(!useBalance || c.balance,"The Meetup fee balance is currently unavailable. Refresh and try again.");
    const payouts=[output({label:"host",address:plan.address,value:{lovelace:reserve+gross-(combined?0n:fee)}})];
    const extra=useBalance?[spend.plutus({utxo:c.balance!,script,redeemer:{data:mConStr1([])}})]:[];
    if(useBalance) payouts.push(output({label:"balance",address:escrow,
      value:{lovelace:BigInt(c.balance!.output.amount[0].quantity)+fee},datum:{type:"inline",data:mConStr2([])}}));
    else if(!combined) payouts.push(output({label:"fee",address:treasury,value:{lovelace:fee}}));
    const built=await builder.build([...collateralInputs,spendState(mConStr1([])),burn,...extra,guard.pubKey({address:plan.address}),
      referenceInput({utxo:state.utxo}),...payouts,validity({from:now,until:Math.min(until,t.confirmBy-2000)})],opts);
    return {built,event,labels:["host"],summary:`Confirm ${t.title} for ${view.seats} seats. Host proceeds: ${Number(gross-fee)/1e6} tADA plus the 3 tADA reserve. Pledge fee: ${Number(fee)/1e6} tADA. After payout, the host handles booking and refunds.`};
  }
  const cancel=action==="meetupCancel";
  requireThat(cancel?same(address,plan.address):view.phase==="returnable",cancel?"Only the host can cancel this Meetup.":"Returns open when registration misses the goal or the confirmation window ends.");
  const hostReturn=output({label:"reserve",address:plan.address,value:{lovelace:reserve}});
  const refunds=view.entries.map(e=>output({address:e.address,value:stable
    ?{lovelace:returnAda,[tUsdmUnit]:BigInt(e.amount)}:{lovelace:BigInt(e.amount)}}));
  const outputs=stable?[hostReturn,...refunds]:[...refunds,hostReturn];
  const redeemer=stable?(cancel?2:3):(cancel?3:4);
  const built=await builder.build([...collateralInputs,spendState(mConStr(redeemer,[])),burn,...(cancel?[guard.pubKey({address:plan.address})]:[]),
    ...outputs,validity({from:now,until})],opts);
  return {built,event,labels:["reserve"],summary:`${cancel?"Cancel":"Close"} ${t.title} and return all ${view.gross/1e6} ${currency}${stable?" and each contribution’s 2 tADA":""} across ${view.entries.length} contribution(s) in this transaction. The host receives the 3 tADA reserve. No protocol fee. Your wallet pays the network fee.`};
}
