import type { Pilot } from "./preprod.js";

type References = ReturnType<Pilot["verification"]>;
const explorer = "https://preprod.cardanoscan.io";
const repo = "https://github.com/rodg-drmz/pledge-protocol";

function referenceRow(label: string, kind: "address" | "tokenPolicy", value: string) {
  const text = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<div><dt>${label}</dt><dd><a href="${explorer}/${kind}/${encodeURIComponent(value)}" target="_blank" rel="noopener noreferrer"><code>${text}</code><span aria-hidden="true">↗</span></a></dd></div>`;
}

export function protectionPage(shell: string, refs: References, revision?: string) {
  const source = revision && /^[0-9a-f]{40}$/.test(revision) ? repo + "/tree/" + revision : repo;
  const title = "How your pledge is protected";
  const description = "Your deposit can pay for a session you chose. If it stays unused through the deadline, you can reclaim it from your wallet.";
  const identifiers = refs ? `<dl class="proof-ids">
      ${referenceRow("Contract address", "address", refs.contract)}
      ${referenceRow("Settings token policy", "tokenPolicy", refs.policy)}
      ${referenceRow("Settings address", "address", refs.settings)}
    </dl>` : '<p class="proof-unavailable">Preprod contract references are currently unavailable.</p>';

  const page = `<section id="protection" aria-labelledby="protection-title">
    <div class="protection-overview">
      <div class="protection-intro">
        <h1 id="protection-title">How your pledge is <em>protected.</em></h1>
        <p>${description}</p>
        <a class="section-link" href="/pledge/#sailing-example">Try Sunset Sailing <span data-icon="arrow" aria-hidden="true"></span></a>
      </div>
      <ul class="process-steps" role="list" aria-label="Deposit rules">
        <li><span class="step-icon" data-icon="group" aria-hidden="true"></span><div>
          <h2>You choose when you can go</h2>
          <p>Pledge for one time or either time. Each deposit can pay for one session. Choose “Keep our seats together” and all your seats must fit in the same session.</p>
        </div></li>
        <li><span class="step-icon" data-icon="settlement" aria-hidden="true"></span><div>
          <h2>A full group can pay the host</h2>
          <p>All seats must be covered before the deadline. Pledge takes 1% of a successful payout. The host receives the rest, gets the session reserve back, and handles the booking and any later refunds.</p>
        </div></li>
        <li><span class="step-icon" data-icon="calendar" aria-hidden="true"></span><div>
          <h2>You can reclaim an unused deposit</h2>
          <p>After the deadline, open <a href="/pledge/#mine">My pledges</a> and sign with the wallet you used. You can recover the full deposit even if payouts are paused. Only the network fee applies.</p>
        </div></li>
      </ul>
    </div>
    <section class="protection-verify" id="verify" aria-labelledby="verify-title">
      <div><h2 id="verify-title">Check it yourself</h2>
        <a class="section-link" href="${source}">Source on GitHub <span aria-hidden="true">↗</span></a>
      </div>
      ${identifiers}
    </section>
  </section>`;
  return shell.replace("<body>",'<body data-page="protection">')
    .replace(/href="#/g,'href="/pledge/#')
    .replace('<!-- protection page -->',()=>page)
    .replace(/<title>.*?<\/title>/,`<title>${title} · Pledge</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*/, '$1'+title+" · Pledge")
    .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*/g,'$1'+description);
}
