import { Link, useSearchParams } from "react-router-dom";

/* Where PayMongo sends the patient back to.
 *
 * This route is deliberately PUBLIC. The gateway returns by top-level
 * navigation, so the browser lands here as a cold boot with no React state and
 * no resolved session yet. Pointing that return at a protected route meant the
 * guard ran before the session was restored and bounced the patient onto a bare
 * sign-in form, with no sign that a payment had just happened.
 *
 * Nothing here reads patient data or talks to the API -- the bill is reconciled
 * by the tab that started the checkout, or by /patient/payments when this page
 * forwards to it. The payment id in the URL is only passed straight back.
 */
export function PaymentReturnPage() {
  const [searchParams] = useSearchParams();
  const checkoutStatus = searchParams.get("checkout");
  const paymentId = searchParams.get("payment");
  const checkoutHistoryId = searchParams.get("history");

  // Opened by the app in a second tab: the first tab is still sitting there
  // with the bill on screen and will reconcile it, so this one just gets out
  // of the way.
  const openedByApp = Boolean(window.opener);
  const succeeded = checkoutStatus === "success";

  const paymentsPath = paymentId
    ? `/patient/payments?payment=${encodeURIComponent(paymentId)}&checkout=${encodeURIComponent(checkoutStatus ?? "")}${checkoutHistoryId ? `&history=${encodeURIComponent(checkoutHistoryId)}` : ""}`
    : "/patient/payments";

  return (
    <main className="grid min-h-screen place-items-center bg-canvas-soft px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-hairline bg-white p-6 text-center sm:p-8">
        <span
          className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${
            succeeded
              ? "bg-success-50 text-success-700 ring-1 ring-success-100"
              : "bg-canvas-muted text-ink-soft ring-1 ring-hairline"
          }`}
        >
          <svg
            aria-hidden="true"
            className="h-7 w-7"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              d={succeeded ? "m5 12 4 4L19 6" : "M18 6 6 18M6 6l12 12"}
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
            />
          </svg>
        </span>

        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-ink">
          {succeeded ? "Checkout finished" : "Checkout not completed"}
        </h1>

        <p className="mt-2 text-sm leading-6 text-ink-soft">
          {succeeded
            ? "Your payment is being confirmed with the payment provider. e-OPD marks the bill paid once that confirmation arrives."
            : "Nothing was charged. The bill is still waiting in your Payments page whenever you want to try again."}
        </p>

        {openedByApp ? (
          <>
            <p className="mt-5 rounded-xl border border-hairline bg-canvas-soft px-4 py-3 text-sm font-semibold text-ink-soft">
              You can close this tab and go back to e-OPD.
            </p>
            <button
              type="button"
              onClick={() => window.close()}
              className="primary-action mt-5 w-full"
            >
              Close this tab
            </button>
          </>
        ) : (
          <Link to={paymentsPath} className="primary-action mt-6 inline-flex w-full justify-center">
            Back to my payments
          </Link>
        )}

        <p className="mt-4 text-xs font-medium text-ink-soft">
          If you are asked to sign in again, your bill and its status are
          unchanged.
        </p>
      </section>
    </main>
  );
}
