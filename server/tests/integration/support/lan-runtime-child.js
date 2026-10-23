// Synthetic smoke process: no cloud environment or outbound network is allowed.
import { Socket } from "node:net";
import { startLanRuntime } from "../../../src/lan/server.js";

const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const options = args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (!["127.0.0.1", "::1"].includes(host)) throw new Error("External network attempt denied");
  return Reflect.apply(connect, this, args);
};
globalThis.fetch = () => { throw new Error("External fetch denied"); };
const runtime = await startLanRuntime({ tls: { cert: process.env.EOPD_DESIGN_TEST_CERT, key: process.env.EOPD_DESIGN_TEST_KEY } });
process.stdout.write("LAN_SMOKE_READY\n");
process.stdin.once("data", async () => { await runtime.close(); process.exit(0); });
