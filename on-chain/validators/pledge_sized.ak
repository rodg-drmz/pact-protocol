use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use cardano/address.{Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, OutputReference, Spend, Transaction,
}
use helpers.{
  mock_input, mock_output_reference, test_policy_id, test_settings_policy,
  test_settings_token_name, with_settings,
}
use protocol_settings

pub type Pledge {
  Session {
    payee: VerificationKeyHash,
    price: Int,
    expires: Int,
    capacity: Int,
  }
  Deposit {
    owner: VerificationKeyHash,
    choices: List<OutputReference>,
    payee: VerificationKeyHash,
    price: Int,
    expires: Int,
  }
  FeeBalance
}

pub type Action {
  Settle { session: OutputReference }
  Refund
  Collect
}

fn read_inline(input: Input) -> Pledge {
  expect InlineDatum(raw) = input.output.datum
  expect terms: Pledge = raw
  terms
}

fn accepts(
  input: Input,
  session: OutputReference,
  payee: VerificationKeyHash,
  price: Int,
  validity: interval.Interval,
) -> Bool {
  expect Deposit { choices, payee: recipient, price: seat, expires, .. } = read_inline(
    input,
  )
  and {
    when choices is {
      [one] -> one == session
      [a, b] -> a != b && ( a == session || b == session )
      _ -> False
    },
    recipient == payee,
    seat == price,
    input.output.value == assets.from_lovelace(price),
    interval.is_entirely_before(validity, expires),
  }
}

validator sized_commitment(
  settings_policy: PolicyId,
  settings_name: AssetName,
  treasury: VerificationKeyHash,
) {
  spend(
    _datum: Option<Pledge>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    let credential = own.output.address.payment_credential
    expect Script(_) = credential
    expect assets.is_zero(tx.mint)
    expect !interval.is_empty(tx.validity_range)
    // The session input verifies the whole group once. Each companion input
    // verifies that this same validator runs that exact settlement branch.
    let anchor_ref = when action is {
      Settle { session } -> session
      _ -> own_ref
    }
    if own_ref != anchor_ref {
      let session = anchor_ref
      expect Some(anchor) = transaction.find_input(tx.inputs, session)
      expect Session { .. } = read_inline(anchor)
      expect Some(raw) = pairs.get_first(tx.redeemers, Spend(session))
      expect anchor_action: Action = raw
      anchor.output.address.payment_credential == credential && anchor_action == action
    } else {
      let locked = list.filter(
        tx.inputs,
        fn(i) {
          when i.output.address.payment_credential is {
            VerificationKey(_) -> False
            Script(_) -> True
          }
        },
      )
      when action is {
        Refund -> {
          expect [_] = locked
          let (owner, expiry) = when read_inline(own) is {
            Deposit { owner, expires, .. } -> (owner, expires)
            Session { payee, expires, .. } -> (payee, expires)
            FeeBalance -> fail
          }
          and {
            interval.is_entirely_after(tx.validity_range, expiry - 1),
            list.has(tx.extra_signatories, owner),
            list.any(
              tx.outputs,
              fn(o) {
                o.address.payment_credential == VerificationKey(owner) && o.value == own.output.value
              },
            ),
          }
        }
        Collect -> {
          expect [_] = locked
          expect FeeBalance = read_inline(own)
          list.has(tx.extra_signatories, treasury) && list.any(
            tx.outputs,
            fn(o) {
              o.address == own.output.address && o.datum == own.output.datum && o.reference_script == None && o.value == assets.from_lovelace(
                2_000_000,
              )
            },
          )
        }
        Settle { session } -> {
          expect
            list.all(
              locked,
              fn(i) { i.output.address.payment_credential == credential },
            )
          expect ([venue], others) = list.partition(
            locked,
            fn(i) { i.output_reference == session },
          )
          let (balances, seats) = list.partition(
            others,
            fn(i) { read_inline(i) == FeeBalance },
          )
          expect Session { payee, price, expires, capacity } = read_inline(
            venue,
          )
          // The ledger enforces uniqueness of spending input references.
          expect
            capacity >= 2 && capacity <= 12 && list.length(seats) == capacity
          let reserve = assets.lovelace_of(venue.output.value)
          let gross = capacity * price
          let fee = gross / 100
          let venue_amount = reserve + gross - fee
          let paid = fn(recipient, amount) {
            list.any(
              tx.outputs,
              fn(o) {
                o.address.payment_credential == VerificationKey(recipient) && o.value == assets.from_lovelace(
                  amount,
                )
              },
            )
          }
          let settings = protocol_settings.read(
            tx,
            settings_policy,
            settings_name,
          )
          and {
            !settings.pause_protocol,
            price > 0,
            reserve > 0,
            venue.output.value == assets.from_lovelace(reserve),
            interval.is_entirely_before(tx.validity_range, expires),
            list.all(
              seats,
              fn(i) { accepts(i, session, payee, price, tx.validity_range) },
            ),
            fee > 0,
            when balances is {
              [] ->
                if payee == treasury {
                  paid(treasury, venue_amount + fee)
                } else {
                  paid(payee, venue_amount) && paid(treasury, fee)
                }
              [balance] -> {
                let before = assets.lovelace_of(balance.output.value)
                paid(payee, venue_amount) && balance.output.value == assets.from_lovelace(
                  before,
                ) && list.any(
                  tx.outputs,
                  fn(o) {
                    o.address == balance.output.address && o.datum == balance.output.datum && o.reference_script == None && o.value == assets.from_lovelace(
                      before + fee,
                    )
                  },
                )
              }
              _ -> False
            },
          }
        }
      }
    }
  }

  else(_) {
    fail
  }
}

