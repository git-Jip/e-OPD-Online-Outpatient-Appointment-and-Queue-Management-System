import assert from "node:assert/strict";
import { createServer } from "node:http";
import { env } from "../../src/config/env.js";
import { attachRealtime } from "../../src/realtime.js";

const origin = new URL(env.CLIENT_URL).origin;
const server = createServer((_request, response) => response.end("ok"));
const io = attachRealtime(server);

try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const endpoint = `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`;

  for (const requestOrigin of [undefined, "https://untrusted.example"]) {
    const response = await fetch(endpoint, {
      headers: requestOrigin ? { Origin: requestOrigin } : {},
    });
    assert.equal(response.status, 403);
  }

  const handshake = await fetch(endpoint, { headers: { Origin: origin } });
  assert.equal(handshake.status, 200);
  const payload = await handshake.text();
  const sessionId = JSON.parse(payload.slice(1)).sid;
  assert.ok(sessionId);

  const connect = await fetch(`${endpoint}&sid=${sessionId}`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: "40",
  });
  assert.equal(connect.status, 200);

  const rejection = await fetch(`${endpoint}&sid=${sessionId}`, {
    headers: { Origin: origin },
  });
  assert.match(await rejection.text(), /Authentication is required/);

  console.log("Realtime origin and authentication checks passed.");
} finally {
  await new Promise((resolve) => io.close(resolve));
}
