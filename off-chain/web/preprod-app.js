import {meetupTemplate,isMeetup,meetupDetails,meetupProgress,updateMeetupForm,updateMeetupSchedule} from "./meetups.js"
import {defaultCapacity, minCapacity, maxCapacity} from "../src/match.ts"
import {sessionPayout} from "../src/plans.ts"
import {initExamples, selectExample} from "./examples.js"
import {icon, categories} from "./art.js"
import {readPledgeItem, walletProviders, connectTestWallet, restoreTestWallet, verifyAccount, cardanoAddressToBech32} from "./wallet.js"

const $ = selector => document.querySelector(selector)
const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")
const money = n => Number(n)/1e6 + " tADA"
const stamp = t => new Date(t).toLocaleString(undefined, {dateStyle:"medium", timeStyle:"short"})
const day = t => new Date(t).toLocaleDateString(undefined, {weekday:"short", month:"short", day:"numeric"})
const short = value => value.slice(0,14) + "…" + value.slice(-7)
const presets = [
  ["Sports", "Pickleball Doubles", "Balboa Park", 5],
  ["Outdoors", "Sunset Sailing", "San Diego Bay", 20],
  ["Art", "Pottery Workshop", "North Park", 12],
  ["Music", "Acoustic Jam", "Ocean Beach", 5],
  ["Food", "Fresh Pasta Class", "Little Italy", 15],
  ["Learning", "Creative Coding", "East Village", 8]
].map(([category,title,place,price]) => ({id:"template-"+category, template:true, terms:{category,title,place,price}}))

let connected, review, ledger, ready=false, signing=false, connecting=false, refreshing
const walletChoiceKey="pledge:preprod:wallet"
let preferredWallet=null, restoring=false, connectionAttempt=0, discoveryTimer, storageWritable=true
function readWalletChoice() {
  if (!storageWritable) return preferredWallet
  try { return localStorage.getItem(walletChoiceKey) } catch { return preferredWallet }
}
function rememberWallet(key) {
  preferredWallet=key
  try {
    if (key===null) localStorage.removeItem(walletChoiceKey)
    else localStorage.setItem(walletChoiceKey,key)
  } catch { storageWritable=false }
}
const restartNotice="The local Pledge server needs a restart to review 1% pledges. Restart it with ./pledge web, then choose Review reserves again here."
let networkState="Checking Demeter…", filter="All", providers=[], waiting, stopPolling=0, statusTimer
const saved = new Set()
try { for (const id of JSON.parse(readPledgeItem(localStorage,"preprod:saved") || "[]")) saved.add(id) } catch {}

function show(id) {
  const dialog = document.getElementById(id)
  dialog.querySelector(".notice")?.remove()
  if (!dialog.open) dialog.showModal()
}
function message(text) {
  const dialog = [...document.querySelectorAll("dialog:modal")].find(d => d.matches(":focus-within")) ||
    [...document.querySelectorAll("dialog:modal")].at(-1)
  if (dialog) {
    let note = dialog.querySelector(".notice")
    if (!note) {
      note = document.createElement("p")
      note.className="notice"
      note.setAttribute("role","status")
      dialog.querySelector(".content").append(note)
    }
    note.textContent=text
    note.scrollIntoView({block:"nearest"})
  }
  $("#status").textContent=text
  clearTimeout(statusTimer)
  statusTimer=setTimeout(()=>$("#status").textContent="",8000)
}
async function call(data) {
  const response=await fetch(location.pathname.startsWith("/pledge/")?"/pledge/chain":"/chain",data?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{})
  const result=await response.json()
  if (!response.ok) {
    const error=Error(result.error || "Preprod server unavailable.")
    error.collateralAmount=result.collateralAmount
    throw error
  }
  return result
}

const activities = () => [...(ledger?.plans??[]), ...(ledger?.meetups??[])]
const templatesAndPlans = () => [...activities().map(p=>({...p,id:p.hash})), meetupTemplate, ...presets]
const userOwns = p => connected && !p.template && (p.venue===connected.bech32 || (isMeetup(p)?p.entries.some(e=>e.address===connected.bech32):[...p.seats,...(p.pastSeats||[])].some(s=>s.owner===connected.addr.slice(2,58))))
const isPlanLink = hash => /^#(?:invite|relaunch)\//.test(hash)
const tab = () => document.body.dataset.page==="protection"?"protection":isPlanLink(location.hash)?"discover":
  ({"#how":"how","#discover":"discover","#mine":"mine","#saved":"saved"}[location.hash] || "how")
const seatCount = p => isMeetup(p)?(p.seats??0):(p.seats??[]).reduce((sum,s)=>sum+(s.quantity??1),0)
const seatLabel = n => n===1?"1 seat":n+" seats"

const sessionName = {early:"Early", late:"Late"}
const choiceLabel = {early:"Early only",late:"Late only",either:"Either time"}
const choiceOf = choices => choices.length===2 ? "either" : choices[0]

function livePlan() {
  const open=activities().filter(p=>isMeetup(p)?p.phase==="open":p.feeBps===100 && !p.expired && p.terms.closes>Date.now() && p.slots.some(s=>s.joinable))
  return open.find(p=>p.terms.title==="Sunset Sailing") || open[0]
}

function coverPhoto(category) {
  return `<pledge-photo class="activity-photo" category="${esc(category)}" aria-hidden="true"></pledge-photo>`
}

function updateSpotlight() {
  const plan=livePlan()
  const {title,place,category,price}=plan?.terms || presets[1].terms
  const seats=plan ? progressRows(plan) : '<p class="example-rule">Both boats need one more guest. See what happens when one person can sail at either time.</p>'
  const action=plan ? `<button class="spotlight-link" data-open="${plan.hash}">View pledge ${icon("arrow")}</button>` : '<a class="spotlight-link" href="#sailing-example">Try the example ↓</a>'
  $("#spotlight").innerHTML=`<div class="invite-frame"><div class="invite-image">${coverPhoto(category)}
    <span class="window-label">${plan?"Open on Preprod":"Wallet-free example"}</span><div class="invite-caption">
    <span>${icon("pin")}${esc(place)}</span><h2>${esc(title)}</h2></div></div>
    <div class="invite-body">${seats}<div class="invite-bottom"><span><b>${price} tADA</b> / seat</span>${action}</div></div></div>`
  const button=$("#try-live")
  button.hidden=!plan
}

