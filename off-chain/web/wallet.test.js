import {describe, expect, it, vi} from "vitest"
import {readFileSync} from "node:fs"
import {checkNetwork, discoverWallets} from "./wallet.js"

describe("Separate demo and wallet actions", () => {
  it("discovers only named extensions and waits for a user choice", () => {
    const wallet = {name:"Example", enable:vi.fn()}
    expect(discoverWallets(undefined)).toEqual([])
    expect(discoverWallets({wallet, version:1, invalid:{}})).toEqual([wallet])
    expect(wallet.enable).not.toHaveBeenCalled()
  })
  it.each([[0,"Test network detected"],[1,"Mainnet detected"],[9,"Unknown network"]])(
    "only reads the network for ID %i", async (id, label) => {
      const calls = []
      const api = new Proxy({getNetworkId:async()=>id}, {
        get(target,key){calls.push(key);return target[key]}
      })
      const result=await checkNetwork({enable:async()=>api})
      expect(result).toContain(label)
      expect(calls.filter(key=>key!=="then")).toEqual(["getNetworkId"])
    })
  it("preserves refusals", async () => {
    await expect(checkNetwork({enable:async()=>{throw Error("declined")}})).rejects.toThrow("declined")
  })
  it("labels a simulated join before and after saving", () => {
    const source=readFileSync(new URL("./app.js",import.meta.url),"utf8")
    expect(source).toContain("Simulate joining")
    expect(source).toContain("Demo choices saved.")
    expect(source).not.toMatch(/Deposit recorded|Deposit held|Deposit returned/)
  })
})
