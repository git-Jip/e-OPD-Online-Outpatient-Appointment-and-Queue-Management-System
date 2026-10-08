import { useEffect, useRef } from "react";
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

function slotTone(isActive) {
  return isActive ? "text-brand-800" : "text-ink-soft";
}

/* The sidebar marks the active row with a full-width gradient pill. At 62px a
   full-slot gradient is far too heavy, so the bar carries the same gradient
   tokens on a small pill behind the icon instead. */
function pillTone(isActive) {
  return isActive ? "bg-accent-cta text-white" : "";
}

export function DashboardTabBar({ navigation, pathname }) {
  const activeItem = getActiveNavigationItem(pathname, navigation);
  const activeRef = useRef(null);

  /* Without this, navigating to a section whose tab sits off the right of the
     bar leaves the bar looking as though nothing is selected. `nearest` keeps
     it from scrolling when the tab is already visible. */
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav
      aria-label="Primary navigation"
      className="dashboard-tabbar fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-white/95 lg:hidden"
    >
      <ul className="dashboard-tabbar-row no-scrollbar flex overflow-x-auto px-1">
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
    </nav>
  );
}
