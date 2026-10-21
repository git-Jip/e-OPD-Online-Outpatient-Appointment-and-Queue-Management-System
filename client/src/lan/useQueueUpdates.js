import { useEffect, useRef } from "react";
import { io } from "socket.io-client";
import { preparedSocketProof } from "./device.js";

// Events are hints only. Scoped polling remains active when the socket drops.
export function useQueueUpdates({ identity, authority, snapshot, refresh }) {
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  useEffect(() => {
    if (!identity || authority?.state !== "LOCAL") return;
    let live = true;
    const socket = io(location.origin, { path: "/api/lan/v1/socket.io", transports: ["websocket"], autoConnect: false,
      auth: async callback => {
        try { const proof = await preparedSocketProof({ accountId: identity.accountId }); if (live) callback(proof); }
        catch { if (live) callback({}); }
      } });
    socket.on("queue:changed", change => {
      if (change.scopeId === identity.scopeId && String(change.epoch) === String(identity.epoch) && /^(0|[1-9]\d*)$/.test(change.revision) &&
          (!snapshotRef.current || BigInt(change.revision) > BigInt(snapshotRef.current.revision))) refresh();
    });
    socket.on("connect", refresh);
    socket.connect();
    return () => { live = false; socket.disconnect(); };
  }, [identity, authority?.state, refresh]);
}
