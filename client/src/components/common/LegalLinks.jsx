import { Link } from "react-router-dom";

export function LegalLinks({ className = "" }) {
  return (
    <nav aria-label="Legal" className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-2 ${className}`}>
      <Link className="font-bold text-cyan-700 underline-offset-4 hover:text-cyan-900 hover:underline" to="/terms">
        Terms and Conditions
      </Link>
      <Link className="font-bold text-cyan-700 underline-offset-4 hover:text-cyan-900 hover:underline" to="/privacy">
        Privacy Notice
      </Link>
    </nav>
  );
}

export function AuthLegalNotice({ registration = false }) {
  return (
    <div className="mt-6 border-t border-slate-200 pt-5 text-center text-xs leading-5 text-slate-500">
      <p>
        {registration
          ? "Before creating an account, review how e-OPD uses your information."
          : "Use of e-OPD is governed by the hospital's policies."}
      </p>
      <LegalLinks className="mt-2" />
    </div>
  );
}
