// Restart the coordinator after a successful build. Watching the entire Mesh
// dependency tree exceeds the file-watcher limit on some Macs.
import {fileURLToPath} from "node:url"
import {spawn} from "node:child_process"
import {watchFile, unwatchFile} from "node:fs"

const entry=new URL("../dist/web.js",import.meta.url)
const stamp=new URL("../dist/.web-build",import.meta.url)
let child,rebuilding=false,stopping=false
function start() {
  rebuilding=false
  child=spawn(process.execPath,[fileURLToPath(entry)],{cwd:new URL("../",import.meta.url),stdio:"inherit"})
  child.once("error",error=>{console.error(error.message);process.exit(1)})
  child.once("exit",(code,signal)=>{
    if (rebuilding && !stopping) return start()
    unwatchFile(stamp)
    process.exitCode=code??(signal && !stopping?1:0)
  })
}
watchFile(stamp,{interval:750},(current,previous)=>{
  if (!stopping && current.mtimeMs>previous.mtimeMs) {
    rebuilding=true
    child.kill("SIGTERM")
  }
})
for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,()=>{
  stopping=true
  unwatchFile(stamp)
  child.kill("SIGTERM")
})
start()