// Unassigned flexible seats are eligible for either row. Only a disjoint roster can pay out.
export function sessionProgress(plan, receipts=[]) {
  const capacity=plan.terms?.capacity??defaultCapacity
  const open=new Set(plan.slots.filter(s=>s.open).map(s=>s.slot))
  const matched=new Set(plan.slots.flatMap(s=>s.open?s.roster:[]))
  const quantity=new Map(plan.seats.map(s=>[s.ref,s.quantity??1]))
  const single={early:[],late:[]}, flexibleParties=[]
  for (const seat of plan.seats) {
    if (matched.has(seat.ref)) continue
    const available=seat.choices.filter(slot=>open.has(slot))
    if (available.length===1) single[available[0]].push(seat.quantity??1)
    if (available.length===2) flexibleParties.push(seat.quantity??1)
  }
  const flexible=flexibleParties.reduce((sum,n)=>sum+n,0)
  const sessions=plan.slots.map(slot=>{
    const receipt=receipts.find(r=>r.parent===plan.hash && r.observed && r.consumed?.includes(slot.ref))
    const rosterSeats=slot.roster.reduce((total,ref)=>total+(quantity.get(ref)??1),0)
    const ready=rosterSeats===capacity
    // Track whole-party combinations, including partial progress. A shared pair
    // must never light just one dot when only one seat remains.
    let counts=new Set([rosterSeats])
    const include=n=>{
      for (const used of [...counts]) if (used+n<=capacity) counts.add(used+n)
    }
    single[slot.slot].forEach(include)
    let count=Math.max(...counts)
    if (slot.open) flexibleParties.forEach(include)
    const shared=Math.max(...counts)-count
    const remaining=capacity-count-shared
    let status=remaining===1?"1 more person needed":remaining+" more people needed"
    if (!slot.open) {
      count=receipt?.action==="settle"?capacity:0
      status=receipt?.action==="settle"?"Paid to host":receipt?.action==="refund"?"Reserve returned":"Closed"
    } else if (plan.expired) {
      status="Booking closed"
    } else if (plan.feeBps===0 && !ready) {
      status="Closed to new deposits"
    } else if (ready) {
      status="Ready for payout"
    }
    return {...slot,ready,count,shared,eligible:count+shared,status,payoutReceipt:!slot.open && receipt?.action==="settle"?receipt.hash:undefined}
  })
  return {sessions,flexible,capacity}
}

function progressRows(p,full=false) {
  if (isMeetup(p)) return meetupProgress(p)
  const {sessions,flexible,capacity}=sessionProgress(p,ledger?.receipts)
  const mine=p.seats.filter(s=>s.owner===connected?.addr.slice(2,58))
  return `<div class="session-progress">${sessions.map(s=>{
    const matched=full && !p.expired && mine.some(seat=>s.roster.includes(seat.ref))
    const time=full?stamp(p.terms[s.slot]):new Date(p.terms[s.slot]).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"})
    const payout=full && s.open && !p.expired && s.ready
    return `<div class="progress-line"><span class="session-label">${sessionName[s.slot]} <small>${time}</small></span>
      <span class="count-track"><span class="seat-dots" aria-hidden="true">${Array.from({length:capacity},(_,i)=>'<i class="'+(i<s.count?'filled':i<s.eligible?'shared-seat':'')+'"></i>').join("")}</span>
      <b>${s.eligible}/${capacity}${s.shared?" eligible":""}</b></span><span class="session-status">${s.status}${matched?" · Includes you":""}</span>
      ${payout?`<button class="quiet" data-action="settle" data-slot="${s.slot}">Review payout</button>`:""}
      ${full && s.payoutReceipt?`<p class="session-receipt"><a href="https://preprod.cardanoscan.io/transaction/${s.payoutReceipt}" target="_blank" rel="noreferrer">View host payout ↗</a> · Ask the host for the venue confirmation.</p>`:""}</div>`
  }).join("")}
    ${flexible?`<div class="flex-pool"><i class="shared-seat" aria-hidden="true"></i><span>${flexible} flexible seat${flexible===1?"":"s"} · ${p.expired?"Booking closed. Unspent deposits can be recovered.":flexible===1?"Shown for both times. It can pay for one seat.":"Eligible at either time. Seats pledged together stay in one session."}</span></div>`:""}
  </div>`
}

