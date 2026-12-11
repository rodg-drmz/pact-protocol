import {config} from "dotenv";
import type {IncomingMessage, ServerResponse} from "node:http";
import {hasBundledBlueprint} from "./contract.js";
import {Demeter} from "./demeter.js";
import {Pilot, UserError} from "./preprod.js";

for(const path of ["../.env","../.env.local",".env.local"])config({path,override:false});
const key=process.env.DEMETER_API_KEY?.trim();
const reason=process.env.INDEXER_URL?.trim()?"Stop the devnet before using public Preprod.":
  process.env.CARDANO_NETWORK!=="preprod"?"Select Preprod in the project network configuration.":
  !hasBundledBlueprint()?"Run ./pledge build and restart the app to load the validator.":
  !key?"Configure the Demeter Ogmios 6 Preprod key in .env.local and restart the app.":"";
const pilot=reason?null:new Pilot(new Demeter("preprod",key!),".preprod");

export async function chainApi(req:IncomingMessage,res:ServerResponse,port:number){
  res.setHeader("Content-Type","application/json");
  const host=req.headers.host;
  if(host!=="127.0.0.1:"+port && host!=="localhost:"+port){
    res.writeHead(403).end();return;
  }
  if(req.method==="GET"){
    res.end(JSON.stringify({ready:!!pilot,reason}));return;
  }
  if(!pilot||req.method!=="POST"||req.headers.origin!=="http://"+host||
    req.headers["content-type"]!=="application/json"){
    res.writeHead(403).end(JSON.stringify({error:reason||"Open the local Preprod page."}));return;
  }
  let action="";
  try{
    let body="";
    for await(const chunk of req){body+=chunk;if(body.length>512000)throw new UserError("Wallet response too large.");}
    const data=JSON.parse(body);
    action=data.action;
    const result=action==="status"?await pilot.status():
      action==="submit"?await pilot.submit(data):await pilot.prepare(data);
    res.end(JSON.stringify(result));
  }catch(e){
    // No raw transport, wallet or SDK errors in browser responses.
    const error=e instanceof UserError?e.message:
      action==="submit"?"Submission not verified. Check the transaction hash before retrying.":
      action==="status"?"Cannot read Preprod. Check your Ogmios 6 port, key and connection.":
      "Cannot build. Check Demeter, wallet funds, separate ADA collateral and the current group.";
    res.writeHead(400).end(JSON.stringify({error}));
  }
}
