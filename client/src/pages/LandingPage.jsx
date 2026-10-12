import { Link } from "react-router-dom";
import { HospitalLogo } from "../components/common/HospitalLogo.jsx";
import { LineIcon } from "../components/navigation/LineIcon.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { getRoleDashboardPath } from "../utils/auth.js";
import landingHospitalBg from "../assets/landing-hospital-bg.webp";
import { PublicNavbar } from "../components/navigation/PublicNavbar.jsx";

/* Layout contract for this page, so a later edit does not drift back:
 *
 *   purpose     a portal entrance, not a brochure. The only public routes are
 *               /, /terms and /privacy (App.jsx), so this page has exactly two
 *               doors -- Book appointment and Sign in -- and everything below
 *               them is orientation for someone who has not walked through one
 *               yet. Four sections, not seven.
 *   background  white and #f5f5f7 only, alternating. Neither green nor orange
 *               is ever a field colour -- they are type, marks and controls.
 *   colour      ORANGE is action and emphasis: the primary control, the phrase
 *               the headline turns on, section eyebrows, step numerals.
 *               GREEN is affirmation and support: the ticks.
 *               Tile icons are deliberately NEUTRAL ink, not orange: six
 *               orange glyphs would spend the accent that belongs to the one
 *               control the page exists to be clicked.
 *   composition ASYMMETRIC HERO over CENTRED sections. The hero is a 1.2fr/1fr
 *               split -- text left, photograph right and bleeding off the right
 *               edge -- because a centred hero is the safest possible
 *               composition and reads as symmetrical rather than composed. The
 *               three sections below stay centred on their own measure: the
 *               hero carries the tension, the content below stays calm. Bodies
 *               that sit beside a glyph -- tile copy and the tick rows -- stay
 *               left-aligned, because centred text next to a mark reads as
 *               broken alignment.
 *   structure   action-led. The hero is headline, one line of copy, both doors,
 *               with the photograph beside them rather than above them. The
 *               capability section is a bento of WHITE tiles on the #f5f5f7
 *               band: the value gap is the separation, so the tiles carry no
 *               shadow and no border. A tile that needs a shadow on this
 *               palette has the wrong fill. ONE photograph, the hospital's own:
 *               a design that needs six photos the hospital does not have is a
 *               design that ships looking like a template. No stock
 *               placeholders, no external image host.
 *   rhythm      py-20 sm:py-28 on every section
 *   width       max-w-7xl, px-5 sm:px-6 lg:px-8
 *   gutters     tile grid gap-6 (the tiles carry their own p-8), column splits
 *               gap-10
 *   type        Apple weights -- semibold tops out the scale, never black.
 *               Headlines carry tracking-tight; nothing is letterspaced caps.
 *   depth       flat. Separation comes from the white/#f5f5f7 alternation, not
 *               from shadows or borders.
 *
 * The second door is `Sign in`, lower-case `i`. tests/e2e/auth-smoke.spec.js
 * matches the navbar's `Sign In` with `exact: true`; capitalising this one
 * makes that selector match two links and fail on strict mode.
 *
 * Every rule above is a Tailwind utility. client/src/styles.css is NOT touched
 * by this page's design -- that is what keeps the other six modules provably
 * unaffected.
 *
 * No gradients anywhere on this page.
 */

/* The nine items the old `features` and `services` arrays carried, merged into
   THREE tiles grouped by stage of the visit. Six equal tiles read as a feature
   dump: every capability claimed the same weight, so none had any.

   Fewer tiles must not mean less content -- AC5 requires the features and
   services content to be present -- so every one of the nine survives inside
   one of these three, and none appears twice:

     Book your visit    <- patient registration, online booking,
                           book appointment, doctor availability
     Follow your queue  <- queue tracking, queue status tracking, prioritization
     Pay and collect    <- payment status, medical requests

   Wording for the items that were bare labels comes from
   docs/proposed-project.md:111, the scope of record for what a patient can
   actually do here. Every `icon` already exists in LineIcon. */
