import { useCallback, useEffect, useRef, useState } from "react";

const DEBOUNCE_MS = 250;

/* Debounced patient lookup for the walk-in search dropdown.
 *
 * Follows usePasswordBreachCheck: guard, then AbortController + setTimeout in
 * an effect keyed on the input, with the cleanup clearing both.
 *
 * `status` is an enum rather than a loading boolean because the panel has five
 * visually distinct states to render.
 */
export function usePatientSearch(term, { search, enabled = true, minimumLength = 2 }) {
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState("idle");

  /* AbortController alone does not guarantee ordering: a response can already
     be in flight and resolve after a newer one. Only the newest generation is
     allowed to write state. */
  const generationRef = useRef(0);

  const reset = useCallback(() => {
    generationRef.current += 1;
    setResults([]);
    setStatus("idle");
  }, []);

  useEffect(() => {
    const trimmed = term.trim();

    if (!enabled) {
      setResults([]);
      setStatus("idle");
      return undefined;
    }

    if (trimmed.length === 0) {
      setResults([]);
      setStatus("idle");
      return undefined;
    }

    /* The endpoint rejects anything shorter, so never dispatch it -- a 400 on
       the wire would surface as a technical error the user cannot act on. */
    if (trimmed.length < minimumLength) {
      setResults([]);
      setStatus("too-short");
      return undefined;
    }

    const controller = new AbortController();
    generationRef.current += 1;
    const generation = generationRef.current;

    setStatus("pending");

    const timer = setTimeout(async () => {
      try {
        const found = await search(trimmed, { signal: controller.signal });

        if (generation !== generationRef.current) {
          return;
        }

        setResults(found ?? []);
        setStatus("ready");
      } catch {
        if (controller.signal.aborted || generation !== generationRef.current) {
          return;
        }

        // A transient lookup failure is shown inside the panel, never as a
        // page-level error: it is not a registration problem.
        setResults([]);
        setStatus("failed");
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, search, enabled, minimumLength]);

  return { results, status, reset };
}
