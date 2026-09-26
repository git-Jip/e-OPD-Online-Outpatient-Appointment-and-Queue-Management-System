import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/* Confirmation for destructive or irreversible actions.
 *
 * The app already has several hand-rolled modals and none of them traps focus,
 * despite claiming aria-modal. This one does, so new destructive flows have a
 * correct primitive to use rather than a seventh copy of the broken pattern.
 *
 * The caller closes this in its own `finally`, NOT on click: a failed request
 * should leave the dialog open with the error still visible.
 */
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ConfirmDialog({
  open,
  onConfirm,
  onCancel,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  busy = false,
}) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const previouslyFocusedRef = useRef(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    previouslyFocusedRef.current = document.activeElement;
    // Focus Cancel, not Confirm: the safe choice should be the default one for
    // a destructive action.
    cancelRef.current?.focus();

    const { body } = document;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    return () => {
      body.style.overflow = previousOverflow;
      previouslyFocusedRef.current?.focus?.();
    };
  }, [open]);

  if (!open) {
    return null;
  }

  // Escape is handled on the dialog node rather than document, so it does not
  // compete with the layout's unconditional document-level Escape handlers.
  function handleKeyDown(event) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onCancel();
      return;
    }

    if (event.key !== "Tab") {
      return;
    }

    const focusable = [...(dialogRef.current?.querySelectorAll(FOCUSABLE) ?? [])];

    if (focusable.length === 0) {
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const confirmClass =
    tone === "danger"
      ? "rounded-xl bg-gradient-to-r from-danger-600 to-danger-700 px-4 py-2.5 text-sm font-black text-white shadow-sm shadow-danger-700/20 transition hover:from-danger-700 hover:to-danger-800 disabled:opacity-60"
      : "primary-action px-4 py-2.5 text-sm";

  return createPortal(
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
      className="fixed inset-0 z-[85] flex items-center justify-center overflow-hidden bg-hero/55 p-4 backdrop-blur-[2px]"
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={description ? "confirm-dialog-description" : undefined}
        onKeyDown={handleKeyDown}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-slate-950/25 sm:p-6"
      >
        <h2 id="confirm-dialog-title" className="text-lg font-black tracking-tight text-ink">
          {title}
        </h2>

        {description ? (
          <p id="confirm-dialog-description" className="mt-2 text-sm leading-6 text-slate-600">
            {description}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="quiet-action px-4 py-2.5 text-sm disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className={confirmClass}>
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
