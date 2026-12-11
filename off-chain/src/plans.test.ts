import { describe, expect, it } from "vitest";
import { act, createPlan, examples, view } from "./plans.js";

function fresh() {
  const now = Date.now();
  return createPlan("host", { title:"Study group", place:"Mesa", category:"Learning",
    price:5, closes:now+60000, early:now+120000, late:now+180000 });
}

describe("Pledge booking demo", () => {
  it("fills two groups with one more flexible deposit, then settles each separately", () => {
    const [p] = examples();
    const before = view(p,"u");
    expect(before.sessions.map(s=>s.ready)).toEqual([true,false]);
    act(p,"u","join",["early","late"]);
    const after = view(p,"u");
    expect(after.sessions.map(s=>s.ready)).toEqual([true,true]);
    expect(after.sessions.filter(s=>s.mine)).toHaveLength(1);
    expect(()=>act(p,"other","join",["late"])).toThrow();
    expect(()=>act(p,"host","settle",["early"],before.version)).toThrow();
    act(p,"host","settle",["early"],after.version);
    expect(view(p,"u").sessions.map(s=>s.settled)).toEqual([true,false]);
    act(p,"host","settle",["late"],view(p,"host").version);
    expect(new Set(Object.values(p.settled).flat()).size).toBe(8);
    expect(()=>act(p,"u","refund",[],undefined,p.closes)).toThrow();
  });
  it("rejects invalid choices, duplicates, overbooking and incomplete settlement", () => {
    const p=fresh();
    expect(()=>act(p,"a","join",[])).toThrow();
    expect(()=>act(p,"a","join",["early","early"])).toThrow();
    act(p,"a","join",["early"]);
    expect(()=>act(p,"a","join",["late"])).toThrow();
    expect(()=>act(p,"a","settle",["early"],1)).toThrow();
    for(const id of ["b","c","d"])act(p,id,"join",["early"]);
    expect(()=>act(p,"e","join",["early"])).toThrow();
    expect(()=>act(p,"a","settle",["early"],4,p.closes)).toThrow();
  });
  it("allows only participants to recover once at expiry and only the host to reclaim reserves", () => {
    const p=fresh();
    act(p,"a","join",["late"]);
    const atClose=(user:string,action:string)=>act(p,user,action,[],undefined,p.closes);
    expect(()=>act(p,"a","refund",[])).toThrow();
    expect(()=>atClose("b","refund")).toThrow();
    atClose("a","refund");
    expect(view(p,"a",p.closes).refunded).toBe(true);
    expect(()=>atClose("a","refund")).toThrow();
    expect(()=>atClose("a","release")).toThrow();
    atClose("host","release");
    expect(p.released).toEqual(["early","late"]);
  });
  it("requires ordered dates and valid prices",()=>{
    const p=fresh();
    for(const change of [{capacity:1},{capacity:13},{capacity:4.5},{price:0},{price:1.5},{late:p.early},{closes:p.early},{title:" "}])
      expect(()=>createPlan("host",{...p,...change})).toThrow();
  });
});
