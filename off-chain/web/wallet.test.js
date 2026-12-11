import {describe, expect, it, vi} from "vitest"
import {readFileSync} from "node:fs"
import {connectTestWallet, verifyAccount, discoverWallets} from "./wallet.js"

describe("Separate demo and wallet actions", () => {
  it("discovers only named extensions and waits for a user choice", () => {
    const wallet = {name:"Example", enable:vi.fn()}
    expect(discoverWallets(undefined)).toEqual([])
    expect(discoverWallets({wallet, version:1, invalid:{}})).toEqual([wallet])
    expect(wallet.enable).not.toHaveBeenCalled()
  })
  it.each([1,9])("rejects network %i before asking for addresses or signatures",async network=>{
    const session={getNetworkId:async()=>network,getChangeAddress:vi.fn(),signTx:vi.fn()}
    await expect(connectTestWallet({enable:async()=>session})).rejects.toThrow(/Preprod/)
    expect(session.getChangeAddress).not.toHaveBeenCalled()
    expect(session.signTx).not.toHaveBeenCalled()
  })
  it("detects changed wallet accounts before signature",async()=>{
    const session={getNetworkId:async()=>0,getChangeAddress:async()=>"60"+"aa".repeat(28)}
    const {addr}=await connectTestWallet({enable:async()=>session})
    await verifyAccount(session,addr)
    session.getChangeAddress=async()=>"60"+"bb".repeat(28)
    await expect(verifyAccount(session,addr)).rejects.toThrow(/changed/)
  })
  it("preserves refusals", async () => {
    await expect(connectTestWallet({enable:async()=>{throw Error("declined")}})).rejects.toThrow("declined")
  })
  it("labels a simulated join before and after saving", () => {
    const source=readFileSync(new URL("./app.js",import.meta.url),"utf8")
    expect(source).toContain("Simulate joining")
    expect(source).toContain("Demo choices saved.")
    expect(source).not.toMatch(/Deposit recorded|Deposit held|Deposit returned/)
  })
})
