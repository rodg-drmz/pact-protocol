import {panorama, scene, icon, categories} from "./art.js"
import {walletProviders, connectTestWallet, verifyAccount, cardanoAddressToBech32} from "./wallet.js"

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
let networkState="Checking Demeter…", filter="All", providers=[], waiting, stopPolling=0, statusTimer
const saved = new Set()
try { for (const id of JSON.parse(localStorage.getItem("pact:preprod:saved") || "[]")) saved.add(id) } catch {}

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
  const response=await fetch("/chain",data?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{})
  const result=await response.json()
  if (!response.ok) throw Error(result.error || "Local server unavailable.")
  return result
}

const templatesAndPlans = () => [...(ledger?.plans || []).map(p=>({...p,id:p.hash})), ...presets]
const userOwns = p => connected && !p.template && (p.venue===connected.bech32 || p.seats.some(s=>s.owner===connected.addr.slice(2,58)))
const tab = () => ({"#mine":"mine","#saved":"saved"}[location.hash] || "discover")
const seatCount = p => p.seats?.length || 0

function card(p) {
  const {title, category, place, price, early, late}=p.terms
  const n=seatCount(p)
  const dateText=p.template?"Choose two session times":day(early)+(day(early)===day(late)?" · 2 times":" / "+day(late))
  const state=p.template?"Host this activity":p.expired?"Bookings closed":n+" active deposit"+(n===1?"":"s")
  return `<article>
    <div class="cover">${scene(category,p.id)}<span class="badge">${p.template?"Template · ":""}${esc(category)}</span>
      <button class="save" data-save="${p.id}" aria-label="Save ${esc(title)}" aria-pressed="${saved.has(p.id)}">${icon("bookmark")}</button></div>
    <div class="info"><div class="row"><h3><button data-open="${p.id}">${esc(title)}</button></h3><strong>${price} <small>tADA</small></strong></div>
    <p>${icon("pin")}${esc(place)}</p><p>${icon("calendar")}${dateText}</p>
    <div class="foot">${icon("group")}${state} ${p.template?icon("arrow"):'<div class="meter" aria-hidden="true">'+Array.from({length:8},(_,i)=>'<i class="'+(i<n?'filled':'')+'"></i>').join("")+'</div>'}</div></div></article>`
}
function render() {
  const view=tab(), q=$(".search input").value.trim().toLowerCase(), sort=$(".sort select").value
  for (const a of document.querySelectorAll("nav a")) {
    if (a.hash==="#"+view) a.setAttribute("aria-current","page")
    else a.removeAttribute("aria-current")
  }
  $("#hero").hidden=view!=="discover"
  $("#heading").textContent={discover:"Explore pacts",mine:"My pacts",saved:"Saved pacts"}[view]
  $("#chips").innerHTML=categories.map(c=>`<button data-filter="${c}" aria-pressed="${filter===c}">${icon(c)}${c}</button>`).join("")
  const list=templatesAndPlans().filter(p=>
    (view==="discover" || (view==="saved"?saved.has(p.id):userOwns(p))) &&
    (filter==="All" || filter===p.terms.category) && (p.terms.title+" "+p.terms.place).toLowerCase().includes(q)
  )
  list.sort((a,b)=>Number(!!a.template)-Number(!!b.template) || (sort==="price"?a.terms.price-b.terms.price:
    sort==="full"?seatCount(b)-seatCount(a):(a.terms.early || 0)-(b.terms.early || 0)))
  const empty=q || filter!=="All"?'No matching pacts. <button data-action="reset">Clear filters</button>':
    view==="saved"?"Use the bookmark on a pact to save it here.":connected?"Your hosted pacts and active deposits will appear here.":
    '<button data-action="wallet">Connect your wallet</button> to see your pacts.'
  $("#results").innerHTML=list.map(card).join("") || '<div class="empty">'+empty+'</div>'
}
function detail(title,body,cover="") {
  $("#detail").innerHTML=`<button class="close" aria-label="Close" data-action="cancel">${icon("close")}</button>${cover}<div class="content"><h2 id="detail-title">${esc(title)}</h2>${body}</div>`
  show("detail")
}
function viewPlan(p) {
  if (!p) return
  const t=p.terms
  const cover='<div class="banner">'+scene(t.category,"detail")+'</div>'
  const where=`<p class="location">${icon("pin")}${esc(t.place)} · ${t.price} tADA per seat</p>`
  if (p.template) {
    detail(t.title, where+`<p>Activity template. Pick two times and publish your own pact on Preprod.</p>
      <button class="primary" data-use="${p.id}">Create this pact</button>`,cover)
    return
  }
  const mine=p.seats.filter(s=>s.owner===connected?.addr.slice(2,58))
  const join=p.slots.some(s=>s.joinable) && !mine.length && !p.expired
  const slots=p.slots.map(s=>{
    const state=!s.open?"Session output spent":p.expired?"Expired":s.roster.length?
      "Four matched"+(mine.some(m=>s.roster.includes(m.ref))?" · Includes you":""):"Waiting for four"
    return `<div class="slot"><label>${join&&s.joinable?`<input type="checkbox" value="${s.slot}">`:""}<span>${stamp(t[s.slot])}<small>${state}</small></span></label>
      ${p.expired&&s.open?`<button class="quiet" data-action="refund" data-target="${s.ref}">Recover reserve</button>`:
        s.open&&s.roster.length?`<button class="quiet" data-action="settle" data-slot="${s.slot}">Review payout</button>`:""}</div>`
  }).join("")
  detail(t.title,`<section class="plan" data-parent="${p.hash}">${where}
    <h4>${mine.length?"Your deposit is on Preprod":p.expired?"Bookings closed":"Session times"}</h4>${slots}
    <p>${p.seats.length} active deposits · ${p.seats.filter(s=>s.choices.length===2).length} flexible. Booking closes ${stamp(t.closes)}.</p>
    ${join?`<button class="primary" data-action="join">${connected?"Review "+t.price+" tADA deposit":"Connect wallet to join"}</button>`:""}
    <details><summary>Venue and session references</summary><p>${esc(p.venue)}</p>${p.slots.map(s=>`<p>${s.slot} · ${s.ref}</p>`).join("")}</details>
    ${p.seats.length?`<details ${p.expired?"open":""}><summary>Deposit references and recovery</summary>
      ${p.seats.map(s=>`<p>${mine.includes(s)?"Your deposit · ":""}${s.choices.join(" or ")} · ${s.ref}</p>
        ${p.expired?`<button class="secondary" data-action="refund" data-target="${s.ref}">Recover with owner wallet</button>`:""}`).join("")}</details>`:""}</section>`, cover)
}
function renderNetwork() {
  $("#network-state").textContent=networkState
  $("#settings").innerHTML=!ledger?"":ledger.policy?
    `<details><summary>Settings policy and PACT address</summary><p>${esc(ledger.policy)}</p><p>${esc(ledger.escrow)}</p></details>`:
    ledger.receipts.some(r=>r.action==="setup")?"<p>Waiting for the Settings output. Check its receipt before trying again.</p>":
    '<p>Hosting starts with a one-time Settings transaction. The signing wallet controls the pilot’s pause key.</p><button class="secondary" data-action="setup">Review Settings launch</button>'
  $("#history").innerHTML=ledger?.receipts.length?ledger.receipts.slice().reverse().map(r=>`<div><b>${esc(r.action)}</b> · ${r.observed?"Output observed "+stamp(r.observed):"Unverified · check before retrying"}
    <a target="_blank" rel="noreferrer" href="https://preprod.cardanoscan.io/transaction/${r.hash}">${r.hash} ↗</a>
    ${r.consumed?`<details><summary>Consumed references</summary>${r.consumed.join("<br>")}</details>`:""}</div>`).join(""):
    ledger?"<p>No submissions.</p>":"<p>Waiting for ledger data.</p>"
  $("#mode span").textContent="Cardano Preprod · Test ADA"+(networkState.startsWith("Checking") || ledger?"":" · Ledger unavailable")
}
async function refresh() {
  if (refreshing) return refreshing
  refreshing=(async()=>{
    try {
      const config=await call()
      ready=config.ready
      if (!ready) throw Error(config.reason)
      ledger=await call({action:"status"})
      networkState="Connected through Demeter."
      if (waiting && ledger.receipts.some(r=>r.hash===waiting && r.observed)) {
        message("Transaction output observed on Preprod · "+short(waiting))
        waiting=null
      }
    } catch (error) {
      ledger=undefined
      networkState=error.message || "Couldn’t reach the local Preprod server."
    } finally {
      renderNetwork()
      render()
    }
  })()
  try { await refreshing } finally { refreshing=undefined }
}

