import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { LegalLinks } from "../../components/common/LegalLinks.jsx";
import { PublicNavbar } from "../../components/navigation/PublicNavbar.jsx";

const EFFECTIVE_DATE = "September 17, 2026";

/* Exported so /faq can be a sibling of /terms and /privacy rather than a
 * second public-document construction.
 *
 * `meta` defaults to the effective-date line the legal documents need, so both
 * of them render exactly as before. A page that is not a dated, versioned
 * document passes meta={null} -- an FAQ carries no effective date, and printing
 * one would be a false claim. */
export function LegalShell({
  eyebrow,
  title,
  summary,
  meta = `Effective date: ${EFFECTIVE_DATE} · Version 1.0`,
  showSignUp = true,
  children,
}) {
  return (
    <main className="min-h-screen bg-canvas-soft text-ink">
      <PublicNavbar sections={[]} showSignUp={showSignUp} />

      <article className="public-header-offset mx-auto max-w-3xl px-5 pb-10 sm:px-8 sm:pb-14">
        <p className="text-sm font-semibold text-accent-700">{eyebrow}</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-ink-soft">{summary}</p>
        {meta ? <p className="mt-3 text-sm text-ink-soft">{meta}</p> : null}

        <div className="legal-document mt-9 rounded-2xl border border-hairline bg-white p-6 sm:p-10">
          {children}
        </div>

        <LegalLinks className="mt-8 text-sm" />
        <p className="mt-4 text-center text-sm text-ink-soft">
          <Link className="font-semibold text-ink hover:text-ink" to="/">Return to e-OPD</Link>
        </p>
      </article>
    </main>
  );
}

function TermsContent({ privacySectionId }) {
  return (
    <>
      <section>
        <h2>1. About e-OPD</h2>
        <p>
          e-OPD is the online outpatient portal of Balayan Bayview Hospital and Medical Center. It helps patients request appointments, follow queue updates, view bills and payment status, and request or receive approved outpatient documents. Hospital personnel use separate role-based workspaces to support these services.
        </p>
      </section>

      <section>
        <h2>2. Accepting these terms</h2>
        <p>
          By creating an account or continuing to use e-OPD, you confirm that you have read and accepted these Terms and Conditions and have reviewed the Privacy Notice. If you are acting for a patient, you confirm that you are authorized to do so.
        </p>
      </section>

      <section>
        <h2>3. Accounts and security</h2>
        <ul>
          <li>Provide accurate, current information and keep your contact details up to date.</li>
          <li>Protect your password, verification codes, and authenticator.</li>
          <li>Do not share an account or use another person's account without lawful authority.</li>
          <li>Tell the hospital promptly if you believe your account or health information has been accessed without permission.</li>
        </ul>
      </section>

      <section>
        <h2>4. Appointments and queue information</h2>
        <p>
          Appointment requests, preferred times, and queue estimates do not guarantee an exact consultation time. Clinical needs, emergencies, doctor availability, hospital operations, and priority rules may change the schedule or order. Follow the status shown in e-OPD and instructions from authorized hospital personnel.
        </p>
      </section>

      <section>
        <h2>5. Medical care and emergencies</h2>
        <p>
          e-OPD supports administration and care coordination. It does not replace professional medical advice, diagnosis, treatment, or emergency services. For urgent or life-threatening concerns, go to the nearest emergency department or contact local emergency services.
        </p>
      </section>

      <section>
        <h2>6. Payments and documents</h2>
        <p>
          Charges displayed in e-OPD are based on hospital records and may be corrected when an error or authorized adjustment is identified. Online payments are completed through the configured payment provider. Refunds, reversals, and payment disputes remain subject to hospital policy and the payment provider's rules. Medical documents are released only after the hospital completes its review and any applicable requirements.
        </p>
      </section>

      <section>
        <h2>7. Acceptable use</h2>
        <p>You must not:</p>
        <ul>
          <li>submit false, misleading, unlawful, or harmful information;</li>
          <li>attempt to view another person's record without authority;</li>
          <li>probe, disrupt, overload, reverse engineer, or bypass the portal's security controls; or</li>
          <li>upload malicious files or use e-OPD for purposes unrelated to hospital outpatient services.</li>
        </ul>
      </section>

      <section>
        <h2>8. Availability and third-party services</h2>
        <p>
          The hospital may maintain, update, suspend, or limit e-OPD when needed for safety, security, legal compliance, or operations. Authentication, hosting, payments, storage, email, and SMS may rely on approved service providers. Their availability can affect parts of the portal.
        </p>
      </section>

      <section>
        <h2>9. Privacy</h2>
        <p>
          The {privacySectionId ? (
            <a href={`#${privacySectionId}`} onClick={(event) => {
              event.preventDefault();
              const privacyHeading = document.getElementById(privacySectionId);
              privacyHeading?.focus({ preventScroll: true });
              privacyHeading?.scrollIntoView({ block: "start" });
            }}>Privacy Notice</a>
          ) : <Link to="/privacy">Privacy Notice</Link>} explains what information e-OPD processes, why it is processed, who may receive it, how it is protected, and how you may exercise your data privacy rights.
        </p>
      </section>

      <section>
        <h2>10. Account restrictions</h2>
        <p>
          The hospital may restrict or suspend access when an account is inactive, compromised, used without authority, or used in violation of these terms. Restrictions do not prevent the hospital from retaining records when required for patient care, legal obligations, security investigations, or legitimate claims.
        </p>
      </section>

      <section>
        <h2>11. Changes and questions</h2>
        <p>
          The hospital may update these terms when the service or applicable requirements change. The current version and effective date will remain available on this page. Questions may be directed to the hospital administration or OPD office through the hospital's official contact channels.
        </p>
      </section>
    </>
  );
}