fn recovery_terms(input: Input) -> (VerificationKeyHash, Int) {
  when read_inline(input) is {
    Deposit { owner, expires, .. } -> (owner, expires)
    Session { payee, expires, .. } -> (payee, expires)
    FeeBalance -> fail
  }
}

// New outputs use a distinct script. Existing sized outputs retain their
// original script and single-input refund. Settlement and fee collection
// keep using the same sized rules.
validator bundled_commitment(
  settings_policy: PolicyId,
  settings_name: AssetName,
  treasury: VerificationKeyHash,
) {
  spend(
    datum: Option<Pledge>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    if action == Refund {
      expect Some(own) = transaction.find_input(tx.inputs, own_ref)
      let credential = own.output.address.payment_credential
      expect Script(_) = credential
      let (owner, _) = recovery_terms(own)
      expect list.has(tx.extra_signatories, owner)
      expect assets.is_zero(tx.mint)
      expect !interval.is_empty(tx.validity_range)
      let refund: Data = Refund
      let total = list.foldl(
        tx.inputs,
        assets.zero,
        fn(input, sum) {
          when input.output.address.payment_credential is {
            VerificationKey(_) -> sum
            Script(_) -> {
              expect input.output.address.payment_credential == credential
              let (recipient, expires) = recovery_terms(input)
              expect recipient == owner
              expect interval.is_entirely_after(tx.validity_range, expires - 1)
              expect
                pairs.get_first(tx.redeemers, Spend(input.output_reference)) == Some(
                  refund,
                )
              assets.merge(sum, input.output.value)
            }
          }
        },
      )
      list.any(
        tx.outputs,
        fn(o) {
          o.address.payment_credential == VerificationKey(owner) && o.value == total
        },
      )
    } else {
      sized_commitment.spend(
        settings_policy,
        settings_name,
        treasury,
        datum,
        action,
        own_ref,
        tx,
      )
    }
  }

  else(_) {
    fail
  }
}

fn accepts_party(
  input: Input,
  session: OutputReference,
  payee: VerificationKeyHash,
  price: Int,
  value: Int,
  validity: interval.Interval,
) -> Bool {
  expect Deposit { choices, payee: recipient, price: seat, expires, .. } = read_inline(
    input,
  )
  and {
    when choices is {
      [one] -> one == session
      [a, b] -> a != b && ( a == session || b == session )
      _ -> False
    },
    recipient == payee,
    seat == price,
    input.output.value == assets.from_lovelace(value),
    interval.is_entirely_before(validity, expires),
  }
}

