use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use helpers.{
  mock_input, mock_output_reference, test_policy_id, test_settings_policy,
  test_settings_token_name, with_settings,
}
use protocol_settings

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
  Reserved
  FeeBalance
}

pub type Action {
  Join(Entry)
  Confirm
  Collect
  Cancel
  ReturnAll
}

const reserve = 3_000_000

const marker = "Meetup"

const float = 2_000_000

fn signed(tx: Transaction, address: Address) -> Bool {
  expect VerificationKey(key) = address.payment_credential
  list.has(tx.extra_signatories, key)
}

fn exact(o: Output, address: Address, amount: Int) -> Bool {
  o.address == address && o.value == assets.from_lovelace(amount)
}

// Each entry consumes a distinct output position, even for repeated refund addresses.
fn returns(entries: List<Entry>, outputs: List<Output>, host: Address) -> Bool {
  when entries is {
    [] -> list.any(outputs, fn(o) { exact(o, host, reserve) })
    [entry, ..rest] -> {
      expect [out, ..remaining] = outputs
      exact(out, entry.recipient, entry.amount) && returns(
        rest,
        remaining,
        host,
      )
    }
  }
}

fn balance_out(tx: Transaction, input: Input, amount: Int) -> Bool {
  list.any(
    tx.outputs,
    fn(o) {
      exact(o, input.output.address, amount) && o.datum == InlineDatum(
        FeeBalance,
      ) && o.reference_script == None
    },
  )
}

