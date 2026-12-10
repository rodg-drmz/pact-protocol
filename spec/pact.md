# PACT v0 design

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
