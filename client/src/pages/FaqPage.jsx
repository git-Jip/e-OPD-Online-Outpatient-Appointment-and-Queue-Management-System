import { LegalShell } from "./legal/LegalPages.jsx";

/* Frequently asked questions about HOW e-OPD WORKS.
 *
 * Every answer here restates behaviour documented in docs/proposed-project.md,
 * the project's scope of record, and each entry carries the line it came from.
 * Nothing on this page is invented.
 *
 * What this page must never state: opening hours, consultation fees,
 * departments, locations or contact numbers. Those facts appear nowhere in this
 * repository, and this is a real hospital's public website -- inventing them
 * would be publishing something untrue under the hospital's name. If a question
 * needs one of those, it does not belong here until the hospital supplies it.
 *
 * The content is hardcoded on purpose. A Faq model exists at
 * server/prisma/schema.prisma:894 but has no module, route or seed behind it;
 * adopting it later needs no migration and would not change this URL. */

const FAQ_GROUPS = [
  {
    heading: "Booking",
    questions: [
      {
        question: "Do I need an account to book an appointment?",
        /* proposed-project.md:21 */
        answer:
          "Yes. You create your own e-OPD account with a username and a verified email address, using either a password or Google. You then complete your patient and hospital-history details inside e-OPD.",
      },
      {
        question: "Is my appointment confirmed as soon as I send it?",
        /* proposed-project.md:33, and the landing page's How it works section */
        answer:
          "No. You send your preferred OPD schedule as a request. The hospital team reviews it against doctor availability and your visit details before confirming, and you follow the status in your account.",
      },
      {
        question: "Can I choose my doctor?",
        /* proposed-project.md:45, :122 */
        answer:
          "You can browse the available OPD doctors and review a doctor before booking, then send your request for the schedule you prefer.",
      },
      {
        question: "Can I cancel an appointment?",
        /* proposed-project.md:122 */
        answer:
          "Yes. Eligible active appointments can be cancelled from your Appointments page.",
      },
    ],
  },
  {
    heading: "Your visit",
    questions: [
      {
        question: "How do I know when it is my turn?",
        /* proposed-project.md:37, :41 */
        answer:
          "Your queue number and position are visible in e-OPD while you wait. In-app alerts are the main way the system tells you about appointment, queue and request updates.",
      },
      {
        question: "Will I get a text message?",
        /* proposed-project.md:41, :87 */
        answer:
          "Only for two things: once when you become third in the active queue, and when a doctor cancels your appointment. Every other update stays in the app. Text messages also need a valid Philippine mobile number saved on your profile.",
      },
      {
        question: "I qualify as a priority patient. How does that work?",
        /* proposed-project.md:37, :87 */
        answer:
          "The hospital applies its own priority guidelines for qualified patients. Approved priority patients are placed ahead of regular waiting patients in the queue order.",
      },
      {
        question: "What happens if my doctor cancels?",
        /* proposed-project.md:49, :87 */
        answer:
          "The cancellation updates your appointment in e-OPD, and the system sends you a text message about it.",
      },
      {
        question:
          "The hospital already has my record from the counter. Can I link it to my account?",
        /* proposed-project.md:21 */
        answer:
          "You can ask for it to be linked, and OPD staff verify your identity in person before the record is transferred to your account. A matching email address never links a record automatically.",
      },
    ],
  },
  {
    heading: "Payments and documents",
    questions: [
      {
        question: "Can I pay online?",
        /* proposed-project.md:111 */
        answer:
          "Yes. Charges for your visit appear in your account, and you can pay the ones that are due from there.",
      },
      {
        question: "Why can I not pay yet?",
        /* proposed-project.md:148, :213 */
        answer:
          "A charge becomes payable only after the hospital posts your final bill. Draft charges stay hidden from your payment list until then.",
      },
      {
        question: "How do I request a medical certificate or other document?",
        /* proposed-project.md:95, :257 */
        answer:
          "You submit the request from your account. The doctor's secretary reviews it, your payment is verified, and the doctor then prepares and releases the document, which arrives in your e-OPD mailbox.",
      },
      {
        question: "Can I use e-OPD in an emergency?",
        /* .agents/rules/project.md: "Explicitly not an EMR ... no emergency-care
           module"; the Terms and Conditions say the same. */
        answer:
          "No. e-OPD supports outpatient appointments, queues, payments and document requests. It is not a substitute for professional medical advice or emergency care. For urgent or life-threatening concerns, go to the nearest emergency department or contact local emergency services.",
      },
    ],
  },
];

export function FaqPage() {
  return (
    <LegalShell
      eyebrow="Help"
      title="Frequently asked questions"
      summary="How booking, queues, payments and document requests work in e-OPD. For anything about the hospital itself, please contact the hospital directly."
      meta={null}
    >
      {FAQ_GROUPS.map((group) => (
        <section key={group.heading}>
          <h2>{group.heading}</h2>

          {/* Native details/summary: operable by keyboard with no JavaScript,
              and a collapsed row keeps its answer out of the accessibility
              tree rather than merely hiding it visually. */}
          {group.questions.map((item) => (
            <details key={item.question} className="mt-4">
              <summary className="cursor-pointer list-item font-semibold text-ink marker:text-accent-600">
                {item.question}
              </summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
      ))}
    </LegalShell>
  );
}
