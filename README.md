# Pledge Protocol

**Pick what works. Pledge once.** Share an invite with friends and back the options you’d attend with a single deposit. Cardano’s eUTXO model lets that deposit pay for one place in a group you chose.

Flexible-date hosts choose 2–12 seats per session. For example, a group wants to book two four-person sessions. Three people can make only the early session, three can make only the late one, and two can attend either. Pledge aims to fill both sessions using eight deposits. Each flexible participant pays once.

**Team** — DRMZ · Rodrigo Gomez ([@rodg-drmz](https://github.com/rodg-drmz))

Both pilots use the same default presentation. An independent licensed build can enable the React Bits Pro Arclight light field with `PLEDGE_LICENSED_ARCLIGHT=1`. Extract the Arclight project into `off-chain/.private/` so it contains `arclight/components/light-field.tsx`, then run `npm run build --prefix off-chain`. The template source and compiled bundle are git-ignored. A public checkout uses a static violet background and the same live pledge window.

## Host a single-date Meetup

Choose **Discover pledges → San Diego Meetup → Create this pledge**, or select **Single-date Meetup** when creating a pledge. Set one date, a seat price, a capacity of up to 30 and either a minimum attendance or a gross funding goal. Publish the registration and confirmation deadlines with the invite. Seat pledges cover a whole party. Up to ten additional sponsorship pledges can support the event without reserving seats.

After registration closes, the host can confirm a qualifying event for a 1% protocol fee. A host cancellation before payout returns all contributions and the 3 tADA reserve in one signed transaction. Anyone can trigger the same returns after a missed goal or an expired confirmation window. The submitting wallet pays the network fee. The protocol cannot reverse a completed host payout.

For a loopback preview that shares the hosted pilot’s invites, availability and wallet reviews, set `PLEDGE_SHARED_PILOT_ORIGIN` in the ignored local environment to its HTTPS origin. Network & receipts keeps earlier pilot activity in the history archive. Independent checkouts default to their own coordinator.

## Try Pledge

- [Try Sunset Sailing without a wallet](https://pledge-preprod-production.up.railway.app/pledge/#sailing-example). Compare two single pledges with a couple who need the same sailing.
- [Discover or host a Preprod pledge](https://pledge-preprod-production.up.railway.app/pledge/#discover). A funded invite opens the wallet flow. A template opens a host draft.
- [Check the contract, Settings and receipts](https://pledge-preprod-production.up.railway.app/pledge/protection).

On the hosted site, guests use their own CIP-30 wallet in a compatible browser, set it to Cardano Preprod, and fund it with [test ADA](https://docs.cardano.org/cardano-testnets/tools/faucet). The hosted coordinator supplies Demeter access. Allow for a network fee and separate ADA-only collateral when spending from a contract.

## Cardano Preprod pilot

Use Node 22, npm, just and Aiken v1.1.24. Create a [Demeter Ogmios 6](https://demeter.run/docs/ogmios) port on Cardano Preprod. Copy the root `.env.example` to `.env.local` if it doesn't already exist. Fill in `DEMETER_API_KEY` there. Never put a seed phrase in the web configuration. Use a test wallet with several ADA-only UTxOs, including separate collateral. Keep mainnet accounts disconnected.

From the repository root run

```sh
./pledge web
```

Open [Pledge Preprod](http://127.0.0.1:4173/preprod.html) in the browser with your wallet extension. Leave this terminal running. The launcher reloads the coordinator on the same port after a successful build. Restart the launcher after changing the key. The home page opens the same wallet-enabled marketplace. Activity templates start a new pledge. Published pledges and deposits come from the Preprod coordinator. The Preprod page disables transaction builds if the key or blueprint is missing or a devnet is configured. The launcher rebuilds the validator when Aiken and just are installed.

1. Connect a CIP-30 wallet set to Preprod. The wallet supplies its change address and unspent outputs to the loopback server for transaction building. The server checks the inputs against Preprod through Demeter before prompting for signatures.
2. Review and sign the Settings launch once. This wallet owns pause authority and receives the 1% protocol fee. Wait for the Settings output to appear. The page shows its policy and the Pledge escrow address.
3. Host Pickleball Doubles with a 5 tADA seat price and a closing time at least five minutes away. The host locks two reserves of 3 tADA each. The first pledge published by the Settings wallet also seeds a reusable 2 tADA fee balance. That wallet can fund the balance separately under Network & receipts. Activity details stay on the coordinator. Share the two output references and venue address for participants to verify.
4. Choose a seat count and an early, late or flexible time. Keep our seats together locks the whole party in one deposit. Turning it off funds a separate deposit per seat in the same transaction. Check the wallet's transaction details, fees and collateral before signing. For a full test, use three early, three late and two flexible deposits. Only ledger observations count toward a proposed group.
5. Review a full group and settle it. Four 5 tADA seats earn the host 19.80 tADA and the protocol 0.20 tADA. The full 3 tADA reserve takes the host’s return to 22.80 tADA. The second group settles separately. Leave another activity unmatched and open it with the original owner’s wallet after the deadline. New pledges return that owner’s unused deposits and session reserves together in one transaction. Earlier contracts require separate claims. Fees are separate.
6. Inspect the receipts. The server records the calculated hash before delivery. An unverified receipt can mean delayed inclusion, a failed submission, or an output spent before observation. Check the explorer before retrying. A Settings attempt blocks a duplicate launch. If definitively rejected, archive that unconfirmed launch record outside the registry with the server stopped before trying again.

**Pilot scope.** The standalone service and local launcher coordinate Cardano Preprod test funds. Back up the ignored `off-chain/.preprod/` directory and keep the same compiled validator version for recovery. It contains public transaction references, metadata and addresses, never wallet keys or signed transactions. A fresh checkout has a separate registry. This version tracks submissions through that coordinator only. The ledger determines whether a tracked output is still unspent. Observation is not finality and the page does not reconstruct historical spends or independently verify that an activity took place. Browser wallets with more than 200 inputs or no suitable ADA-only inputs need a smaller test account.

## Check the DRMZ Preprod pilot

The [protection page](https://pledge-preprod-production.up.railway.app/pledge/protection) explains party deposits, settlement, the 1% fee, recovery and the host’s responsibility for reservations. It derives the addresses from the coordinator’s observed Settings launch and this build’s compiled validators. The earlier pilot receipts are linked below.

| Reference | Cardanoscan Preprod |
| --- | --- |
| Current party-seat contract address | [addr_test1wph68f72fskevh9mtje27vuyskx2ufkcrqw6uu6xwpnd4aqej0754](https://preprod.cardanoscan.io/address/addr_test1wph68f72fskevh9mtje27vuyskx2ufkcrqw6uu6xwpnd4aqej0754) |
| Single-date Meetup contract address, derived from the pilot Settings | [addr_test1wpsl2qv4cfyh8qldcc53g7m4dk9u9hxvufk9uj6yhr0u04qnurspy](https://preprod.cardanoscan.io/address/addr_test1wpsl2qv4cfyh8qldcc53g7m4dk9u9hxvufk9uj6yhr0u04qnurspy) |
| tUSDM Meetup contract address, derived from the same Settings | [addr_test1wpmwtc3gce64ztfjleygw2g60hvpqpdn8ds7n67dwp4tz2sufeh5l](https://preprod.cardanoscan.io/address/addr_test1wpmwtc3gce64ztfjleygw2g60hvpqpdn8ds7n67dwp4tz2sufeh5l) |
| Supported Preprod tUSDM policy and fungible asset name | [e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9](https://preprod.cardanoscan.io/tokenPolicy/e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9) · `0014df10745553444d` |
| DRMZ single-date Meetup marker policy | [2ec130e30ae423f04e1ada98e2614e571908ad90c716de9ca0c27072](https://preprod.cardanoscan.io/tokenPolicy/2ec130e30ae423f04e1ada98e2614e571908ad90c716de9ca0c27072) |
| Settings token policy | [daac5fb8bad6a51804b39f67bd47cd1c0b1bd1d23b5967dbd65a90d4](https://preprod.cardanoscan.io/tokenPolicy/daac5fb8bad6a51804b39f67bd47cd1c0b1bd1d23b5967dbd65a90d4) |
| Settings address | [addr_test1wrd2chachtt22xqykw0k0028e5wqkx736ga4je7m6edfp4qm0gr5x](https://preprod.cardanoscan.io/address/addr_test1wrd2chachtt22xqykw0k0028e5wqkx736ga4je7m6edfp4qm0gr5x) |

**Try a stablecoin Meetup.** In Discover, choose Create a Pledge → Single-date Meetup → Test USDM. The host needs test ADA to launch. Guests need the exact Preprod tUSDM above and test ADA for network costs and the refundable 2 tADA per contribution. A party can pledge for two seats in one contribution. At payout, guests get their 2 tADA back and Pledge earns 1% in tUSDM. A cancellation returns both assets to each contributor in one transaction. The tUSDM script uses no permanent fee balance. The signed Hopnonymous receipt below belongs to the ADA version. [Moneta test-token faucet](https://tusdm.moneta.global/) · [Protocol rules](spec/pledge.md#preprod-tusdm-meetups).

**Retired pilots.** Network & receipts → Archived pledges contains the original zero-fee and earlier paid pilots. The original zero-fee escrow cleared its funds. The first four-seat paid escrow retains its 2 tADA base under its collection rule. [Original escrow](https://preprod.cardanoscan.io/address/addr_test1wr03em243e0vw8nsvy72lah4mm5dslkm65wn0dssfgm8fagl68psa) · [Four-seat balance receipt, output 2](https://preprod.cardanoscan.io/transaction/c09aa96d41d37dba4dacf6e354662e005295b42a77ab763440fb2ffa97e0b81b).

**Single-date DRMZ Meetup at Hopnonymous.** The host opened 30 seats at 10 tADA each with a minimum of 20 paid seats. In Preprod block 5,521,139, output `#0` held the 3 tADA refundable reserve and one event marker. Its inline datum records the seat price, goal, capacity and deadlines. Output `#1` held 2 tADA at the same address with a different datum identifying the reusable protocol fee balance. Output `#2` returned 25.048126 tADA in change. The network charged 0.212115 tADA. The launch opened registration with zero paid seats. [Open the invite](https://pledge-preprod-production.up.railway.app/pledge/invite/4ee4feb496e999d6a8de43404fc349f11589bd536b8ce305d57ec67e127ff9ac) · [Inspect the signed launch](https://preprod.cardanoscan.io/transaction/4ee4feb496e999d6a8de43404fc349f11589bd536b8ce305d57ec67e127ff9ac).

**Earlier two-date DRMZ Meetup.** The host funded two 10-seat sessions under the flexible-date contract. Unused reserves become recoverable after its original deadline. [Open the two-date invite](https://pledge-preprod-production.up.railway.app/pledge/invite/de6a076cd7ff8ce9826875cfb6e413e9c184f4110217ade1d5c1a5cb58b4cf27) · [Inspect the two-date launch](https://preprod.cardanoscan.io/transaction/de6a076cd7ff8ce9826875cfb6e413e9c184f4110217ade1d5c1a5cb58b4cf27).

Recorded public transactions include the [Settings launch](https://preprod.cardanoscan.io/transaction/6c063a558fca58d1c410b085b006fc17bfa7db0690644fa88d2e1be908f1686e) and the earlier Sunset Sailing pilot’s [session creation](https://preprod.cardanoscan.io/transaction/c09aa96d41d37dba4dacf6e354662e005295b42a77ab763440fb2ffa97e0b81b), [20 tADA deposit](https://preprod.cardanoscan.io/transaction/1c40ed8a51458da8446be198a42c34fd0a5b11c45ccda342f97f9488d2071ed8) and [recovery of that deposit](https://preprod.cardanoscan.io/transaction/7d87bbc69e905bab72af69e917d4d8a65d314f4b17a0418604b62bf43ea5c9f1). New party-seat invites have their own receipts.

## Try three simulations

Open [the examples in How it Works](http://127.0.0.1:4173/preprod.html#examples). Sunset Sailing shows how a flexible deposit can fill either group once. Pickleball Doubles lets you fill a session, submit its payout, and simulate the host sharing a court reservation. A live payout sends the deposits to the host, less the 1% protocol fee, and returns the session reserve. The venue and host arrange the reservation separately. Pottery Workshop lets you advance to the deadline and claim a seat deposit. Each example runs in the browser with simulated funds.

## Share a Preprod invite

An activity has a stable route at `/pledge/invite/<creation-transaction-hash>`. The server renders the activity’s title, place, times, seat price, and cover for messaging apps and social previews. The guest sees current availability after the coordinator reads Preprod. A wallet is required to fund a seat. Localhost invite links work on the host’s machine.

For a standalone Preprod pilot on Railway, give Pledge its own service, generated HTTPS domain and persistent volume. The domain root opens the app at `/pledge/`. Deploy the repository-root Dockerfile on Railway’s Linux x86_64 builder. It builds the validator blueprint with the pinned Aiken compiler, builds the application and starts `node dist/web.js` from `off-chain/`. Mount a persistent volume at `/data`. Set `PLEDGE_PUBLIC_ORIGIN` to the generated HTTPS origin, `PLEDGE_BIND_ADDRESS=0.0.0.0`, and `PLEDGE_DATA_DIR` to the pilot’s registry directory on the mounted volume. Configure the Demeter Ogmios key as a server-side variable. Use one coordinator per registry. On the first hosted boot, the optional server variable `PLEDGE_INITIAL_REGISTRY` can contain a JSON array of observed public event records, including the original Settings launch. The launcher fills missing receipt files on the volume and preserves existing records. Subsequent activity stays on the volume. Prepared wallet transactions stay in memory until signed or expired. A restart may require a fresh review. A DRMZ page can link to this site at any time. To move to a custom domain, attach it to the Railway service and set the public origin to match. The local launcher stays on loopback.

## Status

Development build targeting Cardano Preprod. The [off-chain matcher](off-chain/src/match.ts) assigns eligible deposits to groups of the published size. It proposes a plan without moving funds. [Tests](off-chain/src/match.test.ts) exercise 729 combinations of availability, including cases where only one session can fill. New pledges share the [party-seat validator](on-chain/validators/pledge_sized.ak). It enforces the published capacity, deposit terms, host payout and 1% fee, and returns an owner’s expired outputs together. Earlier ADA fee contracts retain their original script addresses and working balances. The token Meetup contract pays its 1% fee directly on confirmation. The [original validator](on-chain/validators/pledge.ak) remains available to recover earlier deposits on their original terms. ContractsLibrary Settings can pause settlement. After expiry, owners can reclaim deposits even during a pause. The Preprod interface uses MeshJS and a server-side Demeter Ogmios adapter. For public-chain evidence, see [the pilot receipts](#check-the-drmz-preprod-pilot) or open Network & receipts in the app. Wallet-signed settlement of a new party-seat session is a separate milestone.

The legacy [Yaci test](off-chain/src/contract.integration.test.ts) uses one disposable wallet to fund five flexible seats across two session choices. It settles four seats for 23 test ADA including the 3 ADA reserve, pauses Settings and recovers the fifth seat for 5 test ADA. This fixture checks distinct deposits. It does not establish independent human identities. The same Yaci run also launches a single-date Meetup, funds two seats from a separate guest wallet, then executes a host-signed cancellation during a Settings pause. The guest receives the full contribution and the host recovers the reserve in that transaction. The original gift-card CLI remains a scaffold example.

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
