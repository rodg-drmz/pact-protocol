import {meetupCurrency} from "./meetup-currency.js";
import {defaultCapacity} from "./match.js";
import type {Pilot} from "./preprod.js";

export const categoryImages:Record<string,string>={
  Sports:"pickleball",Outdoors:"sunset-sailing",Art:"pottery",Music:"music",Food:"pasta",Learning:"coding",
};
const escape=(value:string)=>value.replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;").replaceAll(">","&gt;");
type Invite=NonNullable<ReturnType<Pilot["inviteTerms"]>>;

export function invitePage(html:string,invite:Invite,url:URL,now=Date.now()){
  const {terms:t,acceptsDeposits}=invite;
  const title=t.title+" · Pledge";
  const date=(time:number)=>new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"}).format(time)+" UTC";
  const availability=now>=t.closes?"Pledging closed.":!acceptsDeposits?"Previous pilot · closed to new deposits.":"Open for current availability.";
  const description="kind" in t?`${t.place} · ${date(t.early)} · ${t.price} ${meetupCurrency(t)} per seat · up to ${t.capacity} seats. Goal: ${t.target} ${t.threshold==="attendance"?"seats":meetupCurrency(t)}. ${now>=t.closes || !acceptsDeposits?"Pledging closed.":"Reserve seats or sponsor this Meetup."} Cardano Preprod.`:`${t.place} · ${t.price} tADA per person · ${t.capacity??defaultCapacity} seats per session. ${date(t.early)} or ${date(t.late)}. ${availability} Cardano Preprod.`;
  const image=new URL("/pledge/images/"+categoryImages[t.category]+".webp",url);
  const tags=[
    '<meta name="description" content="'+escape(description)+'">',
    '<meta property="og:title" content="'+escape(title)+'">',
    '<meta property="og:description" content="'+escape(description)+'">',
    '<meta property="og:image" content="'+escape(image.href)+'">',
    '<meta property="og:url" content="'+escape(url.href)+'">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<link rel="canonical" href="'+escape(url.href)+'">',
    '<title>'+escape(title)+'</title>',
  ];
  return html.replace(/^<meta (?:name="description"|property="og:(?:title|description)") [^\n]*>\n/gm,"")
    .replace(/<title>[^<]*<\/title>/,()=>tags.join("\n"));
}
