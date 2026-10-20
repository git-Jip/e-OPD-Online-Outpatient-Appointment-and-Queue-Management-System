import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { PwaUpdatePrompt } from "./components/common/PwaExperience.jsx";
import { OfflineBootstrap } from "./offline/OfflineBootstrap.jsx";
import { OnlineApplicationLoader } from "./OnlineApplicationLoader.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <OfflineBootstrap><Suspense fallback={<p className="grid min-h-screen place-items-center">Loading e-OPD…</p>}><OnlineApplicationLoader /></Suspense></OfflineBootstrap>
      <PwaUpdatePrompt />
    </BrowserRouter>
  </StrictMode>,
);