function card(p,featured=false) {
  const {title, category, place, price, early, late}=p.terms
  const dateText=isMeetup(p)?(p.template?"Choose one Meetup date":stamp(early)):p.template?"Choose two session times":day(early)+(day(early)===day(late)?"":" / "+day(late))
  const accepting=!p.template && (isMeetup(p)?p.phase==="open":!p.expired && p.feeBps===100 && p.slots.some(s=>s.joinable))
  const hasDeposit=!p.template && !isMeetup(p) && connected && p.seats.some(s=>s.owner===connected.addr.slice(2,58))
  const closedLabel=isMeetup(p)?"View Meetup":p.expired && hasDeposit?"Recover my deposit":p.expired?"View result & recovery":"View sessions"
  return `<article class="${featured?"featured-pledge":""}">
    <div class="cover">${coverPhoto(category)}<span class="badge">${p.template?"Template":p.feeBps===100?"Preprod pledge":"Previous pilot"} · ${esc(category)}</span>
      <button class="save" data-save="${p.id}" aria-label="Save ${esc(title)}" aria-pressed="${saved.has(p.id)}">${icon("bookmark")}</button></div>
    <div class="info"><div class="row"><h3><button data-open="${p.id}">${esc(title)}</button></h3><strong>${price} <small>tADA / seat</small></strong></div>
    <p>${icon("pin")}${esc(place)}</p><p>${icon("calendar")}${dateText}</p>
    ${p.template?'<div class="foot">'+icon("group")+'Host this activity'+icon("arrow")+'</div>':progressRows(p)+`<div class="view-sessions">${accepting?`<button class="invite-action" data-invite="${p.hash}">Share invite</button><span>${isMeetup(p)?"View Meetup":"View sessions"} ${icon("arrow")}</span>`:`<button class="invite-action" data-open="${p.hash}">${closedLabel} ${icon("arrow")}</button>`}</div>`}
    </div></article>`
}
function render() {
  const view=tab(), q=$(".search input").value.trim().toLowerCase(), sort=$(".sort select").value
  const guide=view==="how", protection=view==="protection"
  for (const link of document.querySelectorAll("#site-nav a, .catalog-nav a")) {
    const section=link.closest("#site-nav") && !protection ? (guide?"how":"discover") : view
    if (link.hash==="#"+section) link.setAttribute("aria-current","page")
    else link.removeAttribute("aria-current")
  }
  $("#hero").hidden=!guide
  $("#process").hidden=!guide
  $("#catalog").hidden=guide || protection
  const titles={protection:"How your pledge is protected",how:"How it works",discover:"Discover pledges",mine:"My pledges",saved:"Saved pledges"}
  document.title=titles[view]+" · Pledge"
  if (guide || protection) return
  const browsing=view==="discover"
  $("#heading").textContent=titles[view]
  $("#catalog-intro").textContent=browsing?"Explore group plans or use an activity template to host your own.":
    view==="mine"?"Your hosted activities and the seats you’ve pledged for.":"Activities you’ve bookmarked on this device."
  $("#chips").innerHTML=categories.map(c=>`<button data-filter="${c}" aria-pressed="${filter===c}">${icon(c)}${c}</button>`).join("")
  const previous=$("#previous-pledges")
  if (previous) {
    const retired=(ledger?.plans || []).filter(p=>p.feeBps!==100)
    previous.hidden=!browsing || !retired.length
    previous.querySelector("div").innerHTML=retired.map(p=>`<button class="text-link" data-open="${p.hash}">${esc(p.terms.title)} · ${p.expired?"Review recovery":"Recovery opens "+stamp(p.terms.closes)}</button>`).join("")
  }
  const list=templatesAndPlans().filter(p=>
    (!browsing || p.template || p.feeBps===100) &&
    (browsing || (view==="saved"?saved.has(p.id):userOwns(p))) &&
    (filter==="All" || filter===p.terms.category) && (p.terms.title+" "+p.terms.place).toLowerCase().includes(q)
  )
  list.sort((a,b)=>Number(!!a.template)-Number(!!b.template) || (sort==="price"?a.terms.price-b.terms.price:
    sort==="full"?seatCount(b)-seatCount(a):(a.terms.early || 0)-(b.terms.early || 0)))
  const empty=q || filter!=="All"?'No matching pledges. <button data-action="reset">Clear filters</button>':
    view==="saved"?"Use the bookmark on a pledge to save it here.":connected?"Your hosted pledges and active deposits will appear here.":
    '<button data-action="wallet">Connect your wallet</button> to see your pledges.'
  const published=list.filter(p=>!p.template), templates=list.filter(p=>p.template)
  const templateHeading=browsing && templates.length?'<h3 class="grid-heading">Host from a template</h3>':""
  $("#results").innerHTML=published.map(p=>card(p,browsing && published.length===1)).join("") +
    templateHeading + templates.map(p=>card(p)).join("") || '<div class="empty">'+empty+'</div>'
}
function detail(title,body,cover="") {
  $("#detail").innerHTML=`<button class="close" aria-label="Close" data-action="cancel">${icon("close")}</button>${cover}<div class="content"><h2 id="detail-title">${esc(title)}</h2>${body}</div>`
  show("detail")
}
function showShareInvite(plan) {
  viewPlan(plan)
  const invite=$("#detail .invite")
  if (!invite) return
  invite.open=true
  invite.querySelector("summary").focus()
}
function inviteControls(pledge) {
  const url=new URL("/pledge/invite/"+pledge.hash,ledger?.shareOrigin||location.origin)
  const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname)
  return `<details class="invite"><summary>Share invite</summary>
    <p>${local?"This preview runs on your device. This link reopens the pledge here. Inviting someone on another device requires a public Pledge URL.":"Send this link in a message or add it to your event page. Guests can see the pledge before connecting a wallet."}</p>
    <div><input readonly aria-label="Pledge invite link" value="${esc(url.href)}"><button type="button" class="quiet" data-action="copy-invite">Copy link</button></div>
    ${!local && navigator.share?'<button type="button" class="quiet" data-action="share-invite">Share to an app…</button>':""}</details>`
}
async function openInvite() {
  const hash=location.hash
  if (!isPlanLink(hash)) return
  const relaunch=hash.startsWith("#relaunch/")
  const id=hash.split("/")[1]
  if (!/^[a-f0-9]{64}$/i.test(id)) {
    detail("Invalid invite",'<p>Ask the host to copy a fresh invite from the pledge.</p>')
    await refresh()
    return
  }
  detail(relaunch?"Opening your replacement draft":"Opening your invite",'<p role="status">Checking the pledge and its available sessions on Preprod…</p>')
  await refresh()
  if (location.hash!==hash || !$("#detail").open) return
  const p=activities().find(p=>p.hash===id.toLowerCase())
  if (p && relaunch) {
    history.replaceState(null,"",location.pathname+location.search+"#discover")
    return create(p)
  }
  if (p) return viewPlan(p)
  detail(ledger?"Pledge unavailable":"Couldn’t load this invite",ledger?
    "<p>The Preprod server could not find that pledge. Check the invite with the host.</p>":
    '<p>Pledge needs a connection to Preprod to check this invite.</p><button class="secondary" data-action="retry-invite">Retry invite</button>')
}
export function recoveryPanel(p,wallet) {
  if (!p.expired || !wallet) return ""
  const owner=wallet.addr.slice(2,58)
  const claims=p.seats.filter(s=>s.owner===owner).map(s=>({ref:s.ref,amount:p.terms.price*(s.quantity??1),label:(s.quantity??1)>1?seatLabel(s.quantity)+" together":"Seat deposit"}))
  if (p.hostKey===owner || p.venue===wallet.bech32) {
    for (const s of p.slots.filter(s=>s.open)) claims.push({ref:s.ref,amount:3,label:sessionName[s.slot]+" host reserve"})
  }
  if (!claims.length) return ""
  const total=claims.reduce((sum,c)=>sum+c.amount,0)
  const lines=claims.map(c=>`<span>${c.label} · ${c.amount} tADA</span>`).join("")
  const buttons=p.bundleRecovery?
    `<button class="primary" data-action="refund" data-targets="${claims.map(c=>c.ref).join(",")}">Review recovery of ${total} tADA</button>`:
    claims.map(c=>`<button class="secondary" data-action="refund" data-target="${c.ref}">Review ${c.label.toLowerCase()} · ${c.amount} tADA</button>`).join("")
  const rule=p.bundleRecovery || claims.length===1?"One wallet signature and one network fee.":`This pledge’s original contract requires ${claims.length} separate transactions. Confirm each recovery before starting the next.`
  return `<section class="my-deposit"><b>${total} tADA available to recover</b>${lines}<p>${rule} Pledge charges no recovery fee.</p>${buttons}</section>`
}
function viewPlan(p) {
  if (!p) return
  const t=p.terms
  const capacity=t.capacity??defaultCapacity
  const cover='<div class="banner">'+coverPhoto(t.category)+'</div>'
  const where=`<p class="location">${icon("pin")}${esc(t.place)} · ${t.price} tADA per seat</p>`
  if (p.template) {
    detail(t.title, where+`<p>${isMeetup(p)?"Host one Meetup for up to 30 guests. Set an attendance minimum or a funding goal and accept sponsorships.":"Pick two times and publish your own pledge on Preprod."}</p>
      <button class="primary" data-use="${p.id}">Create this pledge</button>`,cover)
    return
  }
  if (isMeetup(p)) { detail(t.title,meetupDetails(p,connected,{esc,stamp,inviteControls,contract:ledger?.meetupEscrow}),cover); return }
  const owner=connected?.addr.slice(2,58)
  const mine=p.seats.filter(s=>s.owner===owner)
  const previous=(p.pastSeats??[]).filter(s=>s.owner===owner)
  const allowed=p.slots.filter(s=>s.joinable).map(s=>s.slot)
  const canJoin=p.feeBps===100 && allowed.length>0 && !mine.length && !previous.length && !p.expired
  const choices=allowed.length===2?[...allowed,"either"]:allowed
  const depositRow=(seat,status,hash)=>{
    const n=seat.quantity??1
    return `<div class="my-deposit"><b>Your ${t.price*n} tADA deposit</b><span>${seatLabel(n)}${n>1?" together":""} · ${status}</span>
      ${hash?`<a href="https://preprod.cardanoscan.io/transaction/${hash}" target="_blank" rel="noreferrer">View receipt ↗</a>`:""}</div>`
  }
  const depositState=[
    ...mine.map(s=>depositRow(s,choiceLabel[choiceOf(s.choices)]+" · "+(p.expired?"Available to recover":"Funded on Preprod"),s.ref.split("#")[0])),
    ...previous.map(s=>depositRow(s,s.outcome==="refund"?"Returned to your wallet":s.session?"Paid for the "+s.session+" session":"Deposit spent · outcome unverified",s.receipt))
  ].join("")
  const retired=p.feeBps!==100
  const reserves=p.slots.filter(s=>s.open).length
  const remaining=[p.seats.length && `${p.seats.length} deposit${p.seats.length===1?"":"s"} of ${t.price} tADA`,reserves && `${reserves} session reserve${reserves===1?"":"s"} of 3 tADA`].filter(Boolean).join(" and ")
  const policy=retired?`<div class="recovery-panel"><h3>Previous pilot</h3><p>New deposits are closed. The original pledge has a 0% protocol fee. ${p.expired?"The deadline has passed.":"Recovery opens "+stamp(t.closes)+"."} ${remaining?`Still locked: ${remaining}. After expiry, each owner signs for their full amount. Pledge charges no fee on recovery.`:"All tracked deposits and reserves have been spent."}</p>
      <button class="secondary" data-relaunch="${p.hash}">Relaunch with the 1% fee</button></div>`:
    `<details><summary>Host payout and 1% fee</summary><p>${payoutCopy(t.price,capacity)}</p></details>`
  detail(t.title,`<section class="plan" data-parent="${p.hash}">${where}
    <p class="booking-rule"><b>Flexible dates · ${capacity} seats per session</b> · Pledging ${p.expired?"closed":"closes"} ${stamp(t.closes)}.</p>
    ${recoveryPanel(p,connected)}${depositState}
    ${p.expired && !connected && (p.seats.length || p.slots.some(s=>s.open))?'<button class="primary" data-action="wallet">Connect wallet to check recovery</button>':""}
    ${canJoin?`${p.partySeats?`<div class="party-size"><label>How many seats? <select name="quantity">${Array.from({length:Math.max(p.room.early,p.room.late,p.room.eitherSplit)},(_,i)=>`<option value="${i+1}">${seatLabel(i+1)}</option>`).join("")}</select></label>
      <label class="party-together" hidden><input type="checkbox" name="together" checked> Keep our seats together</label></div>`:"<p>This invite accepts one seat per wallet.</p>"}
      <fieldset class="time-choice"><legend>When can you go?</legend>
      <div class="time-options">${choices.map(choice=>`<label><input type="radio" name="availability" value="${choice}"><span>${choiceLabel[choice]}${choice==="either"?"":`<small>${stamp(t[choice])}</small>`}</span></label>`).join("")}</div>
      </fieldset>
      <p class="choice-summary" aria-live="polite">Choose your availability to review one ${t.price} tADA deposit.</p>
      <button class="primary" data-action="join" disabled>${connected?"Review "+t.price+" tADA deposit":"Connect wallet to join"}</button>`:""}
    ${progressRows(p,true)}
    <p class="close-time">${p.expired?"Each owner can now sign to recover an unspent deposit.":"A full session can pay the host before the deadline. This flexible-date pledge has no early cancellation. Once booking closes, guests can recover unused deposits and the host can recover unused reserves."} The host handles the venue reservation separately.</p>
    ${!retired && !p.expired && allowed.length?inviteControls(p):""}${policy}
    ${!retired && p.partySeats===false && connected && p.hostKey===owner?`<button class="secondary" data-relaunch="${p.hash}">Create a new invite with party seats</button>`:""}
    <button class="quiet refresh-availability" data-action="refresh">Refresh availability</button>
    <details><summary>On-chain references</summary><a class="text-link" href="https://preprod.cardanoscan.io/transaction/${p.hash}" target="_blank" rel="noopener noreferrer">View the pledge on Cardanoscan ↗</a><p>Host wallet · ${esc(p.venue)}</p>${p.slots.map(s=>`<p>${sessionName[s.slot]} · ${s.ref}</p>`).join("")}
      ${p.seats.map(s=>`<p>${seatLabel(s.quantity??1)} · ${choiceLabel[choiceOf(s.choices)]} · ${s.ref}</p>`).join("")}</details></section>`, cover)
}

