import { useCallback, useEffect, useRef, useState } from "react";
import { DoctorAvatar } from "./DoctorAvatar.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { isPwaConnectionAvailable } from "../../services/pwaActivity.js";
import { getApiError } from "../../services/api.js";
import { getMyDoctorPicture, saveMyDoctorPicture, removeMyDoctorPicture } from "../../services/doctorPictureService.js";

export function DoctorPictureEditor() {
  const { user, refreshUser } = useAuth();
  usePwaOfflineStatus();
  const [saved, setSaved] = useState(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fileRef = useRef(null);
  const actionRef = useRef(false);
  const selectionRef = useRef(null);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const connected = isPwaConnectionAvailable();

  const loadPicture = useCallback(async () => {
    if (selectionRef.current || actionRef.current) return;
    const requestId = ++requestRef.current;
    try {
      const result = await getMyDoctorPicture();
      if (mountedRef.current && requestId === requestRef.current && !selectionRef.current && !actionRef.current) {
        setSaved(result);
        setError("");
      }
    } catch (requestError) {
      if (mountedRef.current && requestId === requestRef.current) setError(getApiError(requestError));
    }
  }, []);
  useEffect(() => {
    mountedRef.current = true;
    void loadPicture();
    return () => { mountedRef.current = false; };
  }, [loadPicture]);
  useRealtimeRefresh(loadPicture);
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function clearSelection() {
    selectionRef.current = null;
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function selectPicture(event) {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setError("");
    setMessage("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(selected.type) || selected.size > 5 * 1024 * 1024) {
      setError("Choose a JPG, PNG, or WebP picture of 5 MB or smaller.");
      event.target.value = "";
      return;
    }
    selectionRef.current = selected;
    setFile(selected);
  }

  async function changePicture(remove = false) {
    if (actionRef.current || !connected || !saved || (!remove && !file)) return;
    actionRef.current = true;
    requestRef.current++;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = remove
        ? await removeMyDoctorPicture(saved.revision)
        : await saveMyDoctorPicture(file, saved.revision);
      if (!mountedRef.current) return;
      setSaved(result);
      clearSelection();
      setMessage(remove ? "Profile picture removed." : "Profile picture saved.");
      await refreshUser();
    } catch (requestError) {
      if (!mountedRef.current) return;
      setError(getApiError(requestError));
      // Keep the selected file for retry, but use the current revision after a conflict.
      if (requestError.response?.data?.details?.code === "DOCTOR_PICTURE_CHANGED") {
        try {
          const current = await getMyDoctorPicture();
          if (mountedRef.current) setSaved(current);
        } catch { /* The existing error provides the retry feedback. */ }
      }
    } finally {
      actionRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  const editable = connected && saved?.storageConfigured && !busy;
  const removable = connected && Boolean(saved) && !busy;
  return (
    <section aria-labelledby="doctor-picture-heading" className="mt-6 rounded-xl border border-hairline bg-white p-5">
      <h2 id="doctor-picture-heading" className="text-lg font-semibold text-ink">Profile picture</h2>
      {error ? <div role="alert" className="status-error">{error}</div> : null}
      {message ? <div role="status" className="status-success">{message}</div> : null}
      <div className="mt-4 flex flex-wrap items-center gap-5">
        <DoctorAvatar name={user?.displayName} picture={saved ? saved.picture : user?.profilePicture}
          previewUrl={preview} className="h-24 w-24 rounded-full bg-canvas-soft text-2xl font-semibold text-ink" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink-soft">JPG, PNG, or WebP, up to 5 MB. The picture is cropped to a square.</p>
          {!connected ? <p className="mt-2 text-sm text-ink-soft">Reconnect to change your picture.</p>
            : saved?.storageConfigured === false ? <p className="mt-2 text-sm text-ink-soft">Profile picture storage needs administrator setup.</p> : null}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPicture}
            aria-label="Choose profile picture" disabled={!editable} className="mt-3 block max-w-full text-sm text-ink disabled:opacity-50" />
          <div className="mt-3 flex flex-wrap gap-2">
            {file ? <>
              <button type="button" onClick={() => changePicture()} disabled={!editable} className="primary-action px-4 py-2 text-sm disabled:opacity-50">
                {busy ? "Saving..." : "Save picture"}
              </button>
              <button type="button" onClick={() => { clearSelection(); setError(""); }} disabled={busy} className="quiet-action px-4 py-2 text-sm">Cancel</button>
            </> : saved?.picture ? <button type="button" onClick={() => changePicture(true)} disabled={!removable}
              className="quiet-action px-4 py-2 text-sm disabled:opacity-50">{busy ? "Removing..." : "Remove picture"}</button> : null}
            {!saved ? <button type="button" onClick={loadPicture} className="quiet-action px-4 py-2 text-sm">Reload picture</button> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
