import type {Pilot} from "./preprod.js";

type References=ReturnType<Pilot["verification"]>;
type Example=NonNullable<References>["current"];
const explorer="https://preprod.cardanoscan.io";
const repo="https://github.com/rodg-drmz/pledge-protocol";
const escape=(value:string)=>value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");

function explorerLink(kind:"address"|"tokenPolicy"|"transaction",value:string,label=value){
  return `<a href="${explorer}/${kind}/${encodeURIComponent(value)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;
}

function journey(sample:Example,earlier:boolean){
  if(!sample)return earlier?"":"<p>The coordinator has yet to observe a pledge using this version. Its contract address is listed above.</p>";
  const {title,creation,deposit,outcome,contract}=sample;
  return `<article class="proof-journey"><h4>${escape(title)}</h4>
    <p>${earlier?"This invite used an earlier validator. ":""}Open a receipt to compare its inputs and outputs on Cardanoscan.</p>
    <ul><li>${explorerLink("transaction",creation,"Host funded the session reserves")}</li>
    ${deposit?`<li>${explorerLink("transaction",deposit,"Guest funded a deposit")}</li>`:""}
    ${outcome?`<li>${explorerLink("transaction",outcome.hash,outcome.action==="settle"?"Session paid the host":"Owner recovered this deposit")}</li>`:""}</ul>
    ${earlier?explorerLink("address",contract,"Explore this earlier contract"):`<a href="/pledge/invite/${encodeURIComponent(creation)}">View this pledge</a>`}</article>`;
}

export function protectionPage(shell:string,refs:References,revision?:string){
  const pinned=revision && /^[0-9a-f]{40}$/.test(revision)?revision:undefined;
  const tree=repo+"/tree/"+(pinned??"main");
  const identifiers=refs?`<dl class="proof-ids">
    <div><dt>Contract address</dt><dd>${explorerLink("address",refs.contract)}</dd><dd>New pledges lock seat deposits and host reserves here.</dd></div>
    <div><dt>Settings token policy ID</dt><dd>${explorerLink("tokenPolicy",refs.policy)}</dd><dd>This policy identifies the Settings token the contract checks at payout. Joining a pledge does not mint a ticket.</dd></div>
    <div><dt>Settings address</dt><dd>${explorerLink("address",refs.settings)}</dd><dd>The Settings output records whether payouts are paused. ${explorerLink("transaction",refs.launch,"View the Settings launch receipt")}</dd></div>
    </dl>`:"<p>This coordinator has no verified deployment references available. You can still explore the wallet-free examples.</p>";
  const title="How your pledge is protected";
  const description="See when a group can use your deposit, how to reclaim unused test ADA, and where to check Pledge’s rules and receipts on Cardano Preprod.";
  const page=`<article id="protection" aria-labelledby="protection-title">
    <div class="protection-intro"><p class="network-kicker">Cardano Preprod · Test ADA</p><h1 id="protection-title">How your pledge is <em>protected.</em></h1><p>${description}</p>
    <div class="proof-actions"><a class="primary" href="/pledge/#sailing-example">Try Sunset Sailing</a><a class="text-link" href="/pledge/#discover">Explore Preprod pledges →</a></div></div>
    <div class="protection-columns"><section><h2>When can the host get paid?</h2>
    <p>The host sets two session times, a seat price, a group size and a deadline. Your wallet funds the times you choose. A session can pay out only when a transaction spends enough eligible deposits to fill every seat before the deadline.</p>
    <h3>Two seats in one pledge</h3><p>Choose “Keep our seats together” and two seats at 20 tADA become one 40 tADA deposit. Either sailing can use it if both seats fit. Once one sailing spends it, the other needs its own deposits.</p>
    <h3>What does it cost?</h3><p>Four seats at 20 tADA total 80 tADA. On a successful payout, the host earns 79.20 tADA, Pledge earns 0.80 tADA, and the host gets the full 3 tADA session reserve back. Network fees are separate.</p></section>
    <section><h2>What if plans change?</h2>
    <p>Your deposit stays committed until payout or the deadline. After the deadline, connect the wallet that paid, open My pledges, and review the recovery. Sign to reclaim the full unused amount. Pledge charges no recovery fee.</p>
    <h3>Who books the venue?</h3><p>The host receives the payout and makes the reservation. Ask the host for the venue confirmation. Once your deposit has paid the host, any later refund is an arrangement with them.</p>
    <h3>What can the operator do?</h3><p>The Settings wallet can pause payouts. Your right to recover an expired, unspent deposit survives a pause. The coordinator finds groups and prepares transactions. You review and sign in your wallet.</p></section></div>
    <section class="proof-section" id="verify"><h2>Check it yourself</h2><p>Use these references to inspect the Preprod deployment. To participate, fund a pledge through its invite so your wallet can attach your terms.</p>${identifiers}
    ${refs?`<h3>Current party-seat pilot</h3>${journey(refs.current,false)}${refs.earlier?`<h3>Earlier Preprod pilot</h3>${journey(refs.earlier,true)}`:""}`:""}
    <h3>Read the rules behind the receipts</h3><div class="proof-sources"><a href="${pinned?tree:repo}">Source on GitHub</a><a href="${tree}/spec/pledge.md">Protocol specification</a><a href="${tree}/off-chain/src/preprod.test.ts">Transaction tests</a></div>
    ${pinned?`<p class="proof-version">Build <code>${pinned}</code></p>`:""}</section></article>`;
  return shell.replace("<body>",'<body data-page="protection">')
    .replace(/href="#/g,'href="/pledge/#')
    .replace('<!-- protection page -->',()=>page)
    .replace(/<title>.*?<\/title>/,`<title>${title} · Pledge</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*/, '$1'+title+" · Pledge")
    .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*/g,'$1'+description);
}
