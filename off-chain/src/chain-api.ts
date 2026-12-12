import {isMeetupAction} from "./meetup.js";
import {config} from "dotenv";
import type {IncomingMessage, ServerResponse} from "node:http";
import {core,TxBuildError} from "@meshsdk/core";
import {hasBundledBlueprint} from "./contract.js";
import {Demeter,DemeterReadError} from "./demeter.js";
import {Pilot, pilotFeeBps, UserError} from "./preprod.js";

for(const path of ["../.env","../.env.local",".env.local"])config({path,override:false});
const key=process.env.DEMETER_API_KEY?.trim();
const reason=process.env.INDEXER_URL?.trim()?"Stop the devnet before using public Preprod.":
  process.env.CARDANO_NETWORK!=="preprod"?"Select Preprod in the project network configuration.":
  !hasBundledBlueprint()?"Run ./pledge build and restart the app to load the validator.":
  !key?"Configure the Demeter Ogmios 6 Preprod key in .env.local and restart the app.":"";
const pilot=reason?null:new Pilot(new Demeter("preprod",key!),process.env.PLEDGE_DATA_DIR || ".preprod");
export const publicOrigin=process.env.PLEDGE_PUBLIC_ORIGIN;
if(publicOrigin && (!publicOrigin.startsWith("https://") || new URL(publicOrigin).origin!==publicOrigin))
  throw Error("PLEDGE_PUBLIC_ORIGIN must be an HTTPS origin without a path or trailing slash.");
// A loopback preview can use the same public coordinator for invites and wallet reviews.
export const sharedPilotOrigin=publicOrigin?undefined:process.env.PLEDGE_SHARED_PILOT_ORIGIN;
if(sharedPilotOrigin && (!sharedPilotOrigin.startsWith("https://") || new URL(sharedPilotOrigin).origin!==sharedPilotOrigin))
  throw Error("PLEDGE_SHARED_PILOT_ORIGIN must be an HTTPS origin.");
const publicAction=(action:string)=>isMeetupAction(action)||["status","join","create","settle","refund","submit"].includes(action);
async function hostedRequest(data:Record<string,unknown>){
  try {
    const response=await fetch(sharedPilotOrigin+"/pledge/chain",{method:"POST",redirect:"error",
      headers:{origin:sharedPilotOrigin!,"content-type":"application/json"},body:JSON.stringify(data),signal:AbortSignal.timeout(60000)});
    const body=await response.json();
    if(!body || typeof body!=="object")throw Error("Invalid coordinator response");
    return {status:response.status,body:body as Record<string,unknown>};
  }catch{throw new UserError(data.action==="submit"?"Delivery is unverified. Check the transaction receipt before retrying.":"The shared pilot is unavailable. Try again shortly.");}
}
export const verification=()=>pilot?.verification()??null;
export const inviteTerms=(hash:string)=>pilot?pilot.inviteTerms(hash):null;
export async function sharedInvite(hash:string){
  const response=await hostedRequest({action:"status"});
  if(response.status!==200) throw new Error("Shared pilot unavailable.");
  const status=response.body as unknown as Awaited<ReturnType<Pilot["status"]>>;
  const meetup=status.meetups.find(p=>p.hash===hash);
  if(meetup)return {terms:meetup.terms,acceptsDeposits:meetup.phase==="open"};
  const plan=status.plans.find(p=>p.hash===hash);
  return plan?.terms?{terms:plan.terms,acceptsDeposits:plan.feeBps===100 && plan.partySeats}:undefined;
}

