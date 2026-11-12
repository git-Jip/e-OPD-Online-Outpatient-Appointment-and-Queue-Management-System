import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FormDialog } from "../common/FormDialog.jsx";
import { ConfirmDialog } from "../common/ConfirmDialog.jsx";
import { Pager } from "../common/Pager.jsx";
import { LineIcon } from "../navigation/LineIcon.jsx";
import { getApiError } from "../../services/api.js";
import {
  archiveMedicalCertificate, deleteMedicalCertificateDraft, getMedicalCertificateDocument,
  getMedicalCertificates, restoreMedicalCertificate,
} from "../../services/certificateService.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
import { displayCertificateDate } from "./medicalCertificateUtils.js";

const filters = [
  { value: "DRAFT", label: "Drafts" },
  { value: "READY_FOR_RELEASE", label: "With secretary" },
  { value: "ISSUED", label: "Sent / completed" },
  { value: "ARCHIVED", label: "Archived" },
];

const changes = {
  delete: {
    title: "Delete draft?", label: "Delete draft", success: "Draft deleted.", from: "DRAFT",
    submit: (record) => deleteMedicalCertificateDraft(record.id, record.revision),
    description: (record) => `Delete the certificate draft for ${record.patient.name}? This cannot be undone.${record.requestId ? " Only this draft will be deleted. The patient's request will remain available." : ""}`,
  },
  archive: {
    title: "Archive certificate?", label: "Archive", success: "Certificate archived.", from: "ISSUED", to: "ARCHIVED",
    submit: (record) => archiveMedicalCertificate(record.id),
    description: (record) => `Move the certificate for ${record.patient.name} to Archived? You can open the signed copy there or restore it to Sent / completed.`,
  },
  restore: {
    title: "Restore certificate?", label: "Restore", success: "Certificate restored.", from: "ARCHIVED", to: "ISSUED",
    submit: (record) => restoreMedicalCertificate(record.id),
    description: (record) => `Move the certificate for ${record.patient.name} back to Sent / completed?`,
  },
};

function statusLabel(record) {
  if (record.status === "ISSUED") return record.deliveryMethod === "HOSPITAL_PICKUP" ? "Completed" : "Sent to patient";
  return record.status === "DRAFT" ? "Draft" : filters.find((filter) => filter.value === record.status)?.label ?? record.status;
}

function actionMenuPosition(trigger, itemCount) {
  const bounds = trigger.getBoundingClientRect();
  const width = Math.min(192, window.innerWidth - 16);
  const below = window.innerHeight - bounds.bottom - 14;
  const above = bounds.top - 14;
  const opensAbove = below < itemCount * 40 + 16 && above > below;
  return {
    width,
    left: Math.min(Math.max(8, bounds.right - width), window.innerWidth - width - 8),
    maxHeight: Math.min(opensAbove ? above : below, window.innerHeight - 16),
    ...(opensAbove ? { bottom: Math.max(8, window.innerHeight - bounds.top + 6) } : { top: Math.max(8, bounds.bottom + 6) }),
  };
}

