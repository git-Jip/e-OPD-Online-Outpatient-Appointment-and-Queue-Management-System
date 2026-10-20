import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { listOfflineVaults, unlockOfflineVault, unlockOpenSessionVault } from "./vault.js";
import { onVaultLock, lockOfflineVaults } from "./vaultLock.js";
import { OfflineWorkspace } from "./OfflineWorkspace.jsx";

const labels = { OPD_STAFF: "OPD staff", DOCTOR: "Doctor", DOCTOR_SECRETARY: "Doctor secretary" };
export function OfflineUnlockPage({ forcedKey = null, roleDashboard = false, onResumeOnline }) {
  const [query] = useSearchParams();
  const preferredKey = forcedKey ?? query.get("key");
  const [vaults, setVaults] = useState([]);
  const [hasOpenSessionVault, setHasOpenSessionVault] = useState(false);
  const [automatic, setAutomatic] = useState(true);
  const [selected, setSelected] = useState("");
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState(null);
  const epoch = useRef(0);
  const openedRef = useRef(null);
  const tabId = useRef(crypto.randomUUID());
  const lock = useCallback(() => { epoch.current++; openedRef.current?.session.lock(); openedRef.current = null;
    lockOfflineVaults(); setOpened(null); setBusy(false); }, []);
  useEffect(() => {
    let active = true;
    const cancelUnlock = () => { epoch.current++; openedRef.current?.session.lock(); openedRef.current = null; };
    listOfflineVaults().then(async (rows) => { if (active) {
      const legacy = rows.filter((row) => row.accessStyle !== "open-session");
      setHasOpenSessionVault(rows.some((row) => row.accessStyle === "open-session"));
      setVaults(legacy);
      setSelected(legacy.find((row) => row.state === "ACTIVE")?.key ?? legacy[0]?.key ?? "");
      const candidates = rows.filter((row) => row.accessStyle === "open-session" && row.autoWrapper
        && (!preferredKey || row.key === preferredKey)
        && row.state === "ACTIVE" && Date.parse(row.expiresAt) > Date.now())
        .sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""));
      if (candidates.length) {
        let session;
        try {
          session = await unlockOpenSessionVault(candidates[0].key);
          const snapshot = await session.snapshot();
          if (!active) { session.lock(); return; }
          openedRef.current = { session, snapshot };
          setOpened(openedRef.current);
        } catch (cause) {
          session?.lock();
          if (active) setError(cause?.message ?? "This saved workspace could not be opened.");
        }
      }
      if (active) setAutomatic(false);
    } })
      .catch((e) => { if (active) { setError(e.message); setAutomatic(false); } });
    const unsubscribe = onVaultLock(() => { epoch.current++; openedRef.current = null; setOpened(null); setPhrase(""); setBusy(false); });
    return () => { active = false; cancelUnlock(); unsubscribe(); };
  }, [lock, preferredKey]);
  useEffect(() => {
    if (!opened || typeof BroadcastChannel === "undefined") return undefined;
    const channel = new BroadcastChannel("eopd-open-dashboard-session-v1");
    channel.onmessage = (event) => {
      const probe = event.data;
      if (probe?.type === "probe" && probe.ownerId === opened.session.identity.ownerUserId
          && probe.tabId !== tabId.current) {
        channel.postMessage({ type: "alive", nonce: probe.nonce,
          ownerId: opened.session.identity.ownerUserId, tabId: tabId.current });
      }
    };
    return () => channel.close();
  }, [opened]);
  async function unlock(event) {
    event.preventDefault();
    const current = ++epoch.current;
    setBusy(true); setError("");
    let session;
    try {
      session = await unlockOfflineVault(selected, phrase);
      const snapshot = await session.snapshot();
      if (current !== epoch.current) { session.lock(); return; }
      openedRef.current = { session, snapshot }; setOpened(openedRef.current); setPhrase("");
    } catch (e) { session?.lock(); if (current === epoch.current) setError(e.message.includes("expired") || e.message.includes("clock") ? e.message : "Unable to unlock this vault. Check the passphrase or reconnect for recovery. Saved work has been preserved."); }
    finally { if (current === epoch.current) setBusy(false); }
  }
  if (opened) return <OfflineWorkspace {...opened} roleDashboard={roleDashboard}
    onResumeOnline={onResumeOnline} onLock={lock} />;
  if (automatic) return <main className="grid min-h-[100svh] place-items-center">Opening saved clinic workspace…</main>;
  return <main className="min-h-[100svh] bg-canvas-soft px-4 py-10 text-ink">
    <section className="mx-auto max-w-lg rounded-2xl border border-hairline bg-white p-6">
      <p className="text-sm font-semibold text-pending-800">◷ Local device workspace</p>
      <h1 className="mt-2 text-2xl font-semibold">Unlock offline workspace</h1>
      <p className="mt-3 text-sm text-ink-soft">{hasOpenSessionVault && !vaults.length
        ? "No current saved clinic window can be opened automatically. Sign in online to prepare this device again."
        : "Use the separate passphrase you chose for an earlier prepared workspace. Saved work stays on this device when access expires."}</p>
      {vaults.length ? <form onSubmit={unlock} className="mt-6 space-y-4">
        <label className="block text-sm font-semibold">Prepared workspace
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className="mt-2 w-full rounded-lg border border-hairline p-3">
            {vaults.map((v) => <option key={v.key} value={v.key}>{labels[v.role] ?? "Unfinished preparation"} · {v.issuedAt ? new Date(v.issuedAt).toLocaleString() : "Reconnect to finish"}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Offline passphrase
          <input autoComplete="off" type="password" value={phrase} onChange={(e) => setPhrase(e.target.value)} className="mt-2 w-full rounded-lg border border-hairline p-3" required disabled={busy} />
        </label>
        <button type="submit" disabled={busy || !selected} className="primary-action w-full rounded-lg px-4 py-3">{busy ? "Unlocking…" : "Unlock workspace"}</button>
      </form> : <div className="mt-6 rounded-lg bg-pending-50 p-4 text-sm text-pending-800">
        <p>{hasOpenSessionVault ? "This device has no unexpired automatic clinic access. Sign in online to prepare it again." : "No prepared clinic workspace is saved here. Open your dashboard while online first."}</p>
        <p className="mt-2">If this device&apos;s storage was cleared, work that never reached the server cannot be recovered from the passphrase or recovery key. Keep paper cash receipts and manual handoff records, then sign in online to check which actions have server receipts before repeating any clinic action or collecting cash again.</p>
      </div>}
      {error && <p role="alert" className="mt-4 text-sm text-danger-700">{error}</p>}
      <a href={`/offline/prepare${selected ? `?${vaults.find((v) => v.key === selected)?.state === "PREPARING" ? "resume" : "drain"}=${encodeURIComponent(selected)}` : ""}`} className="mt-6 block text-sm font-semibold text-brand-800 underline">Sign in online to prepare, sync or recover</a>
      <a href="/" className="mt-4 block text-sm text-ink-soft underline">Return to online e-OPD</a>
    </section>
  </main>;
}
