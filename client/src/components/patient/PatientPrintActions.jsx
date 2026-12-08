import { useEffect, useRef, useState } from "react";
import { getApiError } from "../../services/api.js";
import { isPwaConnectionAvailable } from "../../services/pwaActivity.js";
import { printHtmlDocument } from "../../services/printService.js";
import { patientInformationDocument, patientListDocument, renderPatientPrintHtml, collectPatientList } from "../../utils/patientPrint.js";

export function PatientPrintActions({ patient, loadPatients, filters, scope, disabled = false }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const controllerRef = useRef(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  async function prepare(format) {
    if (busyRef.current) return;
    busyRef.current = true;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(format);
    setError("");
    try {
      let model;
      if (patient) model = patientInformationDocument(patient);
      else {
        if (!isPwaConnectionAvailable()) throw new Error("Connect to the internet to download the complete patient list.");
        const patients = await collectPatientList(loadPatients, filters, { signal: controller.signal });
        model = patientListDocument(patients, { ...filters, scope });
      }
      if (format === "PRINT") await printHtmlDocument(renderPatientPrintHtml(model), { signal: controller.signal });
      else {
        const { renderPatientDocumentPdf } = await import("../../utils/patientDocumentPdf.js");
        const bytes = await renderPatientDocumentPdf(model);
        controller.signal.throwIfAborted();
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        const link = document.createElement("a");
        link.href = url; link.download = patient ? "patient-information.pdf" : "patient-list.pdf";
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
    } catch (requestError) {
      if (!controller.signal.aborted) setError(getApiError(requestError));
    } finally {
      busyRef.current = false;
      if (!controller.signal.aborted) setBusy("");
    }
  }

  return <div className="flex max-w-sm flex-col items-start gap-2 sm:items-end">
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => prepare("PDF")} disabled={disabled || Boolean(busy)} className="quiet-action min-h-11 px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50">{busy === "PDF" ? patient ? "Preparing PDF..." : "Preparing list..." : patient ? "Download PDF" : "Download List"}</button>
      {patient ? <button type="button" onClick={() => prepare("PRINT")} disabled={disabled || Boolean(busy)} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-brand-800 bg-brand-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-900 disabled:cursor-not-allowed disabled:opacity-50">
        <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7zM17 11h.01" /></svg>
        {busy === "PRINT" ? "Preparing print..." : "Print"}
      </button> : null}
    </div>
    {error ? <p role="alert" className={patient ? "text-sm leading-5 text-danger-700" : "status-error"}>{error}</p> : null}
  </div>;
}
