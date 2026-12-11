import {act, examples, view, sessionPayout} from "../src/plans.ts"
import {matchSessions, openings} from "../src/match.ts"

const $ = id => document.getElementById(id)
const lessons = {
  sailing: ["Flexible deposits", "Two sailings. One open seat on each.", "Three friends can only sail early and three can only sail late. Each seat costs 20 tADA. See what happens when more friends can sail at either time."],
  pickleball: ["Payout and reservation", "Who books the court?", "Three players have pledged for the late game. Take the fourth seat, see where the money goes, then follow the host to the court reservation."],
  pottery: ["Deposit recovery", "What if the class stays small?", "You and one other guest have each pledged 12 tADA for the late workshop. It needs four. Try closing bookings, then reclaim your deposit."],
}

let selected, pickleball, pottery, flexible, roomForPair, closed, courtConfirmed, now
function resetExample(name) {
  if (name==="sailing") { flexible=1; roomForPair=false; return }
  const plans=examples(now)
  if (name==="pickleball") {
    pickleball=plans.find(p=>p.id==="sports")
    courtConfirmed=false
  }
  if (name==="pottery") {
    pottery=plans.find(p=>p.id==="art")
    act(pottery,"you","join",["late"],undefined,now)
    closed=false
  }
}

export function sailingCounts(flexibleCount, roomForPair=false) {
  const offers=[]
  for (const choice of ["early","late"])
    for (let i=0;i<(choice==="late" && roomForPair?2:3);i++) offers.push({ref:choice+i,accepts:[choice]})
  if (flexibleCount===3) {
    const room=openings(offers,["early","late"],4)
    if (Math.max(room.early,room.late)>=2) offers.push({ref:"party",quantity:2,accepts:["early","late"]})
  } else {
    for (let i=0;i<flexibleCount;i++) offers.push({ref:"friend"+i,accepts:["early","late"]})
  }
  const grouped=matchSessions(offers)
  return ["early","late"].map(slot=>grouped[slot].length?4:offers.filter(o=>o.accepts.length===1 && o.accepts[0]===slot).length)

}