function updateChoice(plan) {
  const button=plan.querySelector('[data-action="join"]')
  const p=activities().find(p=>p.hash===plan.dataset.parent)
  if (!button || !p) return
  const quantity=Number(plan.querySelector('[name=quantity]')?.value??1)
  const together=plan.querySelector('[name=together]')?.checked??true
  const toggle=plan.querySelector(".party-together")
  if (toggle) toggle.hidden=quantity===1
  const total=p.terms.price*quantity
  let choice
  for (const radio of plan.querySelectorAll("input[name=availability]")) {
    const room=p.room
    const limit=!room?1:radio.value==="either"?(together?Math.max(room.early,room.late):room.eitherSplit):room[radio.value]
    radio.disabled=quantity>limit
    if (radio.disabled) radio.checked=false
    if (radio.checked) choice=radio.value
  }
  button.disabled=!choice
  button.textContent=connected?`Review ${total} tADA deposit`:"Connect wallet to join"
  const when=choice==="either"?"either time":choice?"the "+choice+" session":"your selected time"
  const seats=seatLabel(quantity)
  const rule=quantity===1?`Your deposit covers one seat at ${when}.`:together?
    `All ${quantity} seats must fit in the same session. Your whole deposit pays out or you can reclaim it after the deadline.`:
    "Each seat can be matched separately. You can reclaim any unused seats after the deadline."
  const blocked=!plan.querySelector("input[name=availability]:enabled")
  plan.querySelector(".choice-summary").textContent=blocked?
    "No session has room for that many seats together. Choose fewer seats or allow separate assignments.":
    `${seats} × ${p.terms.price} tADA = ${total} tADA. ${rule}`

}

