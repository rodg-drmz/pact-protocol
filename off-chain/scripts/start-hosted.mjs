// On first deployment a Railway volume can be empty even though Settings and
// older pledges already exist on Preprod. Import only operator-supplied records.
import {existsSync, linkSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync} from "node:fs"
import {join} from "node:path"
import {randomUUID} from "node:crypto"

const seed=process.env.PLEDGE_INITIAL_REGISTRY
if (seed) {
  const records=JSON.parse(seed)
  const directory=process.env.PLEDGE_DATA_DIR
  const actions=new Set(["setup","create","join","settle","refund","fundFees","collectFees","meetupCreate","meetupJoin","meetupCancel","meetupReturn","meetupConfirm"])
  const validHash=value=>typeof value==="string" && /^[a-f0-9]{64}$/.test(value)
  if (!directory || !Array.isArray(records) || !records.length ||
      !records.every(e=>e && validHash(e.hash) && actions.has(e.action) && e.observed && Array.isArray(e.proof) &&
        e.proof.length && e.proof.every(ref=>ref.txHash===e.hash && Number.isInteger(ref.outputIndex) && ref.outputIndex>=0)) ||
      new Set(records.map(e=>e.hash)).size!==records.length)
    throw Error("Invalid initial Pledge registry.")
  const launches=records.filter(e=>e.action==="setup" && e.deployment)
  if (launches.length!==1) throw Error("Expected one observed Settings launch.")
  mkdirSync(directory,{recursive:true,mode:0o700})
  for (const name of readdirSync(directory).filter(name=>/^[a-f0-9]{64}\.json$/.test(name))) {
    const existing=JSON.parse(readFileSync(join(directory,name),"utf8"))
    if (existing.action==="setup" && existing.hash!==launches[0].hash)
      throw Error("This volume already has a different Settings launch.")
  }
  for (const record of records) {
    const path=join(directory,record.hash+".json")
    if (existsSync(path)) continue
    const temp=join(directory,".seed-"+randomUUID())
    writeFileSync(temp,JSON.stringify(record),{mode:0o600,flag:"wx"})
    try { linkSync(temp,path) }
    catch (error) { if (error.code!=="EEXIST") throw error }
    finally { unlinkSync(temp) }
  }
}
await import("../dist/web.js")
