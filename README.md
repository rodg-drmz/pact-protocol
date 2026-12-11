# PACT Protocol

**One deposit can cover several acceptable plans. Only one can settle.**

A group wants to book two four-person sessions. Three people can make only the early session, three can make only the late one, and two can attend either. PACT aims to fill both sessions using eight deposits. Each flexible participant pays once.

**Team** — DRMZ · Rodrigo Gomez ([@rodg-drmz](https://github.com/rodg-drmz))

## Try the booking demo

With Node 22 and npm installed, run `./pact web` from the repository root and open [the local app](http://127.0.0.1:4173). Use separate browser profiles on the same machine to try a shared booking. A session cookie represents one participant. Restarting the server clears the in-memory plans. Bookmarks stay in browser storage.

Choose [Solo walkthrough](http://127.0.0.1:4173/walkthrough) in the footer to simulate a deadline or add demo guests privately. To generate a portable offline copy run `npm ci --prefix off-chain && npm run preview --prefix off-chain` and open `off-chain/dist/PACT.html`. This build uses esbuild to bundle the same matcher, booking logic and interface. Reload to reset it.

1. Open Pickleball Doubles. Three people chose each time and one can play either time.
2. Select both times and join once. Check your tentative assignment. Review each group and confirm them separately.
3. Join Sunset Sailing and use **Simulate closing time** in the standalone preview. Reclaim the unused deposit from **My pacts**.
4. Create a pact with two times. The standalone preview lets you add seven demo guests before joining.

The San Diego activities are fictional. Payments, reserves, settlement and recovery are simulated. Only the devnet integration test currently submits transactions. The served app offers a separate **Check wallet network** action. It asks a selected CIP-30 browser extension for access and reads its network ID. It cannot distinguish Preview from Preprod, request a deposit or turn a sample activity into a funded session. The standalone walkthrough skips wallet access.

## Status

Development build targeting Cardano Preprod. The [off-chain matcher](off-chain/src/match.ts) assigns eligible deposits to complete four-person sessions. It proposes a plan without moving funds. [Tests](off-chain/src/match.test.ts) exercise 729 combinations of availability, including cases where only one session can fill. The [PACT validator](on-chain/validators/pact.ak) checks four distinct deposits against one session and requires an exact payment to the venue. ContractsLibrary Settings can pause settlement. After expiry, owners can reclaim deposits even during a pause. The local demo is available. Preprod wallet integration and deployment are pending. No live funds.

The [Yaci test](off-chain/src/contract.integration.test.ts) uses one disposable wallet to fund five flexible seats across two session choices. It settles four seats for 23 test ADA including the 3 ADA reserve, pauses Settings and recovers the fifth seat for 5 test ADA. This fixture checks distinct deposits. It does not establish independent human identities. The original gift-card CLI remains a scaffold example.

[Build and submission checklist](SUBMISSION.md) · [Protocol design](spec/pact.md) · [Generated example](spec/scaffold.md)

## Reproduce the checks

Use Node.js 22, Aiken v1.1.24, just and Yaci DevKit 0.12.0. From the repository root run

```sh
npm ci --prefix off-chain
just build
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

The optional launcher runs the same commands from the repo root. Use `./pact doctor` to check dependencies, `./pact build` to compile, and `./pact test` for the strict test suite. For a persistent development chain use `./pact devnet` separately. The launcher uses tools on PATH unless an ignored local `.tools` directory is configured.

The first off-chain unit run can skip its network case. The integration step must start Yaci and rerun that case against the live devnet. Leave ports 8080 and 10000 free. No public provider key or funded wallet is needed for the local tests.

The tracked root `.env` contains public network defaults only. Keep private configuration in ignored `.env.local` files. The root `.env.example` reserves the provider key for the planned frontend. The sample CLI uses its own `off-chain/.env.example`. Never use a mainnet recovery phrase.

## Origins

The [initial commit](https://github.com/rodg-drmz/pact-protocol/commit/c4ea0193893820bc4622a52c2fae5345117f5132) contains the [cardano-init](https://github.com/input-output-hk/cardano-init) v0.6.1 output generated with `cardano-init -n pact-protocol --contracts-library -d yaci`. It includes Aiken, MeshJS, Yaci DevKit, the gift-card example and [ContractsLibrary](https://github.com/input-output-hk/contracts-library) Settings. Those components and their example tests are upstream work. The library is a preview and unaudited.
