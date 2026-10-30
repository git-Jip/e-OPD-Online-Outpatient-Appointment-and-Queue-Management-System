import { useCallback, useEffect, useRef, useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";
import { ConfirmDialog } from "../common/ConfirmDialog.jsx";
import { getApiError } from "../../services/api.js";
import { deleteMedicalCertificateDraft, getMedicalCertificateDocument, getMedicalCertificates, releaseMedicalCertificate } from "../../services/certificateService.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
import { displayCertificateDate } from "./medicalCertificateUtils.js";

const filters = [{ value: "DRAFT", label: "Drafts" }, { value: "READY_FOR_RELEASE", label: "Ready for release" }, { value: "ISSUED", label: "Issued" }];

function statusLabel(status) {
  return status === "DRAFT" ? "Draft" : filters.find((filter) => filter.value === status)?.label ?? status;
}

export function CertificateRecords({ revision, status, onStatusChange, workspaceBusy, onResume, onReleased, onDeleted }) {
  const [search, setSearch] = useState("");
  const [records, setRecords] = useState([]);
  const [counts, setCounts] = useState({ DRAFT: 0, READY_FOR_RELEASE: 0, ISSUED: 0 });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const busyRef = useRef(false);
  const urlsRef = useRef(new Set());
  const previewRef = useRef(null);
  useEffect(() => () => { for (const url of urlsRef.current) URL.revokeObjectURL(url); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      getMedicalCertificates({ status, search: search.trim(), signal: controller.signal })
        .then((result) => { if (!controller.signal.aborted) { setRecords(result.certificates); setCounts(result.counts); setError(""); } })
        .catch((loadError) => { if (!controller.signal.aborted) setError(getApiError(loadError)); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, search ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [revision, refresh, search, status]);

  const closePreview = useCallback(() => {
    if (previewRef.current) { URL.revokeObjectURL(previewRef.current); urlsRef.current.delete(previewRef.current); }
    previewRef.current = null; setPreview(null);
  }, []);

  function openDelete(record) {
    if (busyRef.current || workspaceBusy || record.canDeleteDraft !== true) return;
    setDeleteTarget(record); setDeleteError(""); setMessage("");
  }

  function closeDelete() {
    if (busyRef.current) return;
    setDeleteTarget(null); setDeleteError("");
  }

  async function confirmDelete() {
    if (busyRef.current || workspaceBusy || deleteTarget?.canDeleteDraft !== true) return;
    const target = deleteTarget;
    busyRef.current = true; setBusyId(target.id); setDeleteError(""); setMessage("");
    try {
      const result = await deleteMedicalCertificateDraft(target.id, target.revision);
      setDeleteTarget(null);
      setRecords((current) => current.filter((record) => record.id !== target.id));
      setCounts((current) => ({ ...current, DRAFT: Math.max(0, current.DRAFT - 1) }));
      setMessage("Draft deleted."); setRefresh((current) => current + 1);
      onDeleted?.(result.certificateId);
    } catch (requestError) { setDeleteError(getApiError(requestError)); }
    finally { busyRef.current = false; setBusyId(""); }
  }

  async function action(record, kind) {
    if (busyRef.current) return;
    busyRef.current = true; setBusyId(record.id); setError(""); setMessage("");
    try {
      if (kind === "release") {
        await releaseMedicalCertificate(record.id); setMessage("Certificate issued."); setRefresh((current) => current + 1); onReleased?.();
      } else {
        const blob = await getMedicalCertificateDocument(record.id);
        const url = URL.createObjectURL(blob); urlsRef.current.add(url);
        if (kind === "download") {
          const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${record.certificateNumber || "medical-certificate"}.pdf`; anchor.click();
          window.setTimeout(() => { URL.revokeObjectURL(url); urlsRef.current.delete(url); }, 1000);
        } else {
          closePreview(); previewRef.current = url; setPreview({ url, number: record.certificateNumber || "Medical certificate", print: kind === "print" });
        }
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
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline p-5 sm:p-6"><div><h2 className="text-xl font-semibold tracking-tight text-ink">Certificate records</h2><p className="mt-1 text-sm text-ink-soft">Resume a draft, release a prepared certificate, or retrieve an issued copy.</p></div><label className="text-sm font-medium text-ink">Search certificates<input type="search" value={search} maxLength={100} disabled={Boolean(busyId)} onChange={(event) => setSearch(event.target.value)} className="aesthetic-input mt-1.5 rounded-lg" placeholder="Patient or purpose" /></label></div>
    <div className="flex flex-wrap gap-2 border-b border-hairline px-5 py-3 sm:px-6" role="tablist" aria-label="Certificate status">{filters.map((filter) => <button key={filter.value} type="button" role="tab" aria-selected={status === filter.value} disabled={Boolean(busyId)} onClick={() => onStatusChange(filter.value)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${status === filter.value ? "bg-brand-50 text-brand-900" : "text-ink-soft hover:bg-canvas-soft"}`}>{filter.label} <span className="ml-1 text-xs">{counts[filter.value] ?? 0}</span></button>)}</div>
    {error ? <p role="alert" className="m-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}{message ? <p role="status" className="m-5 rounded-lg bg-brand-50 p-3 text-sm text-brand-900">{message}</p> : null}
    <div className="overflow-x-auto"><table className={`w-full text-left text-sm ${records.length ? "min-w-[42rem]" : ""}`}><thead className="bg-canvas-soft text-xs text-ink-soft"><tr><th className="px-5 py-3 font-medium">Patient and purpose</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 font-medium">Date</th><th className="px-4 py-3 font-medium">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">Loading certificate records...</td></tr> : records.length ? records.map((record) => <tr key={record.id} className="border-t border-hairline align-top"><td className="px-5 py-4"><p className="font-semibold text-ink">{record.patient.name}</p><p className="mt-1 max-w-72 whitespace-normal break-words text-xs text-ink-soft">{record.purpose}</p><p className="mt-1 text-xs text-ink-soft">{record.certificateNumber || medicalRequestDeliveryLabel(record.deliveryMethod)}</p></td><td className="px-4 py-4"><span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${record.status === "ISSUED" ? "bg-brand-50 text-brand-900" : record.status === "READY_FOR_RELEASE" ? "bg-amber-50 text-amber-900" : "bg-canvas-soft text-ink-soft"}`}>{statusLabel(record.status)}</span>{record.status === "READY_FOR_RELEASE" ? <p className="mt-2 text-xs text-ink-soft">{record.payment?.status === "VERIFIED" ? "Payment verified" : "Awaiting payment verification"}</p> : null}</td><td className="whitespace-nowrap px-4 py-4 text-ink-soft">{displayCertificateDate(record.issuedAt || record.updatedAt || record.createdAt)}<p className="mt-1 text-xs">{record.status === "ISSUED" ? "Issued" : "Updated"}</p></td><td className="px-4 py-4"><div className="flex max-w-72 flex-wrap gap-2"><button type="button" disabled={workspaceBusy || Boolean(busyId)} onClick={() => onResume(record)} className="quiet-action px-3 py-1.5 disabled:opacity-50">{record.status === "ISSUED" ? "View details" : "Resume"}</button>{record.canDeleteDraft === true ? <button type="button" disabled={workspaceBusy || Boolean(busyId)} onClick={() => openDelete(record)} className="quiet-action px-3 py-1.5 text-red-700 disabled:opacity-50">Delete draft</button> : null}{record.status !== "DRAFT" ? <><button type="button" disabled={Boolean(busyId)} onClick={() => action(record, "view")} className="quiet-action px-3 py-1.5 disabled:opacity-50">View PDF</button><button type="button" disabled={Boolean(busyId)} onClick={() => action(record, "download")} className="quiet-action px-3 py-1.5 disabled:opacity-50">Download</button><button type="button" disabled={Boolean(busyId)} onClick={() => action(record, "print")} className="quiet-action px-3 py-1.5 disabled:opacity-50">Print</button></> : null}{record.status === "READY_FOR_RELEASE" ? <button type="button" disabled={Boolean(busyId) || record.payment?.status !== "VERIFIED"} onClick={() => action(record, "release")} className="primary-action px-3 py-1.5 disabled:opacity-50">{busyId === record.id ? "Working..." : "Release"}</button> : null}</div></td></tr>) : <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">No certificates in this view.</td></tr>}</tbody></table></div>
    <ConfirmDialog open={Boolean(deleteTarget)} title="Delete draft?" tone="danger" confirmLabel="Delete draft" cancelLabel="Keep draft"
      description={deleteTarget ? `Delete the certificate draft for ${deleteTarget.patient.name}? This cannot be undone.${deleteTarget.requestId ? " Only this draft will be deleted. The patient's request will remain available." : ""}` : ""}
      busy={Boolean(busyId)} error={deleteError} onConfirm={confirmDelete} onCancel={closeDelete} />
    {preview ? <FormDialog open onClose={closePreview} title={preview.number} description={preview.print ? "Use the PDF toolbar or the print button below to print this certificate." : "Prepared medical certificate"} maxWidthClassName="max-w-4xl" scrollBody footer={<div className="flex justify-end gap-2"><button type="button" className="quiet-action" onClick={closePreview}>Close</button><button type="button" className="primary-action" onClick={() => document.getElementById("certificate-record-preview")?.contentWindow?.print()}>Print certificate</button></div>}><iframe id="certificate-record-preview" title="Certificate record PDF" src={preview.url} onLoad={(event) => { if (preview.print) event.currentTarget.contentWindow?.print(); }} className="h-[65dvh] w-full rounded-lg border border-hairline" /></FormDialog> : null}
  </section>;
}
