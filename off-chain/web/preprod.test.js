import {describe, expect, it} from "vitest"
import {matchSessions} from "../src/match.ts"
import {sailingCounts} from "./examples.js"
import {sessionPayout} from "../src/plans.ts"
import {recoveryPanel,sessionProgress} from "./preprod-app.js"
import {readPledgeItem} from "./wallet.js"

describe("Pledge browser storage migration",()=>{
  it.each(["saved","preprod:saved","pending-tx"])("preserves %s across the rename",suffix=>{
    const data=new Map([["pact:"+suffix,"before"]])
    const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)}
    expect(readPledgeItem(storage,suffix)).toBe("before")
    expect(data.has("pact:"+suffix)).toBe(false)
    expect(data.get("pledge:"+suffix)).toBe("before")
    data.set("pledge:"+suffix,"newer")
    data.set("pact:"+suffix,"stale")
    expect(readPledgeItem(storage,suffix)).toBe("newer")
    storage.removeItem("pledge:"+suffix)
    expect(readPledgeItem(storage,suffix)).toBeNull()
  })
})

function plan(early,late,either,capacity=4) {
  const seats=[]
  for (const [n,choices] of [[early,["early"]],[late,["late"]],[either,["early","late"]]]) {
    for (let i=0;i<n;i++) seats.push({ref:"seat-"+seats.length,choices})
  }
  const roster=matchSessions(seats.map(s=>({ref:s.ref,accepts:s.choices})),capacity)
  return {hash:"plan",terms:{capacity},seats,slots:["early","late"].map(slot=>({slot,ref:slot,open:true,roster:roster[slot]}))}
}
describe("Participant view of two independent groups",()=>{
  it("offers one recovery of only the connected owner's unspent items on new pledges",()=>{
    const wallet={addr:"00"+"ab".repeat(28),bech32:"host"}
    const p={...plan(0,0,0),expired:true,bundleRecovery:true,terms:{price:20},venue:"host",
      seats:[{ref:"mine",owner:wallet.addr.slice(2)},{ref:"theirs",owner:"guest"}]}
    expect(recoveryPanel(p,wallet)).toContain('data-targets="mine,early,late">Review recovery of 26 tADA')
    expect(recoveryPanel({...p,seats:[{...p.seats[0],quantity:2}]},wallet)).toContain("Review recovery of 46 tADA")
    expect(recoveryPanel({...p,seats:[]},wallet)).toContain("Review recovery of 6 tADA")
    expect(recoveryPanel({...p,venue:"other"},wallet)).toContain('data-targets="mine">Review recovery of 20 tADA')
    expect(recoveryPanel({...p,bundleRecovery:false},wallet)).toContain("3 separate transactions")
    expect(recoveryPanel({...p,expired:false},wallet)).toBe("")
  })
  it.each([0,1,2])("uses the matcher to show the sailing simulation with %i flexible guests",flexible=>{
    const {sessions}=sessionProgress(plan(3,3,flexible))
    expect(sailingCounts(flexible)).toEqual(sessions.map(s=>s.count))
  })
  it("keeps the sailing example couple together until a boat has two openings",()=>{
    expect(sailingCounts(3)).toEqual([3,3])
    expect(sailingCounts(3,true)).toEqual([3,4])
  })
  it("shows the Pickleball payout including the full host reserve",()=>{
    expect(sessionPayout(5)).toEqual({gross:20,fee:0.2,host:19.8,withReserve:22.8})
  })
  it.each([
    [1,0,0,[1,0],0],
    [0,0,1,[0,0],1],
    [3,3,1,[4,3],0],
    [3,3,2,[4,4],0],
  ])("counts %i early, %i late and %i flexible deposits once",(early,late,either,counts,flexible)=>{
    const result=sessionProgress(plan(early,late,either))
    expect(result.sessions.map(s=>s.count)).toEqual(counts)
    expect(result.flexible).toBe(flexible)
  })
  it("lights one shared seat in each eligible row for a single funded deposit",()=>{
    const result=sessionProgress(plan(0,0,1))
    expect(result.flexible).toBe(1)
    for(const row of result.sessions) expect(row).toMatchObject({eligible:1,shared:1,count:0,status:"3 more people needed",roster:[]})
  })
  it("shows a six-seat target and stops sharing a seat once a roster can use it",()=>{
    const result=sessionProgress(plan(5,3,1,6))
    expect(result.sessions[0]).toMatchObject({eligible:6,shared:0,status:"Ready for payout"})
    expect(result.sessions[1]).toMatchObject({eligible:3,shared:0,status:"3 more people needed"})
    expect(sessionPayout(5,6)).toEqual({gross:30,fee:0.3,host:29.7,withReserve:32.7})
  })
  it("counts both seats of a matched pair and withholds the other session's payout",()=>{
    const p=plan(3,2,1)
    const pair=p.seats.at(-1)
    pair.quantity=2
    p.slots[0].roster=[]
    p.slots[1].roster=[p.seats[3].ref,p.seats[4].ref,pair.ref]
    const rows=sessionProgress(p).sessions
    expect(rows[0]).toMatchObject({eligible:3,ready:false})
    expect(rows[1]).toMatchObject({eligible:4,ready:true,status:"Ready for payout"})
  })
  it("moves remaining flexible deposits to their only open time",()=>{
    const p=plan(0,0,1)
    p.slots[0].open=false
    const result=sessionProgress(p)
    expect(result.sessions.map(s=>s.count)).toEqual([0,1])
    expect(result.flexible).toBe(0)
  })
  it("requires an observed payout for this session before showing payment",()=>{
    const p=plan(0,0,0)
    p.slots[0].open=false
    const pay={parent:p.hash,action:"settle",consumed:["early"],observed:10}
    expect(sessionProgress(p,[{...pay,observed:undefined}]).sessions[0].status).toBe("Closed")
    expect(sessionProgress(p,[{...pay,parent:"elsewhere"}]).sessions[0].status).toBe("Closed")
    expect(sessionProgress(p,[pay]).sessions[0]).toMatchObject({status:"Paid to host",count:4})
    expect(sessionProgress(p,[{...pay,action:"refund"}]).sessions[0]).toMatchObject({status:"Reserve returned",count:0})
  })
  it("does not offer a matched group a payout after closing",()=>{
    const p=plan(4,0,0)
    p.expired=true
    expect(sessionProgress(p).sessions[0].status).toBe("Booking closed")
  })
})
