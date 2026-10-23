import assert from "node:assert/strict";
import test from "node:test";
import { LanAuthorityModel, ProtocolRefusal } from "../prototypes/lanAuthorityModel.js";

const refuses = (action, code) => assert.throws(action, (error) =>
  error instanceof ProtocolRefusal && error.message === code);
const begin = (model, id = "cloud-1") => {
  const ticket = model.reserve(id);
  const ack = model.invalidate(ticket);
  model.admit(ack);
  return ticket;
};
const invariant = (model) => {
  const { cloud, local } = model.state;
  assert.ok(!(cloud.tx?.admitted && local.mode === "LOCAL"), "two writers");
  assert.ok(local.checkpoint <= cloud.sequence, "invented cloud checkpoint");
  if (local.mode === "READY") assert.equal(local.checkpoint, cloud.sequence);
  assert.equal(new Set(local.operations.map((item) => item.id)).size, local.operations.length);
};

test("quiet outage takeover fences cloud admission and a second local writer", () => {
  const model = new LanAuthorityModel();
  model.takeover();
  const ticket = model.reserve("remote-booking");
  refuses(() => model.invalidate(ticket), "LOCAL_NOT_STANDBY");
  refuses(() => model.settle(ticket, true), "WRITE_NOT_ADMITTED");
  refuses(() => new LanAuthorityModel(model.state).takeover(), "TAKEOVER_NOT_READY");
  invariant(model);
});

test("lost invalidation acknowledgment pauses local before cloud can commit", () => {
  const model = new LanAuthorityModel();
  const ticket = model.reserve("booking");
  model.invalidate(ticket); // Response lost; cloud has not admitted the transaction.
  refuses(() => model.takeover(), "TAKEOVER_NOT_READY");
  refuses(() => model.settle(ticket, true), "WRITE_NOT_ADMITTED");
  model.admit(model.invalidate(ticket)); // Idempotent retry of the same reservation.
  const receipt = model.settle(ticket, true); // Commit while the link is broken.
  refuses(() => model.takeover(), "TAKEOVER_NOT_READY");
  model.arm(receipt);
  model.takeover();
  invariant(model);
});

test("a cloud intent is not a local durable acknowledgment", () => {
  const model = new LanAuthorityModel();
  const ticket = model.reserve("not-acknowledged");
  refuses(() => model.admit(ticket), "MESSAGE_KIND_MISMATCH");
  model.takeover();
  invariant(model);
});

test("an admitted transaction must drain; a timeout cannot arm stale data", () => {
  const model = new LanAuthorityModel();
  const ticket = begin(model);
  refuses(() => model.takeover(1, 10_000), "TAKEOVER_NOT_READY");
  const receipt = model.settle(ticket, true);
  refuses(() => model.arm({ ...receipt, sequence: 3 }), "CHECKPOINT_GAP");
  refuses(() => model.arm({ ...receipt, previousSequence: 1 }), "CHECKPOINT_GAP");
  model.arm(receipt);
  assert.equal(model.state.local.checkpoint, 1);
});

test("aborted permits cannot revive after standby rearming and takeover", () => {
  const model = new LanAuthorityModel();
  const ticket = begin(model);
  const aborted = model.settle(ticket, false);
  model.arm(aborted);
  model.takeover();
  refuses(() => model.admit({ ...ticket, kind: "BLOCKED_ACK" }), "NO_CURRENT_RESERVATION");
  assert.equal(model.settle(ticket, true).committed, false);
  invariant(model);
});

test("messages are scoped by version, appliance, doctor/day and epoch", () => {
  for (const changed of [{ version: 2 }, { server: "other" }, { scope: "other-day" }, { epoch: 0 }]) {
    const model = new LanAuthorityModel();
    const ticket = model.reserve("cloud-1");
    refuses(() => model.invalidate({ ...ticket, ...changed }), "IDENTITY_MISMATCH");
    assert.equal(model.state.local.mode, "READY");
  }
});

test("local saves deduplicate identity and refuse changed content", () => {
  const model = new LanAuthorityModel();
  model.takeover();
  assert.deepEqual(model.capture("cash-1", "hash"), model.capture("cash-1", "hash"));
  refuses(() => model.capture("cash-1", "changed"), "OPERATION_CONTENT_MISMATCH");
  assert.equal(model.state.local.operations.length, 1);
});

