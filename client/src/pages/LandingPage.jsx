import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { getRoleDashboardPath } from "../utils/auth.js";
import landingHospitalBg from "../assets/landing-hospital-bg.webp";
import { PublicNavbar } from "../components/navigation/PublicNavbar.jsx";

const features = [
  {
    title: "Online booking",
    icon: "01",
    description:
      "Patients can request OPD appointments without waiting in line for basic scheduling.",
  },
  {
    title: "Queue tracking",
    icon: "02",
    description:
      "Real-time queue visibility helps patients and staff stay coordinated throughout the visit.",
  },
  {
    title: "Prioritization",
    icon: "03",
    description:
      "Priority tagging helps staff identify qualified priority patients and urgent OPD visits faster.",
  },
];

const services = [
  "Patient registration",
  "Book appointment",
  "Doctor availability",
  "Queue status tracking",
  "Payment status",
  "Medical requests",
];

const steps = [
  {
    title: "Submit your appointment request",
    description:
      "Register or sign in, choose your patient details, and send your preferred OPD schedule.",
  },
  {
    title: "Wait for hospital confirmation",
    description:
      "The hospital team reviews your request, doctor availability, and visit details.",
  },
  {
    title: "Receive queue and visit updates",
    description:
      "After confirmation, use your account to follow queue movement, payments, and requests.",
  },
];

