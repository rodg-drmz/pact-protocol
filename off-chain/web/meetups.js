import {meetupCurrency} from "../src/meetup-currency.ts"
import {meetupScheduleIssue} from "../src/meetup-schedule.ts"
export const meetupTemplate = {
  id:"template-meetup", template:true,
  terms:{kind:"meetup",category:"Learning",title:"San Diego Meetup",place:"San Diego",price:10,capacity:30,threshold:"attendance",target:20}
}
export const isMeetup = p => p?.terms?.kind==="meetup"
const phases={confirmable:"Ready for host confirmation",returnable:"Ready to refund everyone",
  confirmed:"Paid to host",cancelled:"Cancelled · funds returned",returned:"Funds returned",unavailable:"Checking on-chain status"}

export function meetupProgress(p) {
  const t=p.terms, seats=t.threshold==="attendance", value=seats?p.seats:p.gross/1e6
  const unit=seats?"seats":meetupCurrency(t)
  const status=p.phase==="open"?(p.qualifies?"Goal reached · registration open":(t.target-value)+" more "+unit+" needed"):phases[p.phase]
  return `<div class="meetup-progress"><div><b>${value} / ${t.target} ${unit}</b><span>${status}</span></div>
    <progress aria-label="Meetup goal" value="${Math.min(value,t.target)}" max="${t.target}"></progress>
    <small>${p.seats} of ${t.capacity} seats pledged · ${p.gross/1e6} ${meetupCurrency(t)} pledged</small></div>`
}

export function meetupDetails(p,connected,{esc,stamp,inviteControls,contract}) {
  const t=p.terms,open=p.phase==="open",remaining=t.capacity-p.seats
  const host=connected?.addr.slice(2,58)===p.hostKey
  const entries=p.entries.filter(e=>e.address===connected?.bech32)
  const closed=["cancelled","returned","confirmed"].includes(p.phase)
  const canSponsor=open && p.sponsors<10
  const status=p.phase==="confirmed"?"The host received the payout and handles the venue booking and any later refunds.":
    ["cancelled","returned"].includes(p.phase)?"The closing transaction returned every contribution to its original wallet.":
    p.phase==="returnable"?"The deadline passed. Any funded wallet can return everyone’s contributions in one transaction.":
    "The host can cancel before payout and return everyone’s funds in one transaction. Pledge earns 1% only if the host confirms."
  return `<section class="plan meetup-detail" data-parent="${p.hash}">
    <p class="location">${esc(t.place)} · ${stamp(t.early)} · ${t.price} ${meetupCurrency(t)} per seat</p>
    ${open?inviteControls(p):""}${meetupProgress(p)}
    <p>Registration closes ${stamp(t.closes)}. The host has until ${stamp(t.confirmBy)} to confirm.</p>
    ${t.currency==="tUSDM" && !closed?'<p>Each seat pledge or sponsorship includes 2 refundable tADA. Your wallet receives that ADA back on payout or refund. <a class="text-link" href="https://tusdm.moneta.global/" target="_blank" rel="noreferrer">Get test USDM ↗</a></p>':""}
    ${entries.length?`<p class="my-deposit"><b>Your pledge · ${entries.reduce((s,e)=>s+e.amount,0)/1e6} ${meetupCurrency(t)}</b><span>${entries.reduce((s,e)=>s+e.seats,0)} seats · ${closed?phases[p.phase]:"Held for this Meetup"}</span></p>`:""}
    ${open && remaining>0?`<form class="meetup-contribution" data-contribution="seats"><label>Seats for your party
      <select name="quantity">${Array.from({length:remaining},(_,i)=>`<option value="${i+1}">${i+1}</option>`).join("")}</select></label>
      <button class="primary" type="submit">Review seat pledge</button></form>`:""}
    ${canSponsor?`<details class="meetup-sponsor"><summary>Support without attending</summary><form class="meetup-contribution" data-contribution="sponsor">
      <label>Support in ${meetupCurrency(t)}<input name="support" type="number" min="5" max="10000" step="1" value="10" required></label>
      <button type="submit" class="secondary">Review sponsorship</button></form><p>Sponsorship helps fund the Meetup and reserves no seats.</p></details>`:""}
    <p>${status}</p>
    ${host&&p.phase==="confirmable"?'<button class="primary" data-action="meetupConfirm">Review host payout</button>':""}
    ${host&&p.stateRef?'<button class="secondary" data-action="meetupCancel">Cancel Meetup &amp; refund everyone</button>':""}
    ${p.phase==="returnable"?'<button class="primary" data-action="meetupReturn">Review everyone’s refunds</button>':""}
    ${!connected && !closed?'<button class="quiet" data-action="wallet">Connect wallet</button>':""}
    <a class="text-link" href="https://preprod.cardanoscan.io/transaction/${p.receipt??p.hash}" target="_blank" rel="noreferrer">${p.receipt?"View closing receipt":"View Meetup launch"} ↗</a>
    ${contract?`<a class="text-link" href="https://preprod.cardanoscan.io/address/${esc(contract)}" target="_blank" rel="noreferrer">Meetup contract ↗</a>`:""}
    <button class="quiet refresh-availability" data-action="refresh">Refresh availability</button></section>`
}

export function updateMeetupForm(form, resetCapacity=false) {
  const e=form.elements, meetup=e.kind.value==="meetup"
  for(const label of form.querySelectorAll("[data-for-mode]")) {
    const active=label.dataset.forMode===(meetup?"meetup":"flexible")
    label.hidden=!active
    for(const control of label.querySelectorAll("input,select")) control.disabled=!active
  }
  form.querySelector("[data-capacity-label]").textContent=meetup?"Maximum seats":"Seats per session"
  form.querySelector("[data-first-label]").textContent=meetup?"Meetup date · local time":"First session · local time"
  e.capacity.min=meetup?1:2
  e.capacity.max=meetup?30:12
  if(resetCapacity) e.capacity.value=meetup?30:4
  const currency=meetup?e.currency.value:"tADA"
  form.querySelector("[data-price-label]").textContent="Deposit per seat in "+currency
  const attendance=e.threshold.value==="attendance"
  form.querySelector("[data-target-label]").textContent=attendance?"Minimum seats to go ahead":"Funding goal in "+currency
  e.target.min=attendance?1:5
  e.target.max=attendance?e.capacity.value:100000
  form.querySelector("#capacity-hint").textContent=meetup?"Registration stays open after the goal is reached. The seat limit is fixed once published.":"Choose 2–12 seats. Each session can pay out when that many deposits match."
}

export function updateMeetupSchedule(form) {
  const e=form.elements, hint=form.querySelector("#meetup-schedule-hint")
  const schedule={closes:Date.parse(e.closes.value),confirmBy:Date.parse(e.confirmBy.value),early:Date.parse(e.early.value)}
  const active=e.kind.value==="meetup"
  const issue=active && Object.values(schedule).every(Number.isFinite) ? meetupScheduleIssue(schedule,Date.now()) : undefined
  let message=issue?.message || "Once bookings close, you have until the confirmation deadline to sign the payout. If that deadline passes, anyone can trigger refunds."
  if (issue?.earliest) message+=" Earliest deadline: "+new Date(issue.earliest).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})+"."
  for (const field of Object.keys(schedule)) {
    const invalid=issue?.field===field
    e[field].setCustomValidity(invalid?message:"")
    if (invalid) e[field].setAttribute("aria-invalid","true")
    else e[field].removeAttribute("aria-invalid")
  }
  hint.hidden=!active
  hint.textContent=active?message:""
  hint.classList.toggle("invalid",!!issue)
}
