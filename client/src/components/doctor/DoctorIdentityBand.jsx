import { useCallback, useEffect, useRef, useState } from "react";
import { Menu } from "@ark-ui/react/menu";
import { Portal } from "@ark-ui/react/portal";
import { DoctorAvatar } from "./DoctorAvatar.jsx";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { isPwaConnectionAvailable } from "../../services/pwaActivity.js";
import { getApiError } from "../../services/api.js";
import { getMyDoctorPicture, saveMyDoctorPicture, removeMyDoctorPicture } from "../../services/doctorPictureService.js";

/* Identity band at the top of the doctor profile. The picture controls keep the
   behaviour of the former DoctorPictureEditor: JPG, PNG or WebP up to 5 MB, a
   square crop, save, cancel and remove against the latest revision, and read-only
   states while offline or when storage is not configured. */
export function DoctorIdentityBand({ profile }) {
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
  const name = formatDoctorName(profile) || "Doctor";
  const specialty = [profile.specialization, profile.subSpecialization].filter(Boolean).join(" · ");
  const accepting = Boolean(profile.isAcceptingAppointments);

  return (
    <div className="rounded-t-2xl border-b border-brand-100 bg-brand-50 px-5 py-6 sm:px-8 sm:py-8">
      <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start sm:gap-6">
        <section aria-labelledby="doctor-picture-heading" className="flex min-w-0 flex-col items-start gap-4 sm:w-36">
          <h3 id="doctor-picture-heading" className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">Profile picture</h3>
          <div className="relative h-24 w-24 sm:h-28 sm:w-28">
            {/* Alt text keeps the signed-in display name, as the former picture editor did. */}
            <DoctorAvatar name={user?.displayName || name} picture={saved ? saved.picture : user?.profilePicture} previewUrl={preview}
              className="h-24 w-24 bg-brand-100 text-2xl font-semibold text-brand-800 ring-4 ring-canvas sm:h-28 sm:w-28" />
            {!file ? (
              <Menu.Root lazyMount unmountOnExit positioning={{ placement: "bottom-start", gutter: 6 }}>
                <Menu.Trigger type="button" aria-label="Profile photo options" title="Photo options" disabled={busy} aria-busy={busy}
                  className="absolute -bottom-1 -right-1 z-10 grid h-11 w-11 place-items-center rounded-full border border-brand-300 bg-white text-brand-950 shadow-md ring-2 ring-brand-50 transition hover:border-brand-500 hover:bg-brand-50 disabled:opacity-50">
                  <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="5" cy="12" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="19" cy="12" r="2" />
                  </svg>
                </Menu.Trigger>
                <Portal>
                  <Menu.Positioner className="z-50">
                    <Menu.Content aria-label="Profile photo options" className="min-w-40 rounded-xl border border-hairline bg-white p-1.5 shadow-lg outline-none">
                      <Menu.Item value="edit" disabled={!editable} onSelect={() => fileRef.current?.click()}
                        className="cursor-pointer rounded-lg px-3 py-2.5 text-sm font-medium text-ink outline-none data-highlighted:bg-brand-50 data-disabled:cursor-default data-disabled:opacity-50">
                        Change photo
                      </Menu.Item>
                      {saved?.picture ? (
                        <Menu.Item value="remove" disabled={!removable} onSelect={() => changePicture(true)}
                          className="cursor-pointer rounded-lg px-3 py-2.5 text-sm font-medium text-danger-700 outline-none data-highlighted:bg-danger-50 data-disabled:cursor-default data-disabled:opacity-50">
                          Remove photo
                        </Menu.Item>
                      ) : null}
                    </Menu.Content>
                  </Menu.Positioner>
                </Portal>
              </Menu.Root>
            ) : null}
          </div>
          {error ? <div role="alert" className="status-error">{error}</div> : null}
          {message ? <div role="status" className="status-success">{message}</div> : null}
          {!connected ? <p className="text-xs leading-5 text-ink-soft">Reconnect to change your picture.</p>
            : saved?.storageConfigured === false ? <p className="text-xs leading-5 text-ink-soft">Profile picture storage needs administrator setup.</p> : null}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPicture}
            aria-label="Choose profile picture" disabled={!editable} tabIndex={-1} className="sr-only" />
          <div className="flex flex-wrap gap-2">
            {file ? (
              <>
                <button type="button" onClick={() => changePicture()} disabled={!editable} className="primary-action px-4 py-2 text-sm disabled:opacity-50">
                  {busy ? "Saving..." : "Save picture"}
                </button>
                <button type="button" onClick={() => { clearSelection(); setError(""); }} disabled={busy} className="quiet-action px-4 py-2 text-sm">Cancel</button>
              </>
            ) : !saved ? <button type="button" onClick={loadPicture} className="quiet-action px-4 py-2 text-sm">Reload picture</button> : null}
          </div>
        </section>

        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">Doctor</p>
          <h2 className="mt-1.5 break-words text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{name}</h2>
          {specialty ? <p className="mt-2 text-sm font-medium text-brand-800">{specialty}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {profile.roomNumber ? (
              <span className="inline-flex min-h-8 items-center rounded-full bg-canvas px-3 py-1.5 text-xs font-semibold text-brand-800 ring-1 ring-brand-200">
                Room {profile.roomNumber}
              </span>
            ) : null}
            <span className="inline-flex min-h-8 items-center gap-2 rounded-full bg-canvas px-3 py-1.5 text-xs font-semibold text-brand-800 ring-1 ring-brand-200">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${accepting ? "bg-brand-600" : "bg-hairline"}`} />
              {accepting ? "Accepting appointments" : "Not accepting appointments"}
            </span>
          </div>
          {profile.bio?.trim() ? (
            <p className="mt-4 max-w-2xl whitespace-pre-line text-sm leading-6 text-ink">{profile.bio.trim()}</p>
          ) : (
            <p className="mt-4 text-sm text-ink-soft">Not provided</p>
          )}
        </div>
      </div>
    </div>
  );
}