fn party_script_inputs(tx: Transaction) -> List<Input> {
  list.filter(
    tx.inputs,
    fn(i) {
      when i.output.address.payment_credential is {
        VerificationKey(_) -> False
        Script(_) -> True
      }
    },
  )
}

// The first script input checks the whole refund. The others require that same
// script and Refund redeemer there, keeping large family refunds within budget.
fn refund_party(own: Input, tx: Transaction) -> Bool {
  let locked = party_script_inputs(tx)
  expect [first, ..] = locked
  let credential = own.output.address.payment_credential
  let refund: Data = Refund
  if first.output_reference != own.output_reference {
    first.output.address.payment_credential == credential && pairs.get_first(
      tx.redeemers,
      Spend(first.output_reference),
    ) == Some(refund)
  } else {
    let (owner, _) = recovery_terms(own)
    expect list.has(tx.extra_signatories, owner)
    let total = list.foldl(
      locked,
      assets.zero,
      fn(input, sum) {
        expect input.output.address.payment_credential == credential
        let (recipient, expiry) = recovery_terms(input)
        expect recipient == owner
        expect interval.is_entirely_after(tx.validity_range, expiry - 1)
        expect
          pairs.get_first(tx.redeemers, Spend(input.output_reference)) == Some(
            refund,
          )
        assets.merge(sum, input.output.value)
      },
    )
    list.any(
      tx.outputs,
      fn(o) {
        o.address.payment_credential == VerificationKey(owner) && o.value == total
      },
    )
  }
}

validator party_commitment(
  settings_policy: PolicyId,
  settings_name: AssetName,
  treasury: VerificationKeyHash,
) {
  spend(
    _datum: Option<Pledge>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    let credential = own.output.address.payment_credential
    expect Script(_) = credential
    expect assets.is_zero(tx.mint) && !interval.is_empty(tx.validity_range)
    when action is {
      Settle { session } ->
        if session != own_ref {
          expect Some(anchor) = transaction.find_input(tx.inputs, session)
          expect Session { .. } = read_inline(anchor)
          let settle: Data = action
          anchor.output.address.payment_credential == own.output.address.payment_credential && pairs.get_first(
            tx.redeemers,
            Spend(session),
          ) == Some(settle)
        } else {
          let others = list.filter(
            party_script_inputs(tx),
            fn(i) { i.output_reference != session },
          )
          expect
            list.all(
              others,
              fn(i) { i.output.address.payment_credential == credential },
            )
          let (balances, seats) = list.partition(
            others,
            fn(i) { read_inline(i) == FeeBalance },
          )
          expect Session { payee, price, expires, capacity } = read_inline(own)
          expect capacity >= 2 && capacity <= 12 && price > 0
          // Each party is one indivisible input. Its value funds a whole number of seats.
          let funded = list.foldl(
            seats,
            0,
            fn(i, total) {
              let value = assets.lovelace_of(i.output.value)
              expect value > 0 && value % price == 0
              expect
                accepts_party(
                  i,
                  session,
                  payee,
                  price,
                  value,
                  tx.validity_range,
                )
              total + value / price
            },
          )
          expect funded == capacity
          let reserve = assets.lovelace_of(own.output.value)
          let gross = capacity * price
          let fee = gross / 100
          let venue_amount = reserve + gross - fee
          let paid = fn(recipient, amount) {
            list.any(
              tx.outputs,
              fn(o) {
                o.address.payment_credential == VerificationKey(recipient) && o.value == assets.from_lovelace(
                  amount,
                )
              },
            )
          }
          let settings = protocol_settings.read(
            tx,
            settings_policy,
            settings_name,
          )
          and {
            !settings.pause_protocol,
            reserve > 0,
            own.output.value == assets.from_lovelace(reserve),
            interval.is_entirely_before(tx.validity_range, expires),
            fee > 0,
            when balances is {
              [] ->
                if payee == treasury {
                  paid(treasury, venue_amount + fee)
                } else {
                  paid(payee, venue_amount) && paid(treasury, fee)
                }
              [balance] -> {
                let before = assets.lovelace_of(balance.output.value)
                paid(payee, venue_amount) && balance.output.value == assets.from_lovelace(
                  before,
                ) && list.any(
                  tx.outputs,
                  fn(o) {
                    o.address == balance.output.address && o.datum == balance.output.datum && o.reference_script == None && o.value == assets.from_lovelace(
                      before + fee,
                    )
                  },
                )
              }
              _ -> False
            },
          }
        }
      Refund -> refund_party(own, tx)
      Collect -> {
        expect [_] = party_script_inputs(tx)
        expect FeeBalance = read_inline(own)
        list.has(tx.extra_signatories, treasury) && list.any(
          tx.outputs,
          fn(o) {
            o.address == own.output.address && o.datum == own.output.datum && o.reference_script == None && o.value == assets.from_lovelace(
              2_000_000,
            )
          },
        )
      }
    }
  }

  else(_) {
    fail
  }
}

