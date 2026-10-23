import { useCallback, useEffect, useRef, useState } from "react";
import { hashPreparedCommand, lockPreparedDevice, preparedRequest, resumePreparedDevice, resumePreparedReview } from "./device.js";
import { useQueueUpdates } from "./useQueueUpdates.js";

const unknownOutcome = "Outcome unknown. Check with clinic staff before trying again.";
const decimal = value => /^(0|[1-9]\d*)$/.test(String(value));
const isSameScope = (value, status) => value?.scopeId === status?.scopeId && String(value?.epoch) === String(status?.epoch);

export function useLocalClinic() {
  const [restart, setRestart] = useState(0);
  const [state, setState] = useState({ checking: true, online: false, identity: null, status: null,
    authority: null, snapshot: null, failed: false, accessKnown: false, busy: false, pending: null, message: "" });
  const generation = useRef(0), current = useRef(state), operation = useRef(null), running = useRef(false);
  const publish = useCallback(patch => {
    current.current = { ...current.current, ...patch };
    setState(current.current);
  }, []);
  const invalidate = useCallback(() => { ++generation.current; }, []);
  const resume = useCallback(() => { if (!operation.current && !running.current) setRestart(value => value + 1); }, []);
  const readSnapshot = useCallback(async (identity, status, token) => {
    const snapshot = await preparedRequest("/api/lan/v1/queue/snapshot", null, { accountId: identity.accountId });
    if (generation.current !== token) return;
    const previous = current.current.snapshot;
    if (!isSameScope(snapshot, status) || !decimal(snapshot.revision) || snapshot.roleCode !== identity.roleCode ||
      (previous && isSameScope(previous, snapshot) && BigInt(snapshot.revision) < BigInt(previous.revision))) {
      throw new Error("The confirmed clinic queue changed. Access is paused.");
    }
    publish({ snapshot });
  }, [publish]);
  const refreshQueue = useCallback(() => {
    const view = current.current, token = generation.current;
    if (!view.identity || !view.status || view.authority?.state !== "LOCAL") return;
    void readSnapshot(view.identity, view.status, token).catch(() => {
      if (generation.current === token) publish({ failed: true });
    });
  }, [publish, readSnapshot]);
  useQueueUpdates({ identity: state.identity, authority: state.authority, snapshot: state.snapshot, refresh: refreshQueue });

  useEffect(() => {
    let token = ++generation.current, handedOver = false;
    let timer;
    const live = () => generation.current === token;
    publish({ checking: true, failed: true, online: false, accessKnown: false });
    async function poll(identity, accessFailed = false) {
      let online = false;
      try {
        const response = await fetch("/api/lan/v1/cloud-health", { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(5000) });
        online = response.ok && (await response.json()).online === true;
      } catch { /* An unavailable cloud never authorizes local work. */ }
      if (!live()) return;
      publish({ online });
      try {
        if (identity) {
          const options = { accountId: identity.accountId };
          const pending = operation.current;
          const handoverReply = await fetch("/api/lan/v1/preparation/handover-status", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ scopeId: identity.scopeId, epoch: String(identity.epoch), ...(pending && pending.scopeId === identity.scopeId && pending.accountId === identity.accountId
              ? { operationId: pending.command.operationId, payloadHash: pending.payloadHash } : {}) }), credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(5000) });
          if (handoverReply.ok) {
            const handover = await handoverReply.json();
            if (!isSameScope(handover, identity)) throw new Error("Handover identity changed.");
            if (handover.state === "HANDOVER" || handover.handoverComplete === true) {
              if (live()) {
                if (handover.handoverComplete && (!pending || ["COMMITTED", "NOT_SAVED"].includes(handover.pendingOutcome))) {
                  // Invalidate old command responses while retaining the health
                  // polling loop, including a brief outage after confirmation.
                  const firstConfirmation = !handedOver;
                  if (firstConfirmation) { token = ++generation.current; handedOver = true; }
                  operation.current = null; running.current = false;
                  publish({ status: null, snapshot: null, authority: handover, checking: false, failed: false, accessKnown: true, pending: null, busy: false,
                    ...(firstConfirmation ? { message: handover.pendingOutcome === "NOT_SAVED" ? "The last attempted change was not saved. Review the online record before entering it again." : "Clinic handover confirmed. Online work can resume." } : {}) });
                } else publish({ status: null, snapshot: null, authority: handover, checking: false, failed: false, accessKnown: true });
              }
              return;
            }
            if (["SEALED", "RECONCILING"].includes(handover.state)) {
              if (live()) publish({ status: null, snapshot: null, authority: handover, checking: false, failed: true, accessKnown: false,
                message: "Clinic changes are retained for online review. Local capture is closed." });
              return;
            }
          }
          if (identity.recoveryOnly) {
            if (live()) publish({ status: null, snapshot: null, checking: false, failed: true, accessKnown: false,
              message: "Prepared access is locked. Prepare this device online before clinic work." });
            return;
          }
          const status = await preparedRequest("/api/lan/v1/preparation/status", null, options);
          const authority = await preparedRequest("/api/lan/v1/preparation/authority", null, options);
          if (!live()) return;
          if (!isSameScope(status, identity) || status.roleCode !== identity.roleCode || status.doctorId !== identity.doctorId ||
            !decimal(status.epoch) || !isSameScope(authority, status) || !Number.isFinite(Date.parse(status.expiresAt))) throw new Error("Prepared access changed.");
          publish({ status, authority });
          if (authority.state === "LOCAL") await readSnapshot(identity, status, token);
        }
        if (live()) publish({ checking: false, failed: accessFailed, accessKnown: !accessFailed });
      } catch {
        if (live()) publish({ checking: false, failed: true });
      } finally { if (live()) timer = setTimeout(() => void poll(identity, accessFailed), 2000); }
    }
    void resumePreparedDevice().then(identity => {
      if (!live()) return;
      publish({ identity, status: null, authority: null, snapshot: null });
      void poll(identity);
    }).catch(async () => {
      const identity = await resumePreparedReview().catch(() => null);
      if (live()) { publish({ identity, status: null, authority: null, snapshot: null }); void poll(identity, true); }
    });
    return () => { invalidate(); clearTimeout(timer); };
  }, [restart, publish, readSnapshot, invalidate]);

  const lookup = useCallback(async (pending, token) => {
    const view = current.current;
    if (!view.identity || pending.accountId !== view.identity.accountId || pending.scopeId !== view.identity.scopeId) return;
    const response = await preparedRequest("/api/lan/v1/queue/operation", {
      operationId: pending.command.operationId, payloadHash: pending.payloadHash,
    }, { accountId: pending.accountId });
    if (generation.current !== token) return;
    if (response.state !== "COMMITTED" || !decimal(response.result?.revision)) throw new Error(unknownOutcome);
    pending.committed = true;
    operation.current = null;
    publish({ pending: null, message: "Saved on the clinic server." });
    pending.onCommitted?.(response.result);
    pending.onCommitted = undefined;
    await readSnapshot(view.identity, view.status, token);
  }, [publish, readSnapshot]);

  const checkPending = useCallback(async () => {
    if (running.current || !operation.current) return;
    const run = {};
    running.current = run;
    const token = generation.current;
    publish({ busy: true });
    try { await lookup(operation.current, token); }
    catch { if (generation.current === token) publish({ message: operation.current ? unknownOutcome : "Saved on the clinic server. Queue refresh is paused.", failed: true }); }
    finally { if (running.current === run) running.current = false; if (generation.current === token) publish({ busy: false }); }
  }, [lookup, publish]);

  const onCommand = useCallback(async (payload, onCommitted) => {
    const view = current.current;
    if (running.current || operation.current || view.failed || view.authority?.state !== "LOCAL" ||
      !view.status?.writeReady || view.status.blockers?.length || !view.snapshot?.writeReady || !isSameScope(view.snapshot, view.status) ||
      Date.now() >= Date.parse(view.status.expiresAt)) return;
    const token = generation.current;
    const command = Object.freeze({ ...structuredClone(payload), operationId: crypto.randomUUID(), expectedRevision: view.snapshot.revision });
    const run = {};
    let pending;
    running.current = run;
    publish({ busy: true, message: "" });
    try {
      pending = { command, payloadHash: await hashPreparedCommand(command), accountId: view.identity.accountId, scopeId: view.identity.scopeId, onCommitted };
      if (generation.current !== token) return;
      operation.current = pending;
      publish({ pending });
      try {
        const response = await preparedRequest("/api/lan/v1/queue/command", command, { accountId: pending.accountId });
        if (generation.current !== token) return;
        if (response.state !== "COMMITTED" || !decimal(response.result?.revision)) throw new Error(unknownOutcome);
        pending.committed = true;
        operation.current = null;
        publish({ pending: null, message: "Saved on the clinic server." });
        pending.onCommitted?.(response.result);
        pending.onCommitted = undefined;
        await readSnapshot(view.identity, view.status, token);
      } catch (error) {
        if (generation.current !== token) return;
        if ([403, 409, 422].includes(error.statusCode) && operation.current) {
          operation.current = null;
          publish({ pending: null, failed: true, message: error.statusCode === 409
            ? "The clinic record changed. Your unsaved text is retained. Review the latest record before trying again."
            : error.statusCode === 422 ? "The information was not saved. Check the field limits and required information."
              : "Clinic access is paused. Confirm preparation before continuing." });
          await readSnapshot(view.identity, view.status, token);
          return;
        }
        if (operation.current) await lookup(pending, token);
        else throw new Error("Queue refresh is paused.", { cause: error });
      }
    } catch {
      if (generation.current === token) publish({ message: operation.current ? unknownOutcome : pending?.committed
        ? "Saved on the clinic server. Queue refresh is paused." : "Clinic access is paused. Check the confirmed queue before continuing.", failed: true });
    } finally { if (running.current === run) running.current = false; if (generation.current === token) publish({ busy: false }); }
  }, [lookup, publish, readSnapshot]);

  const lock = useCallback(async () => {
    invalidate();
    operation.current = null;
    running.current = false;
    publish({ checking: false, online: false, identity: null, status: null, authority: null, snapshot: null,
      pending: null, busy: false, failed: true, message: "This device is locked. Prepare it online before clinic work." });
    try { await lockPreparedDevice(); } catch { /* Local credentials are cleared even when the server is unavailable. */ }
  }, [publish, invalidate]);
  return { ...state, resume, lock, onCommand, checkPending };
}
