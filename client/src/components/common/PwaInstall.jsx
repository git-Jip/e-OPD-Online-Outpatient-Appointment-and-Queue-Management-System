import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { LineIcon } from "../navigation/LineIcon.jsx";
import { FormDialog } from "./FormDialog.jsx";

const InstallContext = createContext(null);

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
}

function isAppleMobileBrowser() {
  return /iPad|iPhone|iPod/.test(window.navigator.userAgent) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
}

// This provider lives outside the lazy online application so an install event
// is retained even while connectivity and authentication are being checked.
export function PwaInstallProvider({ children }) {
  const { pathname } = useLocation();
  const promptRef = useRef(null);
  const [hasPrompt, setHasPrompt] = useState(false);
  const [installed, setInstalled] = useState(isStandalone);
  const [help, setHelp] = useState(null);
  const isQueueDisplay = pathname.replace(/\/+$/, "") === "/secretary/queue-display";
  const appleMobile = isAppleMobileBrowser();

  useEffect(() => { setHelp(null); }, [pathname]);

  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");

    function handleInstallPrompt(event) {
      // Keep installation user initiated, including on the unattended display.
      event.preventDefault();
      if (installed || isStandalone()) return;
      promptRef.current = event;
      setHasPrompt(true);
    }

    function handleInstalled() {
      promptRef.current = null;
      setHasPrompt(false);
      setInstalled(true);
      setHelp(null);
    }

    function handleDisplayMode() {
      if (isStandalone()) handleInstalled();
    }

    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    displayMode.addEventListener("change", handleDisplayMode);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
      displayMode.removeEventListener("change", handleDisplayMode);
    };
  }, [installed]);

  async function install() {
    if (installed || isQueueDisplay) return;
    const installPrompt = promptRef.current;
    if (!installPrompt) {
      if (appleMobile) setHelp("apple");
      return;
    }

    // Browser install events are single use, including after a dismissal.
    promptRef.current = null;
    setHasPrompt(false);
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch {
      setHelp("unavailable");
    }
  }

  return (
    <InstallContext.Provider value={{ available: !installed && !isQueueDisplay && (hasPrompt || appleMobile), install }}>
      {children}
      <FormDialog
        open={Boolean(help) && !installed && !isQueueDisplay}
        onClose={() => setHelp(null)}
        title="Install e-OPD"
        description={help === "apple" ? "Add e-OPD to your Home Screen for quick access." : "The browser could not open the installation prompt."}
        maxWidthClassName="max-w-md"
        scrollBody
        footer={<button type="button" onClick={() => setHelp(null)} className="quiet-action w-full">Done</button>}
      >
        {help === "apple" ? (
          <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-ink">
            <li>Open this page in <strong>Safari</strong> on your iPhone or iPad.</li>
            <li>Tap <strong>Share</strong> (the square with an upward arrow). You may need to open the browser&apos;s More menu first.</li>
            <li>Choose <strong>Add to Home Screen</strong>. If shown, leave <strong>Open as Web App</strong> on, then tap <strong>Add</strong>.</li>
          </ol>
        ) : (
          <p className="text-sm leading-6 text-ink">You can keep using e-OPD in this browser. To install, check the browser menu for an install or Add to Home Screen option.</p>
        )}
        <p className="mt-4 text-sm leading-6 text-ink-soft">An internet connection is still required to sign in, view live information, and save changes.</p>
      </FormDialog>
    </InstallContext.Provider>
  );
}

export function PwaInstallControl({ menuItem = false, onActivate }) {
  const installation = useContext(InstallContext);
  if (!installation?.available) return null;

  return (
    <button
      type="button"
      role={menuItem ? "menuitem" : undefined}
      onClick={() => {
        onActivate?.();
        void installation.install();
      }}
      className={menuItem
        ? "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-ink transition hover:bg-canvas-soft"
        : "mx-auto flex w-fit items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-accent-700 transition hover:bg-canvas-soft"}
    >
      <LineIcon name="download" className="h-4 w-4" />
      Install e-OPD
    </button>
  );
}
