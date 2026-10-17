import { Link, Outlet, useLocation } from "react-router-dom";
import landingHospitalBg from "../assets/landing-hospital-bg.webp";
import { HospitalLogo } from "../components/common/HospitalLogo.jsx";
import { LegalDocumentModalHost } from "../pages/legal/LegalPages.jsx";

const pageCopy = {
  login: {
    /* No eyebrow: the sign-in page leads with its heading. The other three
       auth pages keep theirs, which is why the render below is conditional
       rather than the element being deleted. */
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
  const isSignup = pathname.startsWith("/signup");
  const copy = isSignup
    ? pageCopy.signup
    : pathname.startsWith("/login")
      ? pageCopy.login
      : pathname.startsWith("/tasks/setup-mfa") ||
          pathname.startsWith("/account/mfa-enrollment")
        ? pageCopy.mfaSetup
        : pageCopy.security;

  return (
    <main className="min-h-screen bg-white text-ink-soft">
      {/* Same bar as the public site: white, hairline, dark type. */}
      <header className="auth-shell-header relative z-30 border-b border-hairline bg-white lg:sticky lg:top-0">
        {/* The brand mark is the way back to the site; there is no separate
            "Back to home" control, so the bar holds one thing. */}
        <div className="flex h-[4.5rem] items-center px-6 sm:px-10 lg:px-14">
          <Link to="/" className="inline-flex min-w-0 items-center gap-3" aria-label="e-OPD home">
            {/* The real logo, at 48px so it sits inside the existing 72px bar:
                this bar must not grow. Its height is mirrored by
                --eopd-auth-header-h, which sets the locked desktop viewport,
                and at 1280x720 the form column already holds 723px in 647px.
                The hospital name is not repeated beside it -- the logo says it.
                The approved short e-OPD label remains beside the logo. */}
            <HospitalLogo plated={false} className="h-12" />
            <strong className="text-lg font-semibold leading-5 tracking-tight text-ink sm:text-xl">
              e-OPD
            </strong>
          </Link>
        </div>
      </header>

      <div className="auth-shell-viewport lg:grid lg:grid-cols-2">
        {/* The landing hero's construction, turned on its side: a light band,
            dark type, and the photograph held inside a rounded plate rather
            than run full bleed under a wash. Nothing here is a text bed, so
            there is no overlay to get the contrast right. */}
        <section className="auth-shell-visual flex flex-col bg-canvas-muted px-6 py-10 sm:px-10 sm:py-14 lg:px-14">
          <div className="mx-auto flex w-full min-h-0 max-w-xl flex-1 flex-col justify-center">
            {copy.eyebrow ? (
              <p className="shrink-0 text-base font-semibold text-accent-700">
                {copy.eyebrow}
              </p>
            ) : null}
            <h1
              className={`shrink-0 text-balance text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl lg:text-5xl lg:leading-[1.08] ${
                copy.eyebrow ? "mt-3" : ""
              }`}
            >
              {withUnbrokenBrand(copy.title)}
            </h1>
            <p className="mt-4 hidden shrink-0 text-lg leading-relaxed text-ink-soft sm:block">
              {copy.description}
            </p>

            {/* The photo is the slack in this column: it takes whatever height
                is left and shrinks on a short screen, so the copy and the
                emergency notice never get pushed out of the locked viewport. */}
            <div className="mt-8 hidden min-h-0 flex-1 overflow-hidden rounded-3xl bg-white lg:block">
              <img
                alt="Balayan Bayview Hospital and Medical Center"
                className="h-full w-full object-cover object-[center_30%]"
                decoding="async"
                src={landingHospitalBg}
              />
            </div>

            {/* Safety copy, so it keeps a panel of its own rather than
                dissolving into the band. Amber icon: this is a warning, and
                warnings stay on the status ramp. */}
            <p className="mt-8 hidden max-w-lg shrink-0 items-start gap-3 rounded-2xl border border-hairline bg-white p-5 text-sm leading-6 text-ink-soft lg:flex">
              <span className="mt-0.5 shrink-0 text-pending-600">
                <AlertIcon />
              </span>
              <span>
                <strong className="font-semibold text-ink">Not for emergencies.</strong>{" "}
                e-OPD is not an emergency service. Go to the nearest emergency department or contact local emergency services.
              </span>
            </p>
          </div>
        </section>

        <section aria-label="Account access" className="auth-shell-form flex justify-center bg-white px-5 py-10 sm:px-10">
          <div className={`my-auto w-full ${isSignup ? "max-w-2xl" : "max-w-md"}`}>
            <Outlet />
          </div>
        </section>
      </div>
      <LegalDocumentModalHost />
    </main>
  );
}
