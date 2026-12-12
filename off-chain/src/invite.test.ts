import {readFileSync} from "node:fs";
import {it,expect} from "vitest";
import {invitePage} from "./invite.js";

const html=readFileSync(new URL("../web/index.html",import.meta.url),"utf8");
const url=new URL("https://drmz.tech/pledge/invite/"+"a".repeat(64));
const terms={title:'Sailing & "friends"',place:"The <Bay>",category:"Outdoors",price:20,early:5000,late:6000,closes:4000,capacity:6};
it("renders one set of share tags for a six-seat invite before JavaScript runs",()=>{
  const page=invitePage(html,{terms,acceptsDeposits:true},url,3000);
  expect(page.match(/property="og:title"/g)).toHaveLength(1);
  expect(page).toContain('<title>Sailing &amp; &quot;friends&quot; · Pledge</title>');
  expect(page).toContain("The &lt;Bay&gt; · 20 tADA per person · 6 seats per session.");
  expect(page).toContain('property="og:url" content="'+url.href+'"');
  expect(page).toContain('property="og:image" content="https://drmz.tech/pledge/images/sunset-sailing.webp"');
});
it("keeps expired and earlier pilot previews accurate",()=>{
  expect(invitePage(html,{terms,acceptsDeposits:true},url,4000)).toContain("Pledging closed.");
  expect(invitePage(html,{terms,acceptsDeposits:false},url,3000)).toContain("Previous pilot · closed to new deposits.");
});

it("shows the chosen token for both seat price and funding goal in a share preview",()=>{
  const tokenTerms={...terms,kind:"meetup" as const,currency:"tUSDM" as const,threshold:"funding" as const,target:100,confirmBy:4500};
  expect(invitePage(html,{terms:tokenTerms,acceptsDeposits:true},url,3000)).toContain("20 tUSDM per seat · up to 6 seats. Goal: 100 tUSDM.");
});