function button(action,label) {
  return `<button type="button" class="secondary" data-practice-action="${action}">${label}</button>`
}
function renderInteraction() {
  const target=$("inline-example")
  if (selected==="sailing") {
    $("example-title").textContent=roomForPair?"One seat open early. Two open late.":lessons.sailing[1]
    $("example-description").textContent=roomForPair?"Three guests have pledged for the early sailing and two for the late sailing. Each seat costs 20 tADA.":lessons.sailing[2]
    const outcomes=[
      ["Both boats need one more guest.","Each sailing needs four deposits before anyone can submit a payout."],
      ["The early sailing has a full group.","Your flexible deposit fills the fourth early seat. If it pays for that sailing, the late boat needs another guest."],
      ["Both sailings have a full group.","Each boat has a different fourth guest. Each deposit pays for just one seat."],
    ]
    const [heading,detail]=flexible!==3?outcomes[flexible]:roomForPair?
      ["You can sail late together.","With two late seats open, your single 40 tADA deposit fills both. The early sailing still needs one guest."]:
      ["There’s one seat on each boat.","Your party needs two seats on the same boat. With only one on each, Pledge won’t ask you to fund this deposit."]

    const rows=sailingCounts(flexible,flexible===3 && roomForPair).map((n,i)=>`<div><span>${i?"Late":"Early"}</span><span class="seat-dots" aria-hidden="true">${Array.from({length:4},(_,j)=>'<i class="'+(j<n?(j===3?'flex-seat':'filled'):'')+'"></i>').join("")}</span><b>${n}/4</b></div>`).join("")
    if (!target.querySelector("[name=sample-flex]")) {
      target.innerHTML=`<fieldset class="time-choice"><legend>Who can sail at either time?</legend><div class="time-options">${["No one","1 person","2 separately","2 together"].map((label,i)=>`<label><input type="radio" name="sample-flex" value="${i}" ${i===flexible?"checked":""}><span>${label}</span></label>`).join("")}</div></fieldset><div id="sample-result" aria-live="polite"></div>`
    }
    $("sample-result").innerHTML=`<div class="sample-rosters">${rows}</div><h3>${heading}</h3><p>${detail}</p>${flexible===3?button("pair-room",roomForPair?"Try one seat on each boat":"Try two open seats on the late boat"):""}`
    return
  }
  const court=selected==="pickleball"
  const plan=court?pickleball:pottery
  const progress=view(plan,"you",!court && closed?plan.closes:now)
  let heading,detail,action
  if (court) {
    const late=progress.sessions.find(s=>s.slot==="late")
    if (late.settled) {
      const {fee,host,withReserve}=sessionPayout(plan.price)
      heading=courtConfirmed?"The host has shared the court confirmation.":"The host has been paid. The court still needs a reservation."
      detail=courtConfirmed?"In this example, the host booked the late court with the venue and sent the players their confirmation. That last step happens outside Pledge.":
        `Of the 20 tADA pledged, ${host.toFixed(2)} goes to the host and ${fee.toFixed(2)} to Pledge. The host also gets the 3 tADA reserve back, for ${withReserve.toFixed(2)} tADA in total. The host can now contact the venue.`
      action=courtConfirmed?button("reset","Try again"):button("confirm-court","Simulate the host sharing a reservation")
    } else {
      heading=late.ready?"Four players pledged. The payout is ready.":"One late seat is open."
      detail=late.ready?"All 20 tADA are still locked. Someone must sign and submit the payout before the deadline to pay the host.":"Pledge 5 tADA to cover your share of the late game."
      action=late.ready?button("settle","Simulate payout"):button("join","Simulate a 5 tADA pledge")
    }
  } else {
    heading=progress.refunded?"Your 12 tADA is back.":closed?"Bookings have closed.":"Your deposit is committed."
    detail=progress.refunded?"You recovered the full simulated deposit. Pledge charges no protocol fee on recovery.":closed?"The class didn’t fill. You can now claim your unspent 12 tADA.":"The class is still two people short. Your deposit stays committed until payout or the deadline."
    action=progress.refunded?button("reset","Try again"):closed?button("refund","Simulate recovery"):button("close","Simulate the deadline")
  }
  target.innerHTML=`<div class="practice-result"><h3 tabindex="-1">${heading}</h3><p>${detail}</p>${action}</div>`
}

export function selectExample(name) {
  if (!Object.hasOwn(lessons,name)) return
  selected=name
  for (const el of $("examples").querySelectorAll("[data-example]")) el.setAttribute("aria-pressed",String(el.dataset.example===name))
  const [topic,heading,description]=lessons[name]
  $("example-context").textContent=topic+" · Simulation"
  $("example-title").textContent=heading
  $("example-description").textContent=description
  renderInteraction()
}

export function initExamples() {
  now=Date.now()
  for (const name of Object.keys(lessons)) resetExample(name)
  $("examples").addEventListener("change",event=>{
    if (event.target.name==="sample-flex") { flexible=Number(event.target.value); roomForPair=false; renderInteraction() }
  })
  $("examples").addEventListener("click",event=>{
    const control=event.target.closest("button")
    if (!control) return
    if (control.dataset.example) return selectExample(control.dataset.example)
    switch (control.dataset.practiceAction) {
      case "pair-room": roomForPair=!roomForPair; renderInteraction(); $("sample-result h3").setAttribute("tabindex","-1"); $("sample-result h3").focus({preventScroll:true}); return
      case "join": act(pickleball,"you","join",["late"],undefined,now); break
      case "settle": act(pickleball,"demo","settle",["late"],view(pickleball,"demo",now).version,now); break
      case "confirm-court":
        if (selected==="pickleball" && pickleball.settled.late) courtConfirmed=true
        break
      case "close": closed=true; break
      case "refund": act(pottery,"you","refund",[],undefined,pottery.closes); break
      case "reset": resetExample(selected); break
      default: return
    }
    renderInteraction()
    $("inline-example").querySelector("h3").focus({preventScroll:true})
  })
  selectExample("sailing")
}
