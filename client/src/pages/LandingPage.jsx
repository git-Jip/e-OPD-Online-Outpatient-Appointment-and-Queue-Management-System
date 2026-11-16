import { Link } from "react-router-dom";
import { PublicFeedback } from "../components/feedback/PublicFeedback.jsx";
import { LineIcon } from "../components/navigation/LineIcon.jsx";
import { PublicNavbar } from "../components/navigation/PublicNavbar.jsx";
import { LandingHero } from "../components/ui/LandingHero.jsx";
import { LandingServices } from "../components/ui/LandingServices.jsx";
import hospitalExterior from "../assets/landing-hospital-bg.webp";
import imagingTeam from "../assets/landing/imaging-team.jpeg";
import pharmacistsDay from "../assets/landing/pharmacists-day.jpg";
import "./landing-page.css";

const heroImages = [
  { src: hospitalExterior, alt: "Exterior of Balayan Bayview Hospital and Medical Center", width: 1452, height: 1083 },
  { src: imagingTeam, alt: "A team standing beside a CT scanner", width: 293, height: 220 },
  { src: pharmacistsDay, alt: "World Pharmacists Day 2026 hospital photo", width: 2048, height: 1536 },
];

const capabilities = [
  {
    title: "Register for your visit",
    icon: "calendar",
    stage: "Before your visit",
    description:
      "Create a patient account, explore available OPD doctors, and book an appointment from wherever you are.",
    detail: "Registration & appointments",
  },
  {
    title: "Follow your queue",
    icon: "queue",
    stage: "On the day",
    description:
      "Keep up with live queue updates and follow your visit. Hospital staff verify priority eligibility and coordinate the line.",
    detail: "Queue tracking & visit updates",
  },
  {
    title: "Pay and collect",
    icon: "payment",
    stage: "After your consultation",
    description:
      "Review payment status, settle posted charges, and track medical document requests through to release.",
    detail: "Payments & medical requests",
  },
];

const steps = [
  {
    title: "Book an available time",
    description:
      "Register or sign in, choose a doctor, and book an available appointment time.",
  },
  {
    title: "Visit the clinic",
    description:
      "Your appointment is booked immediately. When you reach the OPD, let the staff know you're here.",
  },
  {
    title: "Follow your visit updates",
    description:
      "Track queue movement, payments, and medical document requests from your account.",
  },
];

function Arrow() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
      <path d="M4 12h15m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LandingPage() {
  return (
    <main className="landing-page min-h-screen bg-white text-ink">
      <PublicNavbar showSignUp={false} />

      <LandingHero
        tagline="Balayan Bayview Hospital and Medical Center"
        title={<>Your next visit.<br /><span>Made simpler.</span></>}
        description="Book OPD appointments, follow your queue, and prepare for your hospital visit — all in one patient portal."
        images={heroImages}
      />

      <section id="what-you-can-do" className="public-anchor-offset landing-section landing-services">
        <div className="landing-container">
          <div className="landing-section-heading">
            <p className="landing-eyebrow">WHAT YOU CAN DO HERE</p>
            <h2>Your visit, connected.</h2>
            <p>Less to navigate. More clarity at every stage of your outpatient journey.</p>
          </div>
          <div className="landing-capability-grid">
            {capabilities.map((capability, index) => (
              <article key={capability.title} className="landing-capability">
                <div className="landing-capability-top">
                  <span className="landing-service-icon"><LineIcon name={capability.icon} /></span>
                  <span className="landing-service-number">0{index + 1}</span>
                </div>
                <p className="landing-service-stage">{capability.stage}</p>
                <h3>{capability.title}</h3>
                <p className="landing-service-description">{capability.description}</p>
                <div className="landing-service-detail"><span />{capability.detail}</div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="public-anchor-offset landing-section landing-process">
        <div className="landing-container">
          <div className="landing-section-heading">
            <p className="landing-eyebrow">HOW IT WORKS</p>
            <h2>A clear path to your next visit.</h2>
            <p>From your first booking to your follow-up updates, know what comes next.</p>
          </div>
          <ol className="landing-steps">
            {steps.map((step, index) => (
              <li key={step.title}>
                <span className="landing-step-number">0{index + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </li>
            ))}
          </ol>
          <Link to="/faq" className="landing-faq-link">A few questions before you start? <span>Visit our FAQ <Arrow /></span></Link>
        </div>
      </section>

      <LandingServices />

      <section className="landing-section landing-feedback" aria-label="Patient feedback">
        <div className="landing-container"><PublicFeedback preview /></div>
      </section>

      <footer className="safe-area-footer landing-footer">
        <section className="landing-container landing-contact" aria-labelledby="landing-contact-heading">
          <h2 id="landing-contact-heading">Contact the hospital</h2>
          <div className="landing-contact-grid">
            <div className="landing-contact-card">
              <span className="landing-contact-icon">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M7 3H5a2 2 0 0 0-2 2 16 16 0 0 0 16 16 2 2 0 0 0 2-2v-2l-5-2-2 2a12 12 0 0 1-7-7l2-2-2-5Z" />
                </svg>
              </span>
              <h3>Phone</h3>
              <ul>
                <li><a href="tel:+63437562320">(043) 756-2320</a></li>
                <li><a href="tel:+63433321528">(043) 332-1528</a></li>
              </ul>
            </div>
            <div className="landing-contact-card">
              <span className="landing-contact-icon"><LineIcon name="mailbox" /></span>
              <h3>Email</h3>
              <ul>
                <li><a href="mailto:balayanbayviewhospital@yahoo.com">balayanbayviewhospital@yahoo.com</a></li>
                <li><a href="mailto:balayanbayviewhospitalmc@gmail.com">balayanbayviewhospitalmc@gmail.com</a></li>
              </ul>
            </div>
            <div className="landing-contact-card">
              <span className="landing-contact-icon">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" />
                  <circle cx="12" cy="10" r="2.5" />
                </svg>
              </span>
              <h3>Address</h3>
              <address>Brgy. Langgangan, Balayan, Batangas</address>
            </div>
          </div>
        </section>

        <div className="landing-container landing-footer-inner">
          <div>
            <p className="landing-footer-brand">e-OPD<span> / </span>Balayan Bayview</p>
            <p>Copyright 2026 Balayan Bayview Hospital and Medical Center.</p>
          </div>
          <nav aria-label="Public pages">
            <Link to="/terms">Terms and Conditions</Link>
            <Link to="/privacy">Privacy Notice</Link>
            <Link to="/faq">FAQ</Link>
            <Link to="/feedback">Patient feedback</Link>
            <a href="/photo-credits.html">Photo credits</a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