validator meetup_escrow(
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
    expect Some(state) = datum
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    expect !interval.is_empty(tx.validity_range)
    let locked = list.filter(
      tx.inputs,
      fn(i) {
        when i.output.address.payment_credential is {
          Script(_) -> True
          _ -> False
        }
      },
    )
    when state is {
      Reserved -> False
      FeeBalance ->
        when action is {
          Collect ->
            list.length(locked) == 1 && list.has(tx.extra_signatories, treasury) && balance_out(
              tx,
              own,
              float,
            )
          Confirm -> {
            expect list.length(locked) == 2
            expect [other] = list.filter(
              locked,
              fn(i) { i.output_reference != own_ref },
            )
            expect InlineDatum(raw) = other.output.datum
            expect st: State = raw
            expect Running { gross, .. } = st
            other.output.address == own.output.address && balance_out(
              tx,
              own,
              assets.lovelace_of(own.output.value) + gross / 100,
            )
          }
          _ -> False
        }
      Running { terms, entries, seats, gross, sponsors } -> {
        let token = assets.from_asset(terms.policy, marker, 1)
        expect
          own.output.value == assets.merge(
            token,
            assets.from_lovelace(reserve + gross),
          )
        let qualifies = if terms.minimum > 0 {
          seats >= terms.minimum
        } else {
          gross >= terms.goal
        }
        let burned = tx.mint == assets.from_asset(terms.policy, marker, -1)
        when action is {
          Join(entry) -> {
            expect list.length(locked) == 1 && assets.is_zero(tx.mint)
            expect
              when entry.recipient.stake_credential is {
                None -> True
                Some(Inline(VerificationKey(k))) -> bytearray.length(k) == 28
                Some(Inline(Script(k))) -> bytearray.length(k) == 28
                _ -> False
              }
            expect
              signed(tx, entry.recipient) && interval.is_entirely_before(
                tx.validity_range,
                terms.closes,
              )
            expect
              terms.capacity >= 1 && terms.capacity <= 30 && entry.seats >= 0
            expect seats + entry.seats <= terms.capacity
            let new_sponsors = if entry.seats == 0 {
              sponsors + 1
            } else {
              sponsors
            }
            expect new_sponsors <= 10
            expect
              if entry.seats == 0 {
                entry.amount >= 5_000_000 && entry.amount <= 10_000_000_000
              } else {
                entry.amount == terms.price * entry.seats && entry.amount >= 5_000_000
              }
            let next = Running {
              terms,
              entries: [entry, ..entries],
              seats: seats + entry.seats,
              gross: gross + entry.amount,
              sponsors: new_sponsors,
            }
            list.any(
              tx.outputs,
              fn(o) {
                o.address == own.output.address && o.datum == InlineDatum(next) && o.reference_script == None && o.value == assets.merge(
                  own.output.value,
                  assets.from_lovelace(entry.amount),
                )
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
            let fee = gross / 100
            expect fee > 0
            let others = list.filter(
              locked,
              fn(i) { i.output_reference != own_ref },
            )
            when others is {
              [] ->
                if terms.host.payment_credential == VerificationKey(treasury) {
                  list.any(
                    tx.outputs,
                    fn(o) { exact(o, terms.host, reserve + gross) },
                  )
                } else {
                  list.any(
                    tx.outputs,
                    fn(o) { exact(o, terms.host, reserve + gross - fee) },
                  ) && list.any(
                    tx.outputs,
                    fn(o) {
                      o.address.payment_credential == VerificationKey(treasury) && o.value == assets.from_lovelace(
                        fee,
                      )
                    },
                  )
                }
              [balance] ->
                balance.output.address == own.output.address && balance.output.datum == InlineDatum(
                  FeeBalance,
                ) && balance_out(
                  tx,
                  balance,
                  assets.lovelace_of(balance.output.value) + fee,
                ) && list.any(
                  tx.outputs,
                  fn(o) { exact(o, terms.host, reserve + gross - fee) },
                )
              _ -> False
            }
          }
          Cancel ->
            list.length(locked) == 1 && burned && signed(tx, terms.host) && returns(
              entries,
              tx.outputs,
              terms.host,
            )
          ReturnAll -> {
            let timed_out = interval.is_entirely_after(
              tx.validity_range,
              terms.confirm_by - 1,
            )
            let missed = !qualifies && interval.is_entirely_after(
              tx.validity_range,
              terms.closes - 1,
            )
            list.length(locked) == 1 && burned && ( timed_out || missed ) && returns(
              entries,
              tx.outputs,
              terms.host,
            )
          }
          Collect -> False
        }
      }
    }
  }

  else(_) {
    fail
  }
}

fn close_fixture() -> (State, Transaction) {
  let host = address.from_verification_key(test_settings_policy)
  let guest = address.from_verification_key(test_policy_id)
  let terms = Terms {
    policy: test_policy_id,
    host,
    price: 5_000_000,
    minimum: 2,
    goal: 0,
    capacity: 30,
    closes: 1000,
    confirm_by: 2000,
  }
  let entry = Entry { recipient: guest, seats: 2, amount: 10_000_000 }
  let state = Running {
    terms,
    entries: [entry],
    seats: 2,
    gross: entry.amount,
    sponsors: 0,
  }
  let blank = mock_input(mock_output_reference(0))
  let own = Input {
    ..blank,
    output: Output {
      ..blank.output,
      address: address.from_script(test_settings_policy),
      datum: InlineDatum(state),
      value: assets.from_lovelace(reserve + entry.amount)
        |> assets.add(test_policy_id, marker, 1),
    },
  }
  let tx = Transaction {
    ..transaction.placeholder,
    inputs: [own],
    extra_signatories: [test_settings_policy],
    mint: assets.from_asset(test_policy_id, marker, -1),
    validity_range: interval.between(100, 200),
    outputs: [
      Output {
        ..blank.output,
        address: guest,
        value: assets.from_lovelace(entry.amount),
      },
      Output {
        ..blank.output,
        address: host,
        value: assets.from_lovelace(reserve),
      },
    ],
  }
  (state, tx)
}

fn check_close(state: State, action: Action, tx: Transaction) -> Bool {
  meetup_escrow.spend(
    test_settings_policy,
    test_settings_token_name,
    test_settings_policy,
    Some(state),
    action,
    mock_output_reference(0),
    tx,
  )
}

test cancel_returns_funds_before_registration_closes() {
  let (state, tx) = close_fixture()
  check_close(state, Cancel, tx)
}

test cancel_requires_host() {
  let (state, tx) = close_fixture()
  !check_close(
    state,
    Cancel,
    Transaction { ..tx, extra_signatories: [test_policy_id] },
  )
}

test cancellation_requires_each_full_payment() {
  let (state, tx) = close_fixture()
  expect [guest, host] = tx.outputs
  !check_close(
    state,
    Cancel,
    Transaction {
      ..tx,
      outputs: [
        Output { ..guest, value: assets.from_lovelace(9_000_000) },
        host,
      ],
    },
  )
}

test goal_reached_cannot_refund_in_confirmation_window() {
  let (state, tx) = close_fixture()
  !check_close(
    state,
    ReturnAll,
    Transaction { ..tx, validity_range: interval.between(1100, 1200) },
  )
}

test anyone_returns_all_after_timeout_without_settings() {
  let (state, tx) = close_fixture()
  check_close(
    state,
    ReturnAll,
    Transaction {
      ..tx,
      extra_signatories: [],
      validity_range: interval.entirely_after(2100),
    },
  )
}

test closing_consumes_event_marker() {
  let (state, tx) = close_fixture()
  !check_close(state, Cancel, Transaction { ..tx, mint: assets.zero })
}

fn confirm_fixture(paused: Bool) -> Bool {
  let (state, tx) = close_fixture()
  expect [_, host] = tx.outputs
  let payment = Output { ..host, value: assets.from_lovelace(13_000_000) }
  let confirm = Transaction {
    ..tx,
    outputs: [payment],
    validity_range: interval.between(1100, 1200),
  }
  check_close(state, Confirm, with_settings(confirm, paused))
}

test qualified_host_confirms_after_registration() {
  confirm_fixture(False)
}

test confirmation_respects_settings_pause() fail {
  confirm_fixture(True)
}