function PrivacyContent() {
  return (
    <>
      <section>
        <h2>1. Who is responsible for your information</h2>
        <p>
          Balayan Bayview Hospital and Medical Center operates e-OPD and acts as the personal information controller for information processed through the portal. Authorized service providers process limited information on the hospital's instructions when they support the portal.
        </p>
      </section>

      <section>
        <h2>2. Information we process</h2>
        <ul>
          <li>identity and contact details, including your name, email address, phone number, birth date, address, and hospital patient number when applicable;</li>
          <li>account and security information, including authentication identifiers, verification status, role, sign-in activity, and security events;</li>
          <li>outpatient information, including appointments, concerns you submit, queue activity, consultations, diagnoses entered by authorized clinicians, priority requests, and medical document requests;</li>
          <li>billing and payment information, including charges, payment status, transaction references, receipts, and the payment method recorded by the hospital or payment provider;</li>
          <li>documents you provide and documents released to you, including medical certificates when applicable; and</li>
          <li>technical information needed to operate and secure the service, such as device, browser, network, error, and audit information.</li>
          <li>voluntary booking-experience ratings, comments, and feedback review records.</li>
        </ul>
        <p>
          Health information and certain government-issued or medical record identifiers are sensitive personal information under the Philippine Data Privacy Act of 2012.
        </p>
      </section>

      <section>
        <h2>3. Why we process it</h2>
        <p>We process information when needed to:</p>
        <ul>
          <li>create and secure accounts and confirm authorized access;</li>
          <li>schedule and coordinate outpatient care, queues, requests, and hospital workflows;</li>
          <li>prepare bills, process or verify payments, and provide transaction records;</li>
          <li>communicate service, appointment, queue, payment, and document updates;</li>
          <li>protect patients, personnel, systems, and records from misuse or unauthorized access;</li>
          <li>meet medical, accounting, legal, regulatory, audit, and recordkeeping obligations; and</li>
          <li>improve reliability and resolve errors using appropriately limited operational information.</li>
        </ul>
        <p>
          While PayMongo test keys are in use, a successful hosted test checkout may appear as Paid in e-OPD and produce a receipt without transferring money. A QR Ph code presented by hospital staff can process a real transaction if scanned and paid. The hospital must reconcile these payment records before treating a Paid status or receipt as proof of funds received.
        </p>
        <p>
          Processing is based on your consent where required and on other lawful grounds allowed by the Data Privacy Act, including medical treatment, fulfillment of services, legal obligations, protection of life and health, and legitimate interests that do not override your rights.
        </p>
      </section>

      <section>
        <h2>4. Who may receive information</h2>
        <p>
          Access is limited by role and purpose. Information may be shared with authorized doctors, doctor secretaries, OPD staff, administrators, and other hospital personnel who need it for their duties. Limited information may also be processed by configured providers that support authentication, database or file storage, hosting, payments, email, or SMS. This project is designed to use services such as Supabase, PayMongo, Cloudflare, Resend, or PhilSMS only when the hospital has configured and approved them.
        </p>
        <p>
          Hosted checkout sends the patient's name, email address, phone number, address, patient identifier, and bill details to PayMongo. A staff-generated QR sends the patient's name, email address, phone number, bill reference, and amount. This also applies while PayMongo test keys are in use.
        </p>
        <p>
          Information may also be disclosed when required by law, a lawful order, a public health or regulatory duty, or when necessary to protect a person's life, health, or legal rights.
        </p>
      </section>

      <section>
        <h2>5. Storage and retention</h2>
        <p>
          Patient feedback is optional and is reviewed by administrators. Submitted ratings and comments may be published after administrator review. Public feedback uses the label Verified patient and omits your account and visit details. Avoid including medical details or identifying information in your comment. You only need to submit feedback once. For concerns about published feedback, contact the hospital through the channels below.
        </p>
        <p>
          Records are retained only for as long as needed for patient care, hospital operations, legal or regulatory duties, accounting, security, dispute resolution, and legitimate claims. The exact period can differ by record type. When information is no longer required, the hospital will securely delete, anonymize, or archive it according to its approved retention schedule.
        </p>
      </section>

      <section>
        <h2>6. How information is protected</h2>
        <p>
          e-OPD uses role-based access, authentication controls, multi-factor authentication, audit records, protected connections, limited service credentials, and other administrative and technical safeguards. No internet service can guarantee absolute security, so the hospital also monitors and responds to suspected incidents.
        </p>
      </section>

      <section>
        <h2>7. Your data privacy rights</h2>
        <p>
          Subject to applicable law and valid limitations, you may ask to be informed, access your information, object to certain processing, correct inaccurate information, request erasure or blocking, obtain portable data where applicable, claim damages, or file a complaint with the National Privacy Commission. The hospital may need to verify your identity and authority before acting on a request.
        </p>
      </section>

      <section>
        <h2>8. Children and representatives</h2>
        <p>
          A parent, guardian, or other lawful representative may exercise rights or use services for a minor or a person they are authorized to represent. The hospital may request proof of identity, relationship, or authority.
        </p>
      </section>

      <section>
        <h2>9. Cookies and account sessions</h2>
        <p>
          e-OPD and its authentication provider use cookies or similar browser storage that are necessary to keep you signed in, protect the session, remember essential choices, and prevent abuse. The portal is not designed to use health information for advertising.
        </p>
      </section>

      <section>
        <h2>10. Contact and complaints</h2>
        <p>
          For privacy questions or to exercise a right, ask that your request be routed to the hospital's Data Protection Officer through these hospital administration channels:
        </p>
        <ul>
          <li>Address: Brgy. Langgangan, Balayan, Batangas</li>
          <li>Telephone: <a href="tel:+63434073508">(043) 407-3508</a></li>
          <li>Email: <a href="mailto:balayanbayviewhospital@yahoo.com">balayanbayviewhospital@yahoo.com</a></li>
        </ul>
        <p>
          You may also contact or file a complaint with the <a href="https://privacy.gov.ph/" target="_blank" rel="noreferrer">National Privacy Commission</a>.
        </p>
      </section>

      <section>
        <h2>11. Changes to this notice</h2>
        <p>
          The hospital may update this notice when its processing, providers, safeguards, or legal duties change. Material changes will be communicated through an appropriate hospital or e-OPD channel, and the current effective date will remain visible on this page.
        </p>
      </section>
    </>
  );
}

