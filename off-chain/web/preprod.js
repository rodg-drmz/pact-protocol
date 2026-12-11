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
const userOwns = p => connected && !p.template && (p.venue===connected.bech32 || [...p.seats,...(p.pastSeats||[])].some(s=>s.owner===connected.addr.slice(2,58)))
const tab = () => ({"#mine":"mine","#saved":"saved"}[location.hash] || "discover")
const seatCount = p => p.seats?.length || 0

const sessionName = {early:"Early", late:"Late"}
const choiceLabel = {early:"Early only",late:"Late only",either:"Either time"}
const choiceOf = choices => choices.length===2 ? "either" : choices[0]

// Only count a flexible deposit in a session when the matcher assigns it,
// or when only one of its approved sessions is still open.
export function sessionProgress(plan, receipts=[]) {
  const open=new Set(plan.slots.filter(s=>s.open).map(s=>s.slot))
  const matched=new Set(plan.slots.flatMap(s=>s.open?s.roster:[]))
  const single={early:0,late:0}
  let flexible=0
  for (const seat of plan.seats) {
    if (matched.has(seat.ref)) continue
    const available=seat.choices.filter(slot=>open.has(slot))
    if (available.length===1) single[available[0]]++
    if (available.length===2) flexible++
  }
  const sessions=plan.slots.map(slot=>{
    const receipt=receipts.find(r=>r.parent===plan.hash && r.observed && r.consumed?.includes(slot.ref))
    let count=Math.min(4, single[slot.slot]+slot.roster.length)
    const remaining=4-count
    let status=flexible ? remaining+(remaining===1?" seat open":" seats open") : remaining+" more needed"
    if (!slot.open) {
      count=receipt?.action==="settle"?4:0
      status=receipt?.action==="settle"?"Paid to host":receipt?.action==="refund"?"Reserve returned":"Closed"
    } else if (plan.expired) {
      status="Booking closed"
    } else if (slot.roster.length===4) {
      status="Ready for payout"
    }
    return {...slot,count,status}
  })
  return {sessions,flexible}
}

function progressRows(p,full=false) {
  const {sessions,flexible}=sessionProgress(p,ledger?.receipts)
  const mine=p.seats.find(s=>s.owner===connected?.addr.slice(2,58))
  const isHost=connected?.bech32===p.venue
  return `<div class="session-progress">${sessions.map(s=>{
    const matched=full && !p.expired && mine && s.roster.includes(mine.ref)
    const time=full?stamp(p.terms[s.slot]):new Date(p.terms[s.slot]).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"})
    const payout=full && s.open && !p.expired && s.roster.length===4
    const recover=full && isHost && s.open && p.expired
    return `<div class="progress-line"><span class="session-label">${sessionName[s.slot]} <small>${time}</small></span>
      <span class="count-track"><span class="seat-dots" aria-hidden="true">${Array.from({length:4},(_,i)=>'<i class="'+(i<s.count?'filled':'')+'"></i>').join("")}</span>
      <b>${s.count}/4</b></span><span class="session-status">${s.status}${matched?" · Includes you":""}</span>
      ${payout?`<button class="quiet" data-action="settle" data-slot="${s.slot}">Review payout</button>`:""}
      ${recover?`<button class="quiet" data-action="refund" data-target="${s.ref}">Recover 3 tADA reserve</button>`:""}</div>`
  }).join("")}
    ${flexible && !p.expired?`<div class="flex-pool">${flexible} flexible deposit${flexible===1?"":"s"} awaiting a group</div>`:""}
  </div>`
}

