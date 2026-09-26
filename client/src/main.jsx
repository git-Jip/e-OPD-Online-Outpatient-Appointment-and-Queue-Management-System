import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App.jsx";
import { OptionalClerkProvider } from "./components/common/OptionalClerkProvider.jsx";
import {
  ConnectivityGate,
  PwaUpdatePrompt,
} from "./components/common/PwaExperience.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <ConnectivityGate>
        <OptionalClerkProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </OptionalClerkProvider>
      </ConnectivityGate>
      <PwaUpdatePrompt />
    </BrowserRouter>
  </StrictMode>,
);