const legalDocuments = {
  terms: {
    eyebrow: "Patient portal policy",
    title: "Terms and Conditions",
    summary:
      "These terms explain the rules for using the e-OPD website and its outpatient appointment, queue, payment, and document services.",
    Content: TermsContent,
  },
  privacy: {
    eyebrow: "Data privacy",
    title: "Privacy Notice",
    summary:
      "This notice explains how Balayan Bayview Hospital and Medical Center processes personal and health information through e-OPD.",
    Content: PrivacyContent,
  },
};

export function TermsPage() {
  return (
    <LegalShell {...legalDocuments.terms}>
      <TermsContent />
    </LegalShell>
  );
}

export function PrivacyPage() {
  return (
    <LegalShell {...legalDocuments.privacy}>
      <PrivacyContent />
    </LegalShell>
  );
}

function PatientConsentDialog({ onReviewed, onClose, returnFocusRef, disabled }) {
  const dialogRef = useRef(null);
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const titleId = useId();
  const privacySectionId = useId();
  const [reachedEnd, setReachedEnd] = useState(false);

  const checkEnd = useCallback(() => {
    const region = scrollRef.current;
    if (region?.clientHeight > 0 && region.scrollHeight - region.scrollTop - region.clientHeight <= 1) {
      setReachedEnd(true);
    }
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const region = scrollRef.current;
    const previousFocus = document.activeElement;
    const fallbackFocus = returnFocusRef.current;
    const previousOverflow = document.body.style.overflow;

    dialog.showModal();
    document.body.style.overflow = "hidden";
    region.scrollTop = 0;
    region.focus({ preventScroll: true });
    checkEnd();

    const resize = new ResizeObserver(checkEnd);
    resize.observe(region);
    resize.observe(contentRef.current);

    return () => {
      resize.disconnect();
      dialog.close();
      document.body.style.overflow = previousOverflow;
      const returnFocus = previousFocus?.isConnected && previousFocus !== document.body
        ? previousFocus
        : fallbackFocus;
      returnFocus?.focus({ preventScroll: true });
    };
  }, [checkEnd, returnFocusRef]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-modal="true"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-3xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white text-ink backdrop:bg-hero/55 open:flex sm:max-h-[calc(100dvh-3rem)]"
    >
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-6 sm:py-4">
        <div>
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-ink sm:text-xl">
            Terms and Conditions and Privacy Notice
          </h2>
          <p className="mt-1 text-xs text-ink-soft">Effective date: {EFFECTIVE_DATE} · Version 1.0</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-hairline text-xl text-ink-soft hover:bg-canvas-soft"
        >
          ×
        </button>
      </header>
      {/* A content-sized flex basis keeps auto-height mobile dialogs from collapsing this reader. */}
      <div
        ref={scrollRef}
        role="region"
        aria-label="Legal documents"
        tabIndex={0}
        onScroll={checkEnd}
        className="min-h-0 flex-auto overflow-y-auto overscroll-contain px-4 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-800 sm:px-6 sm:py-5"
      >
        <div ref={contentRef}>
          <h2 className="text-lg font-semibold text-ink">Terms and Conditions</h2>
          <p className="mt-2 text-sm leading-6 text-ink-soft">{legalDocuments.terms.summary}</p>
          <div className="legal-document mt-4">
            <TermsContent privacySectionId={privacySectionId} />
          </div>
          <h2 id={privacySectionId} tabIndex={-1} className="mt-8 border-t border-hairline pt-5 text-lg font-semibold text-ink">
            Privacy Notice
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-soft">{legalDocuments.privacy.summary}</p>
          <div className="legal-document mt-4">
            <PrivacyContent />
          </div>
        </div>
      </div>
      <footer className="shrink-0 border-t border-hairline px-4 py-3 sm:px-6 sm:py-4">
        {!reachedEnd ? <p className="mb-2 text-sm text-ink-soft">Scroll to the end to continue.</p> : null}
        <button type="button" disabled={!reachedEnd || disabled} onClick={onReviewed} className="primary-action w-full text-sm">
          I have read the Terms and Conditions and Privacy Notice
        </button>
      </footer>
    </dialog>
  );
}