function card(p,featured=false) {
  const {title, category, place, price, early, late}=p.terms
  const dateText=p.template?"Choose two session times":day(early)+(day(early)===day(late)?"":" / "+day(late))
  return `<article class="${featured?"featured-pact":""}">
    <div class="cover">${scene(category,p.id)}<span class="badge">${p.template?"Template":"Preprod pact"} · ${esc(category)}</span>
      <button class="save" data-save="${p.id}" aria-label="Save ${esc(title)}" aria-pressed="${saved.has(p.id)}">${icon("bookmark")}</button></div>
    <div class="info"><div class="row"><h3><button data-open="${p.id}">${esc(title)}</button></h3><strong>${price} <small>tADA / seat</small></strong></div>
    <p>${icon("pin")}${esc(place)}</p><p>${icon("calendar")}${dateText}</p>
    ${p.template?'<div class="foot">'+icon("group")+'Host this activity'+icon("arrow")+'</div>':progressRows(p)+'<div class="view-sessions">View sessions '+icon("arrow")+'</div>'}
    </div></article>`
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
  const published=list.filter(p=>!p.template), templates=list.filter(p=>p.template)
  const templateHeading=view==="discover" && templates.length?'<h3 class="grid-heading">Host from a template</h3>':""
  $("#results").innerHTML=published.map(p=>card(p,view==="discover" && published.length===1)).join("") +
    templateHeading + templates.map(p=>card(p)).join("") || '<div class="empty">'+empty+'</div>'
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
  const mine=p.seats.find(s=>s.owner===connected?.addr.slice(2,58))
  const previous=p.pastSeats?.find(s=>s.owner===connected?.addr.slice(2,58))
  const allowed=p.slots.filter(s=>s.joinable).map(s=>s.slot)
  const canJoin=allowed.length>0 && !mine && !previous && !p.expired
  const choices=allowed.length===2?[...allowed,"either"]:allowed
  const depositState=mine?`<div class="my-deposit"><b>Your ${t.price} tADA deposit</b><span>${choiceLabel[choiceOf(mine.choices)]} · ${p.expired?"Available to recover":"Funded on Preprod"}</span>
    ${p.expired?`<button class="secondary" data-action="refund" data-target="${mine.ref}">Review deposit recovery</button>`:""}
    <a href="https://preprod.cardanoscan.io/transaction/${mine.ref.split("#")[0]}" target="_blank" rel="noreferrer">View deposit receipt ↗</a></div>`:previous?
    `<div class="my-deposit"><b>Your ${t.price} tADA deposit</b><span>${previous.outcome==="refund"?"Returned to your wallet":previous.session?"Paid for the "+previous.session+" session":"Deposit spent · outcome unverified"}</span>
    ${previous.receipt?`<a href="https://preprod.cardanoscan.io/transaction/${previous.receipt}" target="_blank" rel="noreferrer">View receipt ↗</a>`:""}</div>`:""
  detail(t.title,`<section class="plan" data-parent="${p.hash}">${where}${depositState}
    ${progressRows(p,true)}
    <p class="booking-rule">Each time needs its own group of four. Both can fill if eight separate deposits cover the two groups.</p>
    ${canJoin?`<fieldset class="time-choice"><legend>When can you go?</legend>
      <div class="time-options">${choices.map(choice=>`<label><input type="radio" name="availability" value="${choice}"><span>${choiceLabel[choice]}</span></label>`).join("")}</div>
      </fieldset>
      <p class="choice-summary" aria-live="polite">Choose your availability to review one ${t.price} tADA deposit.</p>
      <button class="primary" data-action="join" disabled>${connected?"Review "+t.price+" tADA deposit":"Connect wallet to join"}</button>`:""}
    ${p.expired && !connected && (p.seats.length || p.slots.some(s=>s.open))?'<button class="secondary" data-action="wallet">Connect wallet to check recovery</button>':""}
    <p class="close-time">Booking ${p.expired?"closed":"closes"} ${stamp(t.closes)}. You can reclaim an unspent deposit after that time with the wallet that funded it.</p>
    <button class="quiet refresh-availability" data-action="refresh">Refresh availability</button>
    <details><summary>On-chain references</summary><p>Venue · ${esc(p.venue)}</p>${p.slots.map(s=>`<p>${sessionName[s.slot]} · ${s.ref}</p>`).join("")}
      ${p.seats.map(s=>`<p>${choiceLabel[choiceOf(s.choices)]} · ${s.ref}</p>`).join("")}</details></section>`, cover)
}

