import { Link, Outlet, useLocation } from "react-router-dom";
import landingHospitalBg from "../assets/landing-hospital-bg.png";

const pageCopy = {
  login: {
    eyebrow: "Secure patient and staff access",
    title: "Welcome to e-OPD",
    description:
      "Sign in to manage appointments, follow queue updates, and access the tools assigned to your hospital role.",
    points: [
      "One account for appointments and queue updates",
      "Protected access to outpatient information",
      "Optional patient MFA and required personnel MFA",
    ],
  },
  signup: {
    eyebrow: "Patient registration",
    title: "Create your e-OPD account",
    description:
      "Register once, then use your account to request appointments and follow your outpatient visit.",
    points: [
      "Choose a username and verify your email",
      "Keep your contact details accurate",
      "Review the Terms and Privacy Notice before signing up",
    ],
  },
  security: {
    eyebrow: "Account security",
    title: "Protect your e-OPD account",
    description:
      "Complete the requested security step before continuing to your hospital workspace.",
    points: [
      "Never share verification codes",
      "Store backup codes somewhere private",
      "Sign out when using a shared device",
    ],
  },
  mfaSetup: {
    eyebrow: "Two-step verification setup",
    title: "Connect your authenticator app",
    description:
      "This step does not send a Gmail code. Enter the six-digit code shown in the authenticator app you connected to e-OPD.",
    points: [
      "Scan Clerk's QR code with an authenticator app",
      "Enter the current six-digit code from that app",
      "Save the one-time backup codes after setup",
    ],
  },
};

function CheckIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 20 20" fill="none">
      <path d="m5 10.5 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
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
    <main className="min-h-screen bg-slate-950 text-slate-900">
      <header className="relative z-20 border-b border-white/15 bg-slate-950 shadow-xl shadow-slate-950/20">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-3 sm:px-6 lg:px-8 lg:py-4">
          <Link to="/" className="inline-flex min-w-0 items-center gap-3" aria-label="e-OPD home">
            <span className="brand-mark h-11 w-11 shrink-0 text-xl">+</span>
            <span className="min-w-0">
              <strong className="block text-lg font-extrabold leading-5 text-white sm:text-xl">e-OPD</strong>
              <span className="hidden truncate text-xs font-semibold uppercase tracking-[0.12em] text-cyan-100 sm:block">
                Balayan Bayview Hospital and Medical Center
              </span>
            </span>
          </Link>
          <Link
            to="/"
            className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:border-white/25 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            Back to home
          </Link>
        </div>
      </header>

      <div className="relative isolate min-h-[calc(100svh-73px)] overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${landingHospitalBg})` }}
        />
        <div aria-hidden="true" className="absolute inset-0 bg-slate-950/75" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/50 to-slate-950/10" />
        <div aria-hidden="true" className="absolute -right-20 top-10 h-96 w-96 rounded-full bg-cyan-400/15 blur-3xl" />

        <div className="relative mx-auto grid w-full max-w-7xl items-center gap-8 px-5 py-8 sm:px-6 sm:py-12 lg:min-h-[calc(100svh-73px)] lg:grid-cols-[minmax(0,0.88fr)_minmax(28rem,0.82fr)] lg:gap-16 lg:px-8 lg:py-14">
          <section className="min-w-0 text-white">
            <p className="inline-flex rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-extrabold uppercase tracking-[0.18em] text-cyan-100 shadow-sm shadow-slate-950/20 backdrop-blur-sm">
              {copy.eyebrow}
            </p>
            <h1 className="mt-5 max-w-xl text-3xl font-extrabold leading-tight tracking-tight text-white drop-shadow-sm sm:text-4xl lg:text-5xl">
              {copy.title}
            </h1>
            <p className="mt-4 max-w-xl text-base font-medium leading-7 text-cyan-50/90 sm:text-lg">
              {copy.description}
            </p>

            <ul className="mt-8 hidden max-w-xl gap-3 text-sm text-white lg:grid" aria-label="Account benefits">
              {copy.points.map((point) => (
                <li key={point} className="flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 shadow-sm shadow-slate-950/10 backdrop-blur-sm">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-cyan-300 text-slate-950 shadow-sm shadow-cyan-950/20">
                    <CheckIcon />
                  </span>
                  <span className="font-semibold leading-6">{point}</span>
                </li>
              ))}
            </ul>

            <div className="mt-8 hidden max-w-xl border-l-2 border-amber-300 pl-4 text-sm leading-6 text-slate-200 lg:block">
              <strong className="text-white">For emergencies:</strong> e-OPD is not an emergency service. Go to the nearest emergency department or contact local emergency services.
            </div>
          </section>

          <section aria-label="Account access" className="min-w-0 rounded-[2rem] border border-white/30 bg-white/95 p-5 shadow-2xl shadow-slate-950/30 backdrop-blur-xl sm:p-8 lg:p-10">
            <div className="mx-auto w-full max-w-md">
              <Outlet />
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
