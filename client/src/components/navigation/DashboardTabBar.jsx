import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LineIcon } from "./LineIcon.jsx";
import { getActiveNavigationItem } from "./dashboardNavigation.js";

/* Every destination is in the bar and the row scrolls sideways. There is no
 * More button and no bottom sheet: an overflow menu hid whole sections behind
 * an extra tap and a second navigation pattern, and which sections were hidden
 * depended on the role.
 *
 * The cost of scrolling is that an off-screen tab is easy to miss, so the bar
 * scrolls the active item into view -- otherwise a staff member deep in the
 * list would land on a page whose tab is not visible.
 */

/* At 320px, 80px slots hid every item after the fourth with no visual cue.
   A slightly wider slot leaves the next item partially visible. */
const SLOT_CLASS =
  "flex h-full w-[5.25rem] min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-1.5 transition";

const LABEL_CLASS = "w-full truncate text-center text-[11px] font-semibold leading-[1.1]";
const EDGE_TOLERANCE = 5;

function slotTone(isActive) {
  return isActive ? "text-brand-800" : "text-ink-soft";
}

/* The sidebar marks the active row with a full-width gradient pill. At 62px a
   full-slot gradient is far too heavy, so the bar carries the same gradient
   tokens on a small pill behind the icon instead. */
function pillTone(isActive) {
  return isActive ? "bg-accent-cta text-white" : "";
}

function ScrollButton({ direction, onClick }) {
  return (
    <button
      type="button"
      aria-label={`Scroll navigation ${direction}`}
      onClick={onClick}
      className={`grid h-full w-full place-items-center text-brand-800 transition hover:bg-canvas-soft focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600 ${direction === "left" ? "border-r" : "border-l"} border-hairline`}
    >
      <svg
        aria-hidden="true"
        className={`h-5 w-5 ${direction === "left" ? "rotate-180" : ""}`}
        fill="none"
        viewBox="0 0 24 24"
      >
        <path
          d="m9 18 6-6-6-6"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        />
      </svg>
    </button>
  );
}

export function DashboardTabBar({ navigation, pathname }) {
  const activeItem = getActiveNavigationItem(pathname, navigation);
  const activeRef = useRef(null);
  const frameRef = useRef(null);
  const rowRef = useRef(null);
  const [scrollEdges, setScrollEdges] = useState({
    overflow: false,
    left: false,
    right: false,
  });

  const updateScrollEdges = useCallback(() => {
    const frame = frameRef.current;
    const row = rowRef.current;
    if (!frame || !row) return;

    const overflow = row.scrollWidth > frame.clientWidth + EDGE_TOLERANCE;
    const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
    const next = {
      overflow,
      left: overflow && row.scrollLeft > EDGE_TOLERANCE,
      right: overflow && row.scrollLeft < maxScroll - EDGE_TOLERANCE,
    };
    setScrollEdges((previous) =>
      previous.overflow === next.overflow &&
      previous.left === next.left &&
      previous.right === next.right
        ? previous
        : next,
    );
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    const row = rowRef.current;
    if (!frame || !row) return;

    const syncLayout = () => {
      activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
      updateScrollEdges();
    };
    const observer = new ResizeObserver(syncLayout);
    observer.observe(frame);
    observer.observe(row);
    row.addEventListener("scroll", updateScrollEdges, { passive: true });
    syncLayout();

    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", updateScrollEdges);
    };
  }, [navigation, updateScrollEdges]);

  /* Without this, navigating to a section whose tab sits off the right of the
     bar leaves the bar looking as though nothing is selected. `nearest` keeps
     it from scrolling when the tab is already visible. */
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    updateScrollEdges();
  }, [pathname, scrollEdges.overflow, updateScrollEdges]);

  function scrollNavigation(direction) {
    const row = rowRef.current;
    if (!row) return;
    row.scrollBy({
      left: direction * Math.max(84, row.clientWidth * 0.75),
      behavior: "smooth",
    });
  }

  return (
    <nav
      aria-label="Primary navigation"
      className="dashboard-tabbar fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-white/95 lg:hidden"
    >
      <div ref={frameRef} className="flex min-w-0 items-stretch">
        {scrollEdges.overflow ? (
          <div className="w-11 shrink-0">
            {scrollEdges.left ? (
              <ScrollButton direction="left" onClick={() => scrollNavigation(-1)} />
            ) : null}
          </div>
        ) : null}
        <ul
          ref={rowRef}
          className="dashboard-tabbar-row no-scrollbar flex min-w-0 flex-1 overflow-x-auto px-1"
        >
          {navigation.map((item) => {
            const isActive = activeItem?.to === item.to;

            return (
              <li key={item.to} className="shrink-0">
                <Link
                  ref={isActive ? activeRef : undefined}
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
        </ul>
        {scrollEdges.overflow ? (
          <div className="w-11 shrink-0">
            {scrollEdges.right ? (
              <ScrollButton direction="right" onClick={() => scrollNavigation(1)} />
            ) : null}
          </div>
        ) : null}
      </div>
    </nav>
  );
}
