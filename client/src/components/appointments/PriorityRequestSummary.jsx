import { useState } from "react";
import { StatusBadge } from "../common/StatusBadge.jsx";
import { api, getApiError } from "../../services/api.js";
import { formatStatusLabel } from "../../utils/statusTone.js";

export function PriorityRequestSummary({ priority, canDownload = false }) {
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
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
      {canDownload && priority.document ? <button type="button" disabled={downloading} onClick={download} className="quiet-action px-3 py-2 text-sm disabled:opacity-50">{downloading ? "Downloading..." : "Download priority ID"}</button> : null}
      {error ? <p role="alert" className="text-sm text-danger-700">{error}</p> : null}
    </div>
  );
}
