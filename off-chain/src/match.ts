// Each reference is the unique txHash#index of a funded, eligible Pledge output.
// This planner proposes assignments only. Validators must recheck every term.
export type Session = "early" | "late";
export type Offer = { ref: string; accepts: readonly Session[] };
export type Allocation = Record<Session, string[]>;

export function matchSessions(offers: readonly Offer[]): Allocation {
  const seen = new Set<string>();
  const fixed: Allocation = { early: [], late: [] };
  const flexible: string[] = [];
  for (const {ref, accepts} of offers) {
    if (!ref.trim() || seen.has(ref)) throw new Error("Invalid or duplicate deposit");
    seen.add(ref);
    const early = accepts.includes("early");
    const late = accepts.includes("late");
    if (early && late) flexible.push(ref);
    else if (early) fixed.early.push(ref);
    else if (late) fixed.late.push(ref);
    else throw new Error("No acceptable session");
  }
  // Preserve flexible seats until all single-choice requests have been counted.
  // If both rosters are possible, their combined deficit fits the flexible pool.
  // Otherwise fill one roster, breaking ties in favor of the earlier session.
  const result: Allocation = { early: [], late: [] };
  flexible.sort();
  for (const slot of ["early", "late"] as const) {
    const roster = fixed[slot].sort().slice(0, 4);
    const deficit = 4 - roster.length;
    if (deficit <= flexible.length) {
      result[slot] = roster.concat(flexible.splice(0, deficit));
    }
  }
  return result;
}
