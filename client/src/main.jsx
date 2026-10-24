import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConnectivityGate, PwaUpdatePrompt } from "./components/common/PwaExperience.jsx";
import { OnlineApplicationLoader } from "./OnlineApplicationLoader.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <ConnectivityGate>
        <Suspense fallback={<p className="grid min-h-screen place-items-center">Loading e-OPD…</p>}>
          <OnlineApplicationLoader />
        </Suspense>
      </ConnectivityGate>
      <PwaUpdatePrompt />
    </BrowserRouter>
  </StrictMode>,
);
