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

validator paid_commitment(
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
        expect [_,
              _,
              _, _] = list.unique(list.map(seats, fn(i) { i.output_reference }))
        expect Session { payee, price, expires } = read_inline(venue)
        let reserve = assets.lovelace_of(venue.output.value)
        let gross = 4 * price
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

  else(_) {
    fail
  }
}

// Fixtures use the same Settings NFT encoding as the generated project.
const host = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const buyer = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const treasury_key = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const cost = 20_000_000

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
      outputs: [
        payment(host, 82_200_000),
        payment(treasury_key, 800_000),
        payment(buyer, 1_500_000),
      ],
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
  paid_commitment.spend(
    test_settings_policy,
    test_settings_token_name,
    treasury_key,
    Some(read_inline(input)),
    action,
    ref,
    tx,
  )
}

fn settle(tx: Transaction) -> Bool {
  check(tx, 4, Settle { session: mock_output_reference(0) })
}

test direct_split() {
  settle(normal())
}

test settings_wallet_host_receives_both_shares_in_one_output() {
  let tx = Transaction { ..normal(), outputs: [payment(host, 83_000_000)] }
  paid_commitment.spend(
    test_settings_policy, test_settings_token_name, host, None,
    Settle { session: mock_output_reference(0) }, mock_output_reference(1), tx,
  )
}

test missing_fee() {
  !settle(Transaction { ..normal(), outputs: [payment(host, 83_000_000)] })
}

test reserve_is_returned_in_full() {
  !settle(
    Transaction {
      ..normal(),
      outputs: [payment(host, 82_170_000), payment(treasury_key, 830_000)],
    },
  )
}

fn rolled(fee: Int) -> Transaction {
  let tx = normal()
  let balance = locked_input(6, FeeBalance, 2_000_000)
  Transaction {
    ..tx,
    inputs: [balance, ..tx.inputs],
    outputs: [
      payment(host, 82_200_000),
      Output { ..balance.output, value: assets.from_lovelace(2_000_000 + fee) },
    ],
  }
}

test small_fee_accrues_exactly_once() {
  list.all(
    [0, 1, 2, 3, 4, 6],
    fn(i) {
      check(rolled(800_000), i, Settle { session: mock_output_reference(0) })
    },
  )
}

test short_balance_credit() {
  !settle(rolled(799_999))
}

test fee_balance_requires_treasury_signature() {
  let balance = locked_input(6, FeeBalance, 2_800_000)
  let tx = Transaction {
    ..normal(),
    inputs: [balance],
    outputs: [
      Output { ..balance.output, value: assets.from_lovelace(2_000_000) },
      payment(treasury_key, 800_000),
    ],
  }
  !check(tx, 6, Collect) && check(
    Transaction { ..tx, extra_signatories: [treasury_key] },
    6,
    Collect,
  )
}