const capabilities = [
  {
    title: "Book your visit",
    icon: "calendar",
    description:
      "Create a patient account, see which OPD doctors are available, and request an appointment without queueing at the counter.",
  },
  {
    title: "Follow your queue",
    icon: "queue",
    description:
      "Live queue visibility keeps patients and staff coordinated, and priority tagging helps staff identify qualified priority patients faster.",
  },
  {
    title: "Pay and collect",
    icon: "payment",
    description:
      "Follow the payment status of a visit, settle existing charges, and submit medical document requests until the hospital releases them.",
  },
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

/* py-14 at base, not py-20: 80px of bottom padding on an 844px phone is 9% of
   the screen spent on nothing, and it is paid four times down the page. The
   sm: value is D14's Apple rhythm and is untouched. */
const section = "px-5 py-14 sm:px-6 sm:py-28 lg:px-8";
const shell = "mx-auto max-w-7xl";
const eyebrow = "text-base font-semibold text-accent-700";
const heading =
  "mt-3 text-4xl font-semibold tracking-tight text-ink sm:text-5xl";
const lede = "mt-4 text-lg leading-relaxed text-ink-soft";

/* Centring is applied here, at the heading block, rather than by editing
   `eyebrow` / `heading` / `lede`. Those three are shared by all four sections,
   and alignment is a property of the block, not of the type. */
const headingBlock = "mx-auto max-w-2xl text-center";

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
        {/* minmax(0,...) on both tracks, not a bare 1.2fr_1fr: an `fr` track
            carries an automatic min-content floor, so the 50vw photo below
            would GROW its track to fit rather than overflow it -- which
            squeezes the text column and produces no bleed at all. Measured:
            the tracks resolved to 521px/640px before this was fixed. */}
        <div
          className={`${shell} grid items-center gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]`}
        >
          <div>
            {/* The hospital's full registered name, not a shortened form.
                It is long, so the type steps down from the earlier sm:text-6xl:
                at 60px in this 55% column the full name plus "Online OPD" runs
                to five lines and pushes both doors under the fold, which AC2
                forbids. Re-measure at 1280x720 before changing this size. */}
            <h1 className="text-[2rem] font-semibold leading-[1.08] tracking-tight text-ink sm:text-[2.75rem] lg:text-5xl">
              Balayan Bayview Hospital and Medical Center{" "}
              <span className="text-accent-600">Online OPD</span>
            </h1>

            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-soft sm:text-xl">
              The official outpatient portal for booking appointments, following
              queue updates, and managing OPD requests.
            </p>

            {/* Both doors, same geometry: .landing-cta and .landing-secondary
                share rounded-full px-6 py-3 font-semibold, so the fill
                difference reads as role rather than priority. A returning
                patient checking a queue or a bill is the most frequent visitor
                here and needs the same size door every time. */}
            {/* flex-wrap, not flex-col-then-row: at 390px the pair measures
                about 292px against a 350px column and sits on one line, which
                is the difference between a designed control row and two
                full-width slabs. At the supported 320px minimum
                (styles.css:501) the column is 280px and they wrap gracefully
                rather than overflowing. */}
            <div className="mt-8 flex flex-wrap gap-3">
              {dashboardPath ? (
                <Link to={dashboardPath} className="landing-cta text-center">
                  Open dashboard
                </Link>
              ) : (
                <>
                  <Link to="/signup" className="landing-cta text-center">
                    Book appointment
                  </Link>
                  <Link to="/login" className="landing-secondary text-center">
                    Sign in
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* The one element on this page that leaves the container. 50vw from
              a column that always starts right of centre runs past the viewport
              edge at every width from lg up -- a fixed negative margin would
              only bleed at one. `main` carries overflow-x-hidden, which is what
              turns the overspill into a bleed instead of a scrollbar. The right
              corners are square because a rounded edge would contradict the
              idea that the photograph continues past the page.

              It bleeds at the small end too, by a different mechanism: below
              `sm` it runs edge to edge on negative margins that cancel the
              section's px-5, with square corners. Everything else on the page
              keeps its 20px gutter, and that contrast is what makes the
              photograph read as deliberate rather than mis-sized. Between `sm`
              and `lg` it is an ordinary rounded plate under the doors. */}
          <div className="-mx-5 overflow-hidden bg-canvas-muted sm:mx-0 sm:rounded-3xl lg:w-[50vw] lg:max-w-none lg:rounded-r-none">
            <img
              alt="Balayan Bayview Hospital and Medical Center"
              className="h-56 w-full object-cover object-[center_35%] sm:h-72 lg:h-[26rem]"
              decoding="async"
              fetchPriority="high"
              height="1083"
              src={landingHospitalBg}
              width="1452"
            />
          </div>
        </div>
      </section>

      <section
        id="what-you-can-do"
        className={`public-anchor-offset bg-canvas-muted ${section}`}
      >
        <div className={shell}>
          <div className={headingBlock}>
            <p className={eyebrow}>What you can do here</p>
            <h2 className={heading}>Patient services in one place.</h2>
            <p className={lede}>
              e-OPD brings registration, booking, queue updates, payment status,
              and medical requests into one patient portal.
            </p>
          </div>

          {/* White tiles on the grey band. The icon sits in its own #f5f5f7
              chip, which gives the glyph a home and adds a second depth level
              without reaching for a shadow. Tile copy stays left-aligned. */}
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {capabilities.map((capability) => (
              <article
                key={capability.title}
                className="rounded-3xl bg-white p-6 sm:p-8"
              >
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-canvas-muted text-ink">
                  <LineIcon name={capability.icon} className="h-6 w-6" />
                </span>
                <h3 className="mt-6 text-xl font-semibold tracking-tight text-ink">
                  {capability.title}
                </h3>
                <p className="mt-2 leading-relaxed text-ink-soft">
                  {capability.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className={`public-anchor-offset ${section}`}>
        <div className={shell}>
          <div className={headingBlock}>
            <p className={eyebrow}>How it works</p>
            <h2 className={heading}>What happens after you book</h2>
            <p className={lede}>
              The process is designed so patients know the next step after every
              appointment request.
            </p>
          </div>

          {/* Three up, each centred under its own numeral. The divide-y rules
              are gone: a rule between columns reads as a table. */}
          <ol className="mt-14 grid gap-10 sm:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step.title} className="text-center">
                <span className="text-2xl font-semibold tracking-tight text-accent-600">
                  {index + 1}
                </span>
                <h3 className="mt-3 text-xl font-semibold tracking-tight text-ink">
                  {step.title}
                </h3>
                <p className="mt-2 leading-relaxed text-ink-soft">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        id="before-you-visit"
        className={`public-anchor-offset bg-canvas-muted ${section}`}
      >
        <div className={shell}>
          <div className={headingBlock}>
            <p className={eyebrow}>Before you visit</p>
            <h2 className={heading}>
              Prepare the details patients usually need.
            </h2>
          </div>

          {/* Centred column, left-aligned rows: a tick beside centred text
              reads as broken alignment. */}
          <div className="mx-auto mt-14 grid max-w-3xl gap-x-8 gap-y-5 text-left sm:grid-cols-2">
            {preparation.map((item) => (
              <div key={item} className="flex items-start gap-3">
                <Tick />
                <span className="text-lg leading-relaxed text-ink">{item}</span>
              </div>
            ))}
          </div>

          {/* The old About section is folded in here: a visitor preparing for a
              visit is the one person who needs the address, and it does not
              earn a section of its own. */}
          <div className="mt-16 text-center">
            <p className="text-lg text-ink-soft">
              Balayan-Batangas Rd, Balayan, Batangas
            </p>
            <HospitalLogo className="mx-auto mt-8 max-w-xs" />
          </div>
        </div>
      </section>

      <footer className="safe-area-footer border-t border-hairline bg-white px-5 py-10 text-center text-sm text-ink-soft sm:px-6 lg:px-8">
        <p>
          Copyright 2026 Balayan Bayview Hospital and Medical Center e-OPD.
          Secure outpatient appointment management.
        </p>
        {/* "Legal" no longer describes this nav now that it carries the FAQ. */}
        <nav
          aria-label="Public pages"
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
          <Link className="font-medium text-ink hover:text-accent-700" to="/faq">
            FAQ
          </Link>
        </nav>
      </footer>
    </main>
  );
}
