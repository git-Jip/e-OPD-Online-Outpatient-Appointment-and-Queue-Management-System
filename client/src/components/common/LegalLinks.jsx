import { Link } from "react-router-dom";

export function LegalLinks({ className = "" }) {
  return (
    /* "Legal" no longer describes this nav now that it carries the FAQ. */
    <nav aria-label="Public pages" className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-2 ${className}`}>
      <Link className="font-semibold text-brand-700 underline-offset-4 hover:text-brand-900 hover:underline" to="/terms">
        Terms and Conditions
      </Link>
      <Link className="font-semibold text-brand-700 underline-offset-4 hover:text-brand-900 hover:underline" to="/privacy">
        Privacy Notice
      </Link>
      <Link className="font-semibold text-brand-700 underline-offset-4 hover:text-brand-900 hover:underline" to="/faq">
        FAQ
      </Link>
    </nav>
  );
}

export function AuthLegalNotice() {
  return (
    <div className="mt-6 border-t border-hairline pt-5 text-center text-xs leading-5 text-ink-soft">
      <p>Use of e-OPD is governed by the hospital's policies.</p>
      <LegalLinks className="mt-2" />
    </div>
  );
}