function renderWallet() {
  providers=walletProviders(window.cardano)
  $("#wallet-title").textContent=connected?"Connected wallet":"Connect wallet"
  $("#wallet-hint").textContent=connected?"Cardano · Test network":"Choose a Cardano wallet set to Preprod."
  $("#account .account-label").textContent=connected?connected.name:"Connect wallet"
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
  if (!providers.some(p=>p.wallet)) $("#wallet-hint").textContent="Open PACT in a browser with a Cardano wallet enabled, and select Preprod in the wallet."
}
function walletDialog() {
  $("#wallet .wallet-error").textContent=""
  renderWallet()
  show("wallet")
}
function disconnect() {
  connected=review=undefined
  if ($("#review").open) $("#review").close()
  renderWallet()
  render()
  redrawPlan()
}
function redrawPlan() {
  const plan=$("#detail[open] .plan")
  if (!plan) return
  const selected=[...plan.querySelectorAll("input:checked")].map(el=>el.value)
  const p=ledger?.plans.find(p=>p.hash===plan.dataset.parent)
  if (!p) { $("#detail").close(); return }
  viewPlan(p)
  for (const input of $("#detail").querySelectorAll("input")) input.checked=selected.includes(input.value)
}
async function connect(button) {
  if (connecting) return
  connecting=true
  const {name,wallet}=providers[Number(button.dataset.provider)]
  for (const row of $("#wallets").querySelectorAll("button")) row.disabled=true
  button.querySelector("small").textContent="Connecting…"
  $("#wallet .wallet-error").textContent=""
  const dialog=$("#wallet")
  const attempt=++connectionAttempt
  try {
    const {session,addr}=await connectTestWallet(wallet)
    if (attempt!==connectionAttempt || !dialog.open) return
    connected={name,session,addr,bech32:cardanoAddressToBech32(addr)}
    dialog.close()
    render()
    redrawPlan()
    message(name+" connected.")
  } catch (error) {
    if (attempt===connectionAttempt) $("#wallet .wallet-error").textContent=error?.message || error?.info || "Wallet access was declined. You can try again."
  } finally {
    connecting=false
    renderWallet()
  }
}
let connectionAttempt=0
$("#wallet").addEventListener("close",()=>{connectionAttempt++})
window.addEventListener("focus",()=>{if ($("#wallet").open && !connecting) renderWallet()})

