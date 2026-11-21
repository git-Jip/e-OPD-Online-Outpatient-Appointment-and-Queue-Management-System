import { useEffect, useRef, useState } from "react";
import { passwordRules } from "../../config/passwordPolicy.js";

const ANNOUNCE_DELAY_MS = 700;

function CheckIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24">
      <path
        d="m5 13 4 4L19 7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.4"
      />
    </svg>
  );
}

function DotIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24">
      <circle cx="12" cy="12" fill="currentColor" r="3.5" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24">
      <path
        d="M12 8v5m0 3h.01M12 3l9 16H3l9-16Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

/* Rows never mount or unmount -- only their icon and tone change -- so the list
   never reflows while the patient types. */
function Requirement({ tone, icon, children }) {
  const toneClass = {
    met: "text-success-700",
    unmet: "text-ink-soft",
    warn: "text-danger-600",
    muted: "text-ink-soft",
  }[tone];

  return (
    <li className={`flex items-center gap-2 ${toneClass}`}>
      <span className="shrink-0">{icon}</span>
      <span>{children}</span>
    </li>
  );
}

function breachRow(status) {
  switch (status) {
    case "clear":
      return { tone: "met", icon: <CheckIcon />, text: "Not found in a known data breach" };
    case "breached":
      return { tone: "warn", icon: <AlertIcon />, text: "This password is commonly used and easy to guess. Please choose a different password." };
    case "pending":
      return { tone: "muted", icon: <DotIcon />, text: "Checking against known data breaches…" };
    /* Neutral, never red: the patient did not cause this and cannot fix it. */
    case "unavailable":
      return { tone: "muted", icon: <DotIcon />, text: "Breach check unavailable" };
    default:
      return { tone: "unmet", icon: <DotIcon />, text: "Not found in a known data breach" };
  }
}

export function PasswordRequirements({
  password,
  confirmPassword,
  breachStatus = null,
  id,
}) {
  const checks = passwordRules.map((rule) => ({ ...rule, met: rule.test(password) }));
  const showMatch = confirmPassword.length > 0;
  const matchMet = showMatch && password === confirmPassword;
  const breach = breachStatus ? breachRow(breachStatus) : null;

  const summary = [
    ...checks.filter((check) => check.met).map((check) => check.label + " met."),
    showMatch ? (matchMet ? "Passwords match." : "Passwords do not match yet.") : null,
    breachStatus === "clear" ? "Not found in a known data breach." : null,
    breachStatus === "breached" ? "This password was found in a known data breach." : null,
  ]
    .filter(Boolean)
    .join(" ");

  /* The visible list is deliberately NOT a live region -- announcing it on
     every keystroke is exactly the noise we are avoiding. A single summary
     sentence is announced instead, debounced, and only when it changed. */
  const [announced, setAnnounced] = useState("");
  const lastAnnouncedRef = useRef("");

  useEffect(() => {
    const timer = setTimeout(() => {
      if (summary !== lastAnnouncedRef.current) {
        lastAnnouncedRef.current = summary;
        setAnnounced(summary);
      }
    }, ANNOUNCE_DELAY_MS);

    return () => clearTimeout(timer);
  }, [summary]);

  return (
    <div id={id}>
      <ul className="space-y-1.5 text-sm font-semibold">
        {checks.map((check) => <Requirement key={check.id}
          tone={check.met ? "met" : "unmet"} icon={check.met ? <CheckIcon /> : <DotIcon />}>
          {check.label}
        </Requirement>)}

        <Requirement
          tone={!showMatch ? "unmet" : matchMet ? "met" : "warn"}
          icon={showMatch && matchMet ? <CheckIcon /> : <DotIcon />}
        >
          Both passwords match
        </Requirement>

        {breach ? <Requirement tone={breach.tone} icon={breach.icon}>
          {breach.text}
        </Requirement> : null}
      </ul>

      <p aria-atomic="true" aria-live="polite" className="sr-only">
        {announced}
      </p>
    </div>
  );
}
