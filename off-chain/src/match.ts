// Each reference is the unique txHash#index of a funded, eligible Pledge output.
// This planner proposes assignments only. Validators must recheck every term.
export type Session = "early" | "late";
export type Offer = { ref: string; accepts: readonly Session[]; quantity?: number };
export type Allocation = Record<Session, string[]>;

export const defaultCapacity = 4;
export const minCapacity = 2;
export const maxCapacity = 12;

export function validCapacity(capacity:number) {
  return Number.isInteger(capacity) && capacity >= minCapacity && capacity <= maxCapacity;
}

// Reachable seat counts for both sessions. A transition places one whole deposit
// in one approved session. At maximum capacity there are only 13 × 13 states.
function assignments(offers: readonly Offer[], capacity: number, allowUnused: boolean) {
  if (!validCapacity(capacity)) throw Error("Invalid session capacity");
  const seen = new Set<string>();
  const ordered = [...offers].sort((a,b) => a.accepts.length - b.accepts.length ||
    (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  let states = new Map<number, Allocation>([[0, {early:[], late:[]}]]);
  const stride = capacity + 1;
  for (const {ref, accepts, quantity=1} of ordered) {
    if (!ref.trim() || seen.has(ref)) throw Error("Invalid or duplicate deposit");
    if (!accepts.length || accepts.some(s => s !== "early" && s !== "late")) throw Error("No acceptable session");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > capacity) throw Error("Invalid seat quantity");
    seen.add(ref);
    const next = allowUnused ? new Map(states) : new Map<number, Allocation>();
    for (const [state, roster] of states) {
      for (const slot of ["early","late"] as const) {
        const occupied = slot === "early" ? Math.floor(state / stride) : state % stride;
        if (!accepts.includes(slot) || occupied + quantity > capacity) continue;
        const key = state + quantity * (slot === "early" ? stride : 1);
        if (!next.has(key)) next.set(key, {...roster, [slot]: [...roster[slot], ref]});
      }
    }
    states = next;
  }
  return states;
}

export function matchSessions(offers: readonly Offer[], capacity=defaultCapacity): Allocation {
  const states = assignments(offers, capacity, true);
  let result: Allocation = {early:[],late:[]};
  let bestRank = 0;
  for (const [state,roster] of states) {
    const early = Math.floor(state / (capacity+1)), late = state % (capacity+1);
    const complete = Number(early===capacity) + Number(late===capacity);
    if (!complete) continue;
    // Prefer a full session that still leaves the most guests able to attend
    // their other session. Break an otherwise equal choice in favor of early.
    const rank = (complete*(2*capacity+1) + early+late)*2 + Number(early===capacity);
    if (rank <= bestRank) continue;
    bestRank = rank;
    result = {early:early===capacity?roster.early:[],late:late===capacity?roster.late:[]};
  }
  return result;
}

// Every existing deposit must still fit somewhere. The best early and late
// openings may come from different assignments of the same flexible deposit.
export function openings(offers: readonly Offer[], available: Session[], capacity: number) {
  const result = {early:0, late:0, eitherSplit:0};
  for (const state of assignments(offers, capacity, false).keys()) {
    const early = available.includes("early") ? capacity - Math.floor(state / (capacity+1)) : 0;
    const late = available.includes("late") ? capacity - state % (capacity+1) : 0;
    result.early = Math.max(result.early, early);
    result.late = Math.max(result.late, late);
    result.eitherSplit = Math.max(result.eitherSplit, Math.min(capacity, early + late));
  }
  return result;
}
