import { useState } from "react";
import { prepareDevice, preparedRequest, lockPreparedDevice } from "./device.js";
import { usePreparedAccountBinding } from "./usePreparedAccountBinding.js";

// The prepared workspace entry in Plan10 mounts this feature-only panel.
// Existing cloud dashboards and navigation are intentionally unchanged.
export function PreparationPanel({ accountId, doctorId, selectedPatientIds, onlinePrepare, onPrepared }) {
  const accountBound = usePreparedAccountBinding(accountId);
  const [status, setStatus] = useState("Prepare this device online before clinic outage work."), [busy, setBusy] = useState(false);
  async function run(action) {
    setBusy(true);
    try { setStatus(await action()); }
    catch (error) { setStatus(error.message); }
    finally { setBusy(false); }
  }
  return <section aria-label="Clinic outage preparation" className="space-y-3">
    <p role="status">{status}</p>
    <p>Local clinic work remains unavailable until ownership and data checks pass.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy || !accountBound || !selectedPatientIds.length} onClick={() => run(async () => {
        const result = await prepareDevice({ accountId, doctorId, selectedPatientIds, onlinePrepare });
        onPrepared?.();
        return `Device access prepared until ${new Date(result.expiresAt).toLocaleTimeString()}. Clinic work remains paused.`;
      })}>Prepare device online</button>
      <button type="button" disabled={busy || !accountBound} onClick={() => run(async () => {
        const result = await preparedRequest("/api/lan/v1/preparation/status", null, { accountId });
        const notes = { ACTIVE_QUEUE_NOT_FULLY_PREPARED: "Some active queue entries are not prepared.",
          DOCTOR_CONSULTATION_RATE_REQUIRED: "The doctor's consultation rate needs preparation.",
          CURRENT_SCHEDULE_REQUIRED: "The current schedule needs preparation.", CLOUD_FENCE_NOT_IMPLEMENTED: "Clinic outage work is not enabled yet." };
        return `${result.patients} selected patients prepared; ${result.exclusions} excluded; ${result.uncertainBills} bills need payment review. ${result.blockers.map(code => notes[code] ?? "Preparation needs review.").join(" ")}`;
      })}>Check preparation</button>
      <button type="button" disabled={busy || !accountBound} onClick={() => run(async () => {
        await preparedRequest("/api/lan/v1/preparation/refresh", null, { accountId });
        return "Prepared updates verified. Local clinical work remains paused.";
      })}>Refresh prepared records</button>
      <button type="button" disabled={busy} onClick={() => run(async () => { await lockPreparedDevice(); return "This device is locked."; })}>Lock this device</button>
    </div>
  </section>;
}
