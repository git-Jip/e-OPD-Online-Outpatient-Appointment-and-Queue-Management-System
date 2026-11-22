import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../config/supabase.js";
import { getPasswordValidationError, minPasswordLength, passwordPolicyErrorMessage } from "../../config/passwordPolicy.js";
import { api } from "../../services/api.js";
import { PasswordField } from "./PasswordField.jsx";
import { PasswordRequirements } from "./PasswordRequirements.jsx";

export function PasswordResetForm({ expectedUserId, auth }) {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const localRevocationComplete = useRef(false);

  async function save(event) {
    event.preventDefault();
    if (!auth || inFlight.current) return;
    if (!passwordChanged) {
      const validationError = getPasswordValidationError(password);
      if (validationError) { setError(validationError); return; }
      if (password !== confirm) { setError("Passwords do not match."); return; }
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    let updated = passwordChanged;
    try {
      const { data, error: sessionError } = await auth.getSession();
      if (sessionError || !data.session?.access_token || data.session.user?.id !== expectedUserId) {
        throw new Error("Your recovery session changed or expired. Request a new code.");
      }
      if (!updated) {
        const { error: updateError } = await auth.updateUser({ password });
        if (updateError) throw updateError;
        updated = true;
        setPasswordChanged(true);
        setPassword("");
        setConfirm("");
      }
      if (!localRevocationComplete.current) {
        await api.post("/auth/sessions/revoke-all", undefined, {
          headers: { Authorization: `Bearer ${data.session.access_token}` },
        });
        localRevocationComplete.current = true;
      }
      const { error: signOutError } = await auth.signOut({ scope: "global" });
      if (signOutError) throw signOutError;
      // Recovery has its own session. Also clear any cached ordinary sign-in
      // after a completed password change, while preserving it on cancellation.
      const { data: normal } = await supabase.auth.getSession();
      if (normal.session) await supabase.auth.signOut({ scope: "local" });
      navigate("/login", { replace: true });
    } catch (requestError) {
      setError(updated
        ? "Password changed, but session revocation could not be confirmed. Retry before leaving this page."
        : passwordPolicyErrorMessage(requestError) || requestError.message || "Your password could not be changed. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <form className="space-y-4" onSubmit={save}>
    {error ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-danger-800">{error}</p> : null}
    {passwordChanged ? <p role="status" className="text-sm leading-6 text-ink-soft">
      Your password has been changed. Finish signing out your sessions to continue.
    </p> : <>
      <PasswordField id="reset-new-password" name="password" label="New password" required disabled={busy}
        minLength={minPasswordLength} describedBy="reset-password-requirements" autoComplete="new-password"
        value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }}
        visible={showPassword} onToggleVisibility={() => setShowPassword((value) => !value)} />
      <PasswordField id="reset-confirm-password" name="confirmPassword" label="Confirm new password" required disabled={busy}
        minLength={minPasswordLength} describedBy="reset-password-requirements" autoComplete="new-password"
        value={confirm} onChange={(event) => { setConfirm(event.target.value); setError(""); }}
        visible={showConfirm} onToggleVisibility={() => setShowConfirm((value) => !value)} />
      <PasswordRequirements id="reset-password-requirements" password={password} confirmPassword={confirm} />
    </>}
    <button type="submit" disabled={busy} className="primary-action w-full">
      {busy ? "Saving..." : passwordChanged ? "Finish password reset" : "Save new password"}
    </button>
  </form>;
}