export function LandingPage() {
  const { user } = useAuth();
  const dashboardPath = user ? getRoleDashboardPath(user.role) : null;

  return (
    <main className="min-h-screen overflow-x-hidden bg-white text-ink">
      <PublicNavbar variant="overlay" />

      <section
        className="landing-hero relative isolate overflow-hidden bg-hero"
      >
        <img
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover object-[center_35%]"
          decoding="async"
          fetchPriority="high"
          height="1083"
          src={landingHospitalBg}
          width="1452"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-hero/80 via-hero/50 to-hero/10" />

        <div className="public-header-offset relative mx-auto max-w-7xl px-4 pb-12 sm:px-6 sm:pb-24 lg:px-8 lg:pb-32">
          <div className="w-full max-w-[22rem] min-w-0 sm:max-w-2xl lg:max-w-none">
            <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3 py-2 text-xs font-black text-white shadow-sm shadow-brand-deep-950/10 backdrop-blur sm:px-4 sm:text-sm">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-success-400 shadow-lg shadow-success-400/40" />
              <span className="min-w-0 leading-5">
                Live digital outpatient coordination
              </span>
            </div>

            <h1 className="mt-6 max-w-5xl text-[clamp(2rem,9.5vw,2.25rem)] font-black leading-[1.08] tracking-tight text-white drop-shadow-sm sm:mt-7 sm:text-5xl sm:leading-[1.05] lg:text-7xl">
              Balayan Bayview Hospital and Medical Center{" "}
              <span className="text-brand-200">
                Online OPD
              </span>
            </h1>

            <p className="mt-5 max-w-2xl text-base font-semibold leading-6 text-brand-50/95 sm:text-lg sm:leading-8">
              The official outpatient portal of Balayan Bayview Hospital and
              Medical Center for booking appointments, following queue updates,
              and managing OPD requests.
            </p>

            <div className="mt-6 flex sm:mt-7">
              <Link
                to={dashboardPath ?? "/signup"}
                className="primary-action w-full px-7 py-4 text-center sm:w-auto sm:min-w-52"
              >
                {dashboardPath ? "Open dashboard" : "Book appointment"}
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="relative z-10">
        <div className="mx-auto max-w-7xl px-5 py-12 sm:px-6 lg:px-8">
          <div className="grid gap-4 md:grid-cols-3">
            <Link
              to="/signup"
              className="rounded-[1.5rem] border border-white/80 bg-white/95 p-5 shadow-xl shadow-brand-deep-950/10 backdrop-blur transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-2xl hover:shadow-brand-deep-950/15"
            >
              <p className="text-sm font-black uppercase tracking-[0.18em] text-accent-700">
                New patients
              </p>
              <h2 className="mt-2 text-xl font-black text-ink">
                Register first
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Create your patient profile so appointment requests can be
                reviewed with the right details.
              </p>
            </Link>

            <Link
              to={dashboardPath ?? "/login"}
              className="rounded-[1.5rem] border border-white/80 bg-white/95 p-5 shadow-xl shadow-brand-deep-950/10 backdrop-blur transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-2xl hover:shadow-brand-deep-950/15"
            >
              <p className="text-sm font-black uppercase tracking-[0.18em] text-brand-deep-700">
                Returning patients
              </p>
              <h2 className="mt-2 text-xl font-black text-ink">
                Sign in to continue
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Open your account to view appointments, queue updates, payments,
                and medical requests.
              </p>
            </Link>

            <a
              href="#process"
              className="rounded-[1.5rem] border border-white/80 bg-white/95 p-5 shadow-xl shadow-brand-deep-950/10 backdrop-blur transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-2xl hover:shadow-brand-deep-950/15"
            >
              <p className="text-sm font-black uppercase tracking-[0.18em] text-brand-deep-700">
                First time here?
              </p>
              <h2 className="mt-2 text-xl font-black text-ink">
                Review the OPD flow
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                See what happens after submitting an appointment request.
              </p>
            </a>
          </div>
        </div>
      </section>

      <section id="features" className="public-anchor-offset relative mx-auto max-w-7xl px-5 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-deep-600">
            Features
          </p>
          <h2 className="mt-3 text-4xl font-black tracking-tight text-ink">
            Everything your OPD flow needs
          </h2>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {features.map((feature) => (
            <article
              key={feature.title}
              className="group relative overflow-hidden rounded-[1.75rem] border border-white/75 bg-white/80 p-7 shadow-xl shadow-brand-deep-950/5 backdrop-blur-2xl transition hover:-translate-y-1 hover:shadow-2xl hover:shadow-brand-deep-950/10"
            >
              <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-brand-300/20 blur-2xl transition group-hover:bg-brand-deep-400/25" />
              <div className="relative mb-6 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-50 to-brand-deep-100 text-sm font-black text-brand-deep-700 ring-1 ring-white/70">
                {feature.icon}
              </div>
              <h3 className="relative text-xl font-black tracking-tight text-ink">
                {feature.title}
              </h3>
              <p className="relative mt-3 text-sm leading-6 text-slate-600">
                {feature.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section id="services" className="public-anchor-offset relative overflow-hidden bg-gradient-to-br from-brand-700 via-brand-deep-700 to-brand-deep-900 px-5 py-16 text-white sm:px-6 lg:px-8">
        <div className="pointer-events-none absolute inset-0">
          <div className="orbital-grid absolute inset-0 opacity-45" />
        </div>

        <div className="relative mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-deep-300">
              Services
            </p>
            <h2 className="mt-3 text-4xl font-black tracking-tight">
              Patient services in one place.
            </h2>
            <p className="mt-4 leading-7 text-slate-300">
              e-OPD brings registration, booking, queue updates, payment status,
              and medical requests into one patient portal.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {services.map((service) => (
              <div
                key={service}
                className="rounded-2xl border border-white/10 bg-white/10 p-4 font-bold text-slate-100 shadow-sm shadow-brand-950/10 backdrop-blur transition hover:-translate-y-0.5 hover:border-brand-300/30 hover:bg-white/15"
              >
                {service}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="process" className="public-anchor-offset relative mx-auto max-w-7xl px-5 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-deep-600">
              Process
            </p>
            <h2 className="mt-3 text-4xl font-black tracking-tight text-ink">
              What happens after you book
            </h2>
            <p className="mt-4 leading-7 text-slate-600">
              The process is designed so patients know the next step after every
              appointment request.
            </p>
          </div>

          <div className="grid gap-5">
            {steps.map((step, index) => (
              <article
                key={step.title}
                className="flex gap-5 rounded-[1.5rem] border border-white/75 bg-white/80 p-6 shadow-xl shadow-brand-deep-950/5 backdrop-blur transition hover:-translate-y-0.5 hover:shadow-2xl hover:shadow-brand-deep-950/10"
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-deep-700 text-lg font-black text-white shadow-lg shadow-brand-deep-600/20">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-xl font-black text-ink">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {step.description}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="about" className="public-anchor-offset relative mx-auto max-w-7xl px-5 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-deep-600">
              About
            </p>
            <h2 className="mt-3 text-4xl font-black tracking-tight text-ink">
              Built for Balayan Bayview OPD patients.
            </h2>
            <p className="mt-4 leading-7 text-slate-600">
              Balayan-Batangas Rd, Balayan, Batangas
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[1.5rem] border border-white/75 bg-white/80 p-6 shadow-xl shadow-brand-deep-950/5 backdrop-blur">
              <h3 className="text-lg font-black text-ink">Patient-first access</h3>
              <p className="mt-3 text-sm leading-6 text-slate-600">
              e-OPD helps patients register, book appointments, follow queue
              movement, and manage outpatient requests from a single account.
              </p>
            </div>
            <div className="rounded-[1.5rem] border border-white/75 bg-white/80 p-6 shadow-xl shadow-brand-deep-950/5 backdrop-blur">
              <h3 className="text-lg font-black text-ink">Hospital coordination</h3>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                The portal connects patient actions with hospital-managed
                schedules, secretary payment verification, doctor availability, and visit
                updates.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="relative mx-auto max-w-7xl px-5 pb-16 sm:px-6 lg:px-8">
        <div className="rounded-[2rem] border border-white/75 bg-white/85 p-6 shadow-xl shadow-brand-deep-950/5 backdrop-blur sm:p-8">
          <div className="grid gap-8 lg:grid-cols-[0.75fr_1.25fr]">
            <div>
              <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-deep-600">
                Before you book
              </p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-ink">
                Prepare the details patients usually need.
              </h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {[
                "Use an active contact number for updates.",
                "Prepare your patient information and valid ID.",
                "Bring priority documents if you qualify.",
                "Review your appointment details before submitting.",
              ].map((item) => (
                <div
                  key={item}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm font-semibold leading-6 text-slate-700"
                >
                  {item}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="relative mx-auto max-w-7xl px-5 pb-16 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-[2rem] border border-white/20 bg-gradient-to-br from-brand-600 via-brand-deep-700 to-brand-deep-900 p-8 text-white shadow-2xl shadow-brand-deep-900/20 sm:p-10 lg:flex lg:items-center lg:justify-between">
          <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-white/15 blur-3xl" />
          <div className="pointer-events-none orbital-grid absolute inset-0 opacity-35" />
          <div className="relative">
            <h2 className="text-3xl font-black tracking-tight">
              Start your outpatient appointment online.
            </h2>
            <p className="mt-3 max-w-2xl text-brand-deep-50">
              Register as a patient or sign in to book and manage your Balayan
              Bayview OPD visit.
            </p>
          </div>
          <div className="relative mt-6 flex flex-col gap-3 sm:flex-row lg:mt-0">
            <Link
              to="/signup"
              className="rounded-2xl bg-white px-6 py-3 text-center font-black text-brand-deep-700 shadow-lg shadow-brand-deep-950/10 transition hover:-translate-y-0.5"
            >
              Register now
            </Link>
            <Link
              to="/login"
              className="rounded-2xl border border-white/30 bg-white/10 px-6 py-3 text-center font-black text-white backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/15"
            >
              Sign in
            </Link>
          </div>
        </div>
      </section>

      <footer className="safe-area-footer border-t border-white/70 bg-white/75 px-5 py-6 text-center text-sm text-slate-500 backdrop-blur-2xl">
        <p>Copyright 2026 Balayan Bayview Hospital and Medical Center e-OPD. Secure outpatient appointment management.</p>
        <nav aria-label="Legal" className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-2">
          <Link className="font-bold text-slate-600 hover:text-brand-800" to="/terms">Terms and Conditions</Link>
          <Link className="font-bold text-slate-600 hover:text-brand-800" to="/privacy">Privacy Notice</Link>
        </nav>
      </footer>
    </main>
  );
}
