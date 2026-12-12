import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, YaciProvider, TxBuilder, applyParamsToScript, deserializeAddress,
  mConStr0, mConStr1, output, referenceInput, spend, guard, validity, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { bundledBlueprint, findValidator, hasBundledBlueprint, LANGUAGE_VERSION } from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import type { BuiltTx } from "@meshsdk/core";

import { buildMeetup, type MeetupEvent } from "./meetup.js";
import {scriptFor} from "./preprod.js";
import { chainTime, launchSettings, ProtocolSettings } from "./settings.js";

// The strict integration run supplies a live Yaci indexer and a compiled blueprint.
for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

// When set (by the end-to-end CI smoke test), a skip is a failure — but only
// once a devnet is actually live (INDEXER_URL set). See the plain MeshJS
// template's integration test for the reasoning.
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Pledge + Settings on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error(
        "Devnet is live but no bundled blueprint — build the on-chain component first.",
      );
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sign a built transaction with its payer and submit it. Returns the tx hash. */
async function signAndSubmit(built: BuiltTx): Promise<string> {
  await built.sign();
  if (built.redeemers.length === 5) {
    console.log("Pledge settlement", built.signedTx!.length / 2, "bytes", built.exUnits);
  }
  try {
    await built.submit();
  } catch (error) {
    // Mesh wraps the ledger rejection. Keep the reason, never the request or wallet.
    const raw = (error as { cause?: unknown }).cause;
    let cause: { data?: unknown } | undefined;
    try {
      cause = typeof raw === "string" ? JSON.parse(raw) : raw as typeof cause;
    } catch {
      // Preserve the original failure when the response is not structured.
    }
    if (cause?.data) {
      console.error("Yaci rejection", JSON.stringify(cause.data)
        .replace(/[0-9a-f]{48,}/gi, "[hex]").slice(0, 750));
    }
    throw error;
  }
  return built.txHash;
}

/** Poll `fn` until `ok(result)` or we run out of tries. */
async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet to reach the expected state");
}

