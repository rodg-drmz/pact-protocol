# Pledge v0 design

The host publishes two session options with the same seat count and price in test ADA. The host selects 2–12 seats per session before funding the reserves. Four is the default. Offer one session or both at commitment time. A funded output represents one seat or a party that must attend together. The interface distinguishes flexible interest from a confirmed booking.

## Settlement

1. Bind the deposit to its owner, approved session IDs, payee, price and expiry. Use an authenticated, single-use session output to prevent duplicate closure. Never put names, email addresses or calendars on chain.
2. Find a disjoint assignment off chain. Prefer the assignment filling the most seats. For equal seat counts fill the early session first, assigning fixed requests before flexible ones and sorting references within each category. Show the allocation to the participants. Optimality is a property of the matcher, not a ledger guarantee.
3. The validator checks a full roster, one allocation per deposit, the approved terms, validity interval and exact aggregate payout. A payment covering one session cannot also satisfy a second session. Require enough separately supplied ADA for transaction fees and output minimums.
4. Read the authentic ContractsLibrary Settings reference before settlement. A pause may block settlement. It must never prevent a participant recovering an expired deposit.
5. After expiry, allow owner-signed recovery independent of the organizer, other pledges and Settings availability. Submit a transaction to reclaim funds. Expiry alone does not transfer them.

## Acceptance cases

Three early-only, three late-only and two flexible deposits fill eight seats. With just one flexible deposit, confirm at most one session. Reject duplicate references, unapproved assignments, changed payees, underpayment, premature refunds, late settlement and forged settings. Verify an expired owner refund during a pause. Measure transaction size and execution budgets before increasing group sizes.

Preprod deployment must establish how to handle provider failures and conflicting spends. A ledger booking alone cannot verify that the venue actually delivered a service.

## Original Preprod contract

The spending script is parameterized by the deployment's Settings policy and asset name. Session and deposit outputs at this script carry inline data. Session identity is its original transaction hash and output index. Before signing, the participant must verify the organizer's published reference, payee, price and deadline. Anyone can create a lookalike output but its reference will differ. There is no Pledge minting policy.

- `Session(payee, price, expires)` holds the venue's ADA reserve. The payee is a payment verification key hash. Times are POSIX milliseconds and amounts are lovelace.
- `Deposit(owner, choices, payee, price, expires)` holds exactly one seat price. Choices contain one or two distinct original session references. Alternative sessions share payee and price in this version. A pledge may expire independently. Each seat counts a distinct UTxO, not a verified human.
- `Settle(sessionRef)` consumes exactly one session and four distinct compatible deposits from this script. A transaction may include key inputs for fees. No other script spends or minting are permitted. The validity range must fall strictly before all five expiries. Check the authentic Settings reference and require an unpaused state. Pay one ADA-only output of four prices plus the entire session reserve to the agreed payment key. Each session settles separately, so a match spanning two sessions is a proposal without a cross-session atomic guarantee.
- `Refund` consumes one script input, with other key inputs allowed. At or after its expiry, the owner (payee for a session) must sign and receive the whole original value in one output. No Settings input is needed. The pause cannot prevent refunds. Both branches require fees funded separately.

Clients must construct well-formed inline data. Sending funds to the script with undecodable data can lock them. Neither a venue's performance nor the matching engine's optimality is verified by this script.

## Current Preprod settlement and relaunch

Earlier four-seat fee pledges use `pledge_fee.paid_commitment`, parameterized with the Settings policy, asset name and the original Settings wallet’s payment key. For each settled group of four, the validator requires a protocol fee of `floor(4 × price / 100)` lovelace. The host receives the remaining deposits and the full session reserve. Network fees come from separate inputs. For four seats at 20 tADA, the host receives 79.20 tADA plus its 3 tADA reserve, and the protocol earns 0.80 tADA.

When the host and treasury share a payment key, one output carries both shares. A separate treasury can receive an exact fee output when it meets the ledger minimum. For smaller payments, settlement can spend a treasury fee balance and recreate it with exactly the fee added. The Settings wallet supplies the initial 2 tADA and can collect accrued fees while retaining that working balance.

Earlier fee pledges of other sizes use `pledge_sized.sized_commitment`. The session datum records the immutable capacity as a fourth field. The session input checks exactly that many distinct compatible spending inputs, the Settings reference, validity, and the host and treasury shares based on the full roster. Companion inputs verify the same script credential and the session input's settlement redeemer. The ledger enforces unique spending references. Each fee contract retains its own working balance for small payments. A funded four-seat pledge continues to use its original validator, including the previous zero-fee pilot.

The progress display marks an unassigned flexible deposit in each open session it could attend. Only the matcher's disjoint full rosters enable payout. Once the matcher assigns a deposit to a complete group, its seat stops contributing to the other row.

Earlier pledges keep the script and deadline chosen when they were funded. The coordinator closes the original zero-fee pilot to new joins and retains their receipts and owner-signed recovery actions. New activities start from Discover. Each expired, unspent seat or reserve can be recovered independently for its full value.

## Earlier pledges with bundled recovery

The earlier bundled-recovery version uses `pledge_sized.bundled_commitment` for every supported size. Its pledges share a fee balance. Settlement and treasury collection use the sized contract’s existing rules. An expired recovery can consume the connected owner’s remaining seat deposit and either or both session reserves for the selected pledge. Every script input must use this validator and the refund action, belong to the same payment key, and be past its own deadline. The owner must sign and receive the exact sum of all those input values in one output. A fee balance cannot participate. No protocol fee applies. Network fees come from wallet funds.

The review lists the selected amounts before signing. The refund receipt records every consumed reference. If an item has already been spent, the coordinator requires a fresh review. Already-funded plans retain their original script hashes and single-output refund rules.

