import { Link, Outlet, useLocation } from "react-router-dom";

const loginHighlights = [
  "Guided appointment booking",
  "Live queue visibility",
  "Secure role-based access",
];

const signupPreparation = [
  "Your personal details for hospital records",
  "A reachable contact number",
  "A secure email and password",
];

function CheckItem({ children }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm font-bold text-slate-700 shadow-sm shadow-slate-950/5">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-xs font-black text-emerald-700">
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
    <main className="min-h-screen bg-slate-100 px-4 py-6 text-slate-950 sm:px-6 lg:px-8">
      <div className="mx-auto grid min-h-[calc(100vh-3rem)] max-w-7xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-950/8 lg:grid-cols-[0.95fr_1.05fr]">
        <section className="hidden border-r border-slate-200 bg-slate-50 p-8 lg:flex lg:flex-col lg:justify-between">
          <div>
            <Link to="/" className="inline-flex items-center gap-3">
              <span className="brand-mark h-12 w-12 text-2xl">+</span>
              <span>
                <strong className="block text-2xl font-black tracking-tight text-slate-950">
                  e-OPD
                </strong>
                <span className="text-sm font-semibold text-slate-500">
                  Balayan Bayview Hospital
                </span>
              </span>
            </Link>

            <div className="mt-14 max-w-xl">
              <span className="soft-pill">Digital outpatient care</span>
              <h1 className="mt-6 text-5xl font-black leading-tight tracking-tight text-slate-950">
                Outpatient care, organized for every role.
              </h1>
              <p className="mt-5 max-w-lg text-lg leading-8 text-slate-600">
                Book visits, monitor queue movement, and coordinate hospital teams through
                one clear and secure digital workspace.
              </p>
            </div>
          </div>

          <div className="mt-12 space-y-3">
            {highlights.map((item) => (
              <CheckItem key={item}>{item}</CheckItem>
            ))}
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-900">
              {isSignup
                ? "Patients create personal accounts here. Team accounts are granted internally after verification."
                : "Use the account type assigned by the hospital administrator."}
            </div>
          </div>
        </section>

        <section className="flex min-h-full flex-col bg-white">
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-8 lg:hidden">
            <Link to="/" className="inline-flex items-center gap-3">
              <span className="brand-mark h-11 w-11 text-xl">+</span>
              <span>
                <strong className="block text-xl text-slate-950">e-OPD</strong>
                <span className="text-xs text-slate-500">Balayan Bayview Hospital</span>
              </span>
            </Link>
          </header>

          <div className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8 lg:px-16">
            <div className={`w-full ${isPatientRegistration ? "max-w-3xl" : "max-w-xl"}`}>
              <div className="surface-card p-6 sm:p-8 lg:p-10">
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
