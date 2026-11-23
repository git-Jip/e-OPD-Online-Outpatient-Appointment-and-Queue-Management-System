import { useCallback, useEffect, useRef, useState } from "react";
import { concernText } from "../../../shared/patientConcerns.js";
import { useRealtimeRefresh } from "./useRealtimeRefresh.js";

const emptyState = (doctorId = "") => ({
  doctorId, options: [], status: doctorId ? "loading" : "idle", selections: [],
  otherSelected: false, otherConcern: "", error: "",
});

export function useWalkInConcerns(doctorId, loadChoices) {
  const [state, setState] = useState(() => emptyState());
  const requests = useRef({ sequence: 0 });
  // Hide the previous doctor's selections immediately, before the effect runs.
  const current = state.doctorId === doctorId ? state : emptyState(doctorId);

  const reload = useCallback(async () => {
    const request = ++requests.current.sequence;
    if (!doctorId || !loadChoices) {
      setState(emptyState(doctorId));
      return;
    }
    setState(previous => ({ ...(previous.doctorId === doctorId ? previous : emptyState(doctorId)), status: "loading" }));
    try {
      const options = await loadChoices(doctorId);
      if (request !== requests.current.sequence) return;
      setState(previous => ({ ...previous, doctorId, options, status: "ready" }));
    } catch {
      if (request === requests.current.sequence) setState(previous => ({ ...previous, status: "error" }));
    }
  }, [doctorId, loadChoices]);

  useEffect(() => {
    const pendingRequests = requests.current;
    void reload();
    return () => { pendingRequests.sequence += 1; };
  }, [reload]);
  useRealtimeRefresh(reload);

  function update(change) {
    setState(previous => {
      const active = previous.doctorId === doctorId ? previous : emptyState(doctorId);
      return { ...active, ...change(active), error: "" };
    });
  }

  function setError(error) {
    setState(previous => ({ ...(previous.doctorId === doctorId ? previous : emptyState(doctorId)), error }));
  }

  function validate() {
    let error = "";
    if (current.selections.some(selected => current.status !== "ready" || !current.options.some(option =>
      option.id === selected.id && option.updatedAt === selected.updatedAt))) {
      error = "Review the changed concern choices before registering.";
    } else if (current.otherSelected && !current.otherConcern.trim()) {
      error = "Describe your other concern.";
    } else if (concernText(current.selections, current.otherSelected ? current.otherConcern : "").length > 500) {
      error = "Patient concern must fit within 500 characters.";
    }
    setError(error);
    return !error;
  }

  return {
    ...current, reload, setError, validate,
    onSelectionChange(option, checked) {
      update(active => ({ selections: [
        ...active.selections.filter(selected => selected.id !== option.id), ...(checked ? [option] : []),
      ] }));
    },
    onOtherToggle(checked) { update(active => ({ otherSelected: checked, otherConcern: checked ? active.otherConcern : "" })); },
    onOtherChange(otherConcern) { update(() => ({ otherConcern })); },
    reset() { update(() => ({ selections: [], otherSelected: false, otherConcern: "" })); },
    payload: {
      // Keep the text preview for existing offline visit projections. The server
      // resolves selected IDs and revisions again and saves its own text snapshot.
      reasonForVisit: concernText(current.selections, current.otherSelected ? current.otherConcern : ""),
      ...(current.selections.length || current.otherSelected ? {
        concernSelections: current.selections.map(({ id, updatedAt }) => ({ id, updatedAt })),
        ...(current.otherSelected ? { otherConcern: current.otherConcern.trim() } : {}),
      } : {}),
    },
  };
}
