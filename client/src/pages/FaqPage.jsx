import { LegalShell } from "./legal/LegalPages.jsx";

/* Frequently asked questions about HOW e-OPD WORKS.
 *
 * Every answer here restates behaviour documented in docs/proposed-project.md,
 * the project's scope of record, and each entry names its source.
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
    heading: "Registration",
    questions: [
      {
        question: "Do I need an account to book an appointment?",
        /* proposed-project.md: Sign Up Module, OPD Staff Module */
        answer:
          "To register for a visit online through e-OPD, you need your own account with a verified email address. OPD staff can still register a walk-in visit at the counter if you do not use the online portal.",
      },
      {
        question: "Is my appointment booked immediately?",
        /* proposed-project.md: Appointments, Queue Management */
        answer:
          "Your chosen appointment time is reserved as soon as you finish booking. When you reach the OPD, let staff know you're here. Your appointment status changes to Waiting, and you'll be told when the doctor is ready. By-schedule visits receive a queue number when you join the clinic list.",
      },
      {
        question: "Can I choose my doctor?",
        /* proposed-project.md: Patient Module; Appointments */
        answer:
          "You can browse available OPD doctors and review a doctor before choosing one of that doctor's consultation types.",
      },
      {
        question: "Can I cancel an appointment?",
        /* proposed-project.md: Appointments */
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
          "For a booked appointment, follow your reserved time and visit status. A message tells you when the doctor is ready and which room to go to, when a room is listed. For a by-schedule visit, follow your queue number and position on the dashboard. In-app alerts provide visit updates.",
      },
      {
        question: "Will I get a text message?",
        /* proposed-project.md: Notification Module, SMS Notifications */
        answer:
          "When you are third in the active queue, the Secretary may send a near-turn text from the queue board. Reaching third place alone does not send one. The system also attempts a text when a doctor cancels your appointment. SMS needs a valid Philippine mobile number and an available service; delivery is not guaranteed. Other updates appear in the app.",
      },
      {
        question: "I qualify as a priority patient. How does that work?",
        /* proposed-project.md: Queue Management */
        answer:
          "The secretary verifies your priority claim at each visit. In the same-day queue, approved claims are placed at every third position when the line is long enough. Booked appointments keep their scheduled order.",
      },
      {
        question: "What happens if my doctor cancels?",
        /* proposed-project.md: Notification Module, SMS Notifications */
        answer:
          "Your appointment updates in e-OPD and you receive an in-app alert. When SMS is available and your profile has a valid Philippine mobile number, the system also attempts a text message.",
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
        /* proposed-project.md: Online Payment Platform Processing, Payments */
        answer:
          "After the secretary posts your final bill, you can choose online checkout if the hospital has enabled it. The clinic can also record payments received onsite.",
      },
      {
        question: "Why can I not pay yet?",
        /* proposed-project.md: Appointments; Payments; Database Requirements */
        answer:
          "A charge becomes payable only after the hospital posts your final bill. Draft charges stay hidden from your payment list until then.",
      },
      {
        question: "How do I request a medical certificate or other document?",
        /* proposed-project.md: Doctor Medical Request Management; Medical Requests; UI Requirements */
        answer:
          "Submit the request from your account. The Secretary reviews it; after approval, the doctor prepares the document. Once the bill is posted and payment is verified, the doctor releases it to your e-OPD mailbox.",
      },
      {
        question: "Can I use e-OPD in an emergency?",
        /* proposed-project.md: Emergency Care; the Terms say the same. */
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
      summary="How registration, queues, payments and document requests work in e-OPD. For anything about the hospital itself, please contact the hospital directly."
      meta={null}
      showSignUp={false}
    >
      {FAQ_GROUPS.map((group) => (
        <section key={group.heading}>
          <h2>{group.heading}</h2>

          {/* Native details/summary: operable by keyboard with no JavaScript,
              and a collapsed row keeps its answer out of the accessibility
              tree rather than merely hiding it visually. */}
          {group.questions.map((item) => (
            <details key={item.question} className="mt-4">
              <summary className="cursor-pointer list-item font-semibold text-ink marker:text-accent-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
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
