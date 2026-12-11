import { panorama, scene, icon, categories } from "./art.js"
import {readPledgeItem} from "./wallet.js"

const $ = s => document.querySelector(s)
const esc = s => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")
const fmt = (t,opts) => new Date(t).toLocaleString("en-US",opts)
const date = t => fmt(t,{weekday:"short",month:"short",day:"numeric"})
const time = t => fmt(t,{hour:"numeric", minute:"2-digit"})
const stamp = t => date(t)+" · "+time(t)
const joined = p => p.sessions.reduce((n,s)=>n+s.count,p.flexible)
const dialog=$("dialog")
const offline=typeof standalone==="function"
const saved=new Set()
try{for(const id of JSON.parse(readPledgeItem(localStorage,"saved")||"[]"))saved.add(id)}catch{}
let revision=0,plans=[],tab="discover",filter="All",current="",busy=false,timer
$("#sky").innerHTML=panorama()
if(!offline)$("#mode").insertAdjacentHTML("beforeend",'<a class="quiet" href="/preprod.html">Open Cardano Preprod →</a>')
if(!offline)$("footer").insertAdjacentHTML("beforeend",'<a href="/walkthrough">Solo walkthrough →</a>')
document.querySelectorAll("[data-icon]").forEach(n=>n.innerHTML=icon(n.dataset.icon))
function notify(msg){
  const n=$("#toast")
  n.textContent=msg
  clearTimeout(timer)
  timer=setTimeout(()=>n.textContent="",3500)
}
function card(p){
  const n=joined(p),savedIt=saved.has(p.id)
  const status=p.refunded?"Refund simulated":p.sessions.some(s=>s.mine&&s.settled)?"Demo booking":p.expired?(p.accepts?"Simulate refund":"Closed"):p.sessions.some(s=>s.mine&&s.ready)?"Matched":p.accepts?"Joined":p.host?"Hosting":n===8?"Full":""
  return `<article>
    <div class="cover">${scene(p.category,p.id)}<span class="badge">${status||p.category}</span>
    <button class="save" data-save="${p.id}" aria-label="Save ${esc(p.title)}" aria-pressed="${savedIt}">${icon("bookmark")}</button></div>
    <div class="info">
      <div class="row"><h3><button data-open="${p.id}">${esc(p.title)}</button></h3><strong>${p.price} ₳</strong></div>
      <p>${icon("pin")}${esc(p.place)}</p>
      <p>${icon("calendar")}${date(p.early)}${date(p.early)===date(p.late)?" · 2 times":" / "+date(p.late)}</p>
      <div class="foot">${icon("group")}${n} of 8 joined <div class="meter">${Array.from({length:8},(_,i)=>'<i class="'+(i<n?'filled':'')+'"></i>').join("")}</div></div>
    </div></article>`
}
function render(){
  document.querySelectorAll("nav a").forEach(a=>a.hash==="#"+tab?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current"))
  $("#hero").hidden=tab!=="discover"
  $("#heading").textContent={discover:"Explore pledges",mine:"My pledges",saved:"Saved pledges"}[tab]
  $("#chips").innerHTML=categories.map(c=>`<button data-filter="${c}" aria-pressed="${filter===c}">${icon(c)}${c}</button>`).join("")
  const q=$(".search input").value.toLowerCase().trim()
  const list=plans.filter(p=>(tab==="discover"?!p.expired:tab==="mine"?p.host||p.accepts:saved.has(p.id)) &&
    (filter==="All"||filter===p.category) && (p.title+" "+p.place).toLowerCase().includes(q))
  const sort=$(".sort select").value
  list.sort((a,b)=>sort==="price"?a.price-b.price:sort==="full"?joined(b)-joined(a):a.early-b.early)
  $("#results").innerHTML=list.map(card).join("")||`<div class="empty">${q||filter!=="All"?'No matching pledges. <button data-do="reset">Clear filters</button>':tab==="mine"?'Your hosted and joined pledges will appear here.':tab==="saved"?'Use the bookmark on a pledge to save it here.':'No upcoming pledges.'} <a href="#discover">Discover pledges</a></div>`
}
function modal(title,body,cover=""){
  const wasOpen=dialog.open
  dialog.innerHTML=`<button class="close" aria-label="Close" data-do="close">${icon("close")}</button>${cover}<div class="content"><h2 id="title">${esc(title)}</h2>${body}<div role="alert"></div></div>`
  if(!wasOpen)dialog.showModal()
  dialog.scrollTop=0
}
function detail(p){
  current=p.id
  const booked=p.sessions.find(s=>s.settled&&s.mine)
  const canJoin=!p.accepts&&!p.expired&&joined(p)<8
  const options=p.sessions.map(s=>{
    const available=canJoin&&s.count<4
    const status=s.settled?(s.mine?"Demo booking":"Demo booking"):s.released?"Released":p.expired?"Closed":s.ready?"4 matched":s.count+" of 4 fixed"
    return `<label class="slot">${available?'<input name="slot" type="checkbox" value="'+s.slot+'">':""}<span>${stamp(p[s.slot])}${p.accepts?.includes(s.slot)?" · Selected":""}</span><b>${status}</b></label>`
  }).join("")
  const settle=p.sessions.filter(s=>s.ready).map(s=>`<button class="secondary" data-settle="${s.slot}">Simulate booking · ${stamp(p[s.slot])} for four</button>`).join("")
  const matched=p.sessions.find(s=>s.ready&&s.mine)
  const state=p.refunded?"Refund simulated":booked?"Demo booking · "+stamp(p[booked.slot]):p.expired?"Booking closed":matched?"Matched · "+stamp(p[matched.slot]):p.accepts?"Simulated deposit · "+p.price+" ₳":canJoin?"Choose one or both times":"Demo group full"
  modal(p.title,`<p class="demo-note">Simulation · No funds move</p><p class="location">${icon("pin")}${esc(p.place)} · ${p.price} ₳ per seat</p>
    <h4>${state}</h4><form id="join">${options}
    <p>${p.flexible?p.flexible+" flexible · ":""}${joined(p)} of 8 joined. Each time needs four people.</p>
    ${canJoin?`<p>This saves your choices in the demo. No wallet signature, payment or venue reservation is involved.</p><button class="primary" disabled>Simulate joining · ${p.price} ₳</button>`:""}</form>
    ${p.expired&&p.accepts&&!booked&&!p.refunded?'<button class="primary" data-do="refund">Simulate refund · '+p.price+' ₳</button>':""}
    ${matched?"<p>Your match is tentative until this group is booked. Your simulated deposit counts once.</p>":""}
    ${offline&&p.host&&!p.expired&&joined(p)===0?'<button class="secondary" data-do="populate">Add seven demo guests</button>':""}
    ${settle?'<p>You can simulate booking each full group separately. The venue receives no payment.</p>'+settle:""}
    ${p.host&&p.expired&&p.sessions.some(s=>!s.settled&&!s.released)?'<button class="secondary" data-do="release">Simulate reserve recovery</button>':""}
    <p>Booking closes ${stamp(p.closes)}. Times are local.</p>
    <div class="row">${offline?(p.expired||(!p.host&&!p.accepts)?"":'<button class="quiet" data-do="expire">Simulate closing time</button>'):'<button class="quiet" data-do="share">Copy local link</button>'}<small>Demo · No funds move</small></div>`,
    '<div class="banner">'+scene(p.category,"detail")+'</div>')
}
function create(){
  const local=h=>{
    const t=new Date(Date.now()+h*3600000)
    return new Date(+t-t.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  modal("Create a pledge",`<p>Offer two times, with four seats each.</p><form id="create">
    <label>Activity<input required name="title" maxlength="64" placeholder="e.g. Sunset pickleball"></label>
    <label>Location<input required name="place" maxlength="64" placeholder="Venue or neighborhood"></label>
    <div class="pair"><label>Category<select name="category">${categories.slice(1).map(c=>"<option>"+c+"</option>").join("")}</select></label>
    <label>Simulated deposit (₳)<input name="price" type="number" value="5" min="1" max="1000" required></label></div>
    ${[["early","First session",48],["late","Second session",51],["closes","Close booking",24]].map(([k,l,h])=>`<label>${l}<input name="${k}" type="datetime-local" required value="${local(h)}"></label>`).join("")}
    <p>Booking must close before the first session. The host reserves 3 ₳ per time. Demo only, no funds move.</p>
    <button class="primary">Create pledge</button></form>`)
}
async function request(data){
  if(offline){plans=standalone(data);return}
  const token=++revision
  const res=await fetch("/plans",data?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{})
  const result=await res.json()
  if(!res.ok)throw Error(result.error)
  if(token===revision)plans=result
}
async function change(action,choices,terms){
  if(busy)return
  busy=true
  try{
    await request({action,id:current,choices,terms,version:plans.find(p=>p.id===current)?.version})
    if(action==="create")current=plans[0].id
    render()
    detail(plans.find(p=>p.id===current))
    if(location.hash!=="#p/"+current)history.pushState(null,"","#p/"+current)
    dialog.querySelector("h2").insertAdjacentHTML("afterend",'<p class="demo-note" role="status">'+({create:"Pledge created",join:"Demo choices saved. No ADA moved or was locked.",refund:"Refund simulated",release:"Reserve return simulated",settle:"Booking simulated",expire:"Booking closed",populate:"Seven demo guests joined"})[action]+'</p>')
  }catch(e){dialog.querySelector('[role="alert"]').textContent=e.message}
  finally{busy=false}
}
function route(){
  const hash=location.hash.slice(1)
  if(hash.startsWith("p/")){
    const p=plans.find(p=>p.id===hash.slice(2))
    if(p){render();detail(p);return}
    notify("This demo pledge is no longer available.")
  }
  if(dialog.open)dialog.close()
  tab=["mine","saved"].includes(hash)?hash:"discover"
  filter="All"
  $(".search input").value=""
  render()
}
dialog.onclose=()=>{if(location.hash.startsWith("#p/"))history.replaceState(null,"","#"+tab);current=""}
dialog.oncancel=e=>{if(busy)e.preventDefault()}
document.addEventListener("click",async e=>{
  const b=e.target.closest("button")
  if(!b||busy)return
  const d=b.dataset
  if(d.filter){filter=d.filter;render();$("#chips [aria-pressed=true]").focus({preventScroll:true})}
  if(d.save){
    if(saved.has(d.save))saved.delete(d.save);else saved.add(d.save)
    try{localStorage.setItem("pledge:saved",JSON.stringify([...saved]))}catch{}
    render()
    $('[data-save="'+d.save+'"]')?.focus({preventScroll:true})
    notify(saved.has(d.save)?"Pledge saved":"Removed from saved")
  }
  if(d.open)location.hash="p/"+d.open
  if(d.settle){
    const p=plans.find(item=>item.id===current)
    const s=p.sessions.find(item=>item.slot===d.settle)
    modal("Review simulated booking",`<h4>${esc(p.title)}</h4><p>${stamp(p[d.settle])} · ${esc(p.place)}</p>
      <p>${s.count} fixed and ${4-s.count} flexible seats. ${s.mine?"Your seat is included.":"This group does not include you."}</p>
      <p>Four deposits of ${p.price} ₳ plus the 3 ₳ reserve would pay the venue ${4*p.price+3} ₳. Only this group will be booked.</p>
      <button class="primary" data-confirm="${d.settle}">Confirm simulated booking</button>
      <button class="secondary" data-do="back">Back</button>`)
  }
  if(d.confirm)change("settle",[d.confirm])
  if(d.do==="back")detail(plans.find(item=>item.id===current))
  if(d.do==="close")dialog.close()
  if(d.do==="reset")route()
  if(d.do==="create")create()
  if(d.do==="populate"||d.do==="expire"||d.do==="refund"||d.do==="release")change(d.do)
  if(d.do==="share"){
    try{await navigator.clipboard.writeText(location.href); b.textContent="Link copied"}
    catch{b.textContent=location.href}
  }
  if(d.do==="help")modal("How Pledge works",`<h4>1. Choose your times</h4><p>Select one or both sessions. A single deposit reserves one possible seat.</p><h4>2. Make a group of four</h4><p>Fixed choices get priority. Pledge assigns flexible deposits once, wherever they help fill groups. Anyone can book a matched group.</p><h4>3. Book or recover</h4><p>A booking pays the venue. If your seat hasn’t been booked by the deadline, reclaim your deposit in My pledges.</p><p class="success">This local demo uses simulated ADA. Joining a demo never requests a wallet signature. ${offline?"Reload to reset this single-user preview.":"Restarting the server clears bookings."}</p><button class="primary" data-do="close">Got it</button>`)
})
dialog.onchange=()=>{
  if($("#join button"))$("#join button").disabled=!$("#join input:checked")
}
dialog.onsubmit=e=>{
  e.preventDefault()
  const form=new FormData(e.target)
  if(e.target.id==="join")return change("join",form.getAll("slot"))
  const terms=Object.fromEntries(form)
  terms.price=Number(terms.price)
  for(const key of ["early","late","closes"])terms[key]=new Date(terms[key]).getTime()
  change("create",[],terms)
}
$(".search input").oninput=render
$(".sort select").onchange=render
window.onhashchange=route
async function refresh(){
  if(busy||document.hidden)return
  try{
    const prev=JSON.stringify(plans)
    await request()
    if(busy||prev===JSON.stringify(plans))return
    render()
    if(current&&dialog.open){
      const checked=[...dialog.querySelectorAll("input:checked")].map(i=>i.value)
      const updated=plans.find(p=>p.id===current)
      if(!updated){dialog.close();notify("This demo pledge has expired.");return}
      detail(updated)
      dialog.querySelectorAll("input").forEach(i=>i.checked=checked.includes(i.value))
      dialog.onchange()
    }
  }catch{notify("Can’t refresh bookings. Check the demo server.")}
}
setInterval(refresh,10000)
request().then(route).catch(()=>$("#results").textContent="Couldn’t load pledges. Restart the demo and refresh.")
