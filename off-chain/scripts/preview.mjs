// Bundle the actual web client and matching logic for a single-user offline walkthrough.
import {build} from "esbuild";
import {readFileSync,writeFileSync} from "node:fs";
const read = name => readFileSync("web/"+name,"utf8");
const js=await build({stdin:{contents:`
  import {act,createPlan,examples,view} from "../src/plans.ts"
  const sample=examples()
  function standalone(body){
    const user="visitor"
    if(body){
      const {id,action,terms,choices,version}=body
      const pledge=sample.find(p=>p.id===id)
      if(action==="create")sample.unshift(createPlan(user,terms))
      else if(action==="populate" && pledge.host===user && !pledge.offers.length){
        for(let i=0;i<7;i++)act(pledge,"guest"+i,"join",i<3?["early"]:i<6?["late"]:["early","late"])
      }
      else if(action==="expire")pledge.closes=Date.now()
      else act(pledge,user,action,choices,version)
    }
    return sample.map(p=>view(p,user))
  }
  ${read("app.js")}
`,resolveDir:process.cwd()+"/web"},bundle:true,write:false,format:"esm",target:"es2022"});
writeFileSync("dist/Pledge.html",read("demo.html")
  .replace('<link rel="stylesheet" href="style.css">',()=>"<style>"+read("style.css")+"</style>")
  .replace('<script type="module" src="app.js"></script>',()=>'<script type="module">'+js.outputFiles[0].text+'</script>'));

if(readFileSync("dist/Pledge.html","utf8").length<30000)throw Error("Incomplete preview");
