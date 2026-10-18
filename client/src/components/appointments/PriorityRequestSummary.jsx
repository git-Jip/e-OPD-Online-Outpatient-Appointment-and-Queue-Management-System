import { useEffect, useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";
import { StatusBadge } from "../common/StatusBadge.jsx";
import { api, getApiError } from "../../services/api.js";
import { formatStatusLabel } from "../../utils/statusTone.js";

export function PriorityRequestSummary({ priority, canDownload = false }) {
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const requestId = priority?.id;
  const documentFileName = priority?.document?.fileName;

  useEffect(() => {
    if (!previewOpen || !canDownload || !documentFileName) return undefined;
    const controller = new AbortController();
    let url;
    setPreview(null);
    setError("");
    api.get(`/doctor/priority-requests/${requestId}/document`, {
      responseType: "blob",
      signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(data);
      setPreview({ url, type: data.type });
    }).catch((requestError) => {
      if (!controller.signal.aborted) setError(getApiError(requestError));
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [previewOpen, canDownload, requestId, documentFileName]);

  if (!priority) return null;
  async function download() {
    setError("");
    setDownloading(true);
    try {
      const { data } = await api.get(`/doctor/priority-requests/${priority.id}/document`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = priority.document.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setDownloading(false); }
  }
  return (
    <div className="mt-3 space-y-2">
      <StatusBadge kind="priority" status={priority.status} label={`${formatStatusLabel(priority.category)} · ${priority.status === "PENDING" ? "Pending approval" : formatStatusLabel(priority.status)}`} />
      {priority.document ? <p className="break-words text-xs text-ink-soft">Supporting ID: {priority.document.fileName}</p> : null}
      {canDownload && priority.document ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPreviewOpen(true)} className="quiet-action px-3 py-2 text-sm">View submitted ID</button>
          <button type="button" disabled={downloading} onClick={download} className="quiet-action px-3 py-2 text-sm disabled:opacity-50">{downloading ? "Downloading..." : "Download priority ID"}</button>
        </div>
      ) : null}
      {error && !previewOpen ? <p role="alert" className="text-sm text-danger-700">{error}</p> : null}
      <FormDialog open={previewOpen && canDownload} onClose={() => setPreviewOpen(false)} title="Submitted priority ID" scrollBody maxWidthClassName="max-w-3xl">
        <p className="mb-3 break-all text-sm text-ink-soft">{priority.document?.fileName}</p>
        {error ? <p role="alert" className="text-sm text-danger-700">{error}</p> : preview ? (
          preview.type.startsWith("image/") ? (
            <img src={preview.url} alt="Submitted priority ID" className="mx-auto max-h-[60dvh] max-w-full object-contain" />
          ) : (
            <iframe src={preview.url} title="Submitted priority ID" className="h-[60dvh] w-full rounded-lg border border-hairline" />
          )
        ) : <p role="status" className="text-sm text-ink-soft">Loading submitted ID...</p>}
      </FormDialog>
    </div>
  );
}
