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
  const description = "See what your pledge can pay for and how your funds return if the plan falls through.";
  const identifiers = refs ? `<dl class="proof-ids">
      ${referenceRow("Flexible-date contract", "address", refs.contract)}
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
          <p>For a Meetup, reserve seats on one date or sponsor without attending. For flexible plans, choose one time or either time. Each deposit can pay for one session. Choose “Keep our seats together” and all your seats must fit in the same session.</p>
        </div></li>
        <li><span class="step-icon" data-icon="settlement" aria-hidden="true"></span><div>
          <h2>The host gets paid when the plan qualifies</h2>
          <p>Flexible sessions need a full group. Meetup hosts confirm after registration closes if the attendance or funding goal was met. Pledge takes 1% of a successful payout. The host receives the rest, gets the session reserve back, and handles the booking and any later refunds.</p>
        </div></li>
        <li><span class="step-icon" data-icon="calendar" aria-hidden="true"></span><div>
          <h2>How refunds reach your wallet</h2>
          <p>If a Meetup host cancels before payout, the transaction returns every seat pledge and sponsorship. Anyone can trigger returns after a missed goal or confirmation deadline. For flexible plans, claim your unused deposit from <a href="/pledge/#mine">My pledges</a> after expiry.</p>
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
