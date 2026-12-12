# Cardano DevX delivery checklist

[Official rules](https://alwaystrue.io/terms-hackathon) · [Event and forms](https://alwaystrue.io/hackathon). Dates are December 2026 in Pacific time (UTC−8).

## Entry · Thursday 10, 4:00 AM to 3:59 PM

- [x] Individual Luma registration confirmed by participant.
- [x] Public repository from creation after opening, generated scaffold as the root commit.
- [x] Solo kickoff form submitted by participant for the public repository.
- [ ] Confirm individual eligibility. Keep personal details and confirmation receipts private.

## Reviewer entry points

- [Public Preprod app](https://pledge-preprod-production.up.railway.app/pledge/) and [wallet-free Sunset Sailing example](https://pledge-preprod-production.up.railway.app/pledge/#sailing-example).
- [Protection and contract references](https://pledge-preprod-production.up.railway.app/pledge/protection) and [recorded pilot receipts](README.md#check-the-drmz-preprod-pilot).
- [Published code](https://github.com/rodg-drmz/pledge-protocol), [specification](spec/pledge.md) and [verification workflow](https://github.com/rodg-drmz/pledge-protocol/actions/workflows/verify.yml).

## Engineering

- [x] Generate the ContractsLibrary Settings example with Aiken, MeshJS and Yaci.
- [x] Implement the Pledge validator, matcher and settlement transactions in the devnet scenario with ContractsLibrary Settings.
- [x] Connect the matcher and transaction builders to the application. Offline signatures tested with disposable wallets.
- [x] Add original validator tests for the cases in [the protocol design](spec/pledge.md).
- [x] The [clean GitHub runner](https://github.com/rodg-drmz/pledge-protocol/actions/runs/48906020836) passed both commands, including flexible-session settlement and Meetup cancellation on Yaci during a Settings pause. Recheck CI for the exact SHA submitted.
- [x] Include a root .env.example with a blank provider-key field.
- [x] Implement a Preprod frontend with a reviewer-supplied Demeter Ogmios 6 key and document one launch command.
- [ ] Verify the frontend from a clean checkout against Preprod with independent wallets.
- [x] Publish the standalone Railway pilot. Record the Settings launch, derived party-seat address and earlier pilot receipts in the README.
- [x] Record the [two-date DRMZ Meetup launch](https://preprod.cardanoscan.io/transaction/de6a076cd7ff8ce9826875cfb6e413e9c184f4110217ade1d5c1a5cb58b4cf27) on Preprod.
- [ ] Record an independent guest pledge and payout on the current flexible-date contract.
- [x] Record the [single-date Meetup launch on Preprod](https://preprod.cardanoscan.io/transaction/4ee4feb496e999d6a8de43404fc349f11589bd536b8ce305d57ec67e127ff9ac) and its event marker policy ID in the README.
- [ ] Record a wallet-signed single-date cancellation returning an independent guest’s contribution on Preprod and link the receipt in the README.
- [x] Document team, project overview and generated components. Update attribution as new dependencies are added.

## Code freeze · Sunday 13 before 10:00 AM

- [ ] Check all remaining requirements and confirm a clean working tree. Push the tested revision. Verify the full SHA from `git rev-parse HEAD` against `git ls-remote origin refs/heads/main`.
- [ ] Submit the repository URL and exact tested SHA through the final form. A hosted frontend URL is optional. Retain a private receipt.

## Business phase · Monday 14 and Tuesday 15

- [ ] Prepare a profitability pitch using observed pilot costs and explicit assumptions. If selected, present on the recorded call. Otherwise upload the PDF to this repository by Tuesday at 10:00 AM. Do not change the submitted code.