function updateChoice(plan) {
  const choice=plan.querySelector("input[name=availability]:checked")?.value
  const button=plan.querySelector('[data-action="join"]')
  if (!button) return
  button.disabled=!choice
  if (!choice) return
  const p=ledger?.plans.find(p=>p.hash===plan.dataset.parent)
  if (!p) return
  plan.querySelector(".choice-summary").textContent=choice==="either"?
    `One ${p.terms.price} tADA deposit can book either time. Once it pays for one seat, the other group can’t use it.`:
    `One ${p.terms.price} tADA deposit can book the ${choice} session only.`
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
      networkState="Connected through Demeter."
      if (waiting && ledger.receipts.some(r=>r.hash===waiting && r.observed)) {
        message("Transaction output observed on Preprod · "+short(waiting))
        waiting=null
        try { sessionStorage.removeItem("pact:pending-tx") } catch {}
      }
    } catch (error) {
      ledger=undefined
      networkState=error.message || "Couldn’t reach the local Preprod server."
    } finally {
      renderNetwork()
      if (JSON.stringify(ledger)!==before) render()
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
  const updated=$("#detail .plan")
  for (const input of updated.querySelectorAll("input")) input.checked=selected.includes(input.value)
  updateChoice(updated)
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


async function verify() {
  if (!connected) throw Error("Connect a Preprod wallet first.")
  try { await verifyAccount(connected.session,connected.addr) }
  catch (error) { disconnect(); throw error }
}
function hostPayout() {
  const price=$("#create form").elements.price
  $("#host-payout").textContent=price.value && price.validity.valid?
    `For each group that settles, your wallet receives ${4*Number(price.value)} tADA from four seats plus its 3 tADA reserve. The protocol fee is 0 tADA.`:""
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
  hostPayout()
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
  const plan=ledger.plans.find(p=>p.hash===data.parent)
  const isJoin=data.action==="join" && plan
  $("#review-title").textContent=isJoin?"Review your deposit":"Review on Preprod"
  $("#summary").innerHTML=`${isJoin?`<div class="my-deposit"><b>${esc(plan.terms.title)} · ${plan.terms.price} tADA</b>
    <span>${choiceLabel[choiceOf(data.choices)]} · One seat</span></div>
    <p>${data.choices.length===2?"Either approved time can use this deposit once.":"Only the "+data.choices[0]+" group can use this deposit."} Four compatible deposits must settle together before ${stamp(plan.terms.closes)}.</p>
    <details><summary>Verify transaction terms</summary><p>${esc(review.summary)}</p></details>`:`<p>${esc(review.summary)}</p>`}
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
  try { sessionStorage.setItem("pact:pending-tx",waiting) } catch {}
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
function start() {
  try {
    const hash=sessionStorage.getItem("pact:pending-tx")
    if (hash && /^[0-9a-f]{64}$/.test(hash)) {
      waiting=hash
      stopPolling=Date.now()+300000
      renderNetwork()
    }
  } catch {}
  $("#wallet").addEventListener("close",()=>{connectionAttempt++})
  window.addEventListener("focus",()=>{if ($("#wallet").open && !connecting) renderWallet()})
  $("#detail").addEventListener("change",event=>{
    if (event.target.name==="availability") updateChoice(event.target.closest(".plan"))
  })
  $("#create [name=price]").addEventListener("input",hostPayout)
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
    if (action==="help") return detail("How PACT works",'<h4>Choose your times</h4><p>Choose Early only, Late only, or Either time. One deposit can pay for one seat.</p><h4>Match four people</h4><p>Each session needs four compatible deposits. Both sessions can pay out if each has its own set of four. A flexible deposit can appear in only one payout.</p><h4>Book or recover</h4><p>If your deposit is still unspent after booking closes, use the same wallet to recover it. This pilot uses test ADA and does not reserve a real venue.</p><button class="primary" data-action="cancel">Got it</button>')
    if (action==="sign") return transaction(sign)
    if (["setup","settle","join","refund"].includes(action)) {
      if (!connected) return walletDialog()
      const plan=b.closest(".plan")
      const choice=plan?.querySelector("input[name=availability]:checked")?.value
      const choices=choice==="either"?["early","late"]:choice?[choice]:[]
      if (action==="join" && !choices.length) return message("Choose your availability first.")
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
    if (!document.hidden && !signing && !$("dialog[open]")) refresh()
  },60000)
  setInterval(()=>{
    if (waiting && Date.now()<stopPolling && !signing && !document.hidden && !$("dialog[open]")) refresh()
  },15000)
}
if (typeof document!=="undefined") start()
