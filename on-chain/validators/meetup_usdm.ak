use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use helpers
use protocol_settings

// One pinned Preprod asset. The similarly named reference token cannot fund a seat.
const policy = #"e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9"

const name = #"0014df10745553444d"

const marker = "Meetup"

const reserve = 3_000_000

const refund_ada = 2_000_000

pub type Terms {
  policy: PolicyId,
  host: Address,
  price: Int,
  minimum: Int,
  goal: Int,
  capacity: Int,
  closes: Int,
  confirm_by: Int,
}

pub type Entry {
  recipient: Address,
  seats: Int,
  amount: Int,
}

pub type State {
  Running {
    terms: Terms,
    entries: List<Entry>,
    seats: Int,
    gross: Int,
    sponsors: Int,
  }
}

pub type Action {
  Join(Entry)
  Confirm
  Cancel
  ReturnAll
}

fn value(ada: Int, tokens: Int) -> Assets {
  assets.from_lovelace(ada) |> assets.add(policy, name, tokens)
}

fn signed(tx: Transaction, address: Address) -> Bool {
  expect VerificationKey(key) = address.payment_credential
  list.has(tx.extra_signatories, key)
}

// Consume a distinct output position for every contribution, including repeat addresses.
fn pay_entries(
  entries: List<Entry>,
  outputs: List<Output>,
  refund: Bool,
) -> Bool {
  when entries is {
    [] -> True
    [entry, ..rest] -> {
      expect [out, ..tail] = outputs
      out.address == entry.recipient && out.value == value(
        refund_ada,
        if refund {
          entry.amount
        } else {
          0
        },
      ) && pay_entries(rest, tail, refund)
    }
  }
}

validator meetup_usdm(
  settings_policy: PolicyId,
  settings_name: AssetName,
  treasury: VerificationKeyHash,
) {
  spend(
    datum: Option<State>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(Running { terms, entries, seats, gross, sponsors }) = datum
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    expect
      list.all(
        tx.inputs,
        fn(i) {
          i.output_reference == own_ref || when
            i.output.address.payment_credential
          is {
            VerificationKey(_) -> True
            Script(_) -> False
          }
        },
      )
    expect !interval.is_empty(tx.validity_range)
    let state_value = value(reserve + refund_ada * list.length(entries), gross)
      |> assets.add(terms.policy, marker, 1)
    expect own.output.value == state_value
    let qualifies = if terms.minimum > 0 {
      seats >= terms.minimum
    } else {
      gross >= terms.goal
    }
    let burned = tx.mint == assets.from_asset(terms.policy, marker, -1)
    when action is {
      Join(entry) -> {
        expect
          assets.is_zero(tx.mint) && interval.is_entirely_before(
            tx.validity_range,
            terms.closes,
          ) && signed(tx, entry.recipient)
        expect
          when entry.recipient.stake_credential is {
            None -> True
            Some(Inline(VerificationKey(k))) -> bytearray.length(k) == 28
            Some(Inline(Script(k))) -> bytearray.length(k) == 28
            _ -> False
          }
        expect
          terms.capacity >= 1 && terms.capacity <= 30 && entry.seats >= 0 && seats + entry.seats <= terms.capacity
        let sponsored = entry.seats == 0
        expect
          if sponsored {
            sponsors < 10 && entry.amount >= 5_000_000 && entry.amount <= 10_000_000_000
          } else {
            entry.amount == entry.seats * terms.price && entry.amount >= 5_000_000
          }
        let next = Running {
          terms,
          entries: [entry, ..entries],
          seats: seats + entry.seats,
          gross: gross + entry.amount,
          sponsors: if sponsored {
            sponsors + 1
          } else {
            sponsors
          },
        }
        let next_value = assets.merge(
          state_value,
          value(refund_ada, entry.amount),
        )
        list.any(
          tx.outputs,
          fn(o) {
            o.address == own.output.address && o.value == next_value && o.datum == InlineDatum(
              next,
            ) && o.reference_script == None
          },
        )
      }
      Confirm -> {
        expect burned && qualifies && signed(tx, terms.host)
        expect
          interval.is_entirely_after(tx.validity_range, terms.closes - 1) && interval.is_entirely_before(
            tx.validity_range,
            terms.confirm_by,
          )
        expect
          !protocol_settings.read(tx, settings_policy, settings_name).pause_protocol
        expect [host_out, ..others] = tx.outputs
        expect host_out.address == terms.host
        let fee = gross / 100
        expect fee > 0
        if terms.host.payment_credential == VerificationKey(treasury) {
          host_out.value == value(reserve, gross) && pay_entries(
            entries,
            others,
            False,
          )
        } else {
          expect [fee_out, ..guests] = others
          host_out.value == value(reserve, gross - fee) && fee_out.address.payment_credential == VerificationKey(
            treasury,
          ) && fee_out.value == value(assets.lovelace_of(fee_out.value), fee) && pay_entries(
            entries,
            guests,
            False,
          )
        }
      }
      _ -> {
        expect burned
        expect
          when action is {
            Cancel -> signed(tx, terms.host)
            ReturnAll ->
              interval.is_entirely_after(
                tx.validity_range,
                terms.confirm_by - 1,
              ) || !qualifies && interval.is_entirely_after(
                tx.validity_range,
                terms.closes - 1,
              )
            _ -> False
          }
        expect [host_out, ..guests] = tx.outputs
        host_out.address == terms.host && host_out.value == assets.from_lovelace(
          reserve,
        ) && pay_entries(entries, guests, True)
      }
    }
  }

  else(_) {
    fail
  }
}