export function PatientLegalConsent({ accepted, onChange, autoOpen = false, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [documentsReviewed, setDocumentsReviewed] = useState(accepted);
  const reviewedHintId = useId();
  const checkboxRef = useRef(null);
  const autoOpened = useRef(false);

  useEffect(() => {
    if (autoOpen && !autoOpened.current && !disabled) {
      autoOpened.current = true;
      if (!accepted) setOpen(true);
    }
  }, [accepted, autoOpen, disabled]);

  return (
    <>
      <label className="flex items-start gap-2 text-sm">
        <input
          ref={checkboxRef}
          type="checkbox"
          checked={accepted}
          aria-describedby={documentsReviewed && !accepted ? reviewedHintId : undefined}
          required
          disabled={disabled}
          onChange={() => {
            if (accepted || documentsReviewed) onChange(!accepted);
            else setOpen(true);
          }}
        />
        <span>
          I accept the <Link
            to="/terms"
            data-patient-legal-consent=""
            aria-haspopup="dialog"
            className="font-semibold text-accent-700"
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              setOpen(true);
            }}
          >Terms and Conditions</Link> and <Link to="/privacy" className="font-semibold text-accent-700">Privacy Notice</Link>.
        </span>
      </label>
      {documentsReviewed && !accepted ? <p id={reviewedHintId} className="text-xs leading-5 text-ink-soft">
        Documents reviewed. Tick the checkbox to accept.
      </p> : null}
      {open ? (
        <PatientConsentDialog
          disabled={disabled}
          returnFocusRef={checkboxRef}
          onClose={() => setOpen(false)}
          onReviewed={() => {
            setDocumentsReviewed(true);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

const legalDocumentKeysByPath = {
  "/terms": "terms",
  "/privacy": "privacy",
};

function getLegalDocumentKey(event) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return null;
  }

  const anchor = event
    .composedPath()
    .find((node) => node instanceof HTMLAnchorElement && node.href);
  if (!anchor || anchor.hasAttribute("data-patient-legal-consent")) {
    return null;
  }

  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) {
    return null;
  }

  return legalDocumentKeysByPath[url.pathname] ?? null;
}

function LegalDocumentModal({ documentKey, onClose }) {
  const { eyebrow, title, summary, Content } = legalDocuments[documentKey];

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocusedElement = document.activeElement;

    function closeOnEscape(event) {
      if (event.key === "Escape") onClose();
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      if (
        previouslyFocusedElement?.isConnected &&
        typeof previouslyFocusedElement.focus === "function"
      ) {
        previouslyFocusedElement.focus();
      }
    };
  }, [onClose]);

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-hero/55 p-2 sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-document-title"
        className="flex max-h-[calc(100dvh-1rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white sm:max-h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-accent-700">
              {eyebrow}
            </p>
            <h2
              id="legal-document-title"
              className="mt-1 text-xl font-semibold tracking-tight text-ink"
            >
              {title}
            </h2>
            <p className="mt-1 text-sm font-medium text-ink-soft">
              Effective date: {EFFECTIVE_DATE} · Version 1.0
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label={`Close ${title}`}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-ink-soft transition hover:bg-canvas-muted hover:text-ink"
          >
            ×
          </button>
        </header>

        <div
          key={documentKey}
          className="min-h-0 flex-auto overscroll-contain overflow-y-auto px-5 py-5 sm:px-6"
        >
          <p className="text-sm leading-6 text-ink-soft">{summary}</p>
          <div className="legal-document mt-5">
            <Content />
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Shows the Terms and Conditions and Privacy Notice in a centered modal when
 * any same-site link to them is clicked, including the links Clerk renders in
 * its sign-up consent control, which would otherwise open a new tab.
 * Modified clicks (Ctrl, Cmd, Shift, middle button) still open the full page.
 */
export function LegalDocumentModalHost() {
  const [documentKey, setDocumentKey] = useState(null);
  const closeDocument = useCallback(() => setDocumentKey(null), []);

  useEffect(() => {
    function openLegalLinkInModal(event) {
      const nextDocumentKey = getLegalDocumentKey(event);
      if (!nextDocumentKey) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setDocumentKey(nextDocumentKey);
    }

    document.addEventListener("click", openLegalLinkInModal, true);
    return () =>
      document.removeEventListener("click", openLegalLinkInModal, true);
  }, []);

  return documentKey
    ? createPortal(
        <LegalDocumentModal documentKey={documentKey} onClose={closeDocument} />,
        document.body,
      )
    : null;
}
