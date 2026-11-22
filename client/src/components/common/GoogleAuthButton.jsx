import { useRef, useState } from "react";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode } from "../../contexts/AuthContext.jsx";
import { startPatientSignupOAuth } from "../../utils/patientSignupDraft.js";

export function GoogleAuthButton({ mode = "sign-in", termsAccepted = false, disabled = false, onError, onBusyChange }) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  async function startGoogle() {
    if (!supabase || disabled || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    onBusyChange?.(true);
    onError?.("");
    try {
      if (mode === "sign-up") startPatientSignupOAuth();
      rememberAuthMode(mode, termsAccepted);
      const redirectTo = new URL("/auth/complete", window.location.origin);
      redirectTo.searchParams.set("mode", mode);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: redirectTo.toString(), queryParams: { prompt: "select_account" } },
      });
      if (error) throw error;
    } catch (error) {
      inFlight.current = false;
      setBusy(false);
      onBusyChange?.(false);
      onError?.(error.message || "Google sign-in could not be opened. Please try again.");
    }
  }

  return (
    <button type="button" disabled={disabled || busy || !supabase}
      onClick={startGoogle}
      className="flex w-full items-center justify-center gap-3 rounded-2xl border border-brand-deep-100 bg-white px-4 py-3.5 text-sm font-semibold text-ink ring-1 ring-white/80 transition hover:border-brand-300 hover:bg-brand-50/80 disabled:cursor-not-allowed disabled:opacity-60">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
        <path fill="#4285F4" d="M21.6 12.23c0-.74-.07-1.45-.19-2.14H12v4.05h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.43Z" />
        <path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.43l-3.24-2.5c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.06v2.58A10 10 0 0 0 12 22Z" />
        <path fill="#FBBC05" d="M6.41 13.91a6 6 0 0 1 0-3.82V7.51H3.06a10 10 0 0 0 0 8.98l3.35-2.58Z" />
        <path fill="#EA4335" d="M12 5.97c1.47 0 2.78.51 3.82 1.5l2.87-2.88A9.65 9.65 0 0 0 12 2a10 10 0 0 0-8.94 5.51l3.35 2.58C7.2 7.73 9.4 5.97 12 5.97Z" />
      </svg>
      {busy ? "Opening Google..." : mode === "sign-up" ? "Create account with Google" : "Continue with Google"}
    </button>
  );
}
