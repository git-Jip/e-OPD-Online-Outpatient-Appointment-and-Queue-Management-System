import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getRoleDashboardPath } from "../../utils/auth.js";

/* Kept module-private: exporting it would cost the file its fast-refresh
   boundary (allowConstantExport does not cover array literals), and the only
   caller that needs a different set passes sections={[]} explicitly. */
const PUBLIC_NAV_SECTIONS = [
  { label: "Features", href: "#features" },
  { label: "Services", href: "#services" },
  { label: "Process", href: "#process" },
  { label: "About", href: "#about" },
];

const PANEL_ID = "public-navbar-panel";

/* Scroll depth at which the overlay header commits to its solid state. */
const SOLID_AFTER_PX = 24;

/* Must stay in sync with the lg breakpoint and the --eopd-header-h media query. */
const DESKTOP_QUERY = "(min-width: 1024px)";

const navIconPaths = {
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6l-12 12",
};

function NavIcon({ name, className = "h-6 w-6" }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
      <path
        d={navIconPaths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

/**
 * Shared header for the public site.
 *
 * variant   "solid" paints navy from first paint (legal pages: no hero, and no
 *           scroll listener is mounted). "overlay" starts transparent behind a
 *           readability scrim so the landing hero reads full-bleed, then turns
 *           solid once the page scrolls.
 * sections  Anchor links for the current page. Passing [] on pages with no
 *           matching sections also drops the hamburger and the panel.
 */
export function PublicNavbar({ variant = "solid", sections = PUBLIC_NAV_SECTIONS }) {
  const { user } = useAuth();
  const dashboardPath = user ? getRoleDashboardPath(user.role) : null;

  const headerRef = useRef(null);
  const toggleRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const isOverlay = variant === "overlay";
  const showSections = sections.length > 0;

  /* Covers all three cases at once: legal pages are solid from paint, the
     landing header goes solid past the threshold, and an open panel is never
     left floating over the hero photo without a background behind it. */
  const solid = !isOverlay || scrolled || open;

  useEffect(() => {
    if (!isOverlay) {
      setScrolled(false);
      return undefined;
    }

    function syncScrolled() {
      setScrolled(window.scrollY > SOLID_AFTER_PX);
    }

    // Run once up front, otherwise a reload partway down the page, or a
    // /#about deep link, paints a transparent header over ordinary content.
    syncScrolled();
    window.addEventListener("scroll", syncScrolled, { passive: true });

    return () => window.removeEventListener("scroll", syncScrolled);
  }, [isOverlay]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    function closeWhenOutside(event) {
      if (!headerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", closeWhenOutside);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("mousedown", closeWhenOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  // Rotating a tablet up to desktop width hides the panel via lg:hidden but
  // would otherwise leave the open state behind, ready to flip back on rotate.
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

  return (
    <header
      ref={headerRef}
      className={`public-navbar ${solid ? "public-navbar-solid" : ""}`}
    >
      {isOverlay ? (
        <div
          aria-hidden="true"
          className={`public-navbar-scrim ${solid ? "opacity-0" : "opacity-100"}`}
        />
      ) : null}

      <div className="public-navbar-bar relative mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6 lg:px-8 lg:py-4">
        <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="brand-mark h-10 w-10 shrink-0 text-lg sm:h-11 sm:w-11 sm:text-xl">+</span>
          <span className="min-w-0">
            <span className="block text-lg font-black leading-5 tracking-tight text-white sm:text-xl">
              e-OPD
            </span>
            {/* Hidden between lg and xl: that is where the pill nav and the auth
                buttons appear but the bar is not yet wide enough for all three,
                so the subtitle wraps to a second line and pushes the header to
                92px, desyncing it from --eopd-header-h. */}
            <span className="hidden text-xs font-semibold uppercase tracking-[0.18em] text-brand-100 sm:block lg:hidden xl:block">
              Balayan Bayview Hospital and Medical Center
            </span>
          </span>
        </Link>

        {showSections ? (
          <nav
            aria-label="Site sections"
            className="hidden rounded-full border border-white/20 bg-white/15 p-1 shadow-sm shadow-slate-950/10 backdrop-blur lg:flex"
          >
            {sections.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-full px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20"
              >
                {item.label}
              </a>
            ))}
          </nav>
        ) : null}

        <div className="flex items-center gap-1 sm:gap-2">
          {dashboardPath ? (
            <Link
              to={dashboardPath}
              className="primary-action whitespace-nowrap px-3 py-2.5 text-sm sm:px-5"
            >
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex rounded-xl px-3 py-2.5 text-sm font-black text-white transition hover:bg-white/15 sm:px-4"
              >
                Sign In
              </Link>
              <Link
                to="/signup"
                className={`primary-action px-5 py-2.5 text-sm ${
                  showSections ? "hidden lg:inline-flex" : "hidden sm:inline-flex"
                }`}
              >
                Get Started
              </Link>
            </>
          )}

          {showSections ? (
            <button
              ref={toggleRef}
              type="button"
              aria-controls={PANEL_ID}
              aria-expanded={open}
              aria-label={open ? "Close menu" : "Open menu"}
              onClick={() => setOpen((current) => !current)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white transition hover:bg-white/15 sm:h-11 sm:w-11 lg:hidden"
            >
              <NavIcon name={open ? "close" : "menu"} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Unmounted when closed, never merely faded out. An opacity-0 or
          max-height-0 panel stays in the accessibility tree and in the tab
          order, so a closed menu would still announce its links and catch
          keyboard focus. Animate it and that regression comes back. */}
      {showSections && open ? (
        <div id={PANEL_ID} className="public-navbar-panel relative lg:hidden">
          <nav
            aria-label="Site sections"
            className="mx-auto flex max-w-7xl flex-col gap-1 px-4 pb-4 pt-2 sm:px-6"
          >
            {sections.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-4 py-3 text-base font-bold text-white transition hover:bg-white/15"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
