import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { getRoleDashboardPath } from "../utils/auth.js";

const navItems = [
  { label: "Features", href: "#features" },
  { label: "Services", href: "#services" },
  { label: "Process", href: "#process" },
  { label: "About", href: "#about" },
];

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

function DoctorVisual() {
  return (
    <div className="relative min-h-[34rem]">
      <div className="absolute inset-x-4 bottom-0 top-16 rounded-[2rem] bg-cyan-200/45 blur-sm" />
      <div className="absolute inset-x-0 bottom-0 overflow-hidden rounded-[2.5rem] border border-white/75 bg-gradient-to-br from-white/95 via-cyan-50/90 to-blue-100/80 p-6 shadow-2xl shadow-blue-950/10 backdrop-blur">
        <div className="relative h-[30rem] overflow-hidden rounded-[2rem] bg-gradient-to-br from-cyan-50 via-white to-blue-100">
          <div className="orbital-grid absolute inset-0 opacity-80" />
          <div className="absolute left-8 top-8 rounded-2xl border border-white/75 bg-white/75 px-4 py-3 shadow-lg shadow-blue-950/5 backdrop-blur">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
              Smart queue
            </p>
            <p className="mt-1 text-sm font-bold text-slate-600">Live OPD status</p>
          </div>
          <div className="absolute bottom-0 left-1/2 h-[25rem] w-[18rem] -translate-x-1/2 rounded-t-[9rem] bg-gradient-to-b from-slate-200 to-white shadow-inner" />
          <div className="absolute bottom-0 left-1/2 h-[20rem] w-[22rem] -translate-x-1/2 rounded-t-[7rem] bg-gradient-to-b from-cyan-500 to-blue-700" />
          <div className="absolute bottom-20 left-1/2 h-44 w-44 -translate-x-1/2 rounded-full bg-slate-200 ring-[1.4rem] ring-white" />
          <div className="absolute bottom-52 left-1/2 h-28 w-28 -translate-x-1/2 rounded-full bg-[#d8b38c]" />
          <div className="absolute bottom-44 left-1/2 h-16 w-36 -translate-x-1/2 rounded-t-full bg-cyan-950" />
          <div className="absolute bottom-28 left-[42%] h-20 w-3 rounded-full bg-slate-700" />
          <div className="absolute bottom-28 right-[42%] h-20 w-3 rounded-full bg-slate-700" />
          <div className="absolute bottom-[10.5rem] left-[38%] h-7 w-7 rounded-full border-4 border-blue-700 bg-white" />
          <div className="absolute bottom-[10.5rem] right-[38%] h-7 w-7 rounded-full border-4 border-blue-700 bg-white" />
        </div>
      </div>
      <div className="absolute right-0 top-20 rounded-3xl border border-white/75 bg-white/85 p-5 shadow-2xl shadow-blue-950/10 backdrop-blur">
        <p className="text-xs font-semibold text-slate-400">Next available</p>
        <p className="mt-1 font-black text-slate-950">Today, 2:00 PM</p>
        <div className="mt-2 flex items-center gap-1 text-sm font-bold text-amber-500">
          4.9 rating
        </div>
      </div>
      <div className="absolute bottom-12 left-0 rounded-3xl border border-white/75 bg-white/85 p-5 shadow-2xl shadow-blue-950/10 backdrop-blur">
        <p className="text-xs font-semibold text-slate-400">Queue status</p>
        <p className="mt-1 text-2xl font-black text-blue-600">#12</p>
        <p className="text-sm text-slate-500">Now serving</p>
      </div>
    </div>
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const dashboardPath = user ? getRoleDashboardPath(user.role) : null;

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#edf6ff] pt-32 text-slate-950 lg:pt-24">
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute -left-32 top-0 h-96 w-96 rounded-full bg-cyan-300/25 blur-3xl" />
        <div className="absolute right-0 top-16 h-[34rem] w-[34rem] rounded-full bg-blue-500/15 blur-3xl" />
        <div className="orbital-grid absolute inset-x-0 top-0 h-[38rem]" />
      </div>

      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/80 bg-white/90 shadow-lg shadow-blue-950/5 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 sm:px-6 lg:px-8 lg:py-4">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <span className="brand-mark h-11 w-11 shrink-0 text-xl">+</span>
            <span className="min-w-0">
              <span className="block text-lg font-black leading-5 tracking-tight text-slate-950 sm:text-xl">
                e-OPD
              </span>
              <span className="hidden text-xs font-semibold uppercase tracking-[0.18em] text-cyan-700 sm:block">
                Balayan Bayview Hospital and Medical Center
              </span>
            </span>
          </Link>

          <nav
            aria-label="Landing page navigation"
            className="hidden rounded-full border border-slate-200/80 bg-white/75 p-1 shadow-sm shadow-blue-950/5 lg:flex"
          >
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-full px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-cyan-50 hover:text-cyan-700"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {dashboardPath ? (
              <Link to={dashboardPath} className="primary-action px-5 py-2.5 text-sm">
                Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="hidden rounded-xl px-4 py-2.5 text-sm font-black text-slate-700 transition hover:bg-cyan-50 hover:text-cyan-700 sm:inline-flex"
                >
                  Sign In
                </Link>
                <Link
                  to="/signup"
                  className="primary-action hidden px-5 py-2.5 text-sm sm:inline-flex"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>

        <nav
          aria-label="Mobile landing page navigation"
          className="border-t border-slate-200/70 bg-white/80 px-5 py-2 sm:px-6 lg:hidden"
        >
          <div className="flex gap-2 overflow-x-auto">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 shadow-sm shadow-slate-950/5 transition hover:border-cyan-200 hover:bg-cyan-50 hover:text-cyan-700"
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>
      </header>

      <section className="relative">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-14 sm:px-6 lg:grid-cols-[1fr_0.95fr] lg:px-8 lg:py-20">
          <div className="w-full max-w-[21.5rem] min-w-0 sm:max-w-2xl lg:max-w-none">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/80 px-4 py-2 text-sm font-black text-slate-700 shadow-sm shadow-blue-950/5 backdrop-blur">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-lg shadow-emerald-400/40" />
              Live digital outpatient coordination
            </div>

            <h1 className="mt-8 max-w-4xl text-4xl font-black leading-[1.05] tracking-tight text-slate-950 sm:text-6xl lg:text-7xl">
              Balayan Bayview Hospital and Medical Center{" "}
              <span className="bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-700 bg-clip-text text-transparent">
                Online OPD
              </span>
            </h1>

            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">
              The official outpatient portal of Balayan Bayview Hospital and
              Medical Center for booking appointments, following queue updates,
              and managing OPD requests.
            </p>

            <div className="mt-9 flex">
              <Link
                to={dashboardPath ?? "/signup"}
                className="primary-action w-full px-7 py-4 text-center sm:w-auto sm:min-w-52"
              >
                {dashboardPath ? "Open dashboard" : "Book appointment"}
              </Link>
            </div>
          </div>

          <DoctorVisual />
        </div>
      </section>

      <section className="relative mx-auto max-w-7xl px-5 pb-8 sm:px-6 lg:px-8">
        <div className="grid gap-4 md:grid-cols-3">
          <Link
            to="/signup"
            className="rounded-[1.5rem] border border-white/75 bg-white/85 p-5 shadow-xl shadow-blue-950/5 backdrop-blur transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-2xl hover:shadow-blue-950/10"
          >
            <p className="text-sm font-black uppercase tracking-[0.18em] text-cyan-700">
              New patients
            </p>
            <h2 className="mt-2 text-xl font-black text-slate-950">
              Register first
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Create your patient profile so appointment requests can be reviewed
              with the right details.
            </p>
          </Link>

          <Link
            to={dashboardPath ?? "/login"}
            className="rounded-[1.5rem] border border-white/75 bg-white/85 p-5 shadow-xl shadow-blue-950/5 backdrop-blur transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-2xl hover:shadow-blue-950/10"
          >
            <p className="text-sm font-black uppercase tracking-[0.18em] text-blue-700">
              Returning patients
            </p>
            <h2 className="mt-2 text-xl font-black text-slate-950">
              Sign in to continue
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Open your account to view appointments, queue updates, payments,
              and medical requests.
            </p>
          </Link>

          <a
            href="#process"
            className="rounded-[1.5rem] border border-white/75 bg-white/85 p-5 shadow-xl shadow-blue-950/5 backdrop-blur transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-2xl hover:shadow-blue-950/10"
          >
            <p className="text-sm font-black uppercase tracking-[0.18em] text-indigo-700">
              First time here?
            </p>
            <h2 className="mt-2 text-xl font-black text-slate-950">
              Review the OPD flow
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              See what happens after submitting an appointment request.
            </p>
          </a>
        </div>
      </section>

      <section id="features" className="relative mx-auto max-w-7xl scroll-mt-32 px-5 py-16 sm:px-6 lg:scroll-mt-28 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-black uppercase tracking-[0.22em] text-blue-600">
            Features
          </p>
          <h2 className="mt-3 text-4xl font-black tracking-tight text-slate-950">
            Everything your OPD flow needs
          </h2>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {features.map((feature) => (
            <article
              key={feature.title}
              className="group relative overflow-hidden rounded-[1.75rem] border border-white/75 bg-white/80 p-7 shadow-xl shadow-blue-950/5 backdrop-blur-2xl transition hover:-translate-y-1 hover:shadow-2xl hover:shadow-blue-950/10"
            >
              <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-cyan-300/20 blur-2xl transition group-hover:bg-blue-400/25" />
              <div className="relative mb-6 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-cyan-50 to-blue-100 text-sm font-black text-blue-700 ring-1 ring-white/70">
                {feature.icon}
              </div>
              <h3 className="relative text-xl font-black tracking-tight text-slate-950">
                {feature.title}
              </h3>
              <p className="relative mt-3 text-sm leading-6 text-slate-600">
                {feature.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section id="services" className="relative scroll-mt-32 overflow-hidden bg-gradient-to-br from-cyan-700 via-blue-700 to-indigo-700 px-5 py-16 text-white sm:px-6 lg:scroll-mt-28 lg:px-8">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/4 top-0 h-72 w-72 rounded-full bg-cyan-400/20 blur-3xl" />
          <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-blue-600/20 blur-3xl" />
          <div className="orbital-grid absolute inset-0 opacity-45" />
        </div>

        <div className="relative mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.22em] text-blue-300">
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
                className="rounded-2xl border border-white/10 bg-white/10 p-4 font-bold text-slate-100 shadow-sm shadow-cyan-950/10 backdrop-blur transition hover:-translate-y-0.5 hover:border-cyan-300/30 hover:bg-white/15"
              >
                {service}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="process" className="relative mx-auto max-w-7xl scroll-mt-32 px-5 py-16 sm:px-6 lg:scroll-mt-28 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.22em] text-blue-600">
              Process
            </p>
            <h2 className="mt-3 text-4xl font-black tracking-tight text-slate-950">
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
                className="flex gap-5 rounded-[1.5rem] border border-white/75 bg-white/80 p-6 shadow-xl shadow-blue-950/5 backdrop-blur transition hover:-translate-y-0.5 hover:shadow-2xl hover:shadow-blue-950/10"
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-700 text-lg font-black text-white shadow-lg shadow-blue-600/20">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-xl font-black text-slate-950">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {step.description}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="about" className="relative mx-auto max-w-7xl scroll-mt-32 px-5 py-16 sm:px-6 lg:scroll-mt-28 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.22em] text-blue-600">
              About
            </p>
            <h2 className="mt-3 text-4xl font-black tracking-tight text-slate-950">
              Built for Balayan Bayview OPD patients.
            </h2>
            <p className="mt-4 leading-7 text-slate-600">
              Balayan-Batangas Rd, Balayan, Batangas
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[1.5rem] border border-white/75 bg-white/80 p-6 shadow-xl shadow-blue-950/5 backdrop-blur">
              <h3 className="text-lg font-black text-slate-950">Patient-first access</h3>
              <p className="mt-3 text-sm leading-6 text-slate-600">
              e-OPD helps patients register, book appointments, follow queue
              movement, and manage outpatient requests from a single account.
              </p>
            </div>
            <div className="rounded-[1.5rem] border border-white/75 bg-white/80 p-6 shadow-xl shadow-blue-950/5 backdrop-blur">
              <h3 className="text-lg font-black text-slate-950">Hospital coordination</h3>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                The portal connects patient actions with hospital-managed
                schedules, OPD staff verification, doctor availability, and visit
                updates.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="relative mx-auto max-w-7xl px-5 pb-16 sm:px-6 lg:px-8">
        <div className="rounded-[2rem] border border-white/75 bg-white/85 p-6 shadow-xl shadow-blue-950/5 backdrop-blur sm:p-8">
          <div className="grid gap-8 lg:grid-cols-[0.75fr_1.25fr]">
            <div>
              <p className="text-sm font-black uppercase tracking-[0.22em] text-blue-600">
                Before you book
              </p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-slate-950">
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
        <div className="relative overflow-hidden rounded-[2rem] border border-white/20 bg-gradient-to-br from-cyan-600 via-blue-700 to-indigo-800 p-8 text-white shadow-2xl shadow-blue-900/20 sm:p-10 lg:flex lg:items-center lg:justify-between">
          <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-white/15 blur-3xl" />
          <div className="pointer-events-none orbital-grid absolute inset-0 opacity-35" />
          <div className="relative">
            <h2 className="text-3xl font-black tracking-tight">
              Start your outpatient appointment online.
            </h2>
            <p className="mt-3 max-w-2xl text-blue-50">
              Register as a patient or sign in to book and manage your Balayan
              Bayview OPD visit.
            </p>
          </div>
          <div className="relative mt-6 flex flex-col gap-3 sm:flex-row lg:mt-0">
            <Link
              to="/signup"
              className="rounded-2xl bg-white px-6 py-3 text-center font-black text-blue-700 shadow-lg shadow-blue-950/10 transition hover:-translate-y-0.5"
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

      <footer className="border-t border-white/70 bg-white/75 px-5 py-6 text-center text-sm text-slate-500 backdrop-blur-2xl">
        Copyright 2026 Balayan Bayview Hospital and Medical Center e-OPD. Secure outpatient appointment management.
      </footer>
    </main>
  );
}
