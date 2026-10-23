// Nonclinical design model only. Messages are assumed authentic, ordered only
// when explicitly delivered by a test, and each method is one durable CAS/tx.
// No runtime imports: this does not implement database fencing or authentication.
export class ProtocolRefusal extends Error {}
const requireState = (condition, code) => {
  if (!condition) throw new ProtocolRefusal(code);
};
const identity = (state, epoch) => ({ version: 1, scope: state.scope, server: state.server, epoch });

export class LanAuthorityModel {
  constructor(state = {
    scope: "doctor-1/2026-10-21", server: "appliance-1",
    cloud: { epoch: 1, sequence: 0, mode: "CLOUD", tx: null, receipts: {},
      processed: 0, outcomes: {}, seal: null, handovers: {} },
    local: { epoch: 1, checkpoint: 0, mode: "READY", blocked: null,
      expiresAt: 43_200_000, lastTime: 0, clockCertain: true, operations: [], seal: null },
  }) { this.state = state; }

  checkIdentity(message, epoch, kind) {
    const expected = identity(this.state, epoch);
    requireState(Object.keys(expected).every((key) => message?.[key] === expected[key]), "IDENTITY_MISMATCH");
    requireState(message.kind === kind, "MESSAGE_KIND_MISMATCH");
  }

  reserve(id, epoch = this.state.cloud.epoch) {
    const cloud = this.state.cloud;
    requireState(epoch === cloud.epoch && cloud.mode === "CLOUD" && !cloud.tx &&
      !cloud.receipts[id], "CLOUD_NOT_ADMISSIBLE");
    cloud.tx = { ...identity(this.state, epoch), kind: "WRITE_INTENT", id, sequence: cloud.sequence, admitted: false };
    return { ...cloud.tx };
  }

  invalidate(ticket) {
    const local = this.state.local;
    this.checkIdentity(ticket, local.epoch, "WRITE_INTENT");
    requireState(ticket.sequence === local.checkpoint &&
      (local.mode === "READY" || (local.mode === "BLOCKED" && local.blocked === ticket.id)), "LOCAL_NOT_STANDBY");
    local.mode = "BLOCKED";
    local.blocked = ticket.id; // Must be durable BEFORE the acknowledgment leaves.
    return { ...ticket, kind: "BLOCKED_ACK" };
  }

  admit(ack) {
    const cloud = this.state.cloud;
    this.checkIdentity(ack, cloud.epoch, "BLOCKED_ACK");
    requireState(cloud.mode === "CLOUD" && cloud.tx?.id === ack.id &&
      cloud.tx.sequence === ack.sequence, "NO_CURRENT_RESERVATION");
    cloud.tx.admitted = true;
  }

  settle(ticket, committed) {
    const cloud = this.state.cloud;
    this.checkIdentity(ticket, cloud.epoch, "WRITE_INTENT");
    if (cloud.receipts[ticket.id]) return { ...cloud.receipts[ticket.id] };
    requireState(cloud.mode === "CLOUD" && cloud.tx?.id === ticket.id &&
      cloud.tx.sequence === ticket.sequence && (!committed || cloud.tx.admitted), "WRITE_NOT_ADMITTED");
    const previousSequence = cloud.sequence;
    if (committed) cloud.sequence++;
    const receipt = { ...identity(this.state, cloud.epoch), kind: "CHECKPOINT", id: ticket.id,
      previousSequence, sequence: cloud.sequence, committed };
    cloud.receipts[ticket.id] = receipt;
    cloud.tx = null;
    return { ...receipt };
  }

  arm(receipt) {
    const local = this.state.local;
    this.checkIdentity(receipt, local.epoch, "CHECKPOINT");
    requireState(local.mode === "BLOCKED" && local.blocked === receipt.id &&
      receipt.previousSequence === local.checkpoint &&
      receipt.sequence === local.checkpoint + Number(receipt.committed), "CHECKPOINT_GAP");
    local.checkpoint = receipt.sequence; // Represents verified payload + terminal tx proof.
    local.blocked = null;
    local.mode = "READY";
  }

  checkClock(now, uncertainty) {
    const local = this.state.local;
    const valid = local.clockCertain && Number.isSafeInteger(now) &&
      Number.isSafeInteger(uncertainty) && uncertainty >= 0 && uncertainty <= 2_000 &&
      now >= local.lastTime && now + uncertainty < local.expiresAt;
    if (!valid) local.clockCertain = false;
    requireState(valid, "LOCAL_ACCESS_UNCERTAIN_OR_EXPIRED");
    local.lastTime = now;
  }