(canRun ? describe : describe.skip)("Pledge + Settings on a Yaci devnet", () => {
  it("settles four flexible seats and refunds an expired seat during a pause", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);

    // A fresh throwaway wallet — no seed phrase needed, the devnet faucet funds
    // it. (brew() returns the mnemonic words; tolerate string or string[].)
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();

    // Fund from the faucet: a small UTxO usable as collateral + large ones to
    // spend. NOTE: Yaci's topup amount is in ADA, not lovelace.
    // The ephemeral faucet can still be indexing its previous funding tx.
    // Only retry its explicit rejection. Never resubmit an ambiguous request.
    for (const [index, amount] of ["10", "10000", "10000"].entries()) {
      for (let attempt = 0; ; attempt++) {
        try {
          await provider.addressTopup(address, amount);
          break;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const reason = (err as { data?: { message?: string } })?.data?.message;
          if (attempt >= 5 || !(reason === "Topup failed" || message.includes("Topup failed"))) {
            throw err;
          }
          await wait(2000 * (attempt + 1));
        }
      }
      await poll(
        () => provider.fetchAddressUTxOs(address),
        (utxos) => utxos.length >= index + 1,
      );
    }

    const network = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: words,
      },
      provider,
    );
    const settingsInput = { provider, wallet, network };

    // Launch the Settings instance, unpaused.
    const launch = await launchSettings({ ...settingsInput, applyDelay: 0 });
    await waitForTx(provider, await signAndSubmit(launch.built));
    const settings = new ProtocolSettings({ ...settingsInput, deployment: launch.deployment });
    expect(await settings.read()).toEqual({ paused: false, pending: null });

    const builder = new TxBuilder({ network, provider });
    const script = {
      version: LANGUAGE_VERSION,
      code: applyParamsToScript(findValidator(bundledBlueprint!, "commitment.spend"),
        [settings.ref.policyId, settings.ref.tokenName]),
    };
    const escrow = builder.scriptAddress(script);
    const venue = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider,
      key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
    await venue.init();
    const recipient = await venue.getChangeAddress();
    const payee = deserializeAddress(recipient).pubKeyHash;
    const owner = deserializeAddress(address).pubKeyHash;
    const now = await chainTime(provider);
    const deadline = now + 900_000;
    const expiry = now + 30_000;
    const price = 5_000_000n;
    const reserve = 3_000_000n;
    const send = async (built: BuiltTx) => {
      await waitForTx(provider, await signAndSubmit(built));
      return provider.fetchUTxOs(built.txHash);
    };
    const locked = (utxos: UTxO[]) => utxos.filter(u => u.output.address === escrow)
      .sort((a, b) => a.input.outputIndex - b.input.outputIndex);
    const ref = (u: UTxO) => mConStr0([u.input.txHash, BigInt(u.input.outputIndex)]);
    const sessions = locked(await send(await builder.build(
      ["early", "late"].map(label => output({
        label, address: escrow, value: { lovelace: reserve },
        datum: { type: "inline", data: mConStr0([payee, price, deadline]) },
      })), { payer: wallet })));
    expect(sessions).toHaveLength(2);
    // One wallet funds five distinct UTxOs. A seat represents a deposit, not an identity.
    const seats = locked(await send(await builder.build(
      [deadline, deadline, deadline, deadline, expiry].map((end, index) => output({
        label: "seat" + index, address: escrow, value: { lovelace: price },
        datum: { type: "inline", data: mConStr1([owner, sessions.map(ref), payee, price, end]) },
      })), { payer: wallet })));
    expect(seats).toHaveLength(5);
    const session = sessions[1];
    const settlement = await builder.build([
      ...[session, ...seats.slice(0, 4)].map((utxo, i) => spend.plutus({
        label: "input" + i, utxo, script, redeemer: { data: mConStr0([ref(session)]) },
      })),
      referenceInput({ utxo: (await settings.fetch()).utxo, label: "settings" }),
      validity({ from: now, until: now + 120_000 }),
      output({ address: recipient, value: { lovelace: reserve + 4n * price } }),
    ], { payer: wallet });
    const paid = await send(settlement);
    expect(paid.find(u => u.output.address === recipient)?.output.amount)
      .toMatchObject([{ unit: "lovelace", quantity: "23000000" }]);

    // Use the very same Meetup builders as the public coordinator, with the devnet slot mapping.
    const meetupScript=scriptFor(launch.deployment,100,"meetup");
    const meetupEscrow=builder.scriptAddress(meetupScript);
    const meetupNow=await chainTime(provider);
    const meetupTerms={kind:"meetup" as const,title:"Group Meetup",place:"Park",category:"Learning",price:5,
      threshold:"attendance" as const,capacity:30,target:20,closes:meetupNow+900000,confirmBy:meetupNow+1800000,early:meetupNow+3600000};
    const pureInputs=async(addr:string)=>(await provider.fetchAddressUTxOs(addr)).filter(u=>
      u.output.amount.length===1 && u.output.amount[0].unit==="lovelace").sort((a,b)=>Number(BigInt(b.output.amount[0].quantity)-BigInt(a.output.amount[0].quantity)));
    const common={network,provider,deployment:launch.deployment,treasury:address,script:meetupScript,escrow:meetupEscrow,
      terms:meetupTerms,balancePending:false,records:[],live:new Map<string,UTxO>()};
    const start=await buildMeetup({...common,now:meetupNow,action:"meetupCreate",wallet,address,eligible:await pureInputs(address)});
    const opened=await send(start.built);
    const markerOutput=opened.find(u=>u.output.amount.some(a=>a.unit===start.event.unit))!;
    const launchEvent:MeetupEvent={...start.event,action:"meetupCreate",hash:start.built.txHash,address,proof:[markerOutput.input],observed:meetupNow};
    await send(await builder.build([output({address:recipient,value:{lovelace:10_000_000n}}),
      output({address:recipient,value:{lovelace:8_000_000n}})],{payer:wallet}));
    const liveMarker=(u:UTxO)=>new Map([[u.input.txHash+"#"+u.input.outputIndex,u]]);
    const joined=await buildMeetup({...common,now:await chainTime(provider),action:"meetupJoin",wallet:venue,address:recipient,
      eligible:await pureInputs(recipient),quantity:2,plan:launchEvent,live:liveMarker(markerOutput)});
    const funded=(await send(joined.built)).find(u=>u.output.amount.some(a=>a.unit===start.event.unit))!;
    expect(funded.output.amount.find(a=>a.unit==="lovelace")?.quantity).toBe("13000000");

    const proposal = await settings.proposePaused(true);
    await send(proposal.built);
    await waitUntil(provider, proposal.applyAfter);
    await send(await settings.apply());
    expect((await settings.read()).paused).toBe(true);
    const cancellation=await buildMeetup({...common,now:await chainTime(provider),action:"meetupCancel",wallet,address,
      eligible:await pureInputs(address),plan:launchEvent,live:liveMarker(funded)});
    const returned=await send(cancellation.built);
    expect(returned.some(u=>u.output.address===recipient && u.output.amount[0].quantity==="10000000")).toBe(true);
    expect(returned.some(u=>u.output.address===address && u.output.amount[0].quantity==="3000000")).toBe(true);
    console.log("Meetup cancellation returned the guest deposit and host reserve during a Settings pause.");

    await waitUntil(provider, expiry);
    const recovered = await send(await builder.build([
      spend.plutus({ utxo: seats[4], script, redeemer: { data: mConStr1([]) } }),
      guard.pubKey({ address }), validity({ from: expiry, until: (await chainTime(provider)) + 120_000 }),
      output({ address, value: { lovelace: price } }),
    ], { payer: wallet }));
    expect(recovered.some(u => u.output.address === address &&
      u.output.amount.some(a => a.unit === "lovelace" && a.quantity === price.toString()))).toBe(true);
  }, 600_000);
});
