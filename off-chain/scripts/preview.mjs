// Bundle the actual web client and matching logic for a single-user offline walkthrough.
import {build} from "esbuild";
import {readFileSync,writeFileSync} from "node:fs";
const read = name => readFileSync("web/"+name,"utf8");
const js=await build({stdin:{contents:`
  import {act,createPlan,examples,view} from "./src/plans.ts"
  const sample=examples()
  function standalone(body){
    const user="visitor"
    if(body){
      const {id,action,terms,choices,version}=body
      const pact=sample.find(p=>p.id===id)
      if(action==="create")sample.unshift(createPlan(user,terms))
      else if(action==="populate" && pact.host===user && !pact.offers.length){
        for(let i=0;i<7;i++)act(pact,"guest"+i,"join",i<3?["early"]:i<6?["late"]:["early","late"])
      }
      else if(action==="expire")pact.closes=Date.now()
      else act(pact,user,action,choices,version)
    }
    return sample.map(p=>view(p,user))
  }
  ${read("app.js").replace('"./art.js"','"./web/art.js"').replace('import("./wallet.js")','import("./web/wallet.js")')}
`,resolveDir:process.cwd()},bundle:true,write:false,format:"esm",target:"es2022"});
writeFileSync("dist/PACT.html",read("index.html")
  .replace('<link rel="stylesheet" href="style.css">',()=>"<style>"+read("style.css")+"</style>")
  .replace('<script type="module" src="app.js"></script>',()=>'<script type="module">'+js.outputFiles[0].text+'</script>'));

if(readFileSync("dist/PACT.html","utf8").length<30000)throw Error("Incomplete preview");
