import { useContext, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { OpenDashboardOfflineContext } from "../../offline/openDashboardOfflineContext.js";

/* Modal shell for a form.
 *
 * ConfirmDialog owns the same focus-trap behaviour but is confirm-only: it
 * renders its own buttons and takes no children, so a form cannot live inside
 * it. This is that component's shape with a content slot instead, rather than
 * another hand-rolled modal that claims aria-modal without trapping focus.
 *
 * The caller closes this itself, NOT on submit: a failed save should leave the
 * dialog open with the error still visible.
 */
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/* `maxWidthClassName` defaults to the original max-w-xl so the three existing
   callers are untouched. Only a dialog that genuinely holds wide content --
   the checkout follow-up queue, which stacks several records with notes --
   passes something larger. */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  children,
  footer = null,
  scrollBody = false,
  maxWidthClassName = "max-w-xl",
}) {
  const dialogRef = useRef(null);
  const previouslyFocusedRef = useRef(null);
  const offlineNow = Boolean(useContext(OpenDashboardOfflineContext)?.offlineNow);

  useEffect(() => {
    if (!open || offlineNow) {
      return undefined;
    }

    previouslyFocusedRef.current = document.activeElement;

    // Focus the first real field so keyboard users land inside the form.
    const focusable = dialogRef.current?.querySelectorAll(FOCUSABLE);
    focusable?.[0]?.focus();

    const { body } = document;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    return () => {
      body.style.overflow = previousOverflow;
      previouslyFocusedRef.current?.focus?.();
    };
  }, [open, offlineNow]);

  if (!open) {
    return null;
  }

  // Escape is handled on the dialog node rather than document, so it does not
  // compete with the layout's unconditional document-level Escape handlers.
  function handleKeyDown(event) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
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

  return createPortal(
    <div
      hidden={offlineNow}
      inert={offlineNow}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className={`${offlineNow ? "hidden" : "flex"} fixed inset-0 z-[85] items-start justify-center overflow-y-auto bg-hero/55 p-4-[2px] sm:items-center`}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="form-dialog-title"
        onKeyDown={handleKeyDown}
        className={`my-auto w-full ${maxWidthClassName} rounded-2xl border border-hairline bg-white ${scrollBody ? "flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden" : ""}`}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline p-5 sm:p-6">
          <div>
            <h2
              id="form-dialog-title"
              className="text-lg font-semibold tracking-tight text-ink"
            >
              {title}
            </h2>
            {description ? (
              <p className="mt-1 text-sm leading-6 text-ink-soft">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-hairline text-ink-soft transition hover:bg-canvas-soft hover:text-ink"
          >
            &times;
          </button>
        </div>

        <div className={`p-5 sm:p-6 ${scrollBody ? "min-h-0 overflow-y-auto" : ""}`}>
          {children}
        </div>
        {footer ? (
          <div className="shrink-0 border-t border-hairline p-5 sm:p-6">{footer}</div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
