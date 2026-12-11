import {describe, expect, it} from "vitest"
import {matchSessions} from "../src/match.ts"
import {sessionProgress} from "./preprod.js"

function plan(early,late,either) {
  const seats=[]
  for (const [n,choices] of [[early,["early"]],[late,["late"]],[either,["early","late"]]]) {
    for (let i=0;i<n;i++) seats.push({ref:"seat-"+seats.length,choices})
  }
  const roster=matchSessions(seats.map(s=>({ref:s.ref,accepts:s.choices})))
  return {hash:"plan",seats,slots:["early","late"].map(slot=>({slot,ref:slot,open:true,roster:roster[slot]}))}
}
describe("Participant view of two independent groups",()=>{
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
