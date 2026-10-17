import { useCallback, useEffect, useState } from "react";

/* The browser fires `beforeinstallprompt` once, just before it would show its
   own install hint, and that event object is the only way to open the install
   dialog afterwards -- there is no API to request it. So it is captured and
   kept. Chrome fires a fresh one when the page becomes eligible again after a
   dismissal, which is why holding only the latest event is enough. */

function isRunningInstalled() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    /* iOS Safari never fires `beforeinstallprompt` and reports an installed
       app through this non-standard flag instead. */
    window.navigator.standalone === true
  );
}

export function usePwaInstall() {
  const [installEvent, setInstallEvent] = useState(null);
  const [isInstalled, setIsInstalled] = useState(isRunningInstalled);

  useEffect(() => {
    function captureInstallEvent(event) {
      // Without preventDefault the browser may stack its own mini infobar on
      // top of the sidebar button that this hook exists to feed.
      event.preventDefault();
      setInstallEvent(event);
    }

    function markInstalled() {
      setInstallEvent(null);
      setIsInstalled(true);
    }

    function syncDisplayMode(event) {
      setIsInstalled(event.matches);
    }

    const standaloneQuery = window.matchMedia?.("(display-mode: standalone)");

    window.addEventListener("beforeinstallprompt", captureInstallEvent);
    window.addEventListener("appinstalled", markInstalled);
    standaloneQuery?.addEventListener("change", syncDisplayMode);

    return () => {
      window.removeEventListener("beforeinstallprompt", captureInstallEvent);
      window.removeEventListener("appinstalled", markInstalled);
      standaloneQuery?.removeEventListener("change", syncDisplayMode);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!installEvent) {
      return false;
    }

    installEvent.prompt();
    const choice = await installEvent.userChoice;
    // A captured event cannot be prompted twice, accepted or not.
    setInstallEvent(null);

    return choice?.outcome === "accepted";
  }, [installEvent]);

  return {
    canInstall: Boolean(installEvent) && !isInstalled,
    isInstalled,
    promptInstall,
  };
}