function renderNetwork() {
  $("#network-state").textContent=networkState
  $("#settings").innerHTML=!ledger?"":ledger.policy?
    `<details><summary>Settings policy and Pledge address</summary><p>${esc(ledger.policy)}</p><p>${esc(ledger.escrow)}</p></details>`:
    ledger.receipts.some(r=>r.action==="setup")?"<p>Waiting for the Settings output. Check its receipt before trying again.</p>":
    '<p>Hosting starts with a one-time Settings transaction. The signing wallet controls the pilot’s pause key.</p><button class="secondary" data-action="setup">Review Settings launch</button>'
  $("#history").innerHTML=ledger?.receipts.length?ledger.receipts.slice().reverse().map(r=>`<div><b>${esc(r.action)}</b> · ${r.observed?"Output observed "+stamp(r.observed):"Unverified · check before retrying"}
    <a target="_blank" rel="noreferrer" href="https://preprod.cardanoscan.io/transaction/${r.hash}">${r.hash} ↗</a>
    ${r.consumed?`<details><summary>Consumed references</summary>${r.consumed.join("<br>")}</details>`:""}</div>`).join(""):
    ledger?"<p>No submissions.</p>":"<p>Waiting for ledger data.</p>"
  if (ledger?.treasury && ledger.feeBps===100) {
    const administration=connected?.bech32===ledger.treasury
    const accounts=Object.entries(ledger.feeAccounts??{fixed:ledger.feeBalance})
    const controls=accounts.map(([contract,balance])=>{
      const label={meetup:"Single-date Meetups",party:"New pledges · party seats",bundled:"Earlier single-seat pledges",fixed:"Earlier four-seat pledges",sized:"Earlier variable-size pledges"}[contract]
      const collect=balance!==null && Number(balance)>0
      const action=collect?"collectFees":"fundFees"
      return `<p><b>${label}</b> · ${balance===null?"Fee balance unopened":money(balance)+" in fees"}</p>
        ${administration && (collect || balance===null)?`<button class="secondary" data-action="${action}" data-fee-contract="${contract}">${collect?"Review fee collection":"Open fee balance · 2 tADA"}</button>`:""}`
    }).join("")
    $("#settings").insertAdjacentHTML("beforeend",`<details><summary>Protocol fee wallet</summary><p>Each successful session pays 1% of its deposits to the Settings wallet.</p><code>${esc(ledger.treasury)}</code>${controls}</details>`)
  }
  const pending=$("#pending-receipt")
  pending.hidden=!waiting
  if (waiting) {
    const link=pending.querySelector("a")
    link.href="https://preprod.cardanoscan.io/transaction/"+waiting
    link.textContent="View transaction "+short(waiting)+" ↗"
  }
  $("#mode span").textContent="Cardano Preprod · Test ADA"+(networkState.startsWith("Checking") || ledger?"":" · Ledger unavailable")
}
async function refresh() {
  if (refreshing) return refreshing
  refreshing=(async()=>{
    const before=JSON.stringify(ledger)
    try {
      const config=await call()
      ready=config.ready
      if (!ready) throw Error(config.reason)
      ledger=await call({action:"status"})
      networkState=ledger.sharedUnavailable?"The shared pilot is unavailable. Local pilot recovery is available.":ledger.feeBps===100?"Connected through Demeter.":restartNotice
      if (waiting && ledger.receipts.some(r=>r.hash===waiting && r.observed)) {
        message("Transaction output observed on Preprod · "+short(waiting))
        waiting=null
        try { sessionStorage.removeItem("pledge:pending-tx") } catch {}
      }
    } catch (error) {
      ledger=undefined
      networkState=error.message || "Couldn’t reach the local Preprod server."
    } finally {
      renderNetwork()
      if ($("#create").open) hostPayout()
      updateSpotlight()
      if (JSON.stringify(ledger)!==before) render()
    }
  })()
  try { await refreshing } finally { refreshing=undefined }
}

