import {readFileSync,writeFileSync,renameSync,existsSync,lstatSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {Writable} from "node:stream";
import {parse} from "dotenv";
import {Demeter} from "../dist/demeter.js";
import {chainTime} from "../dist/settings.js";

const file="../.env.local";
const name="DEMETER_API_KEY";
async function connect(){
  const defaults=parse(readFileSync("../.env"));
  if(defaults.CARDANO_NETWORK!=="preprod"||defaults.INDEXER_URL?.trim()){
    console.error("Stop the devnet and check that the project uses Preprod.");
    return false;
  }
  if(existsSync(file)&&!lstatSync(file).isFile())throw Error();
  const original=existsSync(file)?readFileSync(file,"utf8"):"";
  const saved=parse(original)[name]?.trim();
  let key=saved;
  if(!key){
    if(!process.stdin.isTTY){
      console.error("No saved key. Run ./pact connect in Terminal for private entry.");
      return false;
    }
    const silent=new Writable({write(_chunk,_encoding,done){done()}});
    const prompt=createInterface({input:process.stdin,output:silent,terminal:true,historySize:0});
    console.log("Paste the Demeter Ogmios 6 Preprod API key, then press Return. Input is hidden.");
    try{key=(await prompt.question("")).trim()}finally{prompt.close()}
  }
  if(!key || /[\s#'"`\\]/.test(key)||key.includes("://")){
    console.error("Enter only the API key, without the endpoint or variable name.");
    return false;
  }
  const port=new Demeter("preprod",key);
  console.log("Checking the Preprod tip, protocol parameters and Plutus cost models…");
  const tip=await chainTime(port);
  if(!Number.isFinite(tip)||Math.abs(Date.now()-tip)>300000)throw Error();
  const params=await port.fetchProtocolParameters();
  const models=await port.fetchCostModels();
  if(!Number.isSafeInteger(params.epoch)||!models[2]?.length)throw Error();
  if(!saved){
    const line=name+"="+key;
    const pattern=/^[ \t]*(?:export[ \t]+)?DEMETER_API_KEY[ \t]*=.*$/gm;
    if((original.match(pattern)||[]).length>1)throw Error();
    const updated=original.match(pattern)?original.replace(pattern,()=>line):original+"\n"+line+"\n";
    if(parse(updated)[name]!==key || (existsSync(file)?readFileSync(file,"utf8"):"")!==original)throw Error();
    const tmp="../.env."+randomUUID()+".local";
    writeFileSync(tmp,updated,{mode:0o600,flag:"wx"});
    renameSync(tmp,file);
  }
  console.log("Demeter Preprod verified. Epoch "+params.epoch+". Key saved locally.");
  return true;
}
try{if(!await connect())process.exitCode=1}
catch(error){
  const reason=/^Demeter HTTP \d+$/.test(error.message)?error.message:
    ["ENOTFOUND","ECONNREFUSED","EAI_AGAIN","EPERM"].includes(error.cause?.code)?error.cause.code:"check your key, port and network";
  console.error("Could not complete setup ("+reason+"). Configuration unchanged.");
  process.exitCode=1;
}