fn cancel_fixture() -> (State, Transaction) {
  let host = address.from_verification_key(helpers.test_settings_policy)
  let guest = address.from_verification_key(helpers.test_policy_id)
  let terms = Terms {
    policy: helpers.test_policy_id,
    host,
    price: 15_000_000,
    minimum: 1,
    goal: 0,
    capacity: 30,
    closes: 1000,
    confirm_by: 2000,
  }
  let entry = Entry { recipient: guest, seats: 1, amount: terms.price }
  let state = Running {
    terms,
    entries: [entry, entry],
    seats: 2,
    gross: 2 * terms.price,
    sponsors: 0,
  }
  let blank = helpers.mock_input(helpers.mock_output_reference(0))
  let own = Input {
    ..blank,
    output: Output {
      ..blank.output,
      address: address.from_script(helpers.test_settings_policy),
      datum: InlineDatum(state),
      value: value(reserve + 2 * refund_ada, 2 * terms.price)
        |> assets.add(terms.policy, marker, 1),
    },
  }
  let returned = Output {
    ..blank.output,
    address: guest,
    value: value(refund_ada, terms.price),
  }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [own],
    outputs: [
      Output {
        ..blank.output,
        address: host,
        value: assets.from_lovelace(reserve),
      },
      returned,
      returned,
    ],
    mint: assets.from_asset(terms.policy, marker, -1),
    validity_range: interval.between(10, 100),
    extra_signatories: [helpers.test_settings_policy],
  }
  (state, tx)
}

fn check(state: State, action: Action, tx: Transaction) -> Bool {
  meetup_usdm.spend(
    helpers.test_settings_policy,
    helpers.test_settings_token_name,
    helpers.test_settings_policy,
    Some(state),
    action,
    helpers.mock_output_reference(0),
    tx,
  )
}

test cancel_returns_two_payments_to_a_repeat_guest_during_pause() {
  let (state, tx) = cancel_fixture()
  check(state, Cancel, helpers.with_settings(tx, True))
}

test one_payment_cannot_cover_two_pledges() fail {
  let (state, tx) = cancel_fixture()
  expect [host, guest, _] = tx.outputs
  check(state, Cancel, Transaction { ..tx, outputs: [host, guest] })
}

test refund_requires_the_original_asset_and_all_return_ada() {
  let (state, tx) = cancel_fixture()
  expect [host, guest, other] = tx.outputs
  let wrong_asset = assets.from_lovelace(refund_ada)
    |> assets.add(helpers.test_policy_id, name, 15_000_000)
  !check(
    state,
    Cancel,
    Transaction {
      ..tx,
      outputs: [host, Output { ..guest, value: wrong_asset }, other],
    },
  ) && !check(
    state,
    Cancel,
    Transaction {
      ..tx,
      outputs: [
        host,
        Output { ..guest, value: value(refund_ada - 1, 15_000_000) },
        other,
      ],
    },
  )
}

test expiry_refunds_without_host_signature_or_settings() {
  let (state, tx) = cancel_fixture()
  check(
    state,
    ReturnAll,
    Transaction {
      ..tx,
      extra_signatories: [],
      validity_range: interval.entirely_after(2100),
    },
  )
}

test qualified_meetup_keeps_its_confirmation_window() fail {
  let (state, tx) = cancel_fixture()
  check(
    state,
    ReturnAll,
    Transaction { ..tx, validity_range: interval.between(1100, 1200) },
  )
}