export async function chainApi(req:IncomingMessage,res:ServerResponse,origin:string,local:boolean){
  res.setHeader("Content-Type","application/json");
  if(req.method==="GET"){
    res.end(JSON.stringify({ready:!!pilot,reason,feeBps:pilotFeeBps}));return;
  }
  if(!pilot||req.method!=="POST"||req.headers.origin!==origin||
    req.headers["content-type"]!=="application/json"){
    res.writeHead(403).end(JSON.stringify({error:reason||"Open the Pledge Preprod page to continue."}));return;
  }
  let action="";
  try{
    let body="";
    for await(const chunk of req){body+=chunk;if(body.length>512000)throw new UserError("Wallet response too large.");}
    const data=JSON.parse(body);
    action=data.action;
    const meetupFees=["fundFees","collectFees"].includes(action) && data.feeContract==="meetup";
    if(!local && !publicAction(action) && !meetupFees){
      res.writeHead(403).end(JSON.stringify({error:"Manage Pledge Settings from the local coordinator."}));return;
    }
    if(local && sharedPilotOrigin && (publicAction(action)||meetupFees)){
      if(action==="status"){
        const [hosted,here]=await Promise.all([hostedRequest({action}).catch(()=>null),pilot.status().catch(()=>null)]);
        if(hosted?.status!==200){
          if(!here)throw new UserError("The shared pilot and local recovery are unavailable. Refresh shortly.");
          res.end(JSON.stringify({...here,meetups:[],plans:here.plans.filter(p=>p.feeBps===0),sharedUnavailable:true}));return;
        }
        const shared=hosted.body as unknown as Awaited<ReturnType<Pilot["status"]>>;
        if(!here){res.end(JSON.stringify({...shared,shareOrigin:sharedPilotOrigin}));return;}
        const archive=here.plans.filter(p=>p.feeBps===0);
        const oldIds=new Set(archive.map(p=>p.hash));
        const receipts=new Map(shared.receipts.map(r=>[r.hash,r]));
        for(const r of here.receipts) if(oldIds.has(r.hash)||oldIds.has(r.parent??"")) receipts.set(r.hash,r);
        res.end(JSON.stringify({...shared,shareOrigin:sharedPilotOrigin,
          plans:[...shared.plans.filter(p=>!oldIds.has(p.hash)),...archive],receipts:[...receipts.values()].sort((a,b)=>a.created-b.created)}));return;
      }
      const parent=typeof data.parent==="string"?inviteTerms(data.parent):undefined;
      const localRefund=action==="refund" && parent && !parent.acceptsDeposits && !("kind" in parent.terms);
      const remoteTicket=typeof data.ticket==="string" && data.ticket.startsWith("hosted:");
      if(!localRefund && (action!=="submit" || remoteTicket)){
        if(remoteTicket)data.ticket=data.ticket.slice(7);
        const hosted=await hostedRequest(data);
        if(typeof hosted.body.ticket==="string")hosted.body.ticket="hosted:"+hosted.body.ticket;
        res.writeHead(hosted.status).end(JSON.stringify(hosted.body));return;
      }
    }
    const result=action==="status"?await pilot.status():
      action==="submit"?await pilot.submit(data):await pilot.prepare(data);
    res.end(JSON.stringify(result));
  }catch(e){
    // No raw transport, wallet or SDK errors in browser responses.
    if((["refund","settle","collectFees"].includes(action) || isMeetupAction(action)) && TxBuildError.is(e,"INSUFFICIENT_COLLATERAL")){
      const amount=e.details.required;
      res.writeHead(400).end(JSON.stringify({
        error:"Your wallet needs a separate ADA-only input for collateral. Check the wallet’s collateral setting and try again.",
        collateralAmount:new core.Value(amount).toCbor(),
      }));return;
    }
    const error=e instanceof UserError?e.message:
      action==="submit"?"Submission not verified. Check the transaction hash before retrying.":
      e instanceof DemeterReadError?e.message:
      action==="refund" && TxBuildError.is(e,"INSUFFICIENT_FUNDS")?"The wallet inputs available for network fees are insufficient. The full deposit is reserved for its owner.":
      action==="refund" && TxBuildError.is(e)?"Recovery review failed during transaction building ("+e.code+"). No transaction was submitted.":
      action==="refund"?"Could not prepare the recovery review. Refresh availability and retry. No transaction was submitted.":
      action==="status"?"Cannot read Preprod. Check your Ogmios 6 port, key and connection.":
      "Cannot build. Check Demeter, wallet funds, separate ADA collateral and the current group.";
    res.writeHead(400).end(JSON.stringify({error}));
  }
}