function CertificateActionsMenu({ patientName, items, disabled }) {
  const menuId = useId();
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const focusLast = useRef(false);
  const [position, setPosition] = useState(null);
  const open = position !== null;
  const itemCount = items.length;

  function closeMenu(restoreFocus = false) {
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }

  function openMenu(last = false) {
    focusLast.current = last;
    setPosition(actionMenuPosition(triggerRef.current, itemCount));
  }

  useEffect(() => {
    if (!open) return undefined;
    const buttons = menuRef.current.querySelectorAll("button:not(:disabled)");
    (focusLast.current ? buttons[buttons.length - 1] : buttons[0])?.focus({ preventScroll: true });

    function dismissOutside(event) {
      if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setPosition(null);
    }
    function reposition(event) {
      if (triggerRef.current && event.target !== menuRef.current) {
        setPosition(actionMenuPosition(triggerRef.current, itemCount));
      }
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open, itemCount]);

  function navigateMenu(event) {
    if (event.key === "Tab" || event.key === "Escape") {
      if (event.key === "Escape") event.preventDefault();
      closeMenu(true);
      return;
    }
    const buttons = [...menuRef.current.querySelectorAll("button:not(:disabled)")];
    const index = buttons.indexOf(document.activeElement);
    let next;
    if (event.key === "ArrowDown") next = (index + 1) % buttons.length;
    else if (event.key === "ArrowUp") next = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    else return;
    event.preventDefault();
    buttons[next]?.focus();
  }

  if (!items.length) return null;
  return <>
    <button ref={triggerRef} type="button" disabled={disabled}
      aria-label={`More actions for ${patientName}`} aria-haspopup="menu" aria-expanded={Boolean(position)}
      aria-controls={position ? menuId : undefined} title="More actions"
      onClick={() => position ? closeMenu() : openMenu()}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        openMenu(event.key === "ArrowUp");
      }}
      className="quiet-action grid h-10 w-10 shrink-0 place-items-center rounded-lg p-0 text-ink-soft disabled:opacity-50">
      <LineIcon name="more" className="h-5 w-5" />
    </button>
    {position ? createPortal(
      <div ref={menuRef} id={menuId} role="menu" aria-label={`Certificate actions for ${patientName}`}
        style={position} onKeyDown={navigateMenu}
        className="fixed z-50 overflow-y-auto rounded-xl border border-hairline bg-white p-1.5 shadow-lg">
        {items.map(({ label, select, separated, danger, disabled: itemDisabled }) => (
          <div key={label} role="none" className={separated ? "mt-1 border-t border-hairline pt-1" : undefined}>
            <button type="button" role="menuitem" tabIndex={-1} disabled={itemDisabled}
              onClick={() => { closeMenu(true); select(); }}
              className={`block min-h-9 w-full rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-canvas-soft focus-visible:bg-brand-50 disabled:opacity-50 ${danger ? "text-danger-700" : "text-ink"}`}>
              {label}
            </button>
          </div>
        ))}
      </div>, document.body,
    ) : null}
  </>;
}

