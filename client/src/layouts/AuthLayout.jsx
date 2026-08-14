import { Link, Outlet, useLocation } from "react-router-dom";

const loginHighlights = [
  "Book your OPD appointment",
  "Track your queue status",
  "Manage your patient visits",
];

const signupPreparation = [
  "Your personal details for hospital records",
  "A reachable contact number",
  "A secure email and password",
];

function CheckItem({ children }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/25 bg-white/15 p-3 text-sm font-black text-white shadow-sm shadow-blue-950/10 backdrop-blur">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white text-xs font-black text-cyan-700">
        {"\u2713"}
      </span>
      <span>{children}</span>
    </div>
  );
}

export function AuthLayout() {
  const { pathname } = useLocation();
  const isSignup = pathname.startsWith("/signup");
  const isPatientRegistration = pathname === "/signup/patient";
  const highlights = isSignup ? signupPreparation : loginHighlights;

  return (
    <main className="min-h-screen overflow-hidden bg-[linear-gradient(rgba(8,145,178,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(8,145,178,0.08)_1px,transparent_1px),linear-gradient(180deg,#c9f4ff_0%,#eaf6ff_55%,#f8fbff_100%)] bg-[length:32px_32px,32px_32px,auto] px-0 py-0 text-slate-950 sm:px-6 sm:py-6 lg:px-8">
      <div className="mx-auto grid min-h-screen max-w-7xl overflow-hidden border border-white/75 bg-white/80 shadow-xl shadow-blue-950/10 backdrop-blur sm:min-h-[calc(100vh-3rem)] sm:rounded-xl lg:grid-cols-[0.95fr_1.05fr]">
        <section className="hidden border-r border-cyan-900/10 bg-gradient-to-br from-cyan-700 via-blue-700 to-emerald-600 p-8 text-white lg:flex lg:flex-col lg:justify-between">
          <div>
            <Link to="/" className="inline-flex items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-white text-2xl font-black text-cyan-700 shadow-lg shadow-blue-950/20 ring-1 ring-white/70">
                +
              </span>
              <span>
                <strong className="block text-2xl font-black tracking-tight text-white">
                  e-OPD
                </strong>
                <span className="block max-w-xs text-sm font-semibold leading-5 text-cyan-50/90">
                  Balayan Bayview Hospital and Medical Center
                </span>
              </span>
            </Link>

            <div className="mt-14 max-w-xl">
              <span className="inline-flex rounded-full border border-white/30 bg-white/15 px-4 py-2 text-xs font-black uppercase tracking-[0.2em] text-white shadow-sm shadow-blue-950/10 backdrop-blur">
                Digital outpatient care
              </span>
              <h1 className="mt-6 text-5xl font-black leading-tight tracking-tight text-white">
                Outpatient care, organized for every role.
              </h1>
              <p className="mt-5 max-w-lg text-lg font-semibold leading-8 text-cyan-50/90">
                Book visits, monitor queue movement, and coordinate hospital teams through
                one clear and secure digital workspace.
              </p>
            </div>
          </div>

          <div className="mt-12 space-y-3">
            {highlights.map((item) => (
              <CheckItem key={item}>{item}</CheckItem>
            ))}
          </div>
        </section>

        <section className="flex min-h-full flex-col bg-[linear-gradient(rgba(8,145,178,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(8,145,178,0.07)_1px,transparent_1px),linear-gradient(180deg,#c9f4ff_0%,#eaf6ff_55%,#f8fbff_100%)] bg-[length:32px_32px,32px_32px,auto]">
          <header className="flex items-center justify-between border-b border-white/75 bg-white/80 px-4 py-4 backdrop-blur sm:px-8 lg:hidden">
            <Link to="/" className="inline-flex items-center gap-3">
              <span className="brand-mark h-11 w-11 text-xl">+</span>
              <span className="min-w-0">
                <strong className="block text-xl text-slate-950">e-OPD</strong>
                <span className="block max-w-[15rem] text-xs leading-4 text-slate-500 sm:max-w-none">
                  Balayan Bayview Hospital and Medical Center
                </span>
              </span>
            </Link>
          </header>

          <div className="flex flex-1 items-start justify-center px-4 py-5 sm:items-center sm:px-8 sm:py-8 lg:px-16">
            <div className={`w-full ${isPatientRegistration ? "max-w-3xl" : "max-w-xl"}`}>
              <div className="surface-card p-4 sm:p-8 lg:p-10">
                <Outlet />
              </div>
              <p className="mt-5 text-center text-xs leading-5 text-slate-500">
                Secure access for authorized hospital users and registered patients.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
