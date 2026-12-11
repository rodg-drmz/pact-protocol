import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";
import {protectionPage} from "./protection.js";

const shell=readFileSync(new URL("../web/index.html",import.meta.url),"utf8");
describe("Public protection page",()=>{
  it("keeps the guide and wallet-free exercise readable before deployment",()=>{
    const page=protectionPage(shell,null);
    expect(page).toContain('id="protection-title"');
    expect(page).toContain('href="/pledge/#sailing-example"');
    expect(page).toContain("no verified deployment references");
    expect(page).not.toContain("cardanoscan.io/address/");
  });
  it("distinguishes earlier observed receipts from the current derived address",()=>{
    const revision="a".repeat(40);
    const page=protectionPage(shell,{contract:"current",settings:"settings",policy:"policy",launch:"launch",current:undefined,
      earlier:{title:"Sailing <test>",contract:"earlier",creation:"create",deposit:"join",outcome:{action:"refund",hash:"refund"}}},revision);
    for(const path of ["address/current","address/settings","tokenPolicy/policy","transaction/launch","address/earlier","transaction/refund"])
      expect(page).toContain("https://preprod.cardanoscan.io/"+path);
    expect(page).toContain("Sailing &lt;test&gt;");
    expect(page).toContain("yet to observe a pledge using this version");
    expect(page).toContain("/tree/"+revision+"/spec/pledge.md");
  });
});