const test_price = 20_000_000

const cutoff = 100_000

fn fixture_input(index: Int, terms: Pledge, lovelace: Int) -> Input {
  let input = mock_input(mock_output_reference(index))
  Input {
    ..input,
    output: transaction.Output {
      ..input.output,
      address: address.from_script(test_policy_id),
      value: assets.from_lovelace(lovelace),
      datum: InlineDatum(terms),
    },
  }
}

fn sized_group(capacity: Int, funded: Int) -> Transaction {
  let session = mock_output_reference(0)
  let venue = fixture_input(
    0,
    Session {
      payee: test_policy_id,
      price: test_price,
      expires: cutoff,
      capacity,
    },
    3_000_000,
  )
  let seats = list.range(1, funded)
    |> list.map(
        fn(index) {
          fixture_input(
            index,
            Deposit {
              owner: test_policy_id,
              choices: [session],
              payee: test_policy_id,
              price: test_price,
              expires: cutoff,
            },
            test_price,
          )
        },
      )
  let payment = mock_input(session).output
  let action: Data = Settle { session }
  with_settings(
    Transaction {
      ..transaction.placeholder,
      inputs: [venue, ..seats],
      outputs: [
        transaction.Output {
          ..payment,
          value: assets.from_lovelace(3_000_000 + funded * test_price),
        },
      ],
      redeemers: [Pair(Spend(session), action)],
      validity_range: interval.entirely_before(cutoff),
    },
    False,
  )
}

fn check_group(tx: Transaction, index: Int) -> Bool {
  sized_commitment.spend(
    test_settings_policy,
    test_settings_token_name,
    test_policy_id,
    None,
    Settle { session: mock_output_reference(0) },
    mock_output_reference(index),
    tx,
  )
}

test six_seat_group_uses_its_published_capacity() {
  let tx = sized_group(6, 6)
  check_group(tx, 0) && check_group(tx, 5)
}

test four_cannot_release_a_six_seat_session() fail {
  check_group(sized_group(6, 4), 0)
}

test extra_seat_cannot_be_consumed() fail {
  check_group(sized_group(6, 7), 0)
}

test deposit_requires_the_anchor_to_settle() {
  let tx = sized_group(6, 6)
  let other: Data = Refund
  !check_group(
    Transaction {
      ..tx,
      redeemers: [Pair(Spend(mock_output_reference(0)), other)],
    },
    1,
  )
}

test sized_group_obeys_settings_pause() {
  !check_group(with_settings(sized_group(6, 6), True), 0)
}

fn reserve_for(owner: VerificationKeyHash, expires: Int) -> Pledge {
  Session { payee: owner, price: test_price, expires, capacity: 4 }
}

