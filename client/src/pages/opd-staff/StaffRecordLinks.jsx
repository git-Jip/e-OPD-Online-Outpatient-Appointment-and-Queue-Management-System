import { useCallback, useEffect, useRef, useState } from "react";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { StaffAccountConnection } from "../../components/patient/StaffAccountConnection.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getStaffRecordLinks, reviewStaffDuplicateFlag } from "../../services/staffService.js";

function dateTime(value) {
  return value ? new Date(value).toLocaleString("en-PH", {
    timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short",
  }) : "—";
}

function IdentityDetails({ title, name, birthDate, contact, email }) {
  return <section className="min-w-0 rounded-xl border border-hairline p-4">
    <h3 className="text-sm font-semibold text-ink-soft">{title}</h3>
    <p className="mt-2 break-words font-semibold text-ink">{name}</p>
    <dl className="mt-3 space-y-2 text-sm">
      {[["Date of birth", birthDate], ["Contact number", contact], ["Account email", email]].filter(([, value]) => value).map(([label, value]) => <div key={label}>
        <dt className="text-xs text-ink-soft">{label}</dt>
        <dd className="break-words text-ink">{value}</dd>
      </div>)}
    </dl>
  </section>;
}

function reviewType(item) {
  return item.type === "POSSIBLE_DUPLICATE" ? "Possible duplicate" : "Account connection";
}

function DuplicateIdentity({ title, patient }) {
  return patient ? <IdentityDetails title={title} name={patient.name} birthDate={patient.dateOfBirth} contact={patient.contactNumber} email={patient.accountEmail} />
    : <section className="rounded-xl border border-hairline p-4">
      <h3 className="text-sm font-semibold text-ink-soft">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-ink-soft">No patient record is available for this side of the comparison.</p>
    </section>;
}

function DuplicateReview({ item, onBusyChange, onReviewed }) {
  const [idChecked, setIdChecked] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [permitted, setPermitted] = useState(true);
  const activeRef = useRef(false);
  const savingRef = useRef(false);
  const sectionRef = useRef(null);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);
  useEffect(() => {
    if (!permitted) sectionRef.current?.closest('[role="dialog"]')?.querySelector('button[aria-label="Close"]')?.focus();
  }, [permitted]);

  async function save(decision) {
    if (savingRef.current || !permitted || !idChecked || note.trim().length < 3) return;
    savingRef.current = true;
    setSaving(decision);
    setError("");
    onBusyChange(true);
    try {
      await reviewStaffDuplicateFlag(item.id, { decision, physicalIdChecked: true, note: note.trim() });
      if (activeRef.current) await onReviewed();
    } catch (requestError) {
      if (activeRef.current) {
        if (requestError.response?.status === 403) setPermitted(false);
        setError(getApiError(requestError));
      }
    } finally {
      savingRef.current = false;
      if (activeRef.current) {
        setSaving("");
        onBusyChange(false);
      }
    }
  }

  return <section ref={sectionRef} className="mt-5 space-y-4" aria-label="Duplicate review">
    <p className="rounded-xl border border-hairline bg-canvas-soft p-4 text-sm leading-6 text-ink-soft">A matching name or contact number does not prove these records belong to one person. This review records your finding; both patient records and their history stay intact.</p>
    {item.status === "PENDING" ? <>
      {error ? <p role="alert" className="text-sm text-danger-700">{error}</p> : null}
      {!permitted ? <p role="status" className="text-sm text-ink-soft">You no longer have permission to review this flag. You can close these details.</p> : <>
        <label className="flex items-start gap-2 text-sm leading-6 text-ink">
          <input type="checkbox" checked={idChecked} onChange={(event) => setIdChecked(event.target.checked)} disabled={Boolean(saving)} className="mt-1" />
          I checked the relevant identification and compared the available details.
        </label>
        <div>
          <label htmlFor={`duplicate-note-${item.id}`} className="text-sm font-medium text-ink">Review note</label>
          <textarea id={`duplicate-note-${item.id}`} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} disabled={Boolean(saving)} placeholder="Explain what you checked and why you chose this decision." className="aesthetic-input mt-2 resize-y" />
          <p className="mt-1 text-xs text-ink-soft">Required. Write at least 3 characters.</p>
        </div>
        <div className="flex flex-wrap gap-3 border-t border-hairline pt-4">
          {[["DIFFERENT_PATIENTS", "Different patients"], ["DUPLICATE_NEEDS_CORRECTION", "Duplicate needs correction"]].map(([decision, label]) => <button key={decision} type="button" disabled={Boolean(saving) || !idChecked || note.trim().length < 3} onClick={() => save(decision)} className="quiet-action px-4 py-2.5 text-sm font-semibold disabled:opacity-50">{saving === decision ? "Saving..." : label}</button>)}
        </div>
        <p className="text-xs leading-5 text-ink-soft">A duplicate marked for correction stays in History with your note for follow-up.</p>
      </>}
    </> : <section className="rounded-xl border border-hairline bg-canvas-soft p-4 text-sm" aria-label="Duplicate decision">
      <h3 className="font-semibold text-ink">Review completed</h3>
      {item.status === "DUPLICATE_NEEDS_CORRECTION" ? <p className="mt-2 leading-6 text-ink-soft">The duplicate records still need correction. This review has preserved both records.</p> : null}
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><dt className="text-ink-soft">Reviewed by</dt><dd className="mt-1 break-words text-ink">{item.reviewedBy?.name ?? "Not recorded"}</dd></div>
        <div><dt className="text-ink-soft">Decision date</dt><dd className="mt-1 text-ink">{dateTime(item.reviewedAt)}</dd></div>
        {item.reviewNote ? <div className="sm:col-span-2"><dt className="text-ink-soft">Review note</dt><dd className="mt-1 whitespace-pre-wrap break-words text-ink">{item.reviewNote}</dd></div> : null}
      </dl>
    </section>}
  </section>;
}

