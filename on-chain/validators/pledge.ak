use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use cardano/address.{Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use helpers.{
  mock_input, mock_output_reference, test_policy_id, test_settings_policy,
  test_settings_token_name, with_settings,
}
use protocol_settings

pub type Pledge {
  Session { payee: VerificationKeyHash, price: Int, expires: Int }
  Deposit {
    owner: VerificationKeyHash,
    choices: List<OutputReference>,
    payee: VerificationKeyHash,
    price: Int,
    expires: Int,
  }
}

pub type Action {
  Settle { session: OutputReference }
  Refund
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

// Every script spend must belong to this instance. One exact aggregate
// payment cannot also authorize another session or a second refund.
validator commitment(settings_policy: PolicyId, settings_name: AssetName) {
  spend(
    _datum: Option<Pledge>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    let credential = own.output.address.payment_credential
    expect Script(_) = credential
    let locked = list.filter(
      tx.inputs,
      fn(i) {
        when i.output.address.payment_credential is {
          VerificationKey(_) -> False
          Script(_) -> True
        }
      },
    )
    expect assets.is_zero(tx.mint)
    expect !interval.is_empty(tx.validity_range)
    when action is {
      Refund -> {
        expect [_] = locked
        let (owner, expiry) = when read_inline(own) is {
          Deposit { owner, expires, .. } -> (owner, expires)
          Session { payee, expires, .. } -> (payee, expires)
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
      Settle { session } -> {
        expect [_, _, _, _, _] = locked
        expect
          list.all(
            locked,
            fn(i) { i.output.address.payment_credential == credential },
          )
        expect ([venue], seats) = list.partition(
          locked,
          fn(i) { i.output_reference == session },
        )
        expect [_,
              _,
              _, _] = list.unique(list.map(seats, fn(i) { i.output_reference }))
        expect Session { payee, price, expires } = read_inline(venue)
        let reserve = assets.lovelace_of(venue.output.value)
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
          list.any(
            tx.outputs,
            fn(o) {
              o.address.payment_credential == VerificationKey(payee) && o.value == assets.from_lovelace(
                reserve + 4 * price,
              )
            },
          ),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

// Fixtures use the same Settings NFT encoding as the generated project.
const host = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const buyer = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const cost = 5_000_000

const cutoff = 100_000

fn payment(key: VerificationKeyHash, amount: Int) -> Output {
  Output {
    address: address.from_verification_key(key),
    value: assets.from_lovelace(amount),
    datum: NoDatum,
    reference_script: None,
  }
}

fn locked_input(index: Int, terms: Pledge, amount: Int) -> Input {
  Input {
    output_reference: mock_output_reference(index),
    output: Output {
      ..payment(host, amount),
      address: address.from_script(test_policy_id),
      datum: InlineDatum(terms),
    },
  }
}

fn seat(
  index: Int,
  refs: List<Int>,
  recipient: VerificationKeyHash,
  amount: Int,
  expiry: Int,
) -> Input {
  locked_input(
    index,
    Deposit {
      owner: buyer,
      choices: list.map(refs, mock_output_reference),
      payee: recipient,
      price: cost,
      expires: expiry,
    },
    amount,
  )
}

fn venue(index: Int) -> Input {
  locked_input(
    index,
    Session { payee: host, price: cost, expires: cutoff },
    3_000_000,
  )
}

fn group(last: Input) -> Transaction {
  let payer = mock_input(mock_output_reference(8))
  with_settings(
    Transaction {
      ..placeholder,
      inputs: [
        venue(0),
        seat(1, [0], host, cost, cutoff),
        seat(2, [0], host, cost, cutoff),
        seat(3, [0], host, cost, cutoff),
        last,
        Input { ..payer, output: payment(buyer, 2_000_000) },
      ],
      outputs: [payment(host, 23_000_000), payment(buyer, 1_500_000)],
      fee: 500_000,
      validity_range: interval.entirely_before(cutoff),
    },
    False,
  )
}

fn normal() -> Transaction {
  group(seat(4, [5, 0], host, cost, cutoff))
}

fn check(tx: Transaction, index: Int, action: Action) -> Bool {
  let ref = mock_output_reference(index)
  expect Some(input) = transaction.find_input(tx.inputs, ref)
  commitment.spend(
    test_settings_policy,
    test_settings_token_name,
    Some(read_inline(input)),
    action,
    ref,
    tx,
  )
}

fn settle(tx: Transaction) -> Bool {
  check(tx, 4, Settle { session: mock_output_reference(0) })
}

fn refund_tx(
  input: Input,
  signer: VerificationKeyHash,
  amount: Int,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [input],
    outputs: [payment(signer, amount)],
    extra_signatories: [signer],
    validity_range: interval.after(cutoff),
  }
}

fn refund() -> Transaction {
  refund_tx(seat(4, [0], host, cost, cutoff), buyer, cost)
}

test all_five_spends_accept_the_same_settlement() {
  let tx = normal()
  list.all(
    [0, 1, 2, 3, 4],
    fn(i) { check(tx, i, Settle { session: mock_output_reference(0) }) },
  )
}

test flexible_seat_can_fill_the_other_session() {
  let tx = normal()
  let alt = Transaction {
    ..tx,
    inputs: [
      venue(5),
      seat(1, [5], host, cost, cutoff),
      seat(2, [5], host, cost, cutoff),
      seat(3, [5], host, cost, cutoff),
      seat(4, [5, 0], host, cost, cutoff),
    ],
  }
  check(alt, 4, Settle { session: mock_output_reference(5) })
}

test reject_session_outside_choices() {
  !settle(group(seat(4, [5], host, cost, cutoff)))
}

test reject_duplicate_choice() {
  !settle(group(seat(4, [0, 0], host, cost, cutoff)))
}

test reject_payee_mismatch() {
  !settle(group(seat(4, [0], buyer, cost, cutoff)))
}

test reject_wrong_deposit_value() {
  !settle(group(seat(4, [0], host, cost - 1, cutoff)))
}

test reject_expired_pledge() {
  !settle(group(seat(4, [0], host, cost, cutoff - 1)))
}

test reject_redirected_payout() {
  settle(Transaction { ..normal(), outputs: [payment(buyer, 23_000_000)] }) == False
}

test reject_one_lovelace_short() {
  !settle(Transaction { ..normal(), outputs: [payment(host, 22_999_999)] })
}

test reject_open_ended_range() {
  !settle(Transaction { ..normal(), validity_range: interval.everything })
}

test reject_inclusive_expiry() {
  !settle(Transaction { ..normal(), validity_range: interval.before(cutoff) })
}

test reject_paused() {
  !settle(with_settings(normal(), True))
}

test reject_missing_settings() fail {
  settle(Transaction { ..normal(), reference_inputs: [] })
}

test reject_forged_settings() fail {
  let tx = normal()
  expect [ref] = tx.reference_inputs
  let counterfeit = Output {
    ..ref.output,
    value: assets.from_lovelace(2_000_000)
      |> assets.add(test_policy_id, test_settings_token_name, 1),
  }
  settle(
    Transaction {
      ..tx,
      reference_inputs: [Input { ..ref, output: counterfeit }],
    },
  )
}

test reject_incomplete_roster() fail {
  let tx = normal()
  settle(
    Transaction {
      ..tx,
      inputs: list.filter(
        tx.inputs,
        fn(i) { i.output_reference.output_index != 1 },
      ),
    },
  )
}

test reject_duplicate_reference() fail {
  let tx = group(seat(3, [0], host, cost, cutoff))
  check(tx, 0, Settle { session: mock_output_reference(0) })
}

test reject_double_satisfaction() fail {
  let tx = normal()
  settle(Transaction { ..tx, inputs: [venue(5), ..tx.inputs] })
}

test reject_foreign_script() fail {
  let other = seat(4, [0], host, cost, cutoff)
  let forged = Input {
    ..other,
    output: Output {
      ..other.output,
      address: address.from_script(test_settings_policy),
    },
  }
  check(group(forged), 0, Settle { session: mock_output_reference(0) })
}

test recover_at_expiry_without_settings() {
  check(refund(), 4, Refund)
}

test recover_while_paused() {
  check(with_settings(refund(), True), 4, Refund)
}

test recover_unused_session() {
  check(refund_tx(venue(0), host, 3_000_000), 0, Refund)
}

test reject_early_recovery() {
  !check(
    Transaction { ..refund(), validity_range: interval.after(cutoff - 1) },
    4,
    Refund,
  )
}

test reject_wrong_signer() {
  !check(Transaction { ..refund(), extra_signatories: [host] }, 4, Refund)
}

test reject_redirected_recovery() {
  !check(Transaction { ..refund(), outputs: [payment(host, cost)] }, 4, Refund)
}

test reject_short_recovery() {
  !check(
    Transaction { ..refund(), outputs: [payment(buyer, cost - 1)] },
    4,
    Refund,
  )
}

test reject_two_deposits_one_refund() fail {
  let tx = refund()
  check(
    Transaction {
      ..tx,
      inputs: [seat(3, [0], host, cost, cutoff), ..tx.inputs],
    },
    4,
    Refund,
  )
}
