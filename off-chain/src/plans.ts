
import { defaultCapacity, validCapacity, matchSessions, type Offer, type Session } from "./match.js";

const slots: Session[] = ["early","late"];
export const categories = ["Sports","Outdoors","Art","Music","Food","Learning"];
type Terms = {
  title:string; place:string; category:string; price:number;
  early:number; late:number; closes:number; capacity?:number;
};
type Plan = Terms & {
  capacity:number;
  id:string; host:string; offers:Offer[]; settled:Partial<Record<Session,string[]>>;
  refunded:string[]; released:Session[];
};
const hour = 3600000;

export function createPlan(host:string, terms:Terms, now=Date.now()):Plan {
  const {title,place,category,price,early,late,closes,capacity=defaultCapacity}=terms;
  if (!validCapacity(capacity)) throw Error("Invalid seats per session.");
  if (![title,place].every(s=>typeof s==="string" && s.trim() && s.length<=64)
    || !categories.includes(category) || !Number.isInteger(price) || price<1 || price>1000
    || ![early,late,closes].every(t=>Number.isSafeInteger(t) && t<now+366*24*hour)
    || !(now<closes && closes<early && early<late))
    throw Error("Check the name, location and price. Closing must come before both sessions, in time order, within a year.");
  return {id:crypto.randomUUID(),host,title:title.trim(),place:place.trim(),category,price,early,late,closes,capacity,
    offers:[],settled:{},refunded:[],released:[]};
}

export function sessionPayout(price:number,capacity=defaultCapacity) {
  const gross=capacity*price, fee=gross/100;
  return {gross,fee,host:gross-fee,withReserve:gross-fee+3};
}

export function examples(now=Date.now()){
  const day=new Date(now);
  day.setDate(day.getDate()+2);
  day.setHours(9,0,0,0);
  return ([
    ["Pickleball Doubles","Balboa Park",5,3,3,1],
    ["Sunset Sailing","San Diego Bay",20,3,3,0],
    ["Pottery Workshop","North Park",12,3,1,0],
  ] as const).map(([title,place,price,a,b,f],i)=>{
    const early=day.getTime()+hour*(24*i+[0,6,2][i]);
    const p=createPlan("demo",{title,place,category:categories[i],price,early,
      late:early+(i===1?24:3)*hour,closes:early-12*hour},now);
    p.id=categories[i].toLowerCase();
    for(const [count,accepts] of [[a,["early"]],[b,["late"]],[f,slots]] as const)
      for(let j=0;j<count;j++) p.offers.push({ref:crypto.randomUUID(),accepts});
    return p;
  });
}

function allocated(p:Plan){
  return Object.values(p.settled).flat();
}
function pending(p:Plan){
  const spent=new Set([...allocated(p),...p.refunded]);
  return p.offers.filter(o=>!spent.has(o.ref))
    .map(o=>({...o,accepts:o.accepts.filter(s=>!p.settled[s])}))
    .filter(o=>o.accepts.length);
}

export function view(p:Plan,user:string,now=Date.now()){
  const {id,title,place,category,price,early,late,closes}=p;
  const expired=now>=closes;
  const open=pending(p);
  const plan=matchSessions(expired?[]:open,p.capacity);
  const offer=p.offers.find(o=>o.ref===user);
  const sessions=slots.map(slot=>{
    const roster=p.settled[slot]??plan[slot];
    const fixed=open.filter(o=>o.accepts.length===1 && o.accepts[0]===slot).length;
    return {slot, settled:!!p.settled[slot],ready:plan[slot].length===p.capacity,
      count:p.settled[slot]?p.capacity:fixed, mine:roster.includes(user),
      released:p.released.includes(slot)};
  });
  return {id,title,place,category,price,early,late,closes,expired,sessions,version:p.offers.length+Object.keys(p.settled).length,
    host:p.host===user, accepts:offer?.accepts, refunded:p.refunded.includes(user),
    flexible:open.filter(o=>o.accepts.length===2).length};
}

export function act(p:Plan,user:string,action:string,choices:Session[],version?:number,now=Date.now()){
  const v=view(p,user,now);
  if(action==="join" && p.offers.length<slots.length*p.capacity && !v.expired && !v.accepts && Array.isArray(choices)
    && choices.length>0 && choices.length===new Set(choices).size
    && choices.every(s=>v.sessions.some(t=>t.slot===s && t.count<p.capacity))){
    p.offers.push({ref:user,accepts:[...choices]});
    return;
  }
  if(action==="refund" && v.expired && v.accepts && !v.refunded && !allocated(p).includes(user)){
    p.refunded.push(user);
    return;
  }
  if(action==="release" && v.host && v.expired){
    p.released=slots.filter(s=>!p.settled[s]);
    return;
  }
  const slot=choices?.[0];
  if(action==="settle" && version===v.version && v.sessions.some(t=>t.slot===slot && t.ready)){
    p.settled[slot]=matchSessions(pending(p),p.capacity)[slot];
    return;
  }
  throw Error("That option is no longer available. Check the latest group and try again.");
}
