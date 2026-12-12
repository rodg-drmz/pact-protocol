import {chainApi,inviteTerms,publicOrigin,sharedInvite,sharedPilotOrigin,verification} from "./chain-api.js";
import {categoryImages,invitePage} from "./invite.js";
import {protectionPage} from "./protection.js";
import {createServer} from "node:http";
import {readFileSync} from "node:fs";

const port=Number(process.env.PORT || 4173);
const bind=process.env.PLEDGE_BIND_ADDRESS || "127.0.0.1";
if(bind!=="127.0.0.1" && !publicOrigin)throw Error("Configure PLEDGE_PUBLIC_ORIGIN before binding a public service.");
const files=new Set(["preprod.js","preprod.css","index.html","style.css"]);
const logos=new Set(["vespr","lace","eternl","gamechanger"].map(id=>"wallets/"+id+".png"));
const images=new Set(Object.values(categoryImages).map(name=>"images/"+name+".webp"));
const read=(name:string)=>readFileSync(new URL("../web/"+name,import.meta.url));

createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Security-Policy","default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  const path=req.url?.split("?")[0]??"";
  const mounted=path==="/pledge" || path.startsWith("/pledge/");
  const host=req.headers.host;
  const local=bind==="127.0.0.1" && (host==="127.0.0.1:"+port || host==="localhost:"+port) &&
    (!publicOrigin || req.headers.origin!==publicOrigin);
  const origin=local?"http://"+host:publicOrigin;
  if(!local && origin && path==="/" && (req.method==="GET" || req.method==="HEAD")){
    res.writeHead(302,{Location:"/pledge/"}).end();return;
  }
  if((path==="/protection" || path==="/pledge/protection/") && (req.method==="GET" || req.method==="HEAD")){
    res.writeHead(308,{Location:"/pledge/protection"}).end();return;
  }
  if(!origin || (!local && !mounted)){res.writeHead(404).end();return;}
  if(path==="/pledge"){res.writeHead(308,{Location:"/pledge/"}).end();return;}
  const name=path.slice(mounted?8:1);
  if(name==="chain"){await chainApi(req,res,origin,local);return;}
  if(req.method!=="GET" && req.method!=="HEAD"){res.writeHead(405,{Allow:"GET, HEAD"}).end();return;}
  if(name==="walkthrough" || name==="demo.html"){
    res.writeHead(302,{Location:(mounted?"/pledge/":"/preprod.html")+"#examples"}).end();return;
  }
  if(name==="protection" || name==="" || name==="index.html" || name==="preprod.html" || (mounted && name.startsWith("invite/"))){
    res.setHeader("Content-Type","text/html; charset=utf-8");
    let html=read("index.html").toString();
    html=html.replace("<!-- local pilot archive -->", local
      ? '<details id="previous-pledges" hidden><summary>Previous pilot · recover funds or relaunch</summary><div></div></details>'
      : "");
    if(mounted)html=html.replaceAll('href="style.css"','href="/pledge/style.css"')
      .replaceAll('href="preprod.css"','href="/pledge/preprod.css"').replaceAll('src="preprod.js"','src="/pledge/preprod.js"');
    if(name==="protection"){
      let refs=null;
      try{refs=verification();}catch{ /* The explainer remains readable while the registry is unavailable. */ }
      html=protectionPage(html,refs,process.env.PLEDGE_SOURCE_REVISION??process.env.RAILWAY_GIT_COMMIT_SHA);
    }
    if(name.startsWith("invite/")){
      const hash=name.slice(7).toLowerCase();
      try{
        let invite=/^[a-f0-9]{64}$/.test(hash)?inviteTerms(hash):undefined;
        if(!invite && local && sharedPilotOrigin && /^[a-f0-9]{64}$/.test(hash))invite=await sharedInvite(hash);
        if(invite===null){res.writeHead(503).end("The Preprod coordinator is unavailable. Try again shortly.");return;}
        if(!invite){res.writeHead(404).end('Pledge invite unavailable. Check the link with the host or <a href="/pledge/#discover">discover pledges</a>.');return;}
        html=invitePage(html,invite,new URL("/pledge/invite/"+hash,origin));
      }catch{res.writeHead(503).end("Could not load this invite. Try again shortly.");return;}
    }
    res.end(html);return;
  }
  if(files.has(name)||logos.has(name)||images.has(name)){
    res.setHeader("Content-Type",logos.has(name)?"image/png":images.has(name)?"image/webp":name.endsWith(".js")?"text/javascript":"text/css");
    res.end(read(name));return;
  }
  res.writeHead(404).end();
}).listen(port,bind,()=>console.log("Pledge Preprod "+(publicOrigin||"http://127.0.0.1:"+port)+"/pledge/"));
