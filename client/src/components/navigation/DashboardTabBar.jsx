import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LineIcon } from "./LineIcon.jsx";
import { getActiveNavigationItem, getTabLayout } from "./dashboardNavigation.js";

const SHEET_ID = "dashboard-more-sheet";

/* Must stay in sync with Tailwind's `lg` and the lg:hidden below, where the
   sidebar takes over and this bar is removed. */
const DESKTOP_QUERY = "(min-width: 1024px)";

/* Tailwind only sees class names it can read as literals, so a grid-cols-${n}
   template would ship an unstyled bar in the production build. */
const COLUMN_CLASS = {
  4: "grid-cols-4",
  5: "grid-cols-5",
};

const SLOT_CLASS =
  "flex h-full min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-1.5 transition";

const LABEL_CLASS = "w-full truncate text-center text-[11px] font-bold leading-[1.1]";

function slotTone(isActive) {
  return isActive ? "text-brand-800" : "text-slate-500";
}

/* The sidebar marks the active row with a full-width gradient pill. At 62px a
   full-slot gradient is far too heavy, so the bar carries the same gradient
   tokens on a small pill behind the icon instead. */
function pillTone(isActive) {
  return isActive
    ? "bg-gradient-to-r from-brand-600 to-brand-deep-700 text-white shadow-sm shadow-brand-deep-700/20"
    : "";
}

export function DashboardTabBar({ navigation, pathname }) {
  const { primary, overflow } = getTabLayout(navigation);
  const activeItem = getActiveNavigationItem(pathname, navigation);
  const activeInOverflow = overflow.some((item) => item.to === activeItem?.to);

  const moreRef = useRef(null);
  const [open, setOpen] = useState(false);

  // A link to the route already showing does not change `pathname`, so the
  // per-link onClick below is needed too; this covers programmatic navigation.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
        moreRef.current?.focus();
      }
    }

    document.addEventListener("keydown", closeOnEscape);

    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  // The bar is lg:hidden, so rotating a tablet up to desktop would otherwise
  // leave the sheet open in state, ready to reappear on the next rotation.
  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP_QUERY);

    function closeOnDesktop(event) {
      if (event.matches) {
        setOpen(false);
      }
    }

    desktop.addEventListener("change", closeOnDesktop);

    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const slotCount = primary.length + (overflow.length > 0 ? 1 : 0);

  return (
    <>
      <nav
        aria-label="Primary navigation"
        className="dashboard-tabbar fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden"
      >
        <ul className={`dashboard-tabbar-row mx-auto grid max-w-lg px-1 ${COLUMN_CLASS[slotCount]}`}>
          {primary.map((item) => {
            const isActive = activeItem?.to === item.to;

            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  aria-current={isActive ? "page" : undefined}
                  className={`${SLOT_CLASS} ${slotTone(isActive)}`}
                >
                  <span
                    className={`grid h-7 w-12 place-items-center rounded-full transition ${pillTone(isActive)}`}
                  >
                    <LineIcon name={item.icon} className="h-5 w-5" />
                  </span>
                  <span className={LABEL_CLASS}>{item.tabLabel ?? item.label}</span>
                </Link>
              </li>
            );
          })}

          {overflow.length > 0 ? (
            <li>
              <button
                ref={moreRef}
                type="button"
                aria-controls={SHEET_ID}
                aria-expanded={open}
                onClick={() => setOpen((current) => !current)}
                className={`${SLOT_CLASS} w-full ${slotTone(activeInOverflow || open)}`}
              >
                <span
                  className={`grid h-7 w-12 place-items-center rounded-full transition ${pillTone(activeInOverflow || open)}`}
                >
                  <LineIcon name="more" className="h-5 w-5" />
                </span>
                <span className={LABEL_CLASS}>More</span>
                {/* aria-current would be wrong on a control that does not
                    navigate, so the current section is named here instead. */}
                {activeInOverflow ? (
                  <span className="sr-only">(current section: {activeItem.label})</span>
                ) : null}
              </button>
            </li>
          ) : null}
        </ul>
      </nav>

      {/* Unmounted when closed rather than faded out, for the reason documented
          in PublicNavbar.jsx: a hidden-by-opacity panel stays in the
          accessibility tree and the tab order. */}
      {open ? (
        <>
          {/* The scrim already intercepts every outside pointer event, so there
              is deliberately no document-level mousedown listener here. */}
          <div
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setOpen(false);
              }
            }}
            className="fixed inset-0 z-[45] bg-hero/45 backdrop-blur-[2px] lg:hidden"
          />

          <div
            id={SHEET_ID}
            className="dashboard-tabbar fixed inset-x-0 bottom-0 z-[45] rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl shadow-slate-950/25 lg:hidden"
          >
            <div className="mx-auto max-w-lg px-3 pb-3 pt-2">
              <div aria-hidden="true" className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-300" />
              <p className="px-2 pb-1 text-xs font-black uppercase tracking-[0.18em] text-brand-700">
                More
              </p>

              <ul className="grid max-h-[60dvh] gap-1 overflow-y-auto">
                {overflow.map((item) => {
                  const isActive = activeItem?.to === item.to;

                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={`group flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition ${
                          isActive
                            ? "bg-gradient-to-r from-brand-600 to-brand-deep-700 text-white shadow-sm shadow-brand-deep-700/20"
                            : "text-slate-600 hover:bg-slate-100 hover:text-ink"
                        }`}
                      >
                        <span
                          className={`grid h-9 w-9 place-items-center rounded-lg border transition ${
                            isActive
                              ? "border-white/15 bg-white/10 text-white"
                              : "border-slate-200 bg-white text-brand-800 group-hover:border-brand-200 group-hover:bg-brand-50"
                          }`}
                        >
                          <LineIcon name={item.icon} className="h-4.5 w-4.5" />
                        </span>
                        <span className="min-w-0 truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
