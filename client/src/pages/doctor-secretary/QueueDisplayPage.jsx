import { useCallback, useEffect, useRef, useState } from "react";
import { HospitalLogo } from "../../components/common/HospitalLogo.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getSecretaryQueueDisplay } from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import "./queueDisplay.css";

const freshnessLimit = 15000;

// This route deliberately has no workspace chrome or redirects. A monitor must
// never switch to a person's dashboard or sign-in form when access changes.
export function QueueDisplayPage() {
  const { user, loading } = useAuth();
  const allowed = user?.role === "DOCTOR_SECRETARY" &&
    !user.personnelPasswordSetupRequired && !user.mfa?.accessBlocked;

  return allowed && !loading
    ? <LiveQueueDisplay key={user.id} />
    : <QueueScreen notice={loading ? "Preparing display" : "Display unavailable"} />;
}

function LiveQueueDisplay() {
  const [snapshot, setSnapshot] = useState(null);
  const [now, setNow] = useState(Date.now);
  const request = useRef(null);
  const mounted = useRef(false);

  const refresh = useCallback(async () => {
    if (request.current || !mounted.current) return;
    if (!navigator.onLine) {
      setSnapshot(null);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    try {
      const display = await getSecretaryQueueDisplay({ signal: controller.signal });
      if (!controller.signal.aborted && mounted.current) {
        setSnapshot({ display, receivedAt: Date.now() });
        setNow(Date.now());
      }
    } catch {
      if (!controller.signal.aborted && mounted.current) setSnapshot(null);
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const polling = window.setInterval(refresh, 5000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const offline = () => {
      request.current?.abort();
      request.current = null;
      setSnapshot(null);
    };
    const resume = () => {
      // Clear numbers before a suspended tab catches up with the clinic.
      setSnapshot(null);
      void refresh();
    };
    const visibility = () => {
      if (document.visibilityState === "visible") resume();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted.current = false;
      request.current?.abort();
      request.current = null;
      window.clearInterval(polling);
      window.clearInterval(clock);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [refresh]);
  useRealtimeRefresh(refresh);

  const fresh = snapshot && now - snapshot.receivedAt < freshnessLimit &&
    snapshot.display?.queueDate === getHospitalDateText(new Date(now));
  return <QueueScreen display={fresh ? snapshot.display : null} notice={fresh ? "" : "Connecting to the clinic"} />;
}

function QueueScreen({ display, notice = "" }) {
  const screen = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState("");
  const specialization = display?.specialization?.trim();
  const heading = specialization ? `${specialization} QUEUE` : "Clinic queue";
  const open = display?.status === "OPEN";
  const current = open ? display.current : null;
  const numbers = open ? (display.nextQueueNumbers ?? []).slice(0, 3) : [];
  const label = notice || (display?.status === "PAUSED" ? "Queue paused"
    : display?.status === "CLOSED" ? "Clinic closed"
      : current?.status === "SERVING" ? "Now serving" : "Now calling");
  const helper = notice ? "Please follow the clinic staff’s instructions."
    : display?.status === "PAUSED" ? "Please wait. Calling will resume shortly."
      : display?.status === "CLOSED" ? "Please ask the OPD counter for assistance."
        : display?.consultationInProgress ? "Consultation in progress"
          : "Please wait for your number to be called.";

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${heading} · e-OPD`;
    return () => { document.title = previousTitle; };
  }, [heading]);

  useEffect(() => {
    const onFullscreen = () => setFullscreen(document.fullscreenElement === screen.current);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, []);

  async function toggleFullscreen() {
    setFullscreenError("");
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await screen.current.requestFullscreen();
    } catch {
      setFullscreenError("Use your browser’s full-screen option.");
    }
  }

  return (
    <main ref={screen} className="queue-display">
      <header className="queue-display-header">
        <HospitalLogo plated={false} className="queue-display-logo" />
        <div className="queue-display-heading">
          <p>Outpatient department</p>
          <h1>{heading}</h1>
        </div>
        {display?.roomNumber ? <div className="queue-display-room"><span>Consultation room</span><strong>{display.roomNumber}</strong></div> : null}
      </header>

      <div className="queue-display-board">
        <section className="queue-display-current" aria-label="Current queue number">
          <h2>{label}</h2>
          <p className="queue-display-number" aria-live="polite" aria-atomic="true">{current?.queueNumber ?? "—"}</p>
          <p className="queue-display-guidance">{helper}</p>
        </section>
        <section className="queue-display-next" aria-labelledby="queue-display-next-title">
          <h2 id="queue-display-next-title">Up next</h2>
          <ol aria-label="Next queue numbers">
            {[0, 1, 2].map((index) => <li key={index}>{numbers[index] ?? "—"}</li>)}
          </ol>
        </section>
      </div>

      <footer className="queue-display-footer">
        <p>Thank you for waiting.</p>
        <div className="queue-display-controls">
          {fullscreenError ? <span role="status">{fullscreenError}</span> : null}
          {document.fullscreenEnabled ? <button type="button" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit full screen" : "Enter full screen"} title={fullscreen ? "Exit full screen" : "Enter full screen"}>
            <LineIcon name="fullscreen" className="h-5 w-5" />
          </button> : null}
        </div>
      </footer>
    </main>
  );
}
