# Pledge v0 design

Start with two sessions, each requiring exactly four seats, and a fixed price in test ADA. Offer one session or both at commitment time. One funded output represents one seat request. The interface distinguishes flexible interest from a confirmed booking.

## Settlement

1. Bind the deposit to its owner, approved session IDs, payee, price and expiry. Use an authenticated, single-use session output to prevent duplicate closure. Never put names, email addresses or calendars on chain.
2. Find a disjoint assignment off chain. Prefer the assignment filling the most seats. For equal seat counts fill the early session first, assigning fixed requests before flexible ones and sorting references within each category. Show the allocation to the participants. Optimality is a property of the matcher, not a ledger guarantee.
3. The validator checks a full roster, one allocation per deposit, the approved terms, validity interval and exact aggregate payout. A payment covering one session cannot also satisfy a second session. Require enough separately supplied ADA for transaction fees and output minimums.
4. Read the authentic ContractsLibrary Settings reference before settlement. A pause may block settlement. It must never prevent a participant recovering an expired deposit.
5. After expiry, allow owner-signed recovery independent of the organizer, other pledges and Settings availability. Submit a transaction to reclaim funds. Expiry alone does not transfer them.

## Acceptance cases

Three early-only, three late-only and two flexible deposits fill eight seats. With just one flexible deposit, confirm at most one session. Reject duplicate references, unapproved assignments, changed payees, underpayment, premature refunds, late settlement and forged settings. Verify an expired owner refund during a pause. Measure transaction size and execution budgets before increasing group sizes.

Preprod deployment must establish how to handle provider failures and conflicting spends. A ledger booking alone cannot verify that the venue actually delivered a service.

## On-chain contract for the first Preprod version

The spending script is parameterized by the deployment's Settings policy and asset name. Session and deposit outputs at this script carry inline data. Session identity is its original transaction hash and output index. Before signing, the participant must verify the organizer's published reference, payee, price and deadline. Anyone can create a lookalike output but its reference will differ. There is no Pledge minting policy.

- `Session(payee, price, expires)` holds the venue's ADA reserve. The payee is a payment verification key hash. Times are POSIX milliseconds and amounts are lovelace.
- `Deposit(owner, choices, payee, price, expires)` holds exactly one seat price. Choices contain one or two distinct original session references. Alternative sessions share payee and price in this version. A pledge may expire independently. Each seat counts a distinct UTxO, not a verified human.
- `Settle(sessionRef)` consumes exactly one session and four distinct compatible deposits from this script. A transaction may include key inputs for fees. No other script spends or minting are permitted. The validity range must fall strictly before all five expiries. Check the authentic Settings reference and require an unpaused state. Pay one ADA-only output of four prices plus the entire session reserve to the agreed payment key. Each session settles separately, so a match spanning two sessions is a proposal without a cross-session atomic guarantee.
- `Refund` consumes one script input, with other key inputs allowed. At or after its expiry, the owner (payee for a session) must sign and receive the whole original value in one output. No Settings input is needed. The pause cannot prevent refunds. Both branches require fees funded separately.

Clients must construct well-formed inline data. Sending funds to the script with undecodable data can lock them. Neither a venue's performance nor the matching engine's optimality is verified by this script.

## Preprod pilot client

The loopback coordinator uses the Demeter Ogmios 6 Preprod port for tip, ledger parameters, Plutus costs, unspent outputs and transaction delivery. A CIP-30 wallet supplies candidate inputs and signs the reviewed body. The client checks the wallet network ID, then the server resolves input references and addresses against Preprod. All app-created sessions and deposits in one activity share its deadline. The client requires at least 5 test ADA per seat. The host funds two 3 test ADA reserves. Settings comes from the locally recorded launch and is checked for new sessions, joins and settlements. Expired returns bypass Settings.

The server stores public output references before attempting submission and accepts only witnesses for its own short-lived drafts. It never automatically resubmits. A reference commits to the transaction body that specified the output. Only observed session and deposit references still present at the derived Pledge address enter matching. Conflicting spends invalidate stale proposals. Each settlement is independently reviewed and signed. Missing local records, external deposits and historical spends require separate reconciliation. The local booking list is not a public chain index.