function renderWallet() {
  providers=walletProviders(window.cardano)
  $("#wallet-title").textContent=connected?"Connected wallet":"Connect wallet"
  $("#wallet-guide").hidden=!!connected
  $("#wallet-hint").textContent=connected?"Cardano · Test network":"Choose a Cardano wallet set to Preprod."
  $("#account .account-label").textContent=connected?connected.name:restoring?"Reconnecting…":preferredWallet?"Reconnect Wallet":"Connect Wallet"
  $("#account .account-address").textContent=connected?short(connected.bech32):""
  $("#account").classList.toggle("connected",!!connected)
  if (connected) {
    $("#wallets").innerHTML=`<div class="wallet-account"><b>${esc(connected.name)}</b><code>${esc(connected.bech32)}</code>
      <button class="quiet" data-action="copy">Copy address</button></div><button class="secondary" data-action="disconnect">Disconnect</button>`
    return
  }
  $("#wallets").replaceChildren()
  providers.forEach(({id,name,url,wallet},i)=>{
    const row=document.createElement(wallet?"button":"a")
    row.className="provider"+(wallet?" detected":"")
    if (wallet) {
      row.dataset.provider=i
      row.disabled=connecting
    } else {
      row.href=url
      row.target="_blank"
      row.rel="noopener noreferrer"
    }
    row.innerHTML=`<span class="provider-logo" aria-hidden="true">${esc(name.charAt(0))}</span><span><b>${esc(name)}</b>
      <small>${wallet?"Ready to connect":"Get wallet"}</small></span><span class="provider-action">${wallet?"Connect":"Open ↗"}</span>`
    if (id) row.firstElementChild.replaceChildren($("#wallet-marks").content.querySelector('[data-mark="'+id+'"]').cloneNode(true))
    const injectedIcon=/^data:image\/(png|jpeg|webp|svg\+xml);/i.test(wallet?.icon ?? "") ? wallet.icon : ""
    if (id || injectedIcon) {
      const img=document.createElement("img")
      img.alt=""
      img.addEventListener("error",()=>img.remove(),{once:true})
      img.src=injectedIcon || "wallets/"+id+".png"
      row.firstElementChild.append(img)
    }
    $("#wallets").append(row)
  })
  if (!providers.some(p=>p.wallet)) $("#wallet-hint").textContent="Open Pledge in a browser with a Cardano wallet enabled, and select Preprod in the wallet."
  if (preferredWallet) {
    const forget=document.createElement("button")
    forget.className="quiet"
    forget.dataset.action="disconnect"
    forget.textContent="Forget saved wallet"
    $("#wallets").append(forget)
  }
}
function walletDialog() {
  $("#wallet .wallet-error").textContent=""
  renderWallet()
  show("wallet")
}
function disconnect() {
  clearTimeout(discoveryTimer)
  connectionAttempt++
  connecting=restoring=false
  connected=review=undefined
  if ($("#review").open) $("#review").close()
  renderConnection()
}
function renderConnection() {
  renderWallet()
  render()
  redrawPlan()
  renderNetwork()
  if ($("#create").open) hostPayout()
}
function redrawPlan() {
  const plan=$("#detail[open] .plan")
  if (!plan) return
  const choice=plan.querySelector("[name=availability]:checked")?.value
  const quantity=plan.querySelector("[name=quantity]")?.value
  const together=plan.querySelector("[name=together]")?.checked
  const support=plan.querySelector("[name=support]")?.value
  const p=activities().find(p=>p.hash===plan.dataset.parent)
  if (!p) { $("#detail").close(); return }
  viewPlan(p)
  if(isMeetup(p)) {
    const newQuantity=$("#detail [name=quantity]")
    if(newQuantity && quantity && [...newQuantity.options].some(o=>o.value===quantity))newQuantity.value=quantity
    const newSupport=$("#detail [name=support]")
    if(newSupport && support)newSupport.value=support
    return
  }
  const updated=$("#detail .plan")
  const count=updated.querySelector("[name=quantity]")
  if (count && quantity) {
    if (![...count.options].some(o=>o.value===quantity)) count.add(new Option(seatLabel(Number(quantity)),quantity))
    count.value=quantity
  }
  const toggle=updated.querySelector("[name=together]")
  if (toggle && together!==undefined) toggle.checked=together
  for (const input of updated.querySelectorAll("[name=availability]")) input.checked=input.value===choice
  updateChoice(updated)
}
async function connect(provider,button) {
  if (connecting || (!button && restoring)) return
  clearTimeout(discoveryTimer)
  const {name,wallet,key}=provider
  const dialog=$("#wallet")
  const attempt=++connectionAttempt
  connecting=!!button
  restoring=!button
  if (button) {
    for (const row of $("#wallets").querySelectorAll("button")) row.disabled=true
    button.querySelector("small").textContent="Connecting…"
    $("#wallet .wallet-error").textContent=""
  } else renderWallet()
  try {
    const result=button?await connectTestWallet(wallet):await restoreTestWallet(wallet,()=>attempt===connectionAttempt)
    if (!result || attempt!==connectionAttempt || (button && !dialog.open)) return
    const {session,addr}=result
    connected={name,session,addr,bech32:cardanoAddressToBech32(addr)}
    if (button) {
      rememberWallet(key)
      dialog.close()
    }
    renderConnection()
    if (button) message(name+" connected.")
  } catch (error) {
    if (button && attempt===connectionAttempt) $("#wallet .wallet-error").textContent=error?.message || error?.info || "Wallet access was declined. You can try again."
  } finally {
    if (attempt===connectionAttempt) {
      connecting=restoring=false
      renderWallet()
    }
  }
}
function restoreWallet(retries=12) {
  clearTimeout(discoveryTimer)
  if (!preferredWallet || connected || connecting || restoring) return
  const provider=walletProviders(window.cardano).find(p=>p.key===preferredWallet && p.wallet)
  if (provider) return connect(provider)
  // Some extensions inject their provider after the document has loaded.
  if (retries>0) discoveryTimer=setTimeout(()=>restoreWallet(retries-1),400)
}
function syncWalletChoice() {
  const latest=readWalletChoice()
  if (latest!==preferredWallet) {
    preferredWallet=latest
    disconnect()
  }
  restoreWallet()
}

