import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConnectivityGate, PwaUpdatePrompt } from "./components/common/PwaExperience.jsx";
import { OnlineApplicationLoader } from "./OnlineApplicationLoader.jsx";
import { api } from "./services/api.js";
import "./styles.css";

// A local cold start resolves its prepared device before importing online auth.
export const LocalApplication = lazy(() => import("./lan/LocalApplication.jsx"));
async function start() {
let localEntry = document.querySelector('meta[name="eopd-runtime"]')?.content === "lan";
if (!localEntry) {
  try {
    const response = await fetch("/api/lan/v1/bootstrap", { cache: "no-store", signal: AbortSignal.timeout(2000) });
    localEntry = response.ok && response.headers.get("content-type")?.includes("application/json") && (await response.json()).runtime === "lan";
  } catch { /* The ordinary cloud connection gate handles cloud unavailability. */ }
}
if (localEntry && !document.querySelector('meta[name="eopd-runtime"]')) {
  const marker = document.createElement("meta"); marker.name = "eopd-runtime"; marker.content = "lan"; document.head.append(marker);
}
if (localEntry) api.defaults.baseURL = "/api/cloud";
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      {localEntry ? <Suspense fallback={<p className="grid min-h-screen place-items-center">Opening clinic workspace…</p>}><LocalApplication /></Suspense> : <><ConnectivityGate>
        <Suspense fallback={<p className="grid min-h-screen place-items-center">Loading e-OPD…</p>}>
          <OnlineApplicationLoader />
        </Suspense>
      </ConnectivityGate>
      <PwaUpdatePrompt /></>}
    </BrowserRouter>
  </StrictMode>,
);
}
void start();