## Party seats

New sessions use `pledge_sized.party_commitment`. A wallet approves one join per activity and chooses from one seat up to the published session capacity. The default keeps a party together. A single ADA-only deposit output holds the seat price multiplied by the number of seats. Its datum commits to the unit price, owner, payee, deadline and approved session references. At settlement the validator counts whole seats from each input’s locked value, requires the exact session capacity and verifies the usual host payout and 1% fee. Consuming that indivisible output assigns the entire party to just one approved session.

Guests can explicitly allow separate assignments. The same signed join then creates one independently spendable output per seat. The coordinator tracks each output through confirmation, settlement and recovery. It checks whether the whole request can fit alongside confirmed and recently submitted deposits before preparing and again before submitting. Matching searches disjoint assignments, prioritizing the most complete rosters, then the most guests who still fit across both sessions. Equally good choices favor the early session. No roster can count part of a shared deposit.

After expiry the paying wallet can reclaim all of its remaining deposit outputs and host reserves for that pledge together. The first script input verifies every refund input, deadline, signer and the exact aggregate return. Each companion requires the same validator and refund redeemer on that first input. Earlier invites continue using their published validator, fee account, one-seat join and recovery rules.

## Preprod pilot client

The loopback coordinator uses the Demeter Ogmios 6 Preprod port for tip, ledger parameters, Plutus costs, unspent outputs and transaction delivery. A CIP-30 wallet supplies candidate inputs and signs the reviewed body. The client checks the wallet network ID, then the server resolves input references and addresses against Preprod. All app-created sessions and deposits in one activity share its deadline. The client requires at least 5 test ADA per seat. The host funds two 3 test ADA reserves. Settings comes from the locally recorded launch and is checked for new sessions, joins and settlements. Expired returns bypass Settings.

The server stores public output references before attempting submission and accepts only witnesses for its own short-lived drafts. It never automatically resubmits. A reference commits to the transaction body that specified the output. Only observed session and deposit references still present at the derived Pledge address enter matching. Conflicting spends invalidate stale proposals. Each settlement is independently reviewed and signed. Missing local records, external deposits and historical spends require separate reconciliation. The local booking list is not a public chain index.

For an expired recovery the coordinator looks up each requested output by transaction hash and index, verifies its pledge and script address, and uses the current Preprod tip as the start of the spending interval. A separate wallet input pays the network fee so the owner receives the full locked amount. If the builder needs collateral that the wallet holds separately, the client can request that selection for collateral and prepare another unsigned review.

## Single-date Meetups

A Meetup publishes one date, a registration cutoff, a host confirmation deadline before the event, a capacity of 1–30 seats, and either a minimum attendance or a gross funding goal. Seat contributions can cover a whole party. Up to ten additional sponsor contributions fund the same goal without taking seats. Registration remains open after reaching the goal. The terms are immutable once funded.

The initial host transaction mints a unique event marker using the existing one-shot policy and locks it with a 3 tADA reserve. Each signed contribution consumes that event output and recreates it with the same marker, terms, earlier entries and their full funds. Competing joins must refresh against the new output. The bounded roster records refund addresses, seat quantities and contributed lovelace. Confirmed seats and funding come from this on-chain roster. Flexible-date pledges continue using their original, separate deposit outputs.

Only the host can confirm a qualifying Meetup, after registration closes and before the confirmation deadline. A confirmed payout burns the marker, pays exactly 1% of all contributions to the Settings treasury and returns the rest plus the reserve to the host. Settings can pause confirmation. The host may instead cancel any still-open escrow, including before registration closes. Once registration closes below the goal, or the confirmation window expires, anyone can sign to return the funds. Both return paths burn the marker, pay each original address its full contribution and return the host reserve in the same transaction. No Settings approval or protocol fee applies to returns. The submitting wallet pays the network fee. After a confirmed payout the host handles venue cancellations and refunds.

## Preprod tUSDM Meetups

A host chooses one currency when opening a single-date Meetup. Test ADA uses the existing Meetup validator. Test USDM uses a separate validator with the same event marker scheme, attendance or funding goals, registration cutoff and host confirmation deadline. The fungible Preprod token is identified by policy `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9` and asset name `0014df10745553444d`. Prices and sponsorships are stored as integers in millionths of one tUSDM. Existing ADA events retain their original terms.

- The host supplies a refundable 3 tADA reserve. Opening an event requires no tUSDM or protocol fee balance.
- Every seat pledge or sponsorship contributes its tokens and 2 tADA. One contribution may cover several seats. The event output holds the reserve, one event marker, all contributed tokens and 2 tADA per contribution. Wallet fees and collateral are separate.
- On successful confirmation, the host receives the reserve plus 99% of the tokens. The Settings treasury receives 1%, rounded down in token units. The confirming wallet supplies the ADA needed for the treasury output. If the host controls the treasury payment key, both token shares arrive in the host output. Every contribution receives its 2 tADA back in a distinct wallet output.
- The host may cancel before payout. Anyone may trigger returns after a missed goal or confirmation deadline. In one transaction, each original address receives its exact tUSDM and 2 tADA, and the host receives the reserve. Returns work during a Settings pause. A successful payout ends escrow protection.
- Changing the token policy or name changes the script hash. Mainnet USDM requires a separate deployment. The existing flexible-date validator continues to accept test ADA.

## Archived deployments

The original zero-fee pilot and the earlier fixed, sized and bundled single-seat versions are closed to new pledges. Receipts, validators and existing settlement and recovery rules are retained. The old four-seat fee balance can release accrued fees only. Its collection rule recreates exactly 2 tADA under the same script and datum.
