// A same-origin, temporary document prints without app navigation, overlays,
// pagination controls, or persistent files. Patient values are escaped by the
// print builders before reaching this function.
export function printHtmlDocument(html, { signal } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.title = "Patient print view";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: "fixed", width: "0", height: "0", border: "0" });
    let cleanupTimer;
    let disposed = false;
    const cleanup = () => {
      disposed = true;
      frame.onload = null;
      clearTimeout(loadTimer);
      clearTimeout(cleanupTimer);
      signal?.removeEventListener("abort", cancel);
      frame.remove();
    };
    const fail = error => { cleanup(); reject(error); };
    const cancel = () => fail(signal.reason ?? new DOMException("Print cancelled", "AbortError"));
    const loadTimer = setTimeout(() => fail(new Error("The print view could not be prepared. Try again.")), 20_000);
    signal?.addEventListener("abort", cancel, { once: true });
    frame.onload = async () => {
      try {
        const target = frame.contentWindow;
        await Promise.all([...target.document.images].map(image => image.decode()));
        await target.document.fonts.ready;
        if (disposed) return;
        signal?.throwIfAborted();
        clearTimeout(loadTimer);
        target.addEventListener("afterprint", cleanup, { once: true });
        // A fallback also disposes the document on browsers without afterprint.
        cleanupTimer = setTimeout(cleanup, 15 * 60 * 1000);
        target.focus();
        target.print();
        resolve();
      } catch { fail(new Error("The print view could not be prepared. Refresh and try again.")); }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}
