import { useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";

/* Shown when the details a patient just entered match a record the OPD counter
 * already created for them.
 *
 * The candidate is deliberately thin -- an initial, a birth year, the month of
 * the last visit. That is enough for the right person to say "yes, that was my
 * March check-up" and not enough for anyone else to learn something about a
 * stranger. The decision itself is never made here: the patient presents their
 * signed-in account at the counter and staff verify a physical ID.
 */

const matchReasonText = {
  PHONE: "the mobile number you entered",
  NAME_DOB: "your name and date of birth",
  PHONE_AND_NAME_DOB: "your name, date of birth and mobile number",
};

export function ExistingRecordMatchDialog({
  open,
  candidates,
  onClose,
  onConnect,
  onDismiss,
  requestOnly = false,
}) {
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  async function run(action, candidateId) {
    setBusyId(candidateId);
    setError("");

    try {
      await action();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusyId("");
    }
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      closeDisabled={Boolean(busyId)}
      title="Is this your hospital record?"
      description="Someone was registered at the OPD counter with details matching yours. Staff must confirm your identity before this account can access that record."
    >
      <div className="space-y-4">
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700"
          >
            {error}
          </p>
        ) : null}

        <ul className="space-y-3">
          {candidates.map((candidate) => (
            <li
              key={candidate.id}
              className="rounded-xl border border-hairline bg-white p-4"
            >
              <p className="text-base font-semibold tracking-tight text-ink-soft">
                {candidate.maskedName}
              </p>
              <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm font-semibold text-ink-soft sm:grid-cols-2">
                <div className="flex gap-2">
                  <dt className="text-ink-soft">Born</dt>
                  <dd>{candidate.birthYear}</dd>
                </div>
                {candidate.contactNumberSuffix ? (
                  <div className="flex gap-2">
                    <dt className="text-ink-soft">Mobile</dt>
                    <dd>{`•••• ${candidate.contactNumberSuffix}`}</dd>
                  </div>
                ) : null}
                <div className="flex gap-2">
                  <dt className="text-ink-soft">Registered</dt>
                  <dd>{candidate.registeredOn}</dd>
                </div>
                {candidate.lastVisitMonth ? (
                  <div className="flex gap-2">
                    <dt className="text-ink-soft">Last visit</dt>
                    <dd>{candidate.lastVisitMonth}</dd>
                  </div>
                ) : null}
              </dl>
              <p className="mt-2 text-xs font-semibold text-ink-soft">
                {`Matched on ${matchReasonText[candidate.matchReason] ?? "your details"}.`}
              </p>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => run(() => onConnect(candidate), candidate.id)}
                  className="inline-flex flex-1 items-center justify-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  Connect my previous record
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => run(() => onDismiss(candidate), candidate.id)}
                  className="inline-flex flex-1 items-center justify-center rounded-xl border border-hairline px-4 py-2.5 text-sm font-semibold text-ink disabled:opacity-60"
                >
                  No, this is not me
                </button>
              </div>
            </li>
          ))}
        </ul>

        <p className="text-sm font-semibold leading-6 text-ink-soft">
          Connecting sends a request to OPD staff. Your record stays unavailable until
          staff check your physical ID and signed-in account at the counter. Choosing{" "}
          <span className="font-semibold">No</span> sets aside this candidate; {requestOnly
            ? "check your details or ask OPD staff for help."
            : "save your profile again to continue."}
        </p>
      </div>
    </FormDialog>
  );
}
