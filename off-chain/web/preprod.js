import {discoverWallets,connectTestWallet,verifyAccount} from "./wallet.js"
const $=s=>document.querySelector(s)
const esc=x=>String(x).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")
const money=x=>Number(x)/1e6+" tADA"
const stamp=x=>new Date(x).toLocaleString()
const message=s=>{$("#status").textContent=s}
const short=s=>s.slice(0,10)+"…"+s.slice(-8)
let api,address,review,busy=false,ready=false,ledger,waiting,stopPolling=0
async function call(data){
  const res=await fetch("/chain",data?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{})
  const result=await res.json()
  if(!res.ok)throw Error(result.error||"Local server unavailable.")
  return result
}
function wallets(){
  const root=$("#wallets")
  root.replaceChildren()
  const found=discoverWallets(window.cardano)
  if(!found.length)root.textContent="No Cardano extension detected. Enable one and refresh."
  for(const wallet of found){
    const b=document.createElement("button")
    b.className="secondary"
    b.textContent="Connect "+wallet.name
    b.onclick=()=>run(async()=>{
      const {session,addr}=await connectTestWallet(wallet)
      api=session;address=addr
      $("#account").textContent=wallet.name+" · "+short(addr)+" · Test network"
      root.innerHTML='<button data-action="disconnect" class="secondary">Disconnect</button>'
      message("Wallet access approved. Preprod inputs will be verified before signing.")
      if(ready)await refresh()
    })
    root.append(b)
  }
}
function disconnect(){
  api=address=review=undefined
  $("#account").textContent="Choose your Preprod wallet."
  wallets()
  if(ledger)render()
}
async function verify(){
  if(!api)throw Error("Connect a Preprod wallet first.")
  try{await verifyAccount(api,address)}catch(error){disconnect();throw error}
}
async function run(fn){
  if(busy)return
  busy=true
  try{await fn()}catch(e){
    message(e instanceof Error?e.message:"Wallet request declined or unavailable.")
    $("#status").scrollIntoView({block:"center"})
  }finally{busy=false}
}
const button=(action,title,attrs="")=>`<button class="secondary" data-action="${action}" ${attrs} ${api?"":"disabled"}>${title}</button>`
function planCard(p){
  const t=p.terms
  const mine=p.seats.filter(s=>s.owner===address?.slice(2,58))
  const live=p.slots.filter(s=>s.joinable)
  const join=live.length&&!mine.length&&!p.expired
  return `<section class="plan" data-parent="${p.hash}">
    <div class="row"><h3>${esc(t.title)}</h3><b>${t.price} tADA per seat</b></div>
    <p>${esc(t.place)} · ${p.expired?"Closed":"Closes"} ${stamp(t.closes)}</p>
    <details><summary>Verify venue and session references</summary><p>${esc(p.venue)}</p>
      ${p.slots.map(s=>`<p>${s.slot} · ${s.ref}</p>`).join("")}</details>
    ${p.slots.map(s=>`<div class="slot">
      ${join&&s.joinable?`<input type="checkbox" aria-label="Select ${s.slot} session" value="${s.slot}">`:""}
      <span>${stamp(t[s.slot])}<br><small>${!s.open?"Session output spent":p.expired?"Expired":s.roster.length?"Four matched"+(mine.some(m=>s.roster.includes(m.ref))?" · Includes you":""):"Waiting for four"}</small></span>
      ${p.expired&&s.open?button("refund","Recover reserve",'data-target="'+s.ref+'"'):s.open&&s.roster.length?button("settle","Review payout",'data-slot="'+s.slot+'"'):""}</div>`).join("")}
    <p>${p.seats.length} unspent deposit(s) · ${p.seats.filter(s=>s.choices.length===2).length} flexible</p>
    ${join?button("join","Review "+t.price+" tADA deposit"):""}
    ${p.seats.length?`<details ${p.expired?"open":""}><summary>Deposit references and recovery</summary>
      ${p.seats.map(s=>`<p>${mine.includes(s)?"Current key · ":""}${s.choices.join(" or ")} · ${s.ref}</p>
      ${p.expired?button("refund","Recover with owner wallet",'data-target="'+s.ref+'"'):""}`).join("")}</details>`:""}
  </section>`
}
function render(){
  const {policy,escrow,receipts,plans}=ledger
  $("#workspace").hidden=false
  $("#network").innerHTML=policy?`<details><summary>Settings policy and PACT address</summary><p>${policy}</p><p>${esc(escrow)}</p></details>
    ${button("create","Host a pact")}`:
    receipts.some(r=>r.action==="setup")?"Waiting for the Settings output. Check its receipt before proceeding.":
    `<h3>Initialize this pilot</h3><p>The first wallet launches Settings once and controls pausing. Use separate ADA-only inputs for spending and collateral.</p>${button("setup","Review Settings launch")}`
  $("#plans").innerHTML=plans.map(planCard).join("")||(policy?"No sessions here yet. Host a pact to publish two times.":"")
  $("#history").innerHTML=receipts.slice().reverse().map(r=>`<div><b>${esc(r.action)}</b> · ${r.observed?"Output observed "+stamp(r.observed):"Unverified · check before retrying"}
    <a target="_blank" rel="noreferrer" href="https://preprod.cardanoscan.io/transaction/${r.hash}">${r.hash} ↗</a>
    ${r.consumed?`<details><summary>Consumed references</summary>${r.consumed.join("<br>")}</details>`:""}</div>`).join("")||"<p>No submissions.</p>"
}
async function refresh(){
  ledger=await call({action:"status"})
  render()
  if(waiting&&ledger.receipts.some(r=>r.hash===waiting&&r.observed)){
    message("Expected transaction output observed on Preprod · "+waiting)
    waiting=null
  }
}
async function prepare(data){
  await verify()
  message("Verifying wallet inputs and preparing a Preprod transaction…")
  const utxos=await api.getUtxos()
  review=await call({...data,address,utxos})
  $("#summary").innerHTML=`<p>${esc(review.summary)}</p>
    <p>Network fee <b>${money(review.fee)}</b><br>Collateral at risk on script failure <b>${money(review.collateral)}</b></p>
    ${review.outputs.map(o=>`<p><b>${o.change?"Change":"Output"} · ${money(o.lovelace)}</b><br>${esc(o.address)}</p>`).join("")}
    <details><summary>Unsigned transaction ID</summary>${review.hash}</details>`
  $("#review").showModal()
  message("Review prepared. No transaction submitted.")
}
async function sign(){
  const draft=review
  review=undefined
  $("#review").close()
  await verify()
  message("Waiting for wallet signature…")
  const witnesses=await api.signTx(draft.tx,true)
  await verify()
  waiting=draft.hash
  stopPolling=Date.now()+300000
  message("Submitting via Demeter · "+waiting)
  try{
    await call({action:"submit",ticket:draft.ticket,witnesses})
    message("Submitted · Awaiting ledger observation · "+waiting)
  }catch(e){
    message((e instanceof Error?e.message+" ":"")+"Submission unverified. Check this hash before trying again · "+waiting)
  }
  await refresh()
}
$("#refresh").onclick=()=>run(refresh)
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-action]")
  if(!b)return
  const {action,target,slot}=b.dataset
  run(async()=>{
    if(action==="disconnect"){disconnect();message("Wallet disconnected locally.");return}
    if(action==="cancel"){review=undefined;b.closest("dialog").close();return}
    if(action==="create"){$("#create").showModal();return}
    if(action==="sign")return sign()
    const card=b.closest(".plan")
    const choices=card?[...card.querySelectorAll("input:checked")].map(el=>el.value):[]
    if(action==="join"&&!choices.length)throw Error("Select one or both session times.")
    await prepare({action,target,slot,parent:card?.dataset.parent,choices})
  })
})
$("form").onsubmit=e=>{
  e.preventDefault()
  const terms=Object.fromEntries(new FormData(e.target))
  terms.price=Number(terms.price)
  for(const k of ["early","late","closes"])terms[k]=Date.parse(terms[k])
  $("#create").close()
  run(()=>prepare({action:"create",terms}))
}
run(async()=>{
  const config=await call()
  ready=config.ready
  wallets()
  $("#setup").hidden=ready
  $("#reason").textContent=config.reason
  if(!ready){message("Preprod transactions unavailable. No signature requests.");return}
  await refresh()
  message("Preprod ledger reached. Connect a wallet to participate.")
})
setInterval(()=>{if(waiting&&Date.now()<stopPolling&&!busy&&!document.hidden&&!$("dialog[open]"))run(refresh)},15000)