export function CertificateRecords({ revision, status, page, onPageChange, onStatusChange, workspaceBusy, onResume, onDeleted }) {
  const [search, setSearch] = useState("");
  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [counts, setCounts] = useState({ DRAFT: 0, READY_FOR_RELEASE: 0, ISSUED: 0 });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [changeTarget, setChangeTarget] = useState(null);
  const [changeError, setChangeError] = useState("");
  const selectedChange = changeTarget ? changes[changeTarget.kind] : null;
  const busyRef = useRef(false);
  const urlsRef = useRef(new Set());
  const previewRef = useRef(null);
  useEffect(() => () => { for (const url of urlsRef.current) URL.revokeObjectURL(url); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      getMedicalCertificates({ status, search: search.trim(), page, signal: controller.signal })
        .then((result) => {
          if (controller.signal.aborted) return;
          setRecords(result.certificates);
          setCounts(result.counts);
          setPagination(result.pagination ?? null);
          if (result.pagination && result.pagination.page !== page) onPageChange(result.pagination.page);
          setError("");
        })
        .catch((loadError) => {
          if (controller.signal.aborted) return;
          setRecords([]);
          setPagination(null);
          setError(getApiError(loadError));
        })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, search ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [revision, refresh, search, status, page, onPageChange]);

  const closePreview = useCallback(() => {
    if (previewRef.current) { URL.revokeObjectURL(previewRef.current); urlsRef.current.delete(previewRef.current); }
    previewRef.current = null; setPreview(null);
  }, []);

  function openChange(record, kind) {
    if (busyRef.current || workspaceBusy) return;
    setChangeTarget({ record, kind }); setChangeError(""); setMessage("");
  }

  function closeChange() {
    if (busyRef.current) return;
    setChangeTarget(null); setChangeError("");
  }

  async function confirmChange() {
    if (busyRef.current || workspaceBusy || !changeTarget) return;
    const { record, kind } = changeTarget;
    const { submit, success, from, to } = selectedChange;
    busyRef.current = true; setBusyId(record.id); setChangeError(""); setMessage("");
    try {
      const result = await submit(record);
      setChangeTarget(null);
      setRecords((current) => current.filter((row) => row.id !== record.id));
      setCounts((current) => ({
        ...current,
        [from]: Math.max(0, (current[from] ?? 0) - 1),
        ...(to ? { [to]: (current[to] ?? 0) + 1 } : {}),
      }));
      setMessage(success); setRefresh((current) => current + 1);
      if (kind === "delete") onDeleted?.(result.certificateId);
    } catch (requestError) { setChangeError(getApiError(requestError)); }
    finally { busyRef.current = false; setBusyId(""); }
  }

  async function action(record, kind) {
    if (busyRef.current) return;
    busyRef.current = true; setBusyId(record.id); setError(""); setMessage("");
    try {
      const blob = await getMedicalCertificateDocument(record.id);
      const url = URL.createObjectURL(blob); urlsRef.current.add(url);
      if (kind === "download") {
        const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${record.certificateNumber || "medical-certificate"}.pdf`; anchor.click();
        window.setTimeout(() => { URL.revokeObjectURL(url); urlsRef.current.delete(url); }, 1000);
      } else {
        closePreview(); previewRef.current = url; setPreview({ url, number: record.certificateNumber || "Medical certificate", print: kind === "print" });
      }
    } catch (requestError) {
      let apiError = requestError;
      if (requestError.response?.data instanceof Blob) {
        try { apiError = { ...requestError, response: { ...requestError.response, data: JSON.parse(await requestError.response.data.text()) } }; } catch { /* Use the ordinary API error below. */ }
      }
      setError(getApiError(apiError));
    } finally { busyRef.current = false; setBusyId(""); }
  }

  return <section aria-label="Certificate records" className="overflow-hidden rounded-2xl border border-hairline bg-white">
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline p-5 sm:p-6">
      <div><h2 className="text-xl font-semibold tracking-tight text-ink">Certificate records</h2><p className="mt-1 text-sm text-ink-soft">Resume a draft or view a signed copy. The secretary handles payment and delivery.</p></div>
      <label className="text-sm font-medium text-ink">Search certificates
        <input type="search" value={search} maxLength={100} disabled={Boolean(busyId)}
          onChange={(event) => { setSearch(event.target.value); onPageChange(1); }}
          className="aesthetic-input mt-1.5 rounded-lg" placeholder="Patient or purpose" />
      </label>
    </div>
    <div className="flex flex-wrap gap-2 border-b border-hairline px-5 py-3 sm:px-6" role="tablist" aria-label="Certificate status">{filters.map((filter) => <button key={filter.value} type="button" role="tab" aria-selected={status === filter.value} data-view-tab disabled={Boolean(busyId)} onClick={() => onStatusChange(filter.value)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${status === filter.value ? "bg-brand-50 text-brand-900" : "text-ink-soft hover:bg-canvas-soft"}`}>{filter.label}{counts[filter.value] !== undefined ? <span className="ml-1 text-xs"> {counts[filter.value]}</span> : null}</button>)}</div>
    {error ? <p role="alert" className="m-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}{message ? <p role="status" className="m-5 rounded-lg bg-brand-50 p-3 text-sm text-brand-900">{message}</p> : null}
    <div className="overflow-x-auto">
      <table className={`w-full text-left text-sm ${records.length ? "min-w-[42rem]" : ""}`}>
        <thead className="bg-canvas-soft text-xs text-ink-soft">
          <tr>
            <th className="px-5 py-3 font-medium">Patient and purpose</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Date</th>
            <th className="w-px px-4 py-3 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {loading ? <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">Loading certificate records...</td></tr>
            : records.length ? records.map((record) => {
              const issued = record.status === "ISSUED";
              const draft = record.status === "DRAFT";
              const changeKind = issued ? (record.archivedAt ? "restore" : "archive")
                : draft && record.canDeleteDraft === true ? "delete" : null;
              const menuItems = draft ? [] : [
                { label: "View PDF", select: () => action(record, "view") },
                { label: "Download", select: () => action(record, "download") },
                { label: "Print", select: () => action(record, "print") },
              ];
              if (issued) menuItems.push({ label: "View details", select: () => onResume(record), disabled: workspaceBusy });
              if (changeKind) menuItems.push({
                label: changes[changeKind].label,
                select: () => openChange(record, changeKind),
                separated: !draft,
                danger: changeKind === "delete",
                disabled: workspaceBusy,
              });
              return <tr key={record.id} className="border-t border-hairline align-top">
                <td className="px-5 py-4">
                  <p className="font-semibold text-ink">{record.patient.name}</p>
                  <p className="mt-1 max-w-72 whitespace-normal break-words text-xs text-ink-soft">{record.purpose}</p>
                  <p className="mt-1 text-xs text-ink-soft">{record.certificateNumber || medicalRequestDeliveryLabel(record.deliveryMethod)}</p>
                </td>
                <td className="px-4 py-4">
                  <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${issued ? "bg-brand-50 text-brand-900" : record.status === "READY_FOR_RELEASE" ? "bg-amber-50 text-amber-900" : "bg-canvas-soft text-ink-soft"}`}>{statusLabel(record)}</span>
                  {record.status === "READY_FOR_RELEASE" ? <p className="mt-2 text-xs text-ink-soft">{record.payment?.status === "VERIFIED" ? "Payment verified. Secretary handles delivery." : "Secretary handles payment and delivery"}</p> : null}
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-ink-soft">
                  {displayCertificateDate(record.issuedAt || record.updatedAt || record.createdAt)}
                  <p className="mt-1 text-xs">{issued ? record.deliveryMethod === "HOSPITAL_PICKUP" ? "Completed" : "Sent" : "Updated"}</p>
                </td>
                <td className="px-4 py-4">
                  <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                    {!issued ? <button type="button" disabled={workspaceBusy || Boolean(busyId)} onClick={() => onResume(record)}
                      className="quiet-action min-h-10 rounded-lg px-3 py-1.5 text-brand-800 hover:border-brand-200 hover:bg-brand-50 disabled:opacity-50">
                      Resume
                    </button> : null}
                    <CertificateActionsMenu patientName={record.patient.name} items={menuItems}
                      disabled={Boolean(busyId) || menuItems.every((item) => item.disabled)} />
                  </div>
                </td>
              </tr>;
            }) : !error ? <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">No certificates in this view.</td></tr> : null}
        </tbody>
      </table>
    </div>
    {pagination?.totalPages > 1 ? (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-5 py-4 sm:px-6">
        <p aria-live="polite" className="text-sm text-ink-soft">
          Showing {(pagination.page - 1) * pagination.pageSize + 1}–{Math.min(pagination.page * pagination.pageSize, pagination.total)} of {pagination.total} certificates
        </p>
        <Pager page={pagination.page} pageCount={pagination.totalPages} itemName="certificates"
          hasPrevious={!loading && !busyId && pagination.page > 1}
          hasNext={!loading && !busyId && pagination.page < pagination.totalPages}
          onPrevious={() => onPageChange(pagination.page - 1)}
          onNext={() => onPageChange(pagination.page + 1)} />
      </div>
    ) : null}
    {selectedChange ? <ConfirmDialog open title={selectedChange.title} confirmLabel={selectedChange.label}
      tone={changeTarget.kind === "delete" ? "danger" : undefined} cancelLabel={changeTarget.kind === "delete" ? "Keep draft" : undefined}
      description={selectedChange.description(changeTarget.record)} busy={Boolean(busyId)} error={changeError}
      onConfirm={confirmChange} onCancel={closeChange} /> : null}
    {preview ? <FormDialog open onClose={closePreview} title={preview.number} description={preview.print ? "Use the PDF toolbar or the print button below to print this certificate." : "Prepared medical certificate"} maxWidthClassName="max-w-4xl" scrollBody footer={<div className="flex justify-end gap-2"><button type="button" className="quiet-action" onClick={closePreview}>Close</button><button type="button" className="primary-action" onClick={() => document.getElementById("certificate-record-preview")?.contentWindow?.print()}>Print certificate</button></div>}><iframe id="certificate-record-preview" title="Certificate record PDF" src={preview.url} onLoad={(event) => { if (preview.print) event.currentTarget.contentWindow?.print(); }} className="h-[65dvh] w-full rounded-lg border border-hairline" /></FormDialog> : null}
  </section>;
}
