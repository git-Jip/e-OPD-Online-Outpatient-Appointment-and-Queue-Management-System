import { Link, Outlet, useLocation } from "react-router-dom";
import landingHospitalBg from "../assets/landing-hospital-bg.webp";
import { LegalDocumentModalHost } from "../pages/legal/LegalPages.jsx";

const pageCopy = {
  login: {
    eyebrow: "Secure patient and staff access",
    title: "Welcome to e-OPD",
    description:
      "Sign in to manage appointments, follow queue updates, and access the tools assigned to your hospital role.",
  },
  signup: {
    eyebrow: "Patient registration",
    title: "Create your e-OPD account",
    description:
      "Register once, then use your account to request appointments and follow your outpatient visit.",
  },
  security: {
    eyebrow: "Account security",
    title: "Protect your e-OPD account",
    description:
      "Complete the requested security step before continuing to your hospital workspace.",
  },
  mfaSetup: {
    eyebrow: "Two-step verification setup",
    title: "Connect your authenticator app",
    description:
      "This step does not send a Gmail code. Enter the six-digit code shown in the authenticator app you connected to e-OPD.",
  },
};

// Keep "e-OPD" on one line so headings never wrap at its hyphen.
function withUnbrokenBrand(text) {
  return text.split("e-OPD").flatMap((part, index) =>
    index === 0
      ? [part]
      : [<span key={index} className="whitespace-nowrap">e-OPD</span>, part],
  );
}

function AlertIcon() {
  return (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none">
      <path d="M12 9v4m0 3.5h.01M10.3 4.2 2.8 17.2A2 2 0 0 0 4.5 20h15a2 2 0 0 0 1.7-2.8L13.7 4.2a2 2 0 0 0-3.4 0Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AuthLayout() {
  const { pathname } = useLocation();
  const copy = pathname.startsWith("/signup")
    ? pageCopy.signup
    : pathname.startsWith("/login")
      ? pageCopy.login
      : pathname.startsWith("/tasks/setup-mfa") ||
          pathname.startsWith("/account/mfa-enrollment")
        ? pageCopy.mfaSetup
        : pageCopy.security;

  return (
    <main className="min-h-screen bg-white text-ink-soft">
      <header className="auth-shell-header relative z-30 border-b border-white/15 bg-hero shadow-xl shadow-slate-950/20 lg:sticky lg:top-0">
        <div className="flex h-[4.5rem] items-center justify-between px-6 sm:px-10 lg:px-14">
          <Link to="/" className="inline-flex min-w-0 items-center gap-3" aria-label="e-OPD home">
            <span className="brand-mark h-11 w-11 shrink-0 text-xl">+</span>
            <span className="min-w-0">
              <strong className="block text-lg font-extrabold leading-5 text-white sm:text-xl">e-OPD</strong>
              <span className="hidden truncate text-xs font-semibold uppercase tracking-[0.12em] text-brand-100 sm:block">
                Balayan Bayview Hospital and Medical Center
              </span>
            </span>
          </Link>
          <Link
            to="/"
            className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:border-white/25 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          >
            Back to home
          </Link>
        </div>
      </header>

      <div className="auth-shell-viewport lg:grid lg:grid-cols-2">
        <section className="auth-shell-visual relative isolate flex min-h-56 flex-col justify-end overflow-hidden text-white sm:min-h-72 lg:sticky lg:self-start">
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-cover"
            style={{
              backgroundImage: `url(${landingHospitalBg})`,
              backgroundPosition: "center 30%",
            }}
          />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-hero/90 via-hero/45 to-hero/5" />

          <div className="p-6 sm:p-10 lg:p-14">
            <p className="flex items-center gap-3 text-xs font-extrabold uppercase tracking-[0.22em] text-brand-200">
              <span aria-hidden="true" className="h-px w-10 bg-brand-300" />
              {copy.eyebrow}
            </p>
            <h1 className="mt-4 max-w-xl text-balance text-3xl font-extrabold leading-tight tracking-tight text-white drop-shadow-sm sm:text-4xl lg:mt-5 lg:text-[3.25rem] lg:leading-[1.08]">
              {withUnbrokenBrand(copy.title)}
            </h1>
            <p className="mt-5 hidden max-w-lg text-base font-medium leading-7 text-slate-200 sm:block sm:text-lg sm:leading-8">
              {copy.description}
            </p>

            <p className="mt-8 hidden max-w-lg items-start gap-3 border-t border-white/15 pt-5 text-sm leading-6 text-slate-300 lg:flex">
              <span className="mt-0.5 shrink-0 text-pending-300">
                <AlertIcon />
              </span>
              <span>
                <strong className="font-extrabold text-white">Not for emergencies.</strong>{" "}
                e-OPD is not an emergency service. Go to the nearest emergency department or contact local emergency services.
              </span>
            </p>
          </div>
        </section>

        <section aria-label="Account access" className="auth-shell-form flex items-center justify-center bg-white px-5 py-10 sm:px-10">
          <div className="w-full max-w-md">
            <Outlet />
          </div>
        </section>
      </div>
      <LegalDocumentModalHost />
    </main>
  );
}