fn recovery_fixture(second: Pledge, returned: Int) -> Transaction {
  let left = fixture_input(0, reserve_for(test_policy_id, cutoff), 3_000_000)
  let right = fixture_input(1, second, 3_000_000)
  let refund: Data = Refund
  let payment = mock_input(left.output_reference).output
  Transaction {
    ..transaction.placeholder,
    inputs: [left, right],
    outputs: [
      transaction.Output { ..payment, value: assets.from_lovelace(returned) },
    ],
    extra_signatories: [test_policy_id],
    redeemers: [
      Pair(Spend(left.output_reference), refund),
      Pair(Spend(right.output_reference), refund),
    ],
    validity_range: interval.entirely_after(cutoff),
  }
}

fn check_recovery(tx: Transaction, index: Int) -> Bool {
  bundled_commitment.spend(
    test_settings_policy,
    test_settings_token_name,
    test_policy_id,
    None,
    Refund,
    mock_output_reference(index),
    tx,
  )
}

test both_reserves_return_in_full_without_settings() {
  let tx = recovery_fixture(reserve_for(test_policy_id, cutoff), 6_000_000)
  check_recovery(tx, 0) && check_recovery(tx, 1)
}

test returning_only_one_reserve_is_insufficient() {
  !check_recovery(
    recovery_fixture(reserve_for(test_policy_id, cutoff), 3_000_000),
    0,
  )
}

test every_bundled_output_must_be_expired() fail {
  check_recovery(
    recovery_fixture(reserve_for(test_policy_id, cutoff + 10_000), 6_000_000),
    0,
  )
}

test bundled_outputs_require_the_same_owner() fail {
  check_recovery(
    recovery_fixture(reserve_for(test_settings_policy, cutoff), 6_000_000),
    0,
  )
}

test bundled_recovery_requires_owner_signature() fail {
  let tx = recovery_fixture(reserve_for(test_policy_id, cutoff), 6_000_000)
  check_recovery(Transaction { ..tx, extra_signatories: [] }, 0)
}

test treasury_balance_cannot_enter_user_recovery() fail {
  check_recovery(recovery_fixture(FeeBalance, 6_000_000), 0)
}

fn party_group(capacity: Int, one: Int, two: Int) -> Transaction {
  let tx = sized_group(capacity, capacity)
  expect [venue, first, second, ..] = tx.inputs
  Transaction {
    ..tx,
    inputs: [
      venue,
      Input {
        ..first,
        output: transaction.Output {
          ..first.output,
          value: assets.from_lovelace(one),
        },
      },
      Input {
        ..second,
        output: transaction.Output {
          ..second.output,
          value: assets.from_lovelace(two),
        },
      },
    ],
  }
}

fn check_party(tx: Transaction, index: Int, action: Action) -> Bool {
  party_commitment.spend(
    test_settings_policy,
    test_settings_token_name,
    test_policy_id,
    None,
    action,
    mock_output_reference(index),
    tx,
  )
}

test two_party_deposits_fund_four_seats() {
  let tx = party_group(4, 2 * test_price, 2 * test_price)
  let action = Settle { session: mock_output_reference(0) }
  check_party(tx, 0, action) && check_party(tx, 1, action) && check_party(
    tx,
    2,
    action,
  )
}

test cannot_use_only_one_seat_from_a_pair() fail {
  check_party(
    party_group(2, 2 * test_price, test_price),
    0,
    Settle { session: mock_output_reference(0) },
  )
}

test every_party_must_fund_whole_seats() fail {
  check_party(
    party_group(4, test_price + 1, 3 * test_price - 1),
    0,
    Settle { session: mock_output_reference(0) },
  )
}

test partial_party_refund_fails() {
  !check_party(
    recovery_fixture(reserve_for(test_policy_id, cutoff), 3_000_000),
    0,
    Refund,
  )
}

test party_refund_needs_the_owners_signature() fail {
  let tx = recovery_fixture(reserve_for(test_policy_id, cutoff), 6_000_000)
  check_party(Transaction { ..tx, extra_signatories: [] }, 0, Refund)
}
