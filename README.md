# Pledge Protocol

**One deposit can cover several acceptable plans. Only one can settle.**

A group wants to book two four-person sessions. Three people can make only the early session, three can make only the late one, and two can attend either. Pledge aims to fill both sessions using eight deposits. Each flexible participant pays once.

**Team** — DRMZ · Rodrigo Gomez ([@rodg-drmz](https://github.com/rodg-drmz))

## Cardano Preprod pilot

Use Node 22, npm, just and Aiken v1.1.24. Create a [Demeter Ogmios 6](https://demeter.run/docs/ogmios) port on Cardano Preprod. Copy the root `.env.example` to `.env.local` if it doesn't already exist. Fill in `DEMETER_API_KEY` there. Never put a seed phrase in the web configuration. Use a test wallet with several ADA-only UTxOs, including separate collateral. Keep mainnet accounts disconnected.

From the repository root run

```sh
./pledge web
```

Open [Pledge Preprod](http://127.0.0.1:4173/preprod.html) in the browser with your wallet extension. Restart after changing the key. The home page opens the same wallet-enabled marketplace. Activity templates start a new pledge. Published pledges and deposits come from the Preprod coordinator. The Preprod page disables transaction builds if the key or blueprint is missing or a devnet is configured. The launcher rebuilds the validator when Aiken and just are installed.

1. Connect a CIP-30 wallet set to Preprod. The wallet supplies its change address and unspent outputs to the loopback server for transaction building. The server checks the inputs against Preprod through Demeter before prompting for signatures.
2. Review and sign the Settings launch once. This wallet owns pause authority. Wait for the Settings output to appear. The page shows its policy and the Pledge escrow address.
3. Host Pickleball Doubles with a 5 tADA seat price and a closing time at least five minutes away. The host locks two reserves of 3 tADA each. Activity details stay on the coordinator. Share the two output references and venue address for participants to verify.
4. Use separate funded test accounts on the same coordinator. Select either time or both and review one deposit. Check the wallet's transaction details, fees and collateral before signing. For a full test, use three early, three late and two flexible deposits. Only ledger observations count toward a proposed group.
5. Review a full group and settle it. The venue receives 23 tADA for four 5 tADA seats and one 3 tADA reserve. The second group settles separately. Leave another activity unmatched and recover each unspent output after its deadline with the original owner's wallet. Fees are separate.
6. Inspect the receipts. The server records the calculated hash before delivery. An unverified receipt can mean delayed inclusion, a failed submission, or an output spent before observation. Check the explorer before retrying. A Settings attempt blocks a duplicate launch. If definitively rejected, archive that unconfirmed launch record outside the registry with the server stopped before trying again.

**Pilot limitations.** No public deployment has been verified. This is a local coordinator for test funds. Back up the ignored `off-chain/.preprod/` directory and keep the same compiled validator version for recovery. It contains public transaction references, metadata and addresses, never wallet keys or signed transactions. A fresh checkout has a separate registry. This version tracks submissions through that coordinator only. The ledger determines whether a tracked output is still unspent. Observation is not finality and the page does not reconstruct historical spends or independently verify that an activity took place. Browser wallets with more than 200 inputs or no suitable ADA-only inputs need a smaller test account.

## Try the booking demo

With Node 22 and npm installed, run `./pledge web` from the repository root and open [the shared booking demo](http://127.0.0.1:4173/demo.html). Use separate browser profiles on the same machine to try a shared booking. A session cookie represents one participant. Restarting the server clears the in-memory plans. Bookmarks stay in browser storage.

Choose [Solo walkthrough](http://127.0.0.1:4173/walkthrough) in the footer to simulate a deadline or add demo guests privately. To generate a portable offline copy run `npm ci --prefix off-chain && npm run preview --prefix off-chain` and open `off-chain/dist/Pledge.html`. This build uses esbuild to bundle the same matcher, booking logic and interface. Reload to reset it.

1. Open Pickleball Doubles. Three people chose each time and one can play either time.
2. Select both times and join once. Check your tentative assignment. Review each group and confirm them separately.
3. Join Sunset Sailing and use **Simulate closing time** in the standalone preview. Reclaim the unused deposit from **My pledges**.
4. Create a pledge with two times. The standalone preview lets you add seven demo guests before joining.

The San Diego activities are fictional. Payments, reserves, settlement and recovery in these examples are simulated. Use the separate Preprod page for wallet transactions.

## Status

Development build targeting Cardano Preprod. The [off-chain matcher](off-chain/src/match.ts) assigns eligible deposits to complete four-person sessions. It proposes a plan without moving funds. [Tests](off-chain/src/match.test.ts) exercise 729 combinations of availability, including cases where only one session can fill. The [Pledge validator](on-chain/validators/pledge.ak) checks four distinct deposits against one session and requires an exact payment to the venue. ContractsLibrary Settings can pause settlement. After expiry, owners can reclaim deposits even during a pause. The Preprod interface uses MeshJS and a server-side Demeter Ogmios adapter. Live deployment and end-to-end verification are pending.

The [Yaci test](off-chain/src/contract.integration.test.ts) uses one disposable wallet to fund five flexible seats across two session choices. It settles four seats for 23 test ADA including the 3 ADA reserve, pauses Settings and recovers the fifth seat for 5 test ADA. This fixture checks distinct deposits. It does not establish independent human identities. The original gift-card CLI remains a scaffold example.

[Build and submission checklist](SUBMISSION.md) · [Protocol design](spec/pledge.md) · [Generated example](spec/scaffold.md)

## Reproduce the checks

Use Node.js 22, Aiken v1.1.24, just and Yaci DevKit 0.12.0. From the repository root run

```sh
npm ci --prefix off-chain
just build
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

The optional launcher runs the same commands from the repo root. Use `./pledge doctor` to check dependencies, `./pledge build` to compile, and `./pledge test` for the strict test suite. For a persistent development chain use `./pledge devnet` separately. The launcher uses tools on PATH unless an ignored local `.tools` directory is configured.

The first off-chain unit run can skip its network case. The integration step must start Yaci and rerun that case against the live devnet. Leave ports 8080 and 10000 free. No public provider key or funded wallet is needed for the local tests.

The tracked root `.env` contains public network defaults only. Keep private configuration in ignored `.env.local` files. The root `.env.example` reserves the provider key for the Preprod frontend. The sample CLI uses its own `off-chain/.env.example`. Never use a mainnet recovery phrase.

## Origins

The [initial commit](https://github.com/rodg-drmz/pledge-protocol/commit/c4ea0193893820bc4622a52c2fae5345117f5132) contains the [cardano-init](https://github.com/input-output-hk/cardano-init) v0.6.1 output for the contracts-library and Yaci options. It includes Aiken, MeshJS, Yaci DevKit, the gift-card example and [ContractsLibrary](https://github.com/input-output-hk/contracts-library) Settings. Those components and their example tests are upstream work. The library is a preview and unaudited.
