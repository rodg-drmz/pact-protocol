// Original vector scenes. Seeded details stay in place across renders.
const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join("")
const rand=i=>Math.abs(Math.sin(i*345.32+53)*852.46)%1
const path=(d,c,attr="")=>`<path d="${d}" fill="${c}" ${attr}/>`
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
const group=(transform,html)=>`<g transform="${transform}">${html}</g>`
const rect=(x,y,w,h,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`
const gradient=(id,colors,x=0)=>`<linearGradient id="${id}" x2="${x}" y2="${1-x}">${colors.split(" ").map((c,i,a)=>`<stop offset="${i/(a.length-1)}" stop-color="#${c}"/>`).join("")}</linearGradient>`
const sky=(id,colors,w=600,h=260)=>gradient(id,colors)+rect(0,0,w,h,`url(#${id})`)
const stars=(x,w,h)=>repeat(78,i=>{
  const a=x+rand(i)*w,b=rand(i+79)*h
  return i%10?dot(a,b,rand(i+3)+.25,"#fff9"):group(`translate(${a} ${b})`,path("M0 -5Q0 0 4 0Q0 0 0 5Q0 0 -4 0Q0 0 0 -5","#fff"))
})
const palm=(x,y,s,c)=>group(`translate(${x} ${y}) scale(${s})`,
  path("M-9 215Q12 84 -1 0H3Q19 85 6 215Z",c)+
  [-50,-17,11,36,64].map((angle,i)=>repeat(2,j=>group(`scale(${j?1:-1} 1) rotate(${angle}) scale(${.7+rand(i+j)*.45})`,
    path("M0 0Q43 -44 98 12Q81 2 70 3L65 -4L66 3L55 0L51 -8L51 0L45 -1L40 -8L41 0L29 -3L24 -8L25 -2Z",c)))).join(""))
const ripples=(x,y,w,h,c,n)=>repeat(n,i=>rect(x+rand(i)*w,y+rand(i+6)*h,2+rand(i+9)*28,rand(i+8)*2+.6,c))
const boat=(x,y,s,c,l)=>group(`translate(${x} ${y}) scale(${s})`,
  path("M0 0H120L104 12H15ZM56 -131H58V1H56Z",c)+path("M52 -124L52 -7H3Q26 -57 52 -124",l)+path("M63 -111Q98 -60 108 -9L63 -8Z",c))
const birds=(x,y)=>repeat(4,i=>group(`translate(${x+rand(i)*100} ${y+rand(i+1)*40}) scale(${rand(i+3)*.55+.4}) rotate(-10)`,path("M-16 -6Q-6 -6 0 0Q7 -9 17 -7Q8 -6 0 4Q-4 -2 -16 -6","#331855")))
function city(){
  return repeat(30,i=>{
    const x=540+i*19,h=10+rand(i)*96*Math.sin(i/29*Math.PI)**2
    return group(`translate(${x} ${224-h})`,rect(0,0,21,h,"#52277c")+rect(0,0,5,h,"#b24b99")+rect(6,-5,12,5,"#562679")+
      repeat(Math.floor(h/7),k=>rect(9,4+k*7,rand(k+i)*10,2,k%3?"#fa98ac":"#ce67a2")))
  })
}
export function panorama(){
  return `<svg viewBox="0 0 1280 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">`+
    sky("dusk","382474 8841cf f279bb ffb181",1280,222)+stars(320,960,137)+
    path("M580 82L711 16L583 84M1030 69L1117 22L1032 71","#ffefff77")+
    gradient("solar","fff3b1 ff9c87")+dot(926,161,71,"url(#solar)")+
    path("M588 159l144 -6 48 5 -105 3M989 148l150 -10 97 4 -210 8M795 125l52 -4 39 4Z","#ffb1c7aa")+
    path("M0 190L621 145L755 186L812 174L915 203L1002 171L1050 174L1210 138L1280 166V226H0Z","#a550a4")+
    city()+path("M714 224L714 159L724 159L728 147L741 147L745 224M748 224V129L754 124L754 112L760 112V125L769 129V224M778 224V169H804V224M834 224L835 184L844 177H855V224","#32185e")+
    group("translate(0 221)",sky("water","df70b6 763cb7 362078",1280,80))+
    ripples(360,224,890,70,"#e898ff66",167)+ripples(865,223,104,68,"#ffcf9dbb",58)+
    path("M487 192Q625 192 755 221L755 225Q630 202 488 200M581 197H589V230H581M652 203H660V230H652","#331961")+
    boat(884,249,.34,"#341652","#ffe8cf")+boat(1012,238,.19,"#41195b","#ffdfcf")+birds(907,121)+
    path("M956 300Q1011 272 1080 272L1120 252L1182 245L1225 211L1280 190V300","#29134e")+
    palm(1095,155,.58,"#351758")+palm(1269,109,.83,"#2a1249")+
    palm(1176,66,1.1,"#1e103f")+palm(1218,142,.77,"#20103e")+
    path("M1007 300L1100 279L1144 256L1177 261L1235 214L1280 217V300","#1b0e36")+
    repeat(85,i=>dot(1085+rand(i)*210,295-rand(i)*16-(rand(i)*210)*.31,rand(i+1)*11,"#1b0e36"))+
    `<linearGradient id="fade"><stop stop-color="#25144c"/><stop offset=".33" stop-color="#32165a"/><stop offset=".63" stop-color="#4d1c80" stop-opacity="0"/></linearGradient>`+
    rect(0,0,1280,300,"url(#fade)")+"</svg>"
}
function court(){
  return sky("court","342c9e 8379fc")+path("M0 0H355L0 241M600 66L338 260H600","#6337cc")+
    path("M0 221L323 0H342L0 235M252 260L600 2V17L271 260M175 113L443 116L432 124L163 121","#c8c4ff")+
    group("translate(340 126) rotate(38)",
      rect(-17,80,35,148,"#130d42")+rect(-12,80,24,148,"#f6dfff")+
      repeat(11,i=>rect(-13,96+9*i,27,2,"#9179cb"))+
      `<rect x="-77" y="-114" width="155" height="212" rx="49" fill="#1b0e4c" stroke="#160d43" stroke-width="8"/>
      <rect x="-76" y="-122" width="152" height="209" rx="47" fill="#302058" stroke="#dccdff" stroke-width="5"/>`+
      path("M-72 2L74 -84V-55L-71 31M-69 43L74 -41V-35L-66 49","#ad80ff")+
      path("M-57 58L74 -20V-15L-54 63","#f4bcff"))+
    `<ellipse cx="189" cy="201" rx="54" ry="13" fill="#22145677"/>`+
    gradient("lime","ffffa0 e2fc3e a0be19")+dot(203,141,45,"url(#lime)")+
    [[0,0],[26,-6],[-24,10],[6,25],[-14,-23],[13,-29],[29,17],[-35,-10],[-16,32]].map(([x,y])=>dot(203+x,141+y,6,"#768815")).join("")
}
function sailing(){
  return sky("sea","16649f 58cfde ffd8a1",600,180)+dot(383,112,58,"#fff5c7")+
    path("M0 119L71 98L198 140L271 158L465 150L574 106L600 111V201H0","#3582a0")+
    path("M0 140L167 170L447 162L600 127V187H0","#22567b")+
    group("translate(0 174)",sky("bay","38c9d7 145898",600,90))+
    ripples(0,177,590,83,"#a6ffff88",130)+ripples(337,177,85,78,"#fff8b8",34)+
    boat(370,189,.31,"#164673","#fff3df")+boat(209,205,1.33,"#133768","#fff6e2")+
    path("M300 80Q340 142 347 187H300","#ff8660")+birds(364,42)+palm(42,90,.84,"#162d56")
}
function pottery(){
  return sky("studio","d65757 ffad78")+dot(319,155,144,"#ffca90")+
    path("M0 205L600 174V260H0","#b34244")+path("M0 214L454 260H90L0 240","#832839")+
    repeat(9,i=>group(`translate(392 197) rotate(${i*12-45})`,path("M0 0Q-24 -126 0 -172Q25 -109 0 0",i%2?"#6b3345":"#923849")))+
    gradient("clay","973544 f78152 ffa96a c14632 722439",1)+
    `<circle cx="178" cy="145" r="40" fill="none" stroke="#822338" stroke-width="15"/>`+
    path("M204 58H272Q255 92 292 124Q340 174 279 223H197Q143 180 186 127Q222 97 204 58","url(#clay)")+
    `<ellipse cx="238" cy="58" rx="35" ry="7" fill="#752436" stroke="#ffae79" stroke-width="5"/>`+
    path("M175 147Q232 167 303 147L307 156Q244 178 171 156M174 183Q236 206 305 183L302 191Q236 214 177 191","#ffe1ad")+
    path("M305 145Q350 131 341 97H414Q404 132 452 149Q487 192 438 233H313Q270 190 305 145","#582543")+
    repeat(11,i=>path(`M${302+i*14} 154q6 38 0 60l-3 1Z`,"#fc9369"))+
    path("M0 0L105 0L0 193M600 89L495 260H600","#6e223955")
}
function other(kind,id){
  if(kind==="Music")return sky(id,"4e207d ed5294")+stars(0,600,260)+
    group("translate(294 141) rotate(55)",dot(0,45,95,"#ffac5e")+dot(0,-39,70,"#ffac5e")+rect(-20,-340,40,315,"#401945")+
    dot(0,0,36,"#8d284d")+dot(0,0,29,"#35153e")+rect(-29,68,58,11,"#391542")+repeat(6,i=>rect(i*5-13,-320,1.6,392,"#fff1c3")))
  if(kind==="Food")return sky(id,"ad2c45 f1784e")+dot(300,143,151,"#fff4dc")+dot(300,143,117,"#f6c996")+
    repeat(28,i=>group(`translate(${300+rand(i)*95-48} ${143+rand(i+1)*85-42}) rotate(${i*71})`,`<ellipse rx="57" ry="25" fill="none" stroke="${i%2?"#ffb122":"#ffe684"}" stroke-width="7"/>`))+
    repeat(9,i=>dot(220+rand(i)*165,61+rand(i+2)*162,13,"#cb3d31"))+path("M286 138Q218 148 234 81Q294 88 286 138M290 138Q349 129 340 80Q289 72 290 138","#267453")
  return sky(id,"28204d 913fb8")+stars(0,600,260)+
    rect(161,45,278,169,"#d9b0ff")+rect(170,54,260,149,"#191438")+
    repeat(8,i=>rect(198+i%3*18,78+i*14,44+rand(i)*105,6,["#ed85fe","#ffb383","#82f9df"][i%3]))+
    path("M161 210H439L489 234H111Z","#ede4ff")
}
export function scene(kind,id){
  return '<svg viewBox="0 0 600 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">'+
    (kind==="Sports"?court():kind==="Art"?pottery():kind==="Outdoors"?sailing():other(kind,"bg"))
      .replace(/id="/g,'id="i'+id).replace(/url\(#/g,'url(#i'+id)+'</svg>'
}

const icons = {
  pin:"M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  plus:"M12 4v16M4 12h16", arrow:"M4 12h16m-6-6 6 6-6 6",
  search:"M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5",
  sort:"M7 21V3L3 7m14-4v18l4-4M7 3l4 4m6 14-4-4",
  bookmark:"M5 4q0-1 1-1h12q1 0 1 1v17l-7-5-7 5Z",
  calendar:"M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3M3 10h18M8 3v4m8-4v4",
  group:"M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 20a8 7 0 0 1 16 0M17 4q7 4 0 8m2 2q3 1 3 5",
  close:"M5 5l14 14M5 19 19 5",
  settlement:"M3 6h18v13H3zM3 10h18m-11 5 2 2 4-4",
  All:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  Sports:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12Q12 12 12 2m0 20q0-10 10-10",
  Outdoors:"M2 20l8-16 8 16H2m11-10 3-4 7 14h-5M7 10l3 2 3-2",
  Art:"M12 2a10 10 0 1 0 0 20c4 0-2-7 4-7 9 0 7-13-4-13M6 12h1m1-5h1m4-1h1m2 4h1",
  Music:"M9 17V5l12-2v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0m12-2a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0",
  Food:"M3 3v6q4 5 8 0V3M7 3v18M20 21V3q-5 3-5 11h5",
  Learning:"M2 9l10-5 10 5-10 5ZM6 11v6q6 5 12 0v-6m4-2v7"
}
export const icon = k => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`
export const categories=Object.keys(icons).slice(-7)
