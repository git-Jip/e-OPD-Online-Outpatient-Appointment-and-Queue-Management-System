import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";
import { CertificatePatientField } from "./CertificatePatientField.jsx";
import { SignaturePad } from "./SignaturePad.jsx";
import { getApiError } from "../../services/api.js";
import {
  createCertificateFromRequest, finalizeMedicalCertificate, getCertificatePatients, getDoctorSignature,
  getMedicalCertificate, previewMedicalCertificate, previewUnsavedCertificate,
  saveMedicalCertificateDraft, startMedicalCertificate, uploadDoctorSignature,
} from "../../services/certificateService.js";
import { medicalRequestDeliveryOptions } from "../../utils/medicalRequestDelivery.js";
import { certificateDraftError, createCertificateDraft, displayCertificateDate } from "./medicalCertificateUtils.js";

async function actionError(error) {
  if (error.response?.data instanceof Blob) {
    try { return getApiError({ ...error, response: { ...error.response, data: JSON.parse(await error.response.data.text()) } }); }
    catch { return "The PDF could not be created. Please try again."; }
  }
  return getApiError(error);
}

export function CertificateWorkspace({ ref, onChanged, onPrepared, onBusyChange }) {
  const rootRef = useRef(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const objectUrlRef = useRef("");
  const previewButtonRef = useRef(null);
  const signatureEpochRef = useRef(0);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [patients, setPatients] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [doctor, setDoctor] = useState(null);
  const [profileSignature, setProfileSignature] = useState(null);
  const [drawingSignature, setDrawingSignature] = useState(false);
  const [signatureDirty, setSignatureDirty] = useState(false);
  const [signaturePadVersion, setSignaturePadVersion] = useState(0);
  const [patientsLoading, setPatientsLoading] = useState(true);
  const [patientsError, setPatientsError] = useState("");
  const [patient, setPatient] = useState(null);
  const [appointmentId, setAppointmentId] = useState("");
  const [certificateId, setCertificateId] = useState("");
  const [data, setData] = useState(null);
  const [purpose, setPurpose] = useState("Medical certificate");
  const [deliveryMethod, setDeliveryMethod] = useState("ONLINE");
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState(() => createCertificateDraft(null));
  const [dirty, setDirty] = useState(false);
  const [pendingSelection, setPendingSelection] = useState(null);
  const [recoveredDraft, setRecoveredDraft] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIsCurrent, setPreviewIsCurrent] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current); };
  }, []);
  useEffect(() => { onBusyChange?.(Boolean(busy)); }, [busy, onBusyChange]);
  useEffect(() => {
    const controller = new AbortController();
    const signatureEpoch = signatureEpochRef.current;
    setPatientsLoading(true);
    const timer = window.setTimeout(() => {
      getCertificatePatients({ search: search.trim(), page, signal: controller.signal })
        .then((result) => {
          if (controller.signal.aborted) return;
          setPatients(result.patients); setPagination(result.pagination ?? null);
          setDoctor(result.doctor);
          if (signatureEpoch === signatureEpochRef.current) setProfileSignature(result.signature ?? null);
          setPatientsError("");
        })
        .catch((loadError) => { if (!controller.signal.aborted) { setPatients([]); setPatientsError(getApiError(loadError)); } })
        .finally(() => { if (!controller.signal.aborted) setPatientsLoading(false); });
    }, search.trim() ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search, page]);

  const clearPreview = useCallback(() => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = ""; setPreviewUrl(""); setPreviewOpen(false); setPreviewIsCurrent(false);
  }, []);

  const closePdfPreview = useCallback(() => {
    setPreviewOpen(false);
    window.requestAnimationFrame(() => previewButtonRef.current?.focus());
  }, []);

  const acceptEditor = useCallback((result) => {
    setData(result); setDraft(createCertificateDraft(result.draft ?? {}, { preserveIssueDate: result.status !== "DRAFT" }));
    setPurpose(result.context.purpose ?? ""); setDeliveryMethod(result.context.deliveryMethod ?? "ONLINE");
    setPatient(result.context.patient ?? { id: result.context.patientId, name: result.context.patientName, dateOfBirth: result.context.dateOfBirth, hasOnlineAccount: result.context.hasOnlineAccount });
    setAppointmentId(result.context.appointmentId ?? "");
    setDirty(false); setConfirmed(false);
  }, []);

  const loadExisting = useCallback(async (target) => {
    busyRef.current = true; setBusy("load"); setError("");
    try {
      const id = target.request ? (await createCertificateFromRequest(target.request.id)).certificateId : target.id;
      const result = await getMedicalCertificate(id);
      if (!mountedRef.current) return;
      setCertificateId(id); acceptEditor(result);
      if (target.request) onChanged?.();
    } catch (loadError) { if (mountedRef.current) setError(getApiError(loadError)); }
    finally { busyRef.current = false; if (mountedRef.current) setBusy(""); }
  }, [acceptEditor, onChanged]);

  const applySelection = useCallback((target) => {
    const keepUnassigned = Boolean(target.patient && !patient && !certificateId);
    setDrawingSignature(false); setSignatureDirty(false); setSignaturePadVersion((version) => version + 1);
    setPendingSelection(null); setRecoveredDraft(null); clearPreview(); setMessage(""); setError(""); setConfirmed(false);
    if (target.id || target.request) { loadExisting(target); return; }
    setCertificateId(""); setData(null); setPatient(target.patient ?? null); setAppointmentId(""); setIdempotencyKey(crypto.randomUUID());
    if (!keepUnassigned) { setDraft(createCertificateDraft(null)); setPurpose("Medical certificate"); setDeliveryMethod("ONLINE"); setDirty(false); }
    if (target.patient?.hasOnlineAccount === false) setDeliveryMethod("HOSPITAL_PICKUP");
    if (target.reset) { setSearch(""); setPage(1); }
  }, [certificateId, clearPreview, loadExisting, patient]);

  const selectSource = useCallback((target) => {
    if (busyRef.current || (target.id && target.id === certificateId && (!target.status || target.status === data?.status)) || (target.patient?.id && target.patient.id === patient?.id)) return;
    if ((dirty || recoveredDraft || signatureDirty) && !(target.patient && !patient && !certificateId && !signatureDirty)) setPendingSelection(target);
    else applySelection(target);
    rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [applySelection, certificateId, data?.status, dirty, patient, recoveredDraft, signatureDirty]);

  useImperativeHandle(ref, () => ({
    openCertificate(certificate) { selectSource({ id: typeof certificate === "string" ? certificate : certificate.id, status: typeof certificate === "string" ? undefined : certificate.status }); },
    openRequest(request) { selectSource({ request }); },
    discardDeletedCertificate(id) { if (certificateId === id) applySelection({ reset: true }); },
  }), [applySelection, certificateId, selectSource]);

  const selectedVisit = patient?.visits?.find((visit) => visit.id === appointmentId);
  const context = data?.context ?? {
    patientName: patient?.name ?? "", dateOfBirth: patient?.dateOfBirth ?? "",
    consultationDate: selectedVisit?.appointmentDate ?? "", doctorName: doctor?.name ?? "",
    licenseNumber: doctor?.licenseNumber ?? "", diagnosis: selectedVisit?.diagnosis ?? "",
    specialization: doctor?.specialization ?? "", subSpecialization: doctor?.subSpecialization ?? "",
  };
  const canEdit = certificateId ? Boolean(data?.context?.canEdit ?? data?.status !== "ISSUED") : true;
  const sourceReady = Boolean(certificateId ? data : patient);
  const signature = data ? data.signature ?? data.context.profileSignature ?? null : profileSignature;
  const signatureImage = data?.status === "ISSUED" ? data?.draft?.signatureImage ?? signature : signature;
  const disabled = Boolean(busy) || !canEdit;
  const pickupRequired = patient?.hasOnlineAccount === false;
  const actualDelivery = data?.context?.deliveryMethod ?? (pickupRequired ? "HOSPITAL_PICKUP" : deliveryMethod);
  const hasLicense = Boolean(context.licenseNumber?.trim());
  const specialty = [context.specialization, context.subSpecialization].filter(Boolean).join(" · ");
  const missingSpecialty = draft.template === "PATIENT_SCOPE_V1" && !context.specialization?.trim();
  const preservedDetails = Boolean(certificateId && (draft.template !== "PATIENT_SCOPE_V1" || context.consultationDate || draft.recommendations || draft.validUntil || (purpose && purpose !== "Medical certificate")));

  function edited() { setDirty(true); setConfirmed(false); setPreviewIsCurrent(false); setMessage(""); }
  function updateDraft(field, value) { setDraft((current) => ({ ...current, [field]: value })); edited(); }
  function details() { return { patientId: patient.id, appointmentId: appointmentId || null, purpose: purpose.trim(), deliveryMethod: actualDelivery }; }
  function showPreview(blob) { clearPreview(); const url = URL.createObjectURL(blob); objectUrlRef.current = url; setPreviewUrl(url); setPreviewIsCurrent(true); setPreviewOpen(true); }

  async function refreshSignature() {
    if (busyRef.current) return;
    signatureEpochRef.current += 1;
    busyRef.current = true; setBusy("signature"); setError("");
    try {
      const result = await getDoctorSignature();
      if (!mountedRef.current) return;
      signatureEpochRef.current += 1;
      setProfileSignature(result.signature);
      setData((current) => current ? { ...current, signature: result.signature } : current);
      setConfirmed(false); setPreviewIsCurrent(false);
      setMessage(result.signature ? "Signature refreshed. Review it before finishing." : "No signature is saved in your profile yet.");
    } catch (signatureError) { if (mountedRef.current) setError(getApiError(signatureError)); }
    finally { busyRef.current = false; if (mountedRef.current) setBusy(""); }
  }

  async function saveSignature(file) {
    if (busyRef.current || !canEdit || !file) return false;
    setError(""); setMessage("");
    if (file.type !== "image/png" || file.size > 2 * 1024 * 1024) {
      setError("The signature could not be saved. Clear the pad and draw it again.");
      return false;
    }
    signatureEpochRef.current += 1;
    busyRef.current = true; setBusy("signature-save");
    try {
      const result = await uploadDoctorSignature(file);
      if (!mountedRef.current) return false;
      signatureEpochRef.current += 1;
      setProfileSignature(result.signature);
      setData((current) => current ? { ...current, signature: result.signature } : current);
      setDrawingSignature(false); setSignatureDirty(false);
      setConfirmed(false); setPreviewIsCurrent(false);
      setMessage("Signature saved. It will be used automatically when you finish a certificate.");
      return true;
    } catch (saveError) {
      if (mountedRef.current) setError(getApiError(saveError));
      return false;
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy("");
    }
  }

  async function ensureCertificate() {
    if (certificateId) return { id: certificateId, editor: data };
    const created = await startMedicalCertificate({ ...details(), idempotencyKey });
    const editor = await getMedicalCertificate(created.certificateId);
    if (!mountedRef.current) return null;
    setCertificateId(created.certificateId); setData(editor); onChanged?.();
    if (created.reused) {
      setRecoveredDraft(draft); acceptEditor(editor); clearPreview();
      setMessage("A certificate already exists for this action. Review its saved details before continuing. Your unsaved certificate text is kept below.");
      return null;
    }
    return { id: created.certificateId, editor };
  }

  async function perform(action) {
    if (busyRef.current || !sourceReady || (action !== "preview" && !canEdit)) return;
    const validation = certificateDraftError(draft, { requireStatement: action !== "save" });
    if (validation) { setError(validation); return; }
    if (action === "finish" && (drawingSignature || signatureDirty)) { setError("Save or cancel your signature drawing before finishing this certificate."); return; }
    if (action === "finish" && (!hasLicense || missingSpecialty || !signature?.dataUrl || !confirmed)) {
      setError(!hasLicense ? "Ask an administrator to add your license number before finishing a certificate." : missingSpecialty ? "Add your specialization to your doctor profile before finishing a certificate." : !signature?.dataUrl ? "Draw and save your signature before finishing a certificate." : "Confirm that you have reviewed the certificate and your signature.");
      return;
    }
    busyRef.current = true; setBusy(action); setError(""); setMessage("");
    try {
      if (action === "preview" && !certificateId) {
        const blob = await previewUnsavedCertificate({ ...details(), draft });
        if (mountedRef.current) showPreview(blob);
        return;
      }
      const source = await ensureCertificate();
      if (!source || !mountedRef.current) return;
      if (action === "preview") {
        const blob = await previewMedicalCertificate(source.id, draft);
        if (mountedRef.current) showPreview(blob);
      } else if (action === "save") {
        const result = await saveMedicalCertificateDraft(source.id, draft, source.editor.revision);
        if (!mountedRef.current) return;
        acceptEditor(result); setMessage("Draft saved in Certificate records → Drafts."); onChanged?.("DRAFT");
      } else {
        await finalizeMedicalCertificate(source.id, draft, source.editor.revision);
        if (!mountedRef.current) return;
        setDirty(false); setConfirmed(false); setPreviewIsCurrent(false); setMessage("Certificate prepared. The secretary will handle payment and delivery."); onPrepared?.();
        const result = await getMedicalCertificate(source.id);
        if (mountedRef.current) acceptEditor(result);
      }
    } catch (requestError) { const text = await actionError(requestError); if (mountedRef.current) setError(text); }
    finally { busyRef.current = false; if (mountedRef.current) setBusy(""); }
  }

  const certificateNumber = data?.versions?.[0]?.certificateNumber;
  const documentStatus = data?.status === "ISSUED" ? actualDelivery === "HOSPITAL_PICKUP" ? "Completed - Read-only" : "Sent to patient - Read-only" : data?.status === "READY_FOR_RELEASE" ? "With secretary" : dirty ? "Unsaved changes" : "Draft";
  const automaticField = "aesthetic-input mt-1.5 rounded-lg bg-canvas-soft/60 text-sm text-ink-soft";

  return <section ref={rootRef} aria-label="Certificate workspace" className="scroll-mt-6 overflow-hidden rounded-2xl border border-hairline bg-white">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4 sm:px-6">
      <div><h2 className="text-lg font-semibold tracking-tight text-ink">Medical certificate</h2><p className="mt-1 text-sm text-ink-soft">Select the patient and enter the scope or remarks.</p></div>
      <div className="flex flex-wrap items-center gap-3"><span className="rounded-full bg-canvas-soft px-3 py-1.5 text-xs font-medium text-ink-soft">{documentStatus}</span><button type="button" disabled={Boolean(busy)} onClick={() => selectSource({ reset: true })} className="quiet-action disabled:opacity-50">New certificate</button></div>
    </div>
    <div className="space-y-3 px-5 empty:hidden sm:px-6">
      {pendingSelection ? <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><p>{signatureDirty ? "You have an unsaved signature. Save it or discard your changes before switching certificates." : "You have unsaved changes. Save your draft or discard them to switch certificates."}</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => setPendingSelection(null)} className="quiet-action">Keep editing</button><button type="button" onClick={() => applySelection(pendingSelection)} className="quiet-action">Discard changes</button></div></div> : null}
      {error ? <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {message ? <p role="status" className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">{message}</p> : null}
      {recoveredDraft ? <div className="mt-4 flex flex-wrap gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3"><button type="button" className="quiet-action" disabled={Boolean(busy)} onClick={() => { setDraft(recoveredDraft); setRecoveredDraft(null); edited(); }}>Restore my unsaved draft</button><button type="button" className="quiet-action" onClick={() => setRecoveredDraft(null)}>Keep saved draft</button></div> : null}
      {canEdit && context.doctorName && !hasLicense ? <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Your license number is missing. Ask an administrator to update your doctor profile before finishing a certificate. You can save a draft.</p> : null}
      {canEdit && context.doctorName && missingSpecialty ? <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Add your specialization to your doctor profile before finishing a certificate. You can still save a draft.</p> : null}
    </div>
    <div className="space-y-6 p-5 sm:p-6">
      <section aria-label="Patient details" className="space-y-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <CertificatePatientField patient={patient} patients={patients} loading={patientsLoading} error={patientsError}
            pagination={pagination} page={page} onPageChange={(nextPage) => { setPatientsLoading(true); setPage(nextPage); }}
            onSearch={(value) => { if (value !== search || page !== 1) setPatientsLoading(true); setSearch(value); setPage(1); }}
            onSelect={(item) => selectSource({ patient: item })} disabled={Boolean(busy)} readOnly={Boolean(certificateId) || !canEdit} />
          <label className="block text-sm font-medium text-ink">Date issued<input aria-label="Date issued" readOnly value={displayCertificateDate(draft.issueDate)} className={automaticField} /><span className="mt-2 block text-xs text-ink-soft">Filled in automatically.</span></label>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="block text-sm font-medium text-ink">Doctor<input readOnly value={context.doctorName || "Loading doctor details..."} className={automaticField} /></label>
          <label className="block text-sm font-medium text-ink">Doctor's specialization<input aria-label="Doctor's specialization" readOnly value={specialty || "Not recorded in your profile"} className={automaticField} /></label>
        </div>
        {!certificateId ? <fieldset disabled={Boolean(busy) || !patient} className="space-y-2">
          <legend className="text-sm font-medium text-ink">How will the patient receive it?</legend>
          <div className="grid gap-3 sm:grid-cols-2">{medicalRequestDeliveryOptions.map((option) => <label key={option.value} className={`flex items-start gap-3 rounded-xl border p-3 text-sm ${actualDelivery === option.value ? "border-brand-500 bg-brand-50" : "border-hairline bg-white"} ${pickupRequired && option.value === "ONLINE" ? "opacity-50" : ""}`}>
            <input type="radio" name="certificateDelivery" value={option.value} aria-label={option.label} checked={actualDelivery === option.value} disabled={pickupRequired && option.value === "ONLINE"} onChange={() => { setDeliveryMethod(option.value); setIdempotencyKey(crypto.randomUUID()); edited(); }} className="mt-1 accent-brand-700" />
            <span><span className="block font-medium text-ink">{option.label}</span><span className="mt-1 block text-xs leading-5 text-ink-soft">{option.description}</span></span>
          </label>)}</div>
          {pickupRequired ? <p className="text-xs leading-5 text-ink-soft">This patient has no connected account, so the printed document must be handed over at the hospital.</p> : null}
        </fieldset> : <p className="text-sm text-ink-soft">Delivery: <span className="font-medium text-ink">{medicalRequestDeliveryOptions.find((option) => option.value === actualDelivery)?.label ?? actualDelivery}</span></p>}
      </section>
      <section aria-label="Certificate details" className="border-t border-hairline pt-5">
        <label className="block text-sm font-medium text-ink">Scope / remarks<textarea value={draft.statement} onChange={(event) => updateDraft("statement", event.target.value)} disabled={disabled} maxLength={2000} minLength={10} rows={6} className="aesthetic-input mt-1.5 w-full rounded-lg text-sm font-normal leading-6 disabled:bg-canvas-soft disabled:opacity-80" placeholder="Enter the medical findings, scope, or advice you confirm for this patient. Use a new line for each point." /><span className="mt-1.5 block text-right text-xs font-normal text-ink-soft">{draft.statement.length}/2,000 characters</span></label>
      </section>
      <section aria-label="Doctor signature" className="rounded-xl border border-hairline bg-canvas-soft/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><h3 className="text-sm font-semibold text-ink">Doctor signature</h3><p className="mt-1 text-xs leading-5 text-ink-soft">Draw and save your signature once. It will be used automatically on certificates you finish.</p></div>
          {canEdit && signatureImage?.dataUrl && !drawingSignature ? <button type="button" disabled={Boolean(busy)} onClick={() => { setDrawingSignature(true); setConfirmed(false); }} className="quiet-action px-3 py-2 text-sm disabled:opacity-50">Change signature</button> : null}
        </div>
        {canEdit && (drawingSignature || !signatureImage?.dataUrl) ? <div className="mt-4"><SignaturePad key={signaturePadVersion} disabled={Boolean(busy)} saving={busy === "signature-save"} onSave={saveSignature} onDirtyChange={setSignatureDirty} onCancel={signatureImage?.dataUrl ? () => { setDrawingSignature(false); setSignatureDirty(false); } : undefined} /></div> : <div className="mt-4 w-full max-w-sm rounded-lg border border-hairline bg-white p-3">{signatureImage?.dataUrl ? <img src={signatureImage.dataUrl} alt="Doctor certificate signature" className="h-28 w-full object-contain" /> : <p className="text-sm text-ink-soft">No saved signature.</p>}</div>}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3 text-sm"><div><p className="break-words font-medium text-ink">{context.doctorName || "Loading doctor details..."}</p><p className="mt-1 text-xs text-ink-soft">PRC License No. {context.licenseNumber || "Not recorded"}</p></div>{canEdit ? <button type="button" disabled={Boolean(busy) || drawingSignature || signatureDirty} onClick={refreshSignature} className="text-xs font-semibold text-brand-700 underline underline-offset-2 disabled:opacity-50">Refresh signature</button> : null}</div>
      </section>
      <p className="text-xs leading-5 text-ink-soft">{actualDelivery === "HOSPITAL_PICKUP" ? "The secretary handles payment, printing, and hospital handover." : "The secretary verifies payment and sends the document to the patient's account."}</p>
      {!canEdit ? <p className="text-sm text-ink-soft">Issued certificates are read-only and keep their original details and signature.</p> : null}
      {certificateNumber ? <p className="break-all text-xs text-ink-soft">Certificate reference: {certificateNumber}</p> : null}
        {preservedDetails ? <details className="rounded-xl border border-hairline bg-white p-4 text-sm"><summary className="cursor-pointer font-medium text-ink">Existing certificate details</summary><dl className="mt-4 space-y-3 text-ink-soft"><div><dt className="text-xs">Purpose</dt><dd className="mt-1 whitespace-pre-wrap break-words text-ink">{purpose || "Medical certificate"}</dd></div>{context.consultationDate ? <div><dt className="text-xs">Linked consultation</dt><dd className="mt-1 text-ink">{displayCertificateDate(context.consultationDate)}</dd></div> : null}{draft.recommendations ? <div><dt className="text-xs">Saved recommendations</dt><dd className="mt-1 whitespace-pre-wrap break-words text-ink">{draft.recommendations}</dd></div> : null}{draft.validUntil ? <div><dt className="text-xs">Valid until</dt><dd className="mt-1 text-ink">{displayCertificateDate(draft.validUntil)}</dd></div> : null}<div><dt className="text-xs">Delivery</dt><dd className="mt-1 text-ink">{medicalRequestDeliveryOptions.find((option) => option.value === actualDelivery)?.label || actualDelivery}</dd></div></dl><p className="mt-4 text-xs leading-5 text-ink-soft">These saved details are preserved when you update the scope or remarks.</p></details> : null}
        {context.diagnosis ? <details className="rounded-xl border border-hairline bg-white p-4 text-sm"><summary className="cursor-pointer font-medium text-ink">Consultation diagnosis — for your reference</summary><p className="mt-3 whitespace-pre-wrap break-words text-ink-soft">{context.diagnosis}</p><p className="mt-2 text-xs leading-5 text-ink-soft">The diagnosis is not added to the certificate automatically. Include only the medical statements you confirm.</p></details> : null}
        {data?.versions?.length ? <details className="rounded-xl border border-hairline bg-white p-4 text-sm"><summary className="cursor-pointer font-medium text-ink">Certificate history</summary><ul className="mt-3 space-y-2 text-ink-soft">{data.versions.map((version) => <li key={version.id}><span className="font-medium text-ink">{version.certificateNumber}</span><span className="ml-2">Prepared {displayCertificateDate(version.createdAt)}</span></li>)}</ul></details> : null}
    </div>
    <div className="space-y-4 border-t border-hairline px-5 py-5 sm:px-6">
      {canEdit ? <label className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={Boolean(busy)} className="mt-1 accent-brand-700" /><span>I have reviewed this certificate and my signature.</span></label> : null}
      <div className="flex flex-wrap items-center justify-between gap-4"><p className="max-w-md text-xs leading-5 text-ink-soft">{busy === "load" ? "Loading certificate details..." : !sourceReady ? "Select a registered patient to save, preview, or finish." : !canEdit ? "Issued certificates are preserved as issued." : dirty ? "Your changes are not saved yet." : "Drafts are private and do not create a bill."}</p><div className="flex flex-wrap gap-2">{canEdit ? <button type="button" className="quiet-action disabled:opacity-50" disabled={Boolean(busy) || !sourceReady} onClick={() => perform("save")}>{busy === "save" ? "Saving..." : "Save draft"}</button> : null}<button ref={previewButtonRef} type="button" className="quiet-action disabled:opacity-50" disabled={Boolean(busy) || !sourceReady} onClick={() => perform("preview")}>{busy === "preview" ? "Creating preview..." : "Preview PDF"}</button>{canEdit ? <button type="button" className="primary-action disabled:opacity-50" disabled={Boolean(busy) || !sourceReady || !hasLicense || missingSpecialty || !signature?.dataUrl || drawingSignature || signatureDirty || !confirmed} onClick={() => perform("finish")}>{busy === "finish" ? "Finishing..." : "Sign and finish"}</button> : null}</div></div>
    </div>
    {previewOpen && previewUrl ? <FormDialog open onClose={closePdfPreview} title="Certificate PDF preview" description={canEdit ? "Review the PDF layout. A draft preview cannot be used as an issued certificate." : "The original issued medical certificate."} maxWidthClassName="max-w-4xl" scrollBody footer={<div className="flex flex-wrap justify-end gap-2"><a href={previewUrl} target="_blank" rel="noreferrer" className="quiet-action">Open PDF</a><button type="button" className="primary-action" onClick={closePdfPreview}>Close preview</button></div>}>
      {!previewIsCurrent ? <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">The certificate has changed. Close this preview and select Preview PDF to update it.</p> : null}
      <iframe title="Medical certificate PDF preview" src={previewUrl} className="h-[62dvh] min-h-48 w-full rounded-lg border border-hairline bg-canvas-soft" />
    </FormDialog> : null}
  </section>;
}