function checkCurrentWallet(account) {
  if (connected!==account) throw Error("The wallet connection changed. Review again with the current wallet.")
}
async function verify(account=connected) {
  if (!account) throw Error("Connect a Preprod wallet first.")
  checkCurrentWallet(account)
  try { await verifyAccount(account.session,account.addr) }
  catch (error) { if (connected===account) disconnect(); throw error }
  checkCurrentWallet(account)
  return account
}
function payoutCopy(price,capacity) {
  const {gross,fee,host,withReserve}=sessionPayout(price,capacity)
  return `${capacity} deposits total ${gross} tADA. Pledge earns 1% (${fee.toFixed(2)} tADA). The host earns ${host.toFixed(2)} tADA and receives the full 3 tADA reserve back, for ${withReserve.toFixed(2)} tADA in total. Network fees are separate.`
}
function hostPayout() {
  const hint=$("#create-connection")
  hint.hidden=!ledger || ledger.feeBps===100
  hint.textContent=hint.hidden?"":restartNotice
  const form=$("#create form")
  if(form.elements.kind.value==="meetup"){
    const e=form.elements, threshold=e.threshold.value==="attendance"?"seats":"tADA"
    $("#host-payout").textContent=`Goal: ${e.target.value} ${threshold}. Capacity: ${e.capacity.value} seats. The host receives 99% of seat pledges and sponsorships on confirmation, plus the reserve.`
    $("#fee-estimate").textContent=ledger?.treasury===connected?.bech32 && ledger?.feeAccounts?.meetup===null?"The Settings wallet also opens the reusable 2 tADA Meetup fee balance.":""
    return
  }
  const price=form.elements.price
  const seats=$("#create form").elements.capacity
  const capacity=Number(seats.value)
  $("#host-payout").textContent=price.value && price.validity.valid && seats.validity.valid?payoutCopy(Number(price.value),capacity):""
  const feeAccount=ledger?.feeAccounts && "party" in ledger.feeAccounts?ledger.feeAccounts.party:ledger?.feeAccounts && "bundled" in ledger.feeAccounts?ledger.feeAccounts.bundled:capacity===defaultCapacity?ledger?.feeBalance:ledger?.feeAccounts?.sized
  $("#fee-estimate").textContent=ledger?.treasury===connected?.bech32 && ledger?.feeBps===100 && feeAccount===null?
    "The Settings wallet also supplies a one-time 2 tADA balance for this contract to collect small fees.":""
}
function create(p) {
  const form=$("#create form")
  form.reset()
  if (p) for (const key of ["title","place","category","price"]) form.elements[key].value=p.terms[key]
  const meetup=isMeetup(p)
  form.elements.kind.value=meetup?"meetup":"flexible"
  form.elements.capacity.value=p?.terms.capacity??defaultCapacity
  updateMeetupForm(form)
  const replacement=!!p?.hash
  $("#replacement-terms").hidden=!replacement
  const now=Date.now()
  const closes=now+(replacement?15*60000:24*3600000)
  const keepTimes=replacement && p.terms.early>closes && p.terms.late>p.terms.early
  for (const [key,time] of [["closes",closes],["confirmBy",closes+6*3600000],["early",keepTimes?p.terms.early:now+48*3600000],["late",keepTimes?p.terms.late:now+51*3600000]]) {
    const date=new Date(Math.ceil(time/60000)*60000)
    form.elements[key].value=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  updateMeetupSchedule(form)
  if ($("#detail").open) $("#detail").close()
  hostPayout()
  show("create")
}
async function prepare(data) {
  const needsFeeRules=["create","join","settle","fundFees","collectFees"].includes(data.action)
  if (!ledger || !ready || (needsFeeRules && ledger.feeBps!==100)) await refresh()
  if (!ledger) throw Error(networkState)
  if (needsFeeRules && ledger.feeBps!==100) throw Error(restartNotice)
  if (data.action==="create" && data.terms.capacity!==defaultCapacity && !ledger.capacityRange)
    throw Error("The coordinator needs the group-size update. Refresh after the server rebuilds.")
  if (!connected) { walletDialog(); return }
  if (data.action!=="setup" && !ledger.policy) { show("network"); return }
  const account=await verify()
  message("Checking wallet inputs on Preprod…")
  const utxos=await account.session.getUtxos()
  checkCurrentWallet(account)
  const request={...data,address:account.addr,utxos}
  let draft
  try { draft=await call(request) }
  catch (error) {
    const api=account.session
    const collateralApi=typeof api.getCollateral==="function"?api:api.experimental
    if (!error.collateralAmount || typeof collateralApi?.getCollateral!=="function") throw error
    checkCurrentWallet(account)
    message("Checking the collateral reserved by your wallet…")
    const collateralUtxos=await collateralApi.getCollateral({amount:error.collateralAmount})
    if (!collateralUtxos?.length) throw error
    await verify(account)
    draft=await call({...request,collateralUtxos})
  }
  checkCurrentWallet(account)
  review=draft
  const plan=activities().find(p=>p.hash===data.parent)
  const isJoin=data.action==="join" && plan
  const meetupTitles={meetupCreate:"Review Meetup launch",meetupJoin:data.quantity===0?"Review sponsorship":"Review seat pledge",meetupCancel:"Cancel Meetup and refund everyone?",meetupReturn:"Review refunds to everyone",meetupConfirm:"Confirm Meetup and pay the host?"}
  $("#review-title").textContent=meetupTitles[data.action]??(isJoin?"Review your deposit":data.action==="create"?"Review reserves for "+data.terms.title:data.action==="settle"?"Review the host payout":data.action==="refund"?"Review your recovery":"Review on Preprod")
  $("#summary").innerHTML=`${isJoin?`<div class="my-deposit"><b>${esc(plan.terms.title)} · ${data.quantity*plan.terms.price} tADA</b>
    <span>${choiceLabel[choiceOf(data.choices)]} · ${seatLabel(data.quantity)}${data.quantity>1?(data.together?" together":" · may be assigned separately"):""}</span></div>
    <p>${data.quantity>1?(data.together?"Your whole party must go to the same session.":"Each seat can settle independently."):"This deposit can pay for one seat."} A session needs all ${plan.terms.capacity??defaultCapacity} seats funded before ${stamp(plan.terms.closes)}. The host then arranges the booking. You can reclaim any unused deposits after the deadline.</p>
    <details><summary>Verify transaction terms</summary><p>${esc(review.summary)}</p></details>`:`<p>${esc(review.summary)}</p>`}
    <p>Network fee <b>${money(review.fee)}</b><br>Collateral at risk on script failure <b>${money(review.collateral)}</b></p>
    ${review.outputs.map(o=>`<p><b>${o.change?"Change":"Output"} · ${money(o.lovelace)}</b><br>${esc(o.address)}</p>`).join("")}
    <details><summary>Unsigned transaction ID</summary>${review.hash}</details>`
  show("review")
}
async function sign() {
  const draft=review
  if (!draft) throw Error("Prepare a fresh transaction.")
  const account=await verify()
  message("Waiting for your wallet signature…")
  const witnesses=await account.session.signTx(draft.tx,true)
  await verify(account)
  waiting=draft.hash
  try { sessionStorage.setItem("pledge:pending-tx",waiting) } catch {}
  renderNetwork()
  stopPolling=Date.now()+300000
  review=undefined
  for (const d of document.querySelectorAll("dialog[open]")) d.close()
  message("Submitting via Demeter · "+short(waiting))
  try {
    await call({action:"submit",ticket:draft.ticket,witnesses})
    message("Submitted · Awaiting ledger observation · "+short(waiting))
  } catch (error) {
    message((error?.message || "Submission unverified.")+" Check the receipt before trying again.")
  }
  await refresh()
}
async function transaction(fn) {
  if (signing) return
  signing=true
  document.body.setAttribute("aria-busy","true")
  try { await fn() }
  catch (error) { message(error?.message || error?.info || "Wallet request declined or unavailable.") }
  finally { signing=false; document.body.removeAttribute("aria-busy") }
}
function resetFilters() {
  filter="All"
  $(".search input").value=""
  render()
}
function focusView() {
  if (tab()==="protection") return
  if (["#examples","#sailing-example"].includes(location.hash)) {
    if (location.hash==="#sailing-example") selectExample("sailing")
    $("#practice-title").focus({preventScroll:true})
    $("#examples").scrollIntoView({block:"start"})
    return
  }
  $(tab()==="how"?"#landing-title":"#heading").focus({preventScroll:true})
  window.scrollTo(0,0)
}
function start() {
  const invitePath=location.pathname.match(/^\/pledge\/invite\/([a-f0-9]{64})$/i)
  if (invitePath) history.replaceState(null,"","/pledge/"+(location.hash || "#invite/"+invitePath[1].toLowerCase()))
  initExamples()
  updateSpotlight()
  try {
    const hash=readPledgeItem(sessionStorage,"pending-tx")
    if (hash && /^[0-9a-f]{64}$/.test(hash)) {
      waiting=hash
      stopPolling=Date.now()+300000
      renderNetwork()
    }
  } catch {}
  $("#wallet").addEventListener("close",()=>{
    if (connecting && !$("#wallet").open) { connectionAttempt++; connecting=false; renderWallet() }
  })
  window.addEventListener("storage",event=>{
    if (event.key===walletChoiceKey || event.key===null) syncWalletChoice()
  })
  window.addEventListener("pageshow",syncWalletChoice)
  window.addEventListener("focus",()=>{
    syncWalletChoice()
    if ($("#wallet").open && !connecting) renderWallet()
  })
  $("#detail").addEventListener("change",event=>{
    if (["quantity","together","availability"].includes(event.target.name)) updateChoice(event.target.closest(".plan"))
  })
  const capacityInput=$("#create [name=capacity]")
  capacityInput.min=minCapacity
  capacityInput.max=maxCapacity
  const createForm=$("#create form")
  createForm.addEventListener("input",event=>{
    if(event.target.name==="threshold") createForm.elements.target.value=event.target.value==="attendance"?Math.min(20,Number(capacityInput.value)):200
    updateMeetupForm(createForm,event.target.name==="kind")
    updateMeetupSchedule(createForm)
    hostPayout()
  })
  $("#detail").addEventListener("submit",event=>{
    const form=event.target.closest("[data-contribution]")
    if(!form) return
    event.preventDefault()
    const sponsor=form.dataset.contribution==="sponsor"
    transaction(()=>prepare({action:"meetupJoin",parent:form.closest(".plan").dataset.parent,
      quantity:sponsor?0:Number(form.elements.quantity.value),support:sponsor?Number(form.elements.support.value):undefined}))
  })
  document.addEventListener("click",async event=>{
    const b=event.target.closest("button")
    if (!b || signing) return
    const {action, save, open, filter:category, use, provider}=b.dataset
    if (provider!==undefined) return connect(providers[Number(provider)],b)
    if (save) {
      if (saved.has(save)) saved.delete(save)
      else saved.add(save)
      try { localStorage.setItem("pledge:preprod:saved",JSON.stringify([...saved])) } catch {}
      render()
      document.querySelector('[data-save="'+save+'"]')?.focus({preventScroll:true})
      return
    }
    if (category) { filter=category; render(); return }
    if (b.dataset.invite) {
      const p=activities().find(plan=>plan.hash===b.dataset.invite)
      if (p) showShareInvite(p)
      return
    }
    if (open) return viewPlan(templatesAndPlans().find(p=>p.id===open))
    if (use) return create([meetupTemplate,...presets].find(p=>p.id===use))
    if (action==="retry-invite") return openInvite()
    if (action==="copy-invite" || action==="share-invite") {
      const input=b.closest(".invite").querySelector("input")
      if (action==="share-invite") {
        const title=$("#detail-title").textContent
        try { await navigator.share({title,text:`Join me for ${title}. See the event details and pledge your support.`,url:input.value}); return }
        catch (error) { if (error.name==="AbortError") return }
      }
      try { await navigator.clipboard.writeText(input.value); message("Invite link copied.") }
      catch { input.focus(); input.select(); message("Copy the selected invite link.") }
      return
    }
    if (action==="try-live") {
      const p=livePlan()
      if (p) return showShareInvite(p)
      location.hash="#discover"
      return
    }
    if (action==="reset") return resetFilters()
    if (action==="cancel") { b.closest("dialog").close(); return }
    if (action==="wallet") return walletDialog()
    if (action==="disconnect") { rememberWallet(null); disconnect(); $("#wallet").close(); message("Wallet disconnected."); return }
    if (action==="copy") {
      try { await navigator.clipboard.writeText(connected.bech32); b.textContent="Copied" }
      catch { message("Select and copy the address shown above.") }
      return
    }
    if (b.dataset.relaunch) return create(activities().find(plan=>plan.hash===b.dataset.relaunch))
    if (action==="create") return create()
    if (action==="network") { renderNetwork(); show("network"); return }
    if (action==="refresh") {
      b.disabled=true
      b.textContent="Refreshing…"
      try { await refresh(); redrawPlan() }
      finally {
        b.disabled=false
        b.textContent=b.classList.contains("refresh-availability")?"Refresh availability":"Refresh ledger"
      }
      return
    }
    if (action==="sign") return transaction(sign)
    if (["setup","settle","join","refund","fundFees","collectFees","meetupCancel","meetupReturn","meetupConfirm"].includes(action)) {
      if (!connected) return walletDialog()
      const plan=b.closest(".plan")
      const choice=plan?.querySelector("input[name=availability]:checked")?.value
      const choices=choice==="either"?["early","late"]:choice?[choice]:[]
      if (action==="join" && !choices.length) return message("Choose your availability first.")
      const quantity=Number(plan?.querySelector("[name=quantity]")?.value??1)
      const together=plan?.querySelector("[name=together]")?.checked??true
      return transaction(()=>prepare({action,choices,quantity,together,feeContract:b.dataset.feeContract,parent:plan?.dataset.parent,target:b.dataset.target,targets:b.dataset.targets?.split(","),slot:b.dataset.slot}))
    }
  })
  $("#create form").onsubmit=event=>{
    event.preventDefault()
    updateMeetupSchedule(event.target)
    if (!event.target.reportValidity()) return
    const terms=Object.fromEntries(new FormData(event.target))
    terms.price=Number(terms.price)
    terms.capacity=Number(terms.capacity)
    for (const k of ["early","late","closes","confirmBy"]) if(k in terms) terms[k]=Date.parse(terms[k])
    if(terms.kind==="meetup"){
      terms.target=Number(terms.target)
      transaction(()=>prepare({action:"meetupCreate",meetupTerms:terms}))
    } else transaction(()=>prepare({action:"create",terms}))
  }
  for (const d of document.querySelectorAll("dialog")) d.addEventListener("cancel",event=>{if (signing) event.preventDefault()})
  $("#review").addEventListener("close",()=>{review=undefined})
  $(".search input").oninput=render
  $(".sort select").onchange=render
  window.addEventListener("hashchange",()=>{
    resetFilters()
    if (isPlanLink(location.hash)) openInvite()
    else {
      if ($("#detail").open) $("#detail").close()
      focusView()
      if (location.hash==="#wallet") walletDialog()
    }
  })
  $("#detail").addEventListener("close",()=>{
    if (isPlanLink(location.hash)) history.replaceState(null,"",location.pathname+location.search+"#discover")
  })
  for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML=icon(el.dataset.icon)
  syncWalletChoice()
  render()
  if (isPlanLink(location.hash)) openInvite()
  else {
    if (location.hash==="#wallet") walletDialog()
    if (["#examples","#sailing-example"].includes(location.hash)) focusView()
    refresh()
  }
  setInterval(()=>{
    if (!document.hidden && !signing && !$("dialog[open]")) refresh()
  },60000)
  setInterval(()=>{
    if (waiting && Date.now()<stopPolling && !signing && !document.hidden && !$("dialog[open]")) refresh()
  },15000)
}
if (typeof document!=="undefined") start()
