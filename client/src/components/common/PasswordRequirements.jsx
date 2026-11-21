import { useEffect, useRef, useState } from "react";
import { minPasswordLength, passwordRules } from "../../config/passwordPolicy.js";

const ANNOUNCE_DELAY_MS = 700;
const labels = {
  length: minPasswordLength + "+ characters",
  lowercase: "Lowercase letter",
  uppercase: "Uppercase letter",
  number: "Number",
  special: "Special character",
};

function StatusIcon({ met, warning }) {
  const tone = met ? "border-success-600 bg-success-600 text-white"
    : warning ? "border-danger-300 bg-danger-50 text-danger-600"
      : "border-hairline bg-white";
  return <span aria-hidden="true"
    className={"mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors motion-reduce:transition-none " + tone}>
    {met ? <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24">
      <path d="m5 12 4 4L19 6" stroke="currentColor" strokeLinecap="round"
        strokeLinejoin="round" strokeWidth="3" />
    </svg> : warning ? <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24">
      <path d="m7 7 10 10M7 17 17 7" stroke="currentColor" strokeLinecap="round" strokeWidth="2.5" />
    </svg> : null}
  </span>;
}

function Requirement({ id, met, warning = false, children }) {
  return <li data-requirement={id} data-state={met ? "met" : "unmet"}
    className={"flex items-start gap-2 text-xs leading-5 transition-colors motion-reduce:transition-none sm:text-sm "
      + (met ? "text-success-800" : warning ? "text-danger-700" : "text-ink-soft")}>
    <StatusIcon met={met} warning={warning} />
    <span><span className="sr-only">{met ? "Met: " : warning ? "Not met: " : "Needed: "}</span>{children}</span>
  </li>;
}

function breachMessage(status) {
  if (status === "clear") return "Not found in a known data breach";
  if (status === "breached") return "This password is too common. Choose a different password.";
  if (status === "pending") return "Checking against known data breaches…";
  if (status === "unavailable") return "Breach check unavailable";
  return "Not found in a known data breach";
}

export function PasswordRequirements({
  password, confirmPassword, breachStatus = null, error = "", id,
}) {
  const showMatch = confirmPassword.length > 0;
  const checks = passwordRules.map((rule) => ({
    id: rule.id, label: labels[rule.id] ?? rule.label, met: rule.test(password),
  }));
  const matchMet = showMatch && password === confirmPassword;
  const rows = [...checks, { id: "match", label: "Passwords match", met: matchMet }];
  const completed = rows.filter((row) => row.met).length;
  const allMet = completed === rows.length && !error;
  const summary = [
    ...checks.filter((check) => check.met).map((check) => check.label + " met."),
    showMatch ? (matchMet ? "Passwords match." : "Passwords do not match yet.") : null,
    breachStatus === "clear" ? "Not found in a known data breach." : null,
    breachStatus === "breached" ? "This password was found in a known data breach." : null,
  ].filter(Boolean).join(" ");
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

  return <div id={id} role="group" aria-label="Password requirements"
    className={["rounded-2xl border px-3.5 py-3 transition-colors motion-reduce:transition-none sm:px-4",
      error ? "border-danger-200 bg-danger-50/30"
        : allMet ? "border-success-200 bg-success-50/60" : "border-hairline bg-canvas-soft/60",
    ].join(" ")}>
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs font-semibold text-ink sm:text-sm">Password requirements</p>
      <span aria-hidden="true"
        className={"shrink-0 text-xs font-medium tabular-nums " + (allMet ? "text-success-700" : "text-ink-soft")}>
        {completed}/{rows.length} met
      </span>
    </div>
    <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:gap-x-5">
      {rows.map((row) => <Requirement key={row.id} id={row.id} met={row.met}
        warning={row.id === "match" && showMatch && !matchMet}>
        {row.label}
      </Requirement>)}
    </ul>
    {breachStatus ? <ul className="mt-3 border-t border-hairline pt-3">
      <Requirement id="breach" met={breachStatus === "clear"} warning={breachStatus === "breached"}>
        {breachMessage(breachStatus)}
      </Requirement>
    </ul> : null}
    {error ? <p role="alert" className="mt-3 border-t border-danger-200 pt-3 text-sm leading-5 text-danger-700">
      {error}
    </p> : null}
    <p aria-atomic="true" aria-live="polite" className="sr-only">{announced}</p>
  </div>;
}
