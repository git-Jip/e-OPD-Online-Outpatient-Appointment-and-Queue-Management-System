import { Link } from "react-router-dom";
import { HospitalLogo } from "../components/common/HospitalLogo.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { getRoleDashboardPath } from "../utils/auth.js";
import landingHospitalBg from "../assets/landing-hospital-bg.webp";
import { PublicNavbar } from "../components/navigation/PublicNavbar.jsx";

/* Layout contract for this page, so a later edit does not drift back:
 *
 *   background  white and #f5f5f7 only. Neither green nor orange is ever a
 *               field colour -- they are type, marks and controls. The hero is
 *               white with the photograph held inside a rounded plate, rather
 *               than the photograph running full bleed under a green wash.
 *   colour      ORANGE is action and emphasis: the primary control, the phrase
 *               the headline turns on, section eyebrows, step numerals.
 *               GREEN is affirmation and support: the live dot, the ticks, the
 *               returning-patient path, hover edges.
 *   structure   image-led. Photographs carry the page; boxed cards are gone
 *               except where a panel genuinely groups two things.
 *   rhythm      py-20 sm:py-28 on every section
 *   width       max-w-7xl, px-5 sm:px-6 lg:px-8
 *   gutters     media grids gap-8, column splits gap-12
 *   type        Apple weights -- semibold tops out the scale, never black.
 *               Headlines carry tracking-tight; nothing is letterspaced caps.
 *   depth       flat. Separation comes from the white/#f5f5f7 alternation, not
 *               from shadows or borders.
 *
 * No gradients anywhere on this page.
 */

/* PLACEHOLDER PHOTOGRAPHY. These are Unsplash CDN URLs standing in until the
   hospital supplies its own images -- swap `src` here and nothing else changes.
   Every URL was checked for a 200 before being committed. They are external, so
   the page depends on images.unsplash.com being reachable; that is acceptable
   for placeholders and is the main reason to replace them before launch. */
const CDN = "https://images.unsplash.com";
const shot = (id, w = 1200) =>
  `${CDN}/photo-${id}?auto=format&fit=crop&w=${w}&q=80`;

const features = [
  {
    title: "Online booking",
    description:
      "Request an OPD appointment without queueing at the counter for basic scheduling.",
    image: shot("1512941937669-90a1b58e7e9c", 800),
    alt: "A patient booking an appointment on a mobile phone",
  },
  {
    title: "Queue tracking",
    description:
      "Live queue visibility keeps patients and staff coordinated throughout the visit.",
    image: shot("1519494026892-80bbd2d6fd0d", 800),
    alt: "An outpatient waiting area inside a hospital",
  },
  {
    title: "Prioritization",
    description:
      "Priority tagging helps staff identify qualified priority patients and urgent visits faster.",
    image: shot("1576091160550-2173dba999ef", 800),
    alt: "A clinician reviewing patient details with a colleague",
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
      "After confirmation, follow queue movement, payments, and requests from your account.",
  },
];

const preparation = [
  "Use an active contact number for updates.",
  "Prepare your patient information and valid ID.",
  "Bring priority documents if you qualify.",
  "Review your appointment details before submitting.",
];

const section = "px-5 py-20 sm:px-6 sm:py-28 lg:px-8";
const shell = "mx-auto max-w-7xl";
const eyebrow = "text-base font-semibold text-accent-700";
const heading =
  "mt-3 text-4xl font-semibold tracking-tight text-ink sm:text-5xl";
const lede = "mt-4 text-lg leading-relaxed text-ink-soft";
const plate = "overflow-hidden rounded-3xl bg-canvas-muted";

