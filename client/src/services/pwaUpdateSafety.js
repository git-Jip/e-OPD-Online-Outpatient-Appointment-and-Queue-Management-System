import { hasPendingPwaWrites } from "./pwaActivity.js";

// Conservatively wait until an open form is finished/closed, even when it has
// not been edited. This also protects non-text work such as a drawn signature.
export function getPwaUpdateBlocker(document, pathname) {
  if (hasPendingPwaWrites() || document.querySelector('[aria-busy="true"]')) {
    return "Please wait for your current action to finish before updating.";
  }
  if (/^\/(?:auth\/complete|sso-callback|personnel\/setup-password|patient\/setup-password|reset-password|payment-return)(?:\/|$)/.test(pathname)) {
    return "Finish this account or payment step before updating.";
  }
  const controls = document.querySelectorAll(
    'form input, form select, form textarea, [role="dialog"] input, [role="dialog"] select, [role="dialog"] textarea, textarea, input[type="file"], [contenteditable="true"], [data-pwa-update-blocked="true"]',
  );
  for (const control of controls) {
    if (control.disabled || control.readOnly || control.type === "hidden" || control.type === "search") continue;
    if (control.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
    if (control.getClientRects().length) {
      return "Finish or close the open form before updating. You can choose Later and update from your dashboard.";
    }
  }
  return "";
}

// Activation is shared across tabs, but reloading is deliberately local to the
// tab whose user chose Update now. Other tabs and the queue monitor keep running.
export async function applyPwaUpdate(registration, { serviceWorker, canReload, reload }) {
  const blocker = canReload();
  if (blocker) throw new Error(blocker);
  if (registration.waiting) {
    await new Promise((resolve, reject) => {
      const changed = () => { cleanup(); resolve(); };
      const timer = setTimeout(() => {
        cleanup(); reject(new Error("The update is not ready yet. Please try again."));
      }, 10000);
      const cleanup = () => {
        clearTimeout(timer);
        serviceWorker.removeEventListener("controllerchange", changed);
      };
      serviceWorker.addEventListener("controllerchange", changed);
      try { registration.waiting.postMessage({ type: "SKIP_WAITING" }); }
      catch (error) { cleanup(); reject(error); }
    });
  }
  const latestBlocker = canReload();
  if (latestBlocker) throw new Error(latestBlocker);
  reload();
}
