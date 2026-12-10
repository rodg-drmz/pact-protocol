# PACT Protocol

**One deposit can cover several acceptable plans. Only one can settle.**

A group wants to book two four-person sessions. Three people can make only the early session, three can make only the late one, and two can attend either. PACT aims to fill both sessions using eight deposits. Each flexible participant pays once.

**Team** — DRMZ · Rodrigo Gomez ([@rodg-drmz](https://github.com/rodg-drmz))

## Status

Development build targeting Cardano Preprod. The [off-chain matcher](off-chain/src/match.ts) assigns eligible deposits to complete four-person sessions. It proposes a plan without moving funds. [Tests](off-chain/src/match.test.ts) exercise 729 combinations of availability, including cases where only one session can fill. The current on-chain example is the generated gift card gated by ContractsLibrary Settings. PACT settlement, participant refunds, the reviewer web app and deployment are still pending. No live funds.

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
