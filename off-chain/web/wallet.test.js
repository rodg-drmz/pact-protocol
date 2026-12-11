import {describe, expect, it, vi} from "vitest"
import {readFileSync} from "node:fs"
import {connectTestWallet, restoreTestWallet, verifyAccount, discoverWallets, walletProviders, cardanoAddressToBech32} from "./wallet.js"

describe("Separate demo and wallet actions", () => {
  it("discovers only named extensions and waits for a user choice", () => {
    const wallet = {name:"Example", enable:vi.fn()}
    expect(discoverWallets(undefined)).toEqual([])
    expect(discoverWallets({wallet, version:1, invalid:{}})).toEqual([wallet])
    expect(wallet.enable).not.toHaveBeenCalled()
  })
  it("shows the DRMZ catalog and deduplicates an installed Eternl alias", () => {
    const wallet={name:"ccvault", enable:vi.fn()}
    const extra={name:"Another wallet", enable:vi.fn()}
    const providers=walletProviders({ccvault:wallet, eternl:wallet, other:extra})
    expect(providers.map(p=>p.name)).toEqual(["Vespr","Lace","Eternl","GameChanger","Another wallet"])
    expect(providers.filter(p=>p.wallet).map(p=>p.wallet)).toEqual([wallet,extra])
    expect(providers.filter(p=>p.wallet).map(p=>p.key)).toEqual(["eternl","injected:other"])
    expect(walletProviders({other:extra,ccvault:wallet}).find(p=>p.wallet===wallet).key).toBe("eternl")
    expect(walletProviders(undefined).every(p=>!p.wallet && p.url.startsWith("https://"))).toBe(true)
    expect(wallet.enable).not.toHaveBeenCalled()
  })
  it("displays and copies a checksummed testnet payment address", () => {
    expect(cardanoAddressToBech32("60"+"aa".repeat(28))).toBe("addr_test1vz42424242424242424242424242424242424242424242s7p3w6y")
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
  it("restores an authorized provider and reads the current account",async()=>{
    const addr="60"+"ac".repeat(28)
    const session={getNetworkId:async()=>0,getChangeAddress:async()=>addr,signTx:vi.fn()}
    const wallet={isEnabled:vi.fn(async()=>true),enable:vi.fn(async()=>session)}
    expect(await restoreTestWallet(wallet,()=>true)).toEqual({addr,session})
    expect(wallet.enable).toHaveBeenCalledOnce()
    expect(session.signTx).not.toHaveBeenCalled()
    session.getNetworkId=async()=>1
    await expect(restoreTestWallet(wallet,()=>true)).rejects.toThrow(/Preprod/)
  })
  it.each([undefined,async()=>false])("waits for an explicit connection when permission cannot be confirmed",async isEnabled=>{
    const wallet={isEnabled,enable:vi.fn()}
    expect(await restoreTestWallet(wallet,()=>true)).toBeUndefined()
    expect(wallet.enable).not.toHaveBeenCalled()
  })
  it("honors disconnect while the permission check is pending",async()=>{
    let finishCheck
    const wallet={isEnabled:()=>new Promise(resolve=>{finishCheck=resolve}),enable:vi.fn()}
    let selected=true
    const pending=restoreTestWallet(wallet,()=>selected)
    selected=false
    finishCheck(true)
    expect(await pending).toBeUndefined()
    expect(wallet.enable).not.toHaveBeenCalled()
  })
  it("labels the current wallet-free exercises as simulations", () => {
    const source=readFileSync(new URL("./examples.js",import.meta.url),"utf8")
    expect(source).toContain("Simulate a 5 tADA pledge")
    expect(source).toContain(" · Simulation")
    expect(source).not.toMatch(/Deposit recorded|Deposit held|Deposit returned/)
  })
})
