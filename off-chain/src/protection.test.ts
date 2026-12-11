import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { protectionPage } from "./protection.js";

const shell = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");

describe("Public protection page", () => {
  it("keeps the guide and examples available without verified references", () => {
    const page = protectionPage(shell, null);
    expect(page).toContain('id="protection-title"');
    expect(page).toContain('href="/pledge/#sailing-example"');
    expect(page).toContain('href="/pledge/#mine"');
    expect(page).toContain("references are currently unavailable");
    expect(page).not.toContain("cardanoscan.io/address/");
  });

  it("shows just the three current explorer references and the matching source revision", () => {
    const revision = "a".repeat(40);
    const page = protectionPage(shell, {
      contract: "current", settings: "settings", policy: "policy", launch: "launch", current: undefined,
      earlier: { title: "Earlier sailing", contract: "earlier", creation: "create", deposit: "join",
        outcome: { action: "refund", hash: "refund" } }
    }, revision);
    const verification = page.split('id="verify"')[1].split("</section>")[0];
    expect(verification.match(/href="([^"]+)"/g)).toEqual([
      `href="https://github.com/rodg-drmz/pledge-protocol/tree/${revision}"`,
      'href="https://preprod.cardanoscan.io/address/current"',
      'href="https://preprod.cardanoscan.io/tokenPolicy/policy"',
      'href="https://preprod.cardanoscan.io/address/settings"'
    ]);
    expect(verification).not.toContain("Earlier sailing");
  });
});
