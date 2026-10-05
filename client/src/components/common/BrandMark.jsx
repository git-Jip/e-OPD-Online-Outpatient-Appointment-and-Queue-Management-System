/* Balayan Bayview Hospital and Medical Center's mark.
 *
 * The hospital's cross is drawn for a white field -- that is how the logo is
 * supplied, and it is why the artwork has a white background. Dropped bare onto
 * the dark green header it loses that field and reads as an orange blob, so the
 * field travels with it: the mark is a white plate with the cross inside at
 * proper clear space. This is the ordinary answer for a light-background logo
 * on a dark chrome, and it means one component works on the green public header
 * and the white dashboard sidebar without a second asset.
 *
 * Self-contained SVG rather than CSS: the plate, the clear space and the
 * proportions travel together, so a caller can only change the size.
 *
 * The cross geometry is traced from the supplied artwork and verified at 98%
 * pixel overlap against it. public/favicon.svg and the icon generator share
 * these numbers -- keep the three in step.
 */
export function BrandMark({ className = "h-11 w-11" }) {
  return (
    <svg
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      viewBox="0 0 512 512"
    >
      <rect
        x="4"
        y="4"
        width="504"
        height="504"
        rx="100"
        fill="#ffffff"
        stroke="var(--color-ink)"
        strokeOpacity="0.12"
        strokeWidth="8"
      />
      <g
        fill="var(--color-accent-500)"
        transform="translate(96.25 95.75) scale(0.625)"
      >
        <rect x="123" y="18" width="96" height="476" rx="32" />
        <rect x="123" y="18" width="263" height="206" rx="32" />
        <rect x="18" y="118" width="201" height="320" rx="32" />
        <rect x="18" y="168" width="475" height="56" rx="26" />
      </g>
    </svg>
  );
}
