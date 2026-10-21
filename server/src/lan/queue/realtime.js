import { Server } from "socket.io";
import { z } from "zod";
import { assertLocalQueueAction } from "../../../../shared/localQueuePolicy.js";
import { localToken } from "../security/routes.js";

const authSchema = z.object({ csrf: z.string().length(43), proof: z.object({ nonceId: z.string().uuid(), nonce: z.string().length(43),
  signature: z.string().max(150) }).strict() }).strict();
const room = current => `clinic:${current.scope.id}:${current.scope.epoch}`;
export function attachQueueRealtime(server, { access, queue, origin, isAlive }) {
  const host = new URL(origin).host;
  const io = new Server(server, { path: "/api/lan/v1/socket.io", transports: ["websocket"], maxHttpBufferSize: 16384,
    serveClient: false, allowRequest: (req, done) => done(null, req.headers.host === host && req.headers.origin === origin && io.engine.clientsCount < 100) });
  const validate = current => {
    assertLocalQueueAction(current.cap, "queue_read");
    if (!isAlive() || current.cap.accessOnly !== false || current.scope.state !== "LOCAL") throw new Error("Local queue updates are paused.");
  };
  io.use(async (socket, next) => {
    try {
      const { csrf, proof } = authSchema.parse(socket.handshake.auth);
      const check = await access.socket(socket, { token: localToken(socket.handshake.headers.cookie), csrf, ...proof,
        method: "GET", path: "/api/lan/v1/socket", body: null }, validate);
      const current = await check();
      socket.data.check = check;
      await socket.join(room(current));
      next();
    } catch { next(new Error("Prepared clinic access required.")); }
  });
  const unsubscribe = queue.onCommitted(async change => {
    const members = await io.in(`clinic:${change.scopeId}:${change.epoch}`).fetchSockets();
    await Promise.all(members.map(async socket => {
      try {
        const current = await socket.data.check();
        if (room(current) !== `clinic:${change.scopeId}:${change.epoch}`) throw new Error("Scope changed.");
        socket.emit("queue:changed", change); // Identifiers/revision only; views refetch authorized facts.
      } catch { socket.disconnect(true); }
    }));
  });
  return () => { unsubscribe(); io.disconnectSockets(true); io.close(); };
}
