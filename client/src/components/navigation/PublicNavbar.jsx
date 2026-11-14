import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { HospitalLogo } from "../common/HospitalLogo.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getRoleDashboardPath } from "../../utils/auth.js";

/* Kept module-private: exporting it would cost the file its fast-refresh
   boundary (allowConstantExport does not cover array literals), and the only
   caller that needs a different set passes sections={[]} explicitly. */
const PUBLIC_NAV_SECTIONS = [
  { label: "What you can do", href: "#what-you-can-do" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Before you visit", href: "#before-you-visit" },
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
 * sections  Anchor links for the current page. Pages without anchors still
 *           offer the FAQ through a menu below the sm breakpoint.
 */
export function PublicNavbar({ variant = "solid", sections = PUBLIC_NAV_SECTIONS, showSignUp = true }) {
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

  // Closing the menu at its visibility breakpoint avoids leaving an open
  // panel behind when the viewport grows and then shrinks again.
  useEffect(() => {
    const desktop = window.matchMedia(
      showSections ? DESKTOP_QUERY : "(min-width: 640px)",
    );

    function closeOnDesktop(event) {
      if (event.matches) {
        setOpen(false);
      }
    }

    desktop.addEventListener("change", closeOnDesktop);

    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [showSections]);

  return (
    <header
      ref={headerRef}
      className={`public-navbar ${solid ? "public-navbar-solid" : ""}`}
    >
      <div className="public-navbar-bar relative mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6 lg:px-8 lg:py-4">
        {/* The hospital's actual logo, not a redrawn fragment of it: the
            wordmark and the green swoosh are part of the mark and were missing
            while this slot held a cross-only SVG. It is sized by height, and
            --eopd-header-h is set to that height plus this bar's padding -- the
            two must move together or the bar's natural height and its
            min-height disagree.

            The hospital name is NOT repeated beside it: the logo says it. That
            also retires the old subtitle, which wrapped between lg and xl and
            pushed the header to 92px.

            No "e-OPD" text beside it: the logo is the brand, and the pair made
            the header taller than it earned. That leaves this link with no text
            content at all, which is why it carries an explicit aria-label --
            without one the home link has no accessible name. */}
        <Link to="/" aria-label="e-OPD home" className="flex min-w-0 items-center">
          <HospitalLogo plated={false} className="h-12 lg:h-14" />
        </Link>

        {showSections ? (
          <nav
            aria-label="Site sections"
            className="hidden items-center gap-1 lg:flex"
          >
            {sections.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-full px-4 py-2 text-sm font-medium text-ink transition hover:bg-black/5"
              >
                {item.label}
              </a>
            ))}
          </nav>
        ) : null}

        <div className="flex items-center gap-1 sm:gap-2">
          {/* A react-router Link, deliberately NOT an entry in
              PUBLIC_NAV_SECTIONS. That array renders raw <a href>, which would
              full-page-reload the SPA, and it is gated by showSections, which
              is false on /terms, /privacy and /faq -- so an entry there would
              never appear on the very pages a reader is most likely to want it
              from. Keeping it out of that nav also preserves the e2e assertion
              that the sections nav holds exactly three anchors.

              Hidden below sm so it stays out of the bar at the supported 320px
              minimum; the menu carries it there on every public page. */}
          <Link
            to="/faq"
            className="hidden rounded-full px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-black/5 sm:inline-flex"
          >
            FAQ
          </Link>

          {dashboardPath ? (
            <Link
              to={dashboardPath}
              className="landing-cta whitespace-nowrap px-3 py-2.5 text-sm sm:px-5"
            >
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="landing-cta inline-flex items-center justify-center px-4 py-2.5 text-sm"
              >
                Sign In
              </Link>
              {showSignUp ? (
                <Link
                  to="/signup"
                  className={`landing-cta px-5 py-2.5 text-sm ${
                    showSections ? "hidden lg:inline-flex" : "hidden sm:inline-flex"
                  }`}
                >
                  Sign Up
                </Link>
              ) : null}
            </>
          )}

          <button
            ref={toggleRef}
            type="button"
            aria-controls={PANEL_ID}
            aria-expanded={open}
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((current) => !current)}
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition hover:bg-black/5 sm:h-11 sm:w-11 ${showSections ? "lg:hidden" : "sm:hidden"}`}
          >
            <NavIcon name={open ? "close" : "menu"} />
          </button>
        </div>
      </div>

      {/* Unmounted when closed, never merely faded out. An opacity-0 or
          max-height-0 panel stays in the accessibility tree and in the tab
          order, so a closed menu would still announce its links and catch
          keyboard focus. Animate it and that regression comes back. */}
      {open ? (
        <div
          id={PANEL_ID}
          className={`public-navbar-panel relative ${showSections ? "lg:hidden" : "sm:hidden"}`}
        >
          <nav
            aria-label={showSections ? "Site sections" : "Public navigation"}
            className="mx-auto flex max-w-7xl flex-col gap-1 px-4 pb-4 pt-2 sm:px-6"
          >
            {sections.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-4 py-3 text-base font-medium text-ink transition hover:bg-black/5"
              >
                {item.label}
              </a>
            ))}

            {/* A Link, not an anchor: /faq is a route. This is how FAQ stays
                reachable below sm, where the bar's own FAQ link is hidden. */}
            <Link
              to="/faq"
              onClick={() => setOpen(false)}
              className="rounded-xl px-4 py-3 text-base font-medium text-ink transition hover:bg-black/5"
            >
              FAQ
            </Link>
            <Link to="/feedback" onClick={() => setOpen(false)} className="rounded-xl px-4 py-3 text-base font-medium text-ink transition hover:bg-black/5">Patient feedback</Link>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
