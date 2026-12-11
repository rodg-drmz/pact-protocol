// Preserve the downloadable preview as the same three exercises used on the site.
import {build} from "esbuild"
import {readFileSync,writeFileSync} from "node:fs"

const read=name=>readFileSync(new URL("../web/"+name,import.meta.url),"utf8")
const panel=read("index.html").match(/<section class="practice"[\s\S]*?<\/section>/)?.[0]
if (!panel) throw Error("Missing practice section in the main page.")
const script=await build({
  stdin:{contents:'import {initExamples} from "./web/examples.js"; if (location.pathname==="/walkthrough") location.replace("/preprod.html#examples"); else initExamples();',resolveDir:process.cwd()},
  format:"esm",target:"es2022",bundle:true,minify:true,write:false
})
writeFileSync("dist/Pledge.html",`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pledge simulations</title><style>${read("style.css")}\n${read("preprod.css")}</style></head><body><main class="wrap">${panel}</main><script type="module">${script.outputFiles[0].text}</script></body></html>`)

writeFileSync("dist/.web-build",String(Date.now()))