async function verify() {
  if (!connected) throw Error("Connect a Preprod wallet first.")
  try { await verifyAccount(connected.session,connected.addr) }
  catch (error) { disconnect(); throw error }
}
function create(p) {
  const form=$("#create form")
  form.reset()
  if (p) for (const key of ["title","place","category","price"]) form.elements[key].value=p.terms[key]
  for (const [key,hours] of [["early",48],["late",51],["closes",24]]) {
    const date=new Date(Date.now()+hours*3600000)
    form.elements[key].value=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  if ($("#detail").open) $("#detail").close()
  show("create")
}
async function prepare(data) {
  if (!connected) { walletDialog(); return }
  if (!ledger || !ready) await refresh()
  if (!ledger || (data.action!=="setup" && !ledger.policy)) { show("network"); return }
  await verify()
  message("Checking wallet inputs on Preprod…")
  const utxos=await connected.session.getUtxos()
  review=await call({...data,address:connected.addr,utxos})
  $("#summary").innerHTML=`<p>${esc(review.summary)}</p>
    <p>Network fee <b>${money(review.fee)}</b><br>Collateral at risk on script failure <b>${money(review.collateral)}</b></p>
    ${review.outputs.map(o=>`<p><b>${o.change?"Change":"Output"} · ${money(o.lovelace)}</b><br>${esc(o.address)}</p>`).join("")}
    <details><summary>Unsigned transaction ID</summary>${review.hash}</details>`
  show("review")
}
async function sign() {
  const draft=review
  if (!draft) throw Error("Prepare a fresh transaction.")
  await verify()
  message("Waiting for your wallet signature…")
  const witnesses=await connected.session.signTx(draft.tx,true)
  await verify()
  waiting=draft.hash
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
document.addEventListener("click",async event=>{
  const b=event.target.closest("button")
  if (!b || signing) return
  const {action, save, open, filter:category, use, provider}=b.dataset
  if (provider!==undefined) return connect(b)
  if (save) {
    if (saved.has(save)) saved.delete(save)
    else saved.add(save)
    try { localStorage.setItem("pact:preprod:saved",JSON.stringify([...saved])) } catch {}
    render()
    document.querySelector('[data-save="'+save+'"]')?.focus({preventScroll:true})
    return
  }
  if (category) { filter=category; render(); return }
  if (open) return viewPlan(templatesAndPlans().find(p=>p.id===open))
  if (use) return create(presets.find(p=>p.id===use))
  if (action==="reset") return resetFilters()
  if (action==="cancel") { b.closest("dialog").close(); return }
  if (action==="wallet") return walletDialog()
  if (action==="disconnect") { disconnect(); $("#wallet").close(); message("Wallet disconnected."); return }
  if (action==="copy") {
    try { await navigator.clipboard.writeText(connected.bech32); b.textContent="Copied" }
    catch { message("Select and copy the address shown above.") }
    return
  }
  if (action==="create") return create()
  if (action==="network") { show("network"); return }
  if (action==="refresh") { await refresh(); redrawPlan(); return }
  if (action==="help") return detail("How PACT works",'<h4>Choose your times</h4><p>Pick either session or both. One test ADA deposit covers one seat.</p><h4>Match four people</h4><p>When four people can attend the same time, anyone can review the group payout to the venue wallet.</p><h4>Book or recover</h4><p>If your deposit is still unspent after booking closes, use the same wallet to recover it. This pilot uses test ADA and does not reserve a real venue.</p><button class="primary" data-action="cancel">Got it</button>')
  if (action==="sign") return transaction(sign)
  if (["setup","settle","join","refund"].includes(action)) {
    if (!connected) return walletDialog()
    const plan=b.closest(".plan"), choices=plan?[...plan.querySelectorAll("input:checked")].map(i=>i.value):[]
    if (action==="join" && !choices.length) return message("Select one or both session times.")
    return transaction(()=>prepare({action,choices,parent:plan?.dataset.parent,target:b.dataset.target,slot:b.dataset.slot}))
  }
})
$("#create form").onsubmit=event=>{
  event.preventDefault()
  const terms=Object.fromEntries(new FormData(event.target))
  terms.price=Number(terms.price)
  for (const k of ["early","late","closes"]) terms[k]=Date.parse(terms[k])
  transaction(()=>prepare({action:"create",terms}))
}
for (const d of document.querySelectorAll("dialog")) d.addEventListener("cancel",event=>{if (signing) event.preventDefault()})
$("#review").addEventListener("close",()=>{review=undefined})
$(".search input").oninput=render
$(".sort select").onchange=render
window.addEventListener("hashchange",resetFilters)
$("#sky").innerHTML=panorama()
for (const el of document.querySelectorAll("[data-icon]")) el.innerHTML=icon(el.dataset.icon)
render()
refresh()
setInterval(()=>{
  if (waiting && Date.now()<stopPolling && !signing && !document.hidden && !$("dialog[open]")) refresh()
},15000)
