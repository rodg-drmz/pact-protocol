import {chainApi} from "./chain-api.js";
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {act,createPlan,examples,view} from "./plans.js";

const port=Number(process.env.PORT || 4173);
const plans=examples();
const files=new Set(["demo.html","preprod.js","preprod.css","index.html","app.js","art.js","wallet.js","style.css"]);
const walletLogos=new Set(["vespr","lace","eternl","gamechanger"].map(id=>"wallets/"+id+".png"));
const users=new Set<string>();
createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Security-Policy","default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  const name=req.url==="/"||req.url==="/preprod.html"?"index.html":req.url?.slice(1)??"";
  if(name==="chain"){await chainApi(req,res,port);return;}
  if(name==="walkthrough"){
    res.setHeader("Content-Type","text/html; charset=utf-8");
    const nonce=randomUUID();
    res.setHeader("Content-Security-Policy",`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'`);
    res.end(readFileSync(new URL("./Pledge.html",import.meta.url),"utf8")
      .replace('<script type="module">',`<script nonce="${nonce}" type="module">`));
    return;
  }
  if(files.has(name)||walletLogos.has(name)){
    res.setHeader("Content-Type",walletLogos.has(name)?"image/png":name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":"text/html; charset=utf-8");
    res.end(readFileSync(new URL("../web/"+name,import.meta.url)));
    return;
  }
  if(name!=="plans"){res.writeHead(404).end();return;}
  res.setHeader("Content-Type","application/json");
  let user=req.headers.cookie?.match(/(?:^|; )pledge=([\da-f-]+)/)?.[1]??"";
  if(!users.has(user)){
    if(req.method!=="GET"){res.writeHead(403).end(JSON.stringify({error:"Reload to start a demo session."}));return;}
    user=randomUUID();
    users.add(user);
    res.setHeader("Set-Cookie","pledge="+user+"; HttpOnly; Path=/; SameSite=Strict");
  }
  try{
    if(req.method==="POST"){
      if(req.headers["content-type"]!=="application/json" || req.headers.origin!=="http://"+req.headers.host)
        throw Error("Open the local app to make changes.");
      let body="";
      for await(const chunk of req){body+=chunk; if(body.length>4096) throw Error("Request too large");}
      const {action,id,choices,terms,version}=JSON.parse(body);
      if(action==="create") plans.unshift(createPlan(user,terms));
      else{
        const p=plans.find(item=>item.id===id);
        if(!p) throw Error("Pledge not found.");
        act(p,user,action,choices,version);
      }
    }
    res.end(JSON.stringify(plans.map(p=>view(p,user))));
  }catch(e){
    res.writeHead(400).end(JSON.stringify({error:e instanceof Error?e.message:"Please retry."}));
  }
}).listen(port,"127.0.0.1",()=>console.log("Pledge demo http://127.0.0.1:"+port));
