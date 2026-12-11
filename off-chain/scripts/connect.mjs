import {readFileSync,writeFileSync,renameSync,existsSync,lstatSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {execFileSync} from "node:child_process";
import {createInterface} from "node:readline/promises";
import {Writable} from "node:stream";
import {parse} from "dotenv";
import {Demeter} from "../dist/demeter.js";
import {chainTime} from "../dist/settings.js";

const file="../.env.local";
const name="DEMETER_API_KEY";
const clipboard = process.argv[2] === "--clipboard";

async function readKey() {
  if (!process.stdin.isTTY) {
    console.error("Run ./pledge connect in Terminal to enter the key.");
    return "";
  }
  if (clipboard && process.platform !== "darwin") {
    console.error("Clipboard entry requires macOS. Use ./pledge connect for keyboard entry.");
    return "";
  }
  const silent = new Writable({write(_chunk, _encoding, done) { done(); }});
  const prompt = createInterface({input: process.stdin, output: silent, terminal: true, historySize: 0});
  function acknowledgeInput() {
    if (prompt.line.length) {
      process.stdin.off("keypress", acknowledgeInput);
      console.log("Input received. Press Return when ready.");
    }
  }
  try {
    if (clipboard) {
      console.log("Copy the Preprod API key in Demeter, then return here and press Return to read the clipboard.");
      await prompt.question("");
      return execFileSync("/usr/bin/pbpaste", ["-Prefer", "txt"], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 65536,
      }).trim();
    }
    console.log("Paste the Demeter Preprod key with Command-V on Mac, then press Return. Input is hidden.");
    process.stdin.on("keypress", acknowledgeInput);
    return (await prompt.question("")).trim();
  } finally {
    process.stdin.off("keypress", acknowledgeInput);
    prompt.close();
  }
}

async function connect(){
  const defaults=parse(readFileSync("../.env"));
  if(defaults.CARDANO_NETWORK!=="preprod"||defaults.INDEXER_URL?.trim()){
    console.error("Stop the devnet and check that the project uses Preprod.");
    return false;
  }
  if(existsSync(file)&&!lstatSync(file).isFile())throw Error();
  const original=existsSync(file)?readFileSync(file,"utf8"):"";
  const saved=parse(original)[name]?.trim();
  const key = saved || await readKey();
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