export function StaffRecordLinks() {
  const [view, setView] = useState("PENDING");
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [cursors, setCursors] = useState([null]);
  const [nextCursor, setNextCursor] = useState(null);
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [permitted, setPermitted] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const activeRef = useRef(false);
  const requestRef = useRef(0);
  const busyRef = useRef(false);
  const closingRef = useRef(false);
  const connectionRef = useRef(null);

  const updateBusy = useCallback((value) => {
    busyRef.current = value;
    setBusy(value);
  }, []);

  const refresh = useCallback(async () => {
    if (!activeRef.current) return;
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const result = await getStaffRecordLinks({
        status: view, pageSize: 10,
        ...(submittedSearch ? { search: submittedSearch } : {}),
        ...(cursors[pageIndex] ? { cursor: cursors[pageIndex] } : {}),
      });
      if (!activeRef.current || request !== requestRef.current) return;
      setPermitted(true);
      setError("");
      if (!result.items.length && pageIndex > 0) {
        setItems([]);
        setNextCursor(null);
        setPageIndex(pageIndex - 1);
        return;
      }
      setItems(result.items);
      setNextCursor(result.hasMore ? result.nextCursor : null);
      setSelected((current) => current && !busyRef.current ? result.items.find((item) => item.id === current.id && item.type === current.type) ?? current : current);
    } catch (requestError) {
      if (!activeRef.current || request !== requestRef.current) return;
      setItems([]);
      setNextCursor(null);
      if (requestError.response?.status === 403) {
        setPermitted(false);
        setSelected(null);
        updateBusy(false);
        setError("");
      } else if (requestError.response?.status === 400 && pageIndex > 0) {
        setPageIndex(0);
        setCursors([null]);
      } else setError(getApiError(requestError));
    } finally {
      if (activeRef.current && request === requestRef.current) setLoading(false);
    }
  }, [view, submittedSearch, cursors, pageIndex, updateBusy]);

  useEffect(() => {
    activeRef.current = true;
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => {
      activeRef.current = false;
      requestRef.current += 1;
      window.clearInterval(timer);
    };
  }, [refresh]);
  useRealtimeRefresh(refresh);

  useEffect(() => {
    if (search.trim() === submittedSearch) return undefined;
    const timer = window.setTimeout(() => {
      requestRef.current += 1;
      setItems([]);
      setSubmittedSearch(search.trim());
      setPageIndex(0);
      setCursors([null]);
      setNextCursor(null);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, submittedSearch]);

  function changeView(next) {
    if (next === view) return;
    requestRef.current += 1;
    setItems([]);
    setView(next);
    setPageIndex(0);
    setCursors([null]);
    setNextCursor(null);
  }

  async function finishReview(connected, notice) {
    setSelected(null);
    updateBusy(false);
    setMessage(notice ?? (connected ? "Account connected." : "Request updated."));
    await refresh();
  }

  async function closeDetails() {
    if (busyRef.current || closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    try {
      if (await (connectionRef.current?.cancelBeforeClose() ?? true)) {
        setSelected(null);
        updateBusy(false);
      }
    } finally {
      closingRef.current = false;
      setClosing(false);
    }
  }

  return <section className="space-y-6" aria-labelledby="record-links-title">
    <header className="flex items-start gap-4 py-3">
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-700"><LineIcon name="shield" /></div>
      <div>
        <h1 id="record-links-title" className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Record Links</h1>
        <p className="mt-2 text-sm leading-6 text-ink-soft">Review account connections and possible duplicate patient records in one place.</p>
      </div>
    </header>
    {message ? <p role="status" className="status-success">{message}</p> : null}
    {error ? <p role="alert" className="status-error">{error}</p> : null}
    <div className="overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline p-4 sm:p-5">
        <div className="flex w-fit gap-1 rounded-xl bg-canvas-soft p-1" role="group" aria-label="Record link view">
          {[["PENDING", "Pending"], ["HISTORY", "History"]].map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} data-view-tab onClick={() => changeView(value)} className={`rounded-lg px-4 py-2.5 text-sm font-medium ${view === value ? "bg-brand-800 text-white shadow-sm" : "text-ink-soft hover:text-ink"}`}>{label}</button>)}
        </div>
        <div className="relative w-full sm:max-w-sm">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
          <input type="search" aria-label="Search record links" placeholder="Search patient or account email" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} className="aesthetic-input pl-10" />
        </div>
      </div>
      {!permitted ? <p role="status" className="p-6 text-sm text-ink-soft">Your staff permissions do not include record reviews. The patient directory remains available.</p>
        : loading && !items.length ? <p role="status" className="p-8 text-center text-sm text-ink-soft">Loading record links...</p>
          : error ? <div className="p-6"><button type="button" onClick={refresh} className="quiet-action px-4 py-2 text-sm">Try again</button></div>
            : !items.length ? <div className="px-5 py-14 text-center">
              <LineIcon name="users" className="mx-auto h-7 w-7 text-ink-soft" />
              <h2 className="mt-4 font-semibold text-ink">{submittedSearch ? "No matching records" : view === "PENDING" ? "No records awaiting review" : "No review history yet"}</h2>
              <p className="mt-2 text-sm text-ink-soft">{submittedSearch ? "Try another patient name or email address." : view === "PENDING" ? "Account connection requests and possible duplicates will appear here." : "Completed decisions will appear here."}</p>
            </div> : <>
            <ul className="divide-y divide-hairline sm:hidden" aria-label="Record reviews">
              {items.map((item) => <li key={`${item.type}-${item.id}`} className="cursor-pointer space-y-3 p-4 hover:bg-canvas-soft" onClick={() => setSelected(item)}>
                <div>
                  <button type="button" onClick={(event) => { event.stopPropagation(); setSelected(item); }} className="w-full break-words text-left font-semibold text-ink outline-offset-4 hover:underline">{item.patientName}</button>
                  <p className="mt-1 text-xs text-ink-soft">{reviewType(item)}</p>
                </div>
                <p className="break-all text-sm text-ink-soft">{item.accountEmail ?? "No linked online account"}</p>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="mb-1.5 text-xs text-ink-soft">Date received</dt><dd className="text-ink">{dateTime(item.requestedAt)}</dd></div>
                  <div><dt className="mb-1.5 text-xs text-ink-soft">Review status</dt><dd><StatusBadge kind="recordLink" status={item.status} className="max-w-full whitespace-normal break-words" /></dd></div>
                </dl>
              </li>)}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full table-fixed text-left text-sm" aria-label="Record reviews" aria-busy={loading}>
                <thead className="border-b border-hairline bg-canvas-soft text-xs font-medium text-ink-soft">
                  <tr>{["Patient", "Account email", "Date received", "Review status"].map((label) => <th key={label} scope="col" className="px-3 py-3 font-medium sm:px-5">{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {items.map((item) => <tr key={`${item.type}-${item.id}`} onClick={() => setSelected(item)} className="cursor-pointer hover:bg-canvas-soft">
                    <td className="break-words px-3 py-5 sm:px-5"><button type="button" onClick={(event) => { event.stopPropagation(); setSelected(item); }} className="w-full text-left font-semibold text-ink outline-offset-4 hover:underline">{item.patientName}</button><p className="mt-1.5 text-xs text-ink-soft">{reviewType(item)}</p></td>
                    <td className="break-all px-3 py-5 text-ink-soft sm:px-5">{item.accountEmail ?? "No linked online account"}</td>
                    <td className="px-3 py-5 text-ink-soft sm:px-5">{dateTime(item.requestedAt)}</td>
                    <td className="px-3 py-5 sm:px-5"><StatusBadge kind="recordLink" status={item.status} className="max-w-full whitespace-normal break-words" /></td>
                  </tr>)}
                </tbody>
              </table>
            </div></>}
      {permitted && !error && items.length > 0 ? <div className="border-t border-hairline px-4 py-3 sm:px-5"><Pager page={pageIndex + 1} hasPrevious={!loading && pageIndex > 0} hasNext={!loading && Boolean(nextCursor)} onPrevious={() => setPageIndex((current) => Math.max(0, current - 1))} onNext={() => { if (nextCursor && !loading) { setCursors((current) => [...current.slice(0, pageIndex + 1), nextCursor]); setPageIndex((current) => current + 1); } }} itemName="record links" /></div> : null}
    </div>
    <p className="flex items-start gap-2 text-sm leading-6 text-ink-soft"><LineIcon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />Check the patient’s physical ID and signed-in account before connecting a previous record.</p>
    <FormDialog open={Boolean(selected)} onClose={closeDetails} closeDisabled={busy || closing} title={selected?.type === "POSSIBLE_DUPLICATE" ? "Possible duplicate record" : "Record connection request"} description={selected?.type === "POSSIBLE_DUPLICATE" ? "Compare the available records and save your finding." : "Review the patient’s details and verify their account at the OPD counter."} scrollBody maxWidthClassName="max-w-3xl">
      {selected ? <>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><StatusBadge kind="recordLink" status={selected.status} /><span className="text-ink-soft">{selected.type === "POSSIBLE_DUPLICATE" ? "Flagged" : "Requested"} {dateTime(selected.requestedAt)}</span></div>
        {selected.type === "POSSIBLE_DUPLICATE" ? <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <DuplicateIdentity title="Existing hospital record" patient={selected.duplicate?.existingPatient} />
            <DuplicateIdentity title="Possible matching record" patient={selected.duplicate?.otherPatient} />
          </div>
          <DuplicateReview key={selected.id} item={selected} onBusyChange={updateBusy} onReviewed={() => finishReview(false, "Review saved.")} />
        </> : selected.claim ? <>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <IdentityDetails title="Patient’s account" name={selected.claim.claimant.submitted?.fullName ?? selected.claim.record.name} birthDate={selected.claim.claimant.submitted?.dateOfBirth} contact={selected.claim.claimant.submitted?.contactNumber} email={selected.claim.claimant.email} />
          <IdentityDetails title="Existing hospital record" name={selected.claim.record.name} birthDate={selected.claim.record.dateOfBirth} contact={selected.claim.record.contactNumber} />
        </div>
        {selected.status === "PENDING" && selected.claim.record.isClaimable ? <StaffAccountConnection ref={connectionRef} key={selected.id} patientId={selected.claim.record.patientId} patientName={selected.claim.record.name} claimId={selected.id} onBusyChange={updateBusy} onConnected={() => finishReview(true)} onReviewed={() => finishReview(false)} /> : selected.status === "PENDING" ? <p role="status" className="mt-5 rounded-xl border border-hairline bg-canvas-soft p-4 text-sm text-ink-soft">This hospital record is no longer available for connection. Refresh the request before continuing.</p> : <section className="mt-5 rounded-xl border border-hairline bg-canvas-soft p-4 text-sm" aria-label="Connection decision">
          <h3 className="font-semibold text-ink">{selected.status === "APPROVED" ? "Connection completed" : "Request history"}</h3>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><dt className="text-ink-soft">{selected.status === "DISMISSED" ? "Withdrawn by" : "Reviewed by"}</dt><dd className="mt-1 break-words text-ink">{selected.reviewedBy?.name ?? (selected.status === "DISMISSED" ? "Patient" : "Not recorded")}</dd></div>
            <div><dt className="text-ink-soft">{selected.status === "APPROVED" ? "Connected on" : "Decision date"}</dt><dd className="mt-1 text-ink">{dateTime(selected.reviewedAt ?? selected.claim.resolvedAt)}</dd></div>
            {selected.reviewNote ? <div className="sm:col-span-2"><dt className="text-ink-soft">Note</dt><dd className="mt-1 whitespace-pre-wrap break-words text-ink">{selected.reviewNote}</dd></div> : null}
          </dl>
        </section>}
        </> : null}
      </> : null}
    </FormDialog>
  </section>;
}