test("expiry and clock uncertainty lock capture without deleting work or releasing cloud", () => {
  for (const [now, uncertainty] of [[43_200_000, 0], [9, 0], [10, 2_001], [NaN, 0]]) {
    const model = new LanAuthorityModel();
    model.takeover(1, 10);
    model.capture("diagnosis", "hash", 1, 10);
    refuses(() => model.capture("late", "hash", 1, now, uncertainty), "LOCAL_ACCESS_UNCERTAIN_OR_EXPIRED");
    refuses(() => model.capture("retry", "hash", 1, 11), "LOCAL_ACCESS_UNCERTAIN_OR_EXPIRED");
    assert.equal(model.state.local.operations.length, 1);
    assert.equal(model.seal().sequence, 1); // Recovery is possible after operational expiry.
  }
});

test("handover waits for contiguous outcomes and resolved conflicts", () => {
  const model = new LanAuthorityModel();
  model.takeover();
  model.capture("diagnosis", "a");
  model.capture("cash", "b");
  const seal = model.seal();
  model.receiveSeal(seal);
  refuses(() => model.outcome(2, "APPLIED"), "NONCONTIGUOUS_OUTCOME");
  model.outcome(1, "APPLIED");
  refuses(() => model.handover(seal), "RECONCILIATION_INCOMPLETE");
  model.outcome(2, "REVIEW");
  refuses(() => model.handover(seal), "RECONCILIATION_INCOMPLETE");
  model.resolve(2);
  const receipt = model.handover(seal);
  refuses(() => model.capture("late", "c"), "LOCAL_NOT_WRITABLE");
  assert.deepEqual(model.handover(seal), receipt); // Final cloud response was lost.
  model.acceptHandover(receipt);
  refuses(() => model.takeover(1), "TAKEOVER_NOT_READY");
  const ticket = begin(model, "next-cloud-write");
  model.arm(model.settle(ticket, true));
  assert.equal(model.state.local.operations.length, 2);
  invariant(model);
});

test("restart from retained state cannot erase an unresolved cloud reservation", () => {
  const original = new LanAuthorityModel();
  const ticket = begin(original);
  const restored = new LanAuthorityModel(JSON.parse(JSON.stringify(original.state)));
  refuses(() => restored.takeover(), "TAKEOVER_NOT_READY");
  restored.arm(restored.settle(ticket, true));
  restored.takeover();
  invariant(restored);
});

test("20,000 deterministic adversarial delivery steps preserve writer/checkpoint invariants", () => {
  for (let seed = 1; seed <= 200; seed++) {
    let random = seed;
    let model = new LanAuthorityModel();
    let intent = 0;
    let ticket, ack, receipt, seal, handover;
    const actions = [
      () => { ticket = model.reserve(`c-${seed}-${intent++}`); },
      () => { ack = model.invalidate(ticket); },
      () => model.admit(ack),
      () => { receipt = model.settle(ticket, true); },
      () => { receipt = model.settle(ticket, false); },
      () => model.arm(receipt), () => model.takeover(model.state.local.epoch, model.state.local.lastTime + 1),
      () => model.capture(`l-${model.state.local.operations.length}`, "hash", model.state.local.epoch, model.state.local.lastTime + 1),
      () => { seal = model.seal(); }, () => model.receiveSeal(seal),
      () => model.outcome(model.state.cloud.processed + 1, "APPLIED"),
      () => model.outcome(model.state.cloud.processed + 1, "REVIEW"),
      () => model.resolve(model.state.cloud.processed),
      () => { handover = model.handover(seal); }, () => model.acceptHandover(handover),
      () => { model = new LanAuthorityModel(JSON.parse(JSON.stringify(model.state))); },
    ];
    for (let step = 0; step < 100; step++) {
      random = (Math.imul(random, 1_664_525) + 1_013_904_223) >>> 0;
      try { actions[(random >>> 16) % actions.length](); }
      catch (error) { assert.ok(error instanceof ProtocolRefusal, error.stack); }
      invariant(model);
    }
  }
});