  takeover(epoch = this.state.local.epoch, now = 1, uncertainty = 0) {
    const local = this.state.local;
    requireState(epoch === local.epoch && local.mode === "READY", "TAKEOVER_NOT_READY");
    this.checkClock(now, uncertainty);
    local.mode = "LOCAL"; // Deliberately reads NO cloud state during a partition.
  }

  capture(id, hash, epoch = this.state.local.epoch, now = 2, uncertainty = 0) {
    const local = this.state.local;
    requireState(epoch === local.epoch && local.mode === "LOCAL", "LOCAL_NOT_WRITABLE");
    this.checkClock(now, uncertainty);
    const existing = local.operations.find((operation) => operation.id === id);
    requireState(!existing || existing.hash === hash, "OPERATION_CONTENT_MISMATCH");
    if (existing) return { ...existing };
    const operation = { id, hash, sequence: local.operations.length + 1 };
    local.operations.push(operation);
    return { ...operation };
  }

  seal() {
    const local = this.state.local;
    requireState(local.mode === "LOCAL", "LOCAL_NOT_SEALABLE");
    local.seal = { ...identity(this.state, local.epoch), kind: "SEALED", sequence: local.operations.length };
    local.mode = "SEALED"; // Expiry does not prevent sealing retained evidence.
    return { ...local.seal };
  }

  receiveSeal(seal) {
    const cloud = this.state.cloud;
    this.checkIdentity(seal, cloud.epoch, "SEALED");
    requireState(!cloud.tx && ["CLOUD", "RECONCILING"].includes(cloud.mode) &&
      Number.isSafeInteger(seal.sequence) && seal.sequence >= cloud.processed &&
      (!cloud.seal || cloud.mode === "CLOUD" || cloud.seal.sequence === seal.sequence), "DRAIN_OR_SEAL_REQUIRED");
    cloud.seal = { ...seal };
    cloud.mode = "RECONCILING";
  }

  outcome(sequence, result) {
    const cloud = this.state.cloud;
    requireState(cloud.mode === "RECONCILING" && sequence === cloud.processed + 1 &&
      sequence <= cloud.seal.sequence && ["APPLIED", "REVIEW"].includes(result), "NONCONTIGUOUS_OUTCOME");
    cloud.outcomes[sequence] = result;
    cloud.processed = sequence;
    if (result === "APPLIED") cloud.sequence++;
  }

  resolve(sequence) {
    const cloud = this.state.cloud;
    requireState(cloud.mode === "RECONCILING" && cloud.outcomes[sequence] === "REVIEW", "NO_REVIEW_ITEM");
    cloud.outcomes[sequence] = "RESOLVED";
  }

  handover(seal) {
    const cloud = this.state.cloud;
    this.checkIdentity(seal, seal?.epoch, "SEALED");
    const prior = cloud.handovers[seal.epoch];
    if (prior) {
      requireState(prior.sealedSequence === seal.sequence, "SEAL_MISMATCH");
      return { ...prior };
    }
    requireState(cloud.mode === "RECONCILING" && !cloud.tx && seal.epoch === cloud.epoch &&
      seal.sequence === cloud.seal.sequence && cloud.processed === seal.sequence &&
      !Object.values(cloud.outcomes).includes("REVIEW"), "RECONCILIATION_INCOMPLETE");
    const previousEpoch = cloud.epoch++;
    cloud.mode = "CLOUD";
    const receipt = { ...identity(this.state, cloud.epoch), kind: "HANDOVER", previousEpoch,
      sealedSequence: seal.sequence, sequence: cloud.sequence };
    cloud.handovers[previousEpoch] = receipt;
    return { ...receipt };
  }

  acceptHandover(receipt) {
    const local = this.state.local;
    this.checkIdentity(receipt, local.epoch + 1, "HANDOVER");
    requireState(local.mode === "SEALED" && receipt.previousEpoch === local.epoch &&
      receipt.sealedSequence === local.seal.sequence && receipt.sequence >= local.checkpoint, "HANDOVER_MISMATCH");
    local.epoch = receipt.epoch;
    local.checkpoint = receipt.sequence;
    local.mode = "READY";
  }
}