function Tick() {
  return (
    <svg
      aria-hidden="true"
      className="mt-1 h-5 w-5 shrink-0 text-brand-600"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      viewBox="0 0 24 24"
    >
      <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const dashboardPath = user ? getRoleDashboardPath(user.role) : null;

  return (
    <main className="landing-page min-h-screen overflow-x-hidden bg-white text-ink">
      {/* Solid from first paint: the hero is white, so a transparent bar would
          have nothing to sit against and the links would vanish. */}
      <PublicNavbar />

      <section className={`public-header-offset ${section}`}>
        <div
          className={`${shell} grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]`}
        >
          <div>
            <h1 className="text-[2.5rem] font-semibold leading-[1.05] tracking-tight text-ink sm:text-6xl lg:text-7xl">
              Balayan Bayview Hospital{" "}
              <span className="text-accent-600">Online OPD</span>
            </h1>

            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-soft sm:text-xl">
              The official outpatient portal for booking appointments, following
              queue updates, and managing OPD requests.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                to={dashboardPath ?? "/signup"}
                className="landing-cta text-center"
              >
                {dashboardPath ? "Open dashboard" : "Book appointment"}
              </Link>
              <a href="#process" className="landing-secondary text-center">
                See how it works
              </a>
            </div>
          </div>

          {/* The hospital's own photograph, held as an object on a white page
              rather than run full bleed under a wash. That is what removes the
              need for any overlay at all. */}
          <div className={plate}>
            <img
              alt="Balayan Bayview Hospital and Medical Center"
              className="h-full max-h-[34rem] w-full object-cover object-[center_35%]"
              decoding="async"
              fetchPriority="high"
              height="1083"
              src={landingHospitalBg}
              width="1452"
            />
          </div>
        </div>
      </section>

      <section id="features" className={`public-anchor-offset ${section}`}>
        <div className={shell}>
          <div className="max-w-2xl">
            <p className={eyebrow}>Features</p>
            <h2 className={heading}>Everything your OPD flow needs</h2>
          </div>

          <div className="mt-14 grid gap-8 md:grid-cols-3">
            {features.map((feature) => (
              <article key={feature.title}>
                <div className={`${plate} aspect-[4/3]`}>
                  <img
                    alt={feature.alt}
                    className="h-full w-full object-cover"
                    decoding="async"
                    loading="lazy"
                    src={feature.image}
                  />
                </div>
                <h3 className="mt-6 text-xl font-semibold tracking-tight text-ink">
                  {feature.title}
                </h3>
                <p className="mt-2 leading-relaxed text-ink-soft">
                  {feature.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section
        id="services"
        className={`public-anchor-offset bg-canvas-muted ${section}`}
      >
        <div className={`${shell} grid items-center gap-12 lg:grid-cols-2`}>
          <div className={`${plate} order-last bg-white lg:order-first`}>
            <img
              alt="Hospital staff coordinating outpatient services at a counter"
              className="aspect-[5/4] w-full object-cover"
              decoding="async"
              loading="lazy"
              src={shot("1551190822-a9333d879b1f")}
            />
          </div>

          <div>
            <p className={eyebrow}>Services</p>
            <h2 className={heading}>Patient services in one place.</h2>
            <p className={lede}>
              e-OPD brings registration, booking, queue updates, payment status,
              and medical requests into one patient portal.
            </p>

            <div className="mt-8 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {services.map((service) => (
                <div key={service} className="flex items-start gap-3">
                  <Tick />
                  <span className="text-lg text-ink">{service}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="process" className={`public-anchor-offset ${section}`}>
        <div className={`${shell} grid gap-12 lg:grid-cols-[0.8fr_1.2fr]`}>
          <div>
            <p className={eyebrow}>Process</p>
            <h2 className={heading}>What happens after you book</h2>
            <p className={lede}>
              The process is designed so patients know the next step after every
              appointment request.
            </p>
          </div>

          {/* Plain numbered rows separated by rules, not three more boxes. */}
          <ol className="divide-y divide-hairline">
            {steps.map((step, index) => (
              <li key={step.title} className="flex gap-6 py-6 first:pt-0">
                <span className="text-2xl font-semibold tracking-tight text-accent-600">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-xl font-semibold tracking-tight text-ink">
                    {step.title}
                  </h3>
                  <p className="mt-2 leading-relaxed text-ink-soft">
                    {step.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        id="about"
        className={`public-anchor-offset bg-canvas-muted ${section}`}
      >
        <div className={`${shell} grid items-center gap-12 lg:grid-cols-2`}>
          <div>
            <p className={eyebrow}>About</p>
            <h2 className={heading}>Built for Balayan Bayview OPD patients.</h2>
            <p className={lede}>
              e-OPD connects patient actions with hospital-managed schedules,
              payment verification, doctor availability, and visit updates.
            </p>
            <p className="mt-4 text-lg text-ink-soft">
              Balayan-Batangas Rd, Balayan, Batangas
            </p>

            <HospitalLogo className="mt-8 max-w-xs" />
          </div>

          <div className={`${plate} bg-white`}>
            <img
              alt="A hospital corridor leading to the outpatient department"
              className="aspect-[5/4] w-full object-cover"
              decoding="async"
              loading="lazy"
              src={shot("1587351021759-3e566b6af7cc")}
            />
          </div>
        </div>
      </section>

      <section className={section}>
        <div className={`${shell} grid gap-12 lg:grid-cols-[0.75fr_1.25fr]`}>
          <div>
            <p className={eyebrow}>Before you book</p>
            <h2 className={heading}>
              Prepare the details patients usually need.
            </h2>
          </div>

          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {preparation.map((item) => (
              <div key={item} className="flex items-start gap-3">
                <Tick />
                <span className="text-lg leading-relaxed text-ink">{item}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={`bg-canvas-muted ${section}`}>
        <div className={`${shell} text-center`}>
          <h2 className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
            Start your outpatient appointment online.
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-ink-soft">
            Register as a patient or sign in to book and manage your Balayan
            Bayview OPD visit.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/signup" className="landing-cta text-center">
              Register now
            </Link>
            <Link to="/login" className="landing-secondary text-center">
              Sign in
            </Link>
          </div>
        </div>
      </section>

      <footer className="safe-area-footer border-t border-hairline bg-white px-5 py-10 text-center text-sm text-ink-soft sm:px-6 lg:px-8">
        <p>
          Copyright 2026 Balayan Bayview Hospital and Medical Center e-OPD.
          Secure outpatient appointment management.
        </p>
        <nav
          aria-label="Legal"
          className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2"
        >
          <Link
            className="font-medium text-ink hover:text-accent-700"
            to="/terms"
          >
            Terms and Conditions
          </Link>
          <Link
            className="font-medium text-ink hover:text-accent-700"
            to="/privacy"
          >
            Privacy Notice
          </Link>
        </nav>
      </footer>
    </main>
  );
}
