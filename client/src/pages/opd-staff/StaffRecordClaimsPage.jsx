import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import {
  approveRecordClaim,
  getDuplicateFlags,
  getRecordClaims,
  rejectRecordClaim,
} from "../../services/staffService.js";

/* Where OPD staff decide whether an online account may take over a record the
 * counter created.
 *
 * The two identity columns are the whole page. A clerk is standing with a
 * patient and an ID in front of them, and their job is to compare what the
 * person typed online against what the counter wrote down. A list of names
 * would not let them do that.
 */

const MINIMUM_REJECT_NOTE = 3;

const statusFilters = [
  { value: "PENDING", label: "Waiting" },
  { value: "APPROVED", label: "Linked" },
  { value: "REJECTED", label: "Rejected" },
  { value: "ALL", label: "All" },
];

const matchReasonLabel = {
  PHONE: "Mobile number",
  NAME_DOB: "Name and date of birth",
  PHONE_AND_NAME_DOB: "Name, date of birth and mobile number",
};

function formatDateTime(value) {
  return value
    ? new Date(value).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
}

function IdentityColumn({ heading, caption, rows }) {
  return (
    <div className="rounded-xl border border-hairline bg-canvas-soft/60 p-4">
      <p className="text-sm font-medium text-ink-soft">
        {heading}
      </p>
      <p className="mt-0.5 text-xs font-semibold text-ink-soft">{caption}</p>
      <dl className="mt-3 space-y-1.5 text-sm">
        {rows.map(({ label, value }) => (
          <div key={label} className="flex flex-wrap gap-x-2">
            <dt className="min-w-[7.5rem] font-semibold text-ink-soft">
              {label}
            </dt>
            <dd className="font-semibold text-ink-soft">{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function StaffRecordClaimsPage() {
  const approve = useReverifiedAction(approveRecordClaim);
  const reject = useReverifiedAction(rejectRecordClaim);
  const [view, setView] = useState("claims");
  const [status, setStatus] = useState("PENDING");
  const [claims, setClaims] = useState([]);
  const [flags, setFlags] = useState([]);
  const [notes, setNotes] = useState({});
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadClaims = useCallback(async () => {
    try {
      const [nextClaims, nextFlags] = await Promise.all([
        getRecordClaims({ status }),
        getDuplicateFlags(),
      ]);
      setClaims(nextClaims);
      setFlags(nextFlags);
      setError("");
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [status]);

  useEffect(() => {
    loadClaims();
    const timer = window.setInterval(loadClaims, 15000);
    return () => window.clearInterval(timer);
  }, [loadClaims]);
  useRealtimeRefresh(loadClaims);

  async function review(claim, decision) {
    const note = notes[claim.id] ?? "";

    if (decision === "REJECTED" && note.trim().length < MINIMUM_REJECT_NOTE) {
      setError("Add a note explaining why the request was rejected.");
      return;
    }

    setBusyId(claim.id);
    setError("");
    setMessage("");

    try {
      if (decision === "APPROVED") {
        await approve(claim.id, { reviewNote: note });
        setMessage(
          `${claim.record.name} is now linked to ${claim.claimant.email}.`,
        );
      } else {
        await reject(claim.id, { reviewNote: note });
        setMessage("Request rejected. The patient has been notified.");
      }

      setNotes((current) => ({ ...current, [claim.id]: "" }));
      await loadClaims();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setBusyId("");
    }
  }

  const pendingCount = claims.filter(
    (claim) => claim.status === "PENDING",
  ).length;

  return (
    <section className="space-y-4">
      <PageHeader
        eyebrow="OPD staff"
        title="Record link requests"
        description="A patient who was registered at the counter is asking for that record to be added to their online account. Check a valid government ID before approving."
        meta={
          view === "claims"
            ? `${pendingCount} waiting for verification`
            : `${flags.length} possible duplicates`
        }
        filters={
          <div className="flex flex-wrap gap-2">
            <div className="flex gap-2">
              {[
                { value: "claims", label: "Link requests" },
                { value: "duplicates", label: "Possible duplicates" },
              ].map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setView(tab.value)}
                  className={`rounded-xl px-3 py-2 text-sm font-semibold ${
                    view === tab.value
                      ? "bg-accent-cta text-white"
                      : "border border-hairline text-ink"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {view === "claims" ? (
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="rounded-xl border border-hairline px-3 py-2 text-sm font-semibold text-ink"
                aria-label="Filter requests by status"
              >
                {statusFilters.map((filter) => (
                  <option key={filter.value} value={filter.value}>
                    {filter.label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        }
      />

      {message ? (
        <p className="status-success" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="status-error" role="alert">
          {error}
        </p>
      ) : null}

      {view === "claims" ? (
        claims.length === 0 ? (
          <p className="rounded-xl border border-hairline bg-white p-6 text-sm font-semibold text-ink-soft">
            No record link requests to review.
          </p>
        ) : (
          <ul className="space-y-4">
            {claims.map((claim) => (
              <li key={claim.id}>
                <article className="rounded-xl border border-hairline bg-white p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-semibold tracking-tight text-ink">
                        {claim.record.name}
                      </p>
                      <p className="text-sm font-semibold text-ink-soft">
                        {`Matched on ${matchReasonLabel[claim.matchReason] ?? "submitted details"} · requested ${formatDateTime(claim.submittedAt)}`}
                      </p>
                    </div>
                    <span className="rounded-full bg-canvas-muted px-3 py-1 text-xs font-semibold uppercase tracking-wider text-ink">
                      {claim.status}
                    </span>
                  </div>

                  <div className="mt-4 grid gap-3 lg:grid-cols-2">
                    <IdentityColumn
                      heading="Entered online"
                      caption="What the person signing up typed"
                      rows={[
                        { label: "Name", value: claim.claimant.submitted?.fullName },
                        {
                          label: "Date of birth",
                          value: claim.claimant.submitted?.dateOfBirth,
                        },
                        {
                          label: "Mobile",
                          value: claim.claimant.submitted?.contactNumber,
                        },
                        { label: "Account email", value: claim.claimant.email },
                      ]}
                    />
                    <IdentityColumn
                      heading="Recorded at the counter"
                      caption="What the hospital record says"
                      rows={[
                        { label: "Name", value: claim.record.name },
                        {
                          label: "Date of birth",
                          value: claim.record.dateOfBirth,
                        },
                        { label: "Mobile", value: claim.record.contactNumber },
                        { label: "Address", value: claim.record.addressLine },
                        {
                          label: "Registered",
                          value: formatDateTime(claim.record.registeredAt),
                        },
                        {
                          label: "Visits",
                          value: `${claim.record.visitCount}${
                            claim.record.lastVisitDate
                              ? ` · last ${claim.record.lastVisitDate}`
                              : ""
                          }`,
                        },
                      ]}
                    />
                  </div>

                  {claim.status === "PENDING" ? (
                    <div className="mt-4 border-t border-hairline pt-4">
                      {!claim.record.isClaimable ? (
                        <p className="mb-4 rounded-xl bg-pending-50 px-4 py-3 text-sm font-semibold text-pending-800">
                          This record can no longer be transferred. Reject the
                          request with an explanation so the patient is not left
                          waiting, then refer the records to a supervisor.
                        </p>
                      ) : null}

                      <label
                        htmlFor={`note-${claim.id}`}
                        className="text-sm font-semibold text-ink"
                      >
                        Verification note
                      </label>
                      <p className="text-xs font-semibold text-ink-soft">
                        Record which ID was presented. A note is required to
                        reject, so the patient is told why.
                      </p>
                      <textarea
                        id={`note-${claim.id}`}
                        rows={2}
                        value={notes[claim.id] ?? ""}
                        onChange={(event) =>
                          setNotes((current) => ({
                            ...current,
                            [claim.id]: event.target.value,
                          }))
                        }
                        className="mt-2 w-full rounded-xl border border-hairline px-3 py-2 text-sm font-semibold text-ink"
                      />

                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <button
                            type="button"
                            disabled={
                              busyId === claim.id || !claim.record.isClaimable
                            }
                            onClick={() => review(claim, "APPROVED")}
                            className="primary-action disabled:opacity-60"
                          >
                            {busyId === claim.id
                              ? "Working..."
                              : "ID confirmed — link record"}
                          </button>
                          <button
                            type="button"
                            disabled={
                              busyId === claim.id ||
                              (notes[claim.id] ?? "").trim().length <
                                MINIMUM_REJECT_NOTE
                            }
                            onClick={() => review(claim, "REJECTED")}
                            className="inline-flex items-center justify-center rounded-xl border border-danger-300 px-4 py-2.5 text-sm font-semibold text-danger-700 disabled:opacity-60"
                          >
                            Reject
                          </button>
                      </div>
                      </div>
                  ) : (
                    <p className="mt-4 text-sm font-semibold text-ink-soft">
                      {`Reviewed ${formatDateTime(claim.reviewedAt)}${
                        claim.reviewNote ? ` · ${claim.reviewNote}` : ""
                      }`}
                    </p>
                  )}
                </article>
              </li>
            ))}
          </ul>
        )
      ) : flags.length === 0 ? (
        <p className="rounded-xl border border-hairline bg-white p-6 text-sm font-semibold text-ink-soft">
          No possible duplicates have been flagged.
        </p>
      ) : (
        <>
          <p className="rounded-xl bg-canvas-muted px-4 py-3 text-sm font-semibold leading-6 text-ink">
            Two records that look like the same person. The system cannot join
            records that both have visit history, so these need to be reconciled
            by hand.
          </p>
          <ul className="space-y-3">
            {flags.map((flag) => (
              <li
                key={flag.id}
                className="rounded-xl border border-hairline bg-white p-4"
              >
                <p className="text-sm font-medium text-ink-soft">
                  {`Flagged ${formatDateTime(flag.flaggedAt)}`}
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {[flag.existingPatient, flag.otherPatient]
                    .filter(Boolean)
                    .map((patient) => (
                      <div
                        key={patient.id}
                        className="rounded-xl bg-canvas-soft p-3 text-sm"
                      >
                        <p className="font-semibold text-ink-soft">
                          {patient.name}
                        </p>
                        <p className="font-semibold text-ink-soft">
                          {`${patient.contactNumber} · born ${patient.dateOfBirth}`}
                        </p>
                        <p className="mt-1 text-xs font-semibold text-ink-soft">
                          {patient.hasOnlineAccount
                            ? "Has an online account"
                            : "Counter record, not linked"}
                        </p>
                      </div>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
