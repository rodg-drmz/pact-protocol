import { describe, expect, it } from "vitest";
import { matchSessions, openings, type Offer, type Session } from "./match.js";

function group(n: number, ...accepts: Session[]): Offer[] {
  return Array.from({length:n}, (_, i) => ({ ref: accepts.join("-") + "#" + i, accepts }));
}
const early = group(3, "early");
const late = group(3, "late");
const flex = group(2, "early", "late");

describe("Pledge two-session allocation", () => {
  it("fills both sessions without spending any deposit twice", () => {
    const offers = [...flex, ...early, ...late];
    const plan = matchSessions(offers);
    expect(plan.early).toHaveLength(4);
    expect(plan.late).toHaveLength(4);
    expect(new Set([...plan.early, ...plan.late]).size).toBe(8);
    expect(matchSessions(offers.reverse())).toEqual(plan);
  });
  it("cannot count a single flexible seat toward two thresholds", () => {
    const plan = matchSessions([...early, ...late, flex[0]]);
    expect(plan.early).toHaveLength(4);
    expect(plan.late).toEqual([]);
  });
  it("keeps flexible seats available when the first group cannot fill", () => {
    expect(matchSessions([...late, flex[0]]).late).toHaveLength(4);
  });
  it("rejects repeated references and empty permissions", () => {
    expect(() => matchSessions([...flex, flex[0]])).toThrow(/duplicate/);
    expect(() => matchSessions(group(1))).toThrow(/No acceptable/);
  });
  it("maximizes filled seats across 729 combinations of availability", () => {
    for (let a=0; a<=8; a++) for (let b=0; b<=8; b++) for (let c=0; c<=8; c++) {
      const offers = [...group(a,"early"), ...group(b,"late"), ...group(c,"early","late")];
      const result = matchSessions(offers);
      const refs = [...result.early, ...result.late];
      const both = a+c >= 4 && b+c >= 4 && a+b+c >= 8;
      const count = both ? 8 : Math.max(a,b)+c >= 4 ? 4 : 0;
      expect(refs.length).toBe(count);
      expect(new Set(refs).size).toBe(count);
      for (const slot of ["early","late"] as const) {
        for (const ref of result[slot]) {
          expect(offers.find(o => o.ref === ref)?.accepts).toContain(slot);
        }
      }
    }
  });
});

describe("Whole-party allocation",()=>{
  const pair:Offer={ref:"pair",quantity:2,accepts:["early","late"]};
  it("packs parties into complete sessions without splitting or double counting",()=>{
    const offers=[...group(3,"early"),...group(2,"late"),pair,...group(1,"early","late")];
    const result=matchSessions(offers);
    expect(result.early).not.toContain("pair");
    expect(result.late).toContain("pair");
    expect(result.late).toHaveLength(3);
    expect(matchSessions([...offers].reverse())).toEqual(result);
  });
  it("distinguishes two open seats apart from two open seats together",()=>{
    expect(openings([...early,...late],["early","late"],4)).toEqual({early:1,late:1,eitherSplit:2});
    expect(matchSessions([pair,{...pair,ref:"trio",quantity:3}, {...pair,ref:"other trio",quantity:3}])).toEqual({early:[],late:[]});
  });
});
