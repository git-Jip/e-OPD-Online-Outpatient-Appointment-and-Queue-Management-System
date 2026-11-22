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
      "Register once, then use your account to book appointments and follow your outpatient visit.",
  },
  security: {
    eyebrow: "Password and Security",
    title: "Protect your e-OPD account",
    description:
      "Complete the requested security step before continuing to your hospital workspace.",
  },
  recovery: {
    eyebrow: "Account recovery",
    title: "Get back into your e-OPD account",
    description: "Choose an available sign-in method or request a password reset link by email.",
  },
  mfaSetup: {
    eyebrow: "Two-step verification setup",
    title: "Connect your authenticator app",
    description:
      "This step does not send a Gmail code. Enter the six-digit code shown in the authenticator app you connected to e-OPD.",
  },
  personnelSetup: {
    eyebrow: "Personnel account setup",
    title: "Create your e-OPD password",
    description:
      "Finish setting up your hospital account, then connect your authenticator app.",
  },
  patientSetup: {
    eyebrow: "Patient account setup",
    title: "Create your e-OPD password",
    description: "Set up your account to access your hospital visits and patient services.",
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

export function AuthLayout() {
  const { pathname } = useLocation();
  const isSignup = pathname.startsWith("/signup");
  let copy = pageCopy.security;
  if (isSignup) copy = pageCopy.signup;
  else if (pathname.startsWith("/forgot-password")) copy = pageCopy.recovery;
  else if (pathname.startsWith("/personnel/setup-password")) copy = pageCopy.personnelSetup;
  else if (pathname.startsWith("/patient/setup-password")) copy = pageCopy.patientSetup;
  else if (pathname.startsWith("/login")) copy = pageCopy.login;
  else if (pathname.startsWith("/tasks/setup-mfa") ||
      pathname.startsWith("/account/mfa-enrollment")) copy = pageCopy.mfaSetup;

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
                is left and shrinks on a short screen without pushing the copy
                out of the locked viewport. */}
            <div className="mt-8 hidden min-h-0 flex-1 overflow-hidden rounded-3xl bg-white lg:block">
              <img
                alt="Balayan Bayview Hospital and Medical Center"
                className="h-full w-full object-cover object-[center_30%]"
                decoding="async"
                src={landingHospitalBg}
              />
            </div>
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
