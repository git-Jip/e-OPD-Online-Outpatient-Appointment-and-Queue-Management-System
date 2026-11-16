import { Link } from "react-router-dom";
import { PublicNavbar } from "../components/navigation/PublicNavbar.jsx";
import { PublicFeedback } from "../components/feedback/PublicFeedback.jsx";

export function FeedbackPage() {
  return <main className="min-h-screen bg-canvas-soft text-ink">
    <PublicNavbar sections={[]} showSignUp={false} />
    <section className="public-header-offset mx-auto max-w-4xl px-5 pb-12 sm:px-8">
      <PublicFeedback />
      <p className="mt-8 text-sm"><Link to="/" className="font-semibold text-brand-800 underline">Return to e-OPD</Link></p>
    </section>
  </main>;
}
