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
export const verification=()=>pilot?.verification()??null;
export const inviteTerms=(hash:string)=>pilot?pilot.inviteTerms(hash):null;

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
    if(!local && !["status","join","create","settle","refund","submit"].includes(action)){
      res.writeHead(403).end(JSON.stringify({error:"Manage Pledge Settings from the local coordinator."}));return;
    }
    const result=action==="status"?await pilot.status():
      action==="submit"?await pilot.submit(data):await pilot.prepare(data);
    res.end(JSON.stringify(result));
  }catch(e){
    // No raw transport, wallet or SDK errors in browser responses.
    if(action==="refund" && TxBuildError.is(e,"INSUFFICIENT_COLLATERAL")){
      const amount=e.details.required;
      res.writeHead(400).end(JSON.stringify({
        error:"Your wallet needs a separate ADA-only input for recovery collateral. Check the wallet’s collateral setting and try again.",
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
