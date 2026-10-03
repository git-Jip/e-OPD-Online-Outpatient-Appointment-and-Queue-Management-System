import { statusPresentation } from "../../utils/statusTone.js";

/* The pill every clinical status is shown in.
 *
 * Colour and shape always agree, because the shape is what survives when colour
 * does not: on a green-branded interface, or for a viewer with red-green colour
 * blindness, the tick is doing the work the hue used to. WCAG 1.4.1 asks for the
 * same thing.
 *
 * Glyphs are module-private so this file exports only components, which keeps
 * its fast-refresh boundary intact -- same reason LineIcon keeps its paths
 * private.
 */
const glyphPaths = {
  clock: "M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Z",
  check: "m5 13 4 4L19 7",
  checkDouble: "m2 13 4 4 8-9M12 15l2 2 8-9",
  cross: "M7 7l10 10M17 7 7 17",
  dash: "M6 12h12",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l2 3H4l2-3ZM10 22h4",
  skip: "M5 6l7 6-7 6V6ZM14 6l7 6-7 6V6Z",
  queue: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  arrowIn: "M12 4v12m0 0 4-4m-4 4-4-4M4 20h16",
  arrowBack: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12H8",
  cash: "M4 7h16v10H4V7Zm8 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z",
  eye: "M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Zm10 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
};

function StatusGlyph({ name, className }) {
  // A filled dot reads as "happening right now" in a way an outline does not.
  if (name === "dot") {
    return (
      <svg aria-hidden="true" className={className} viewBox="0 0 24 24">
        <circle cx="12" cy="12" fill="currentColor" r="6" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d={glyphPaths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.4"
      />
    </svg>
  );
}

const sizeClasses = {
  sm: "gap-1 px-2.5 py-1 text-xs font-semibold uppercase",
  md: "gap-1.5 px-3 py-1 text-sm font-semibold",
};

const glyphSize = {
  sm: "h-3 w-3 shrink-0",
  md: "h-3.5 w-3.5 shrink-0",
};

/**
 * Renders a clinical status as a coloured pill with a matching glyph.
 * @param kind - Which status set the value belongs to.
 * @param status - The status enum value.
 * @param size - "sm" for dense lists, "md" for detail panels.
 * @param label - Overrides the derived label when the caller words it differently.
 * @param className - Extra layout classes from the caller.
 */
export function StatusBadge({
  kind,
  status,
  size = "sm",
  label,
  className = "",
}) {
  const presentation = statusPresentation(kind, status);

  return (
    <span
      className={`inline-flex w-fit items-center rounded-full border ${sizeClasses[size]} ${presentation.className} ${className}`}
    >
      <StatusGlyph className={glyphSize[size]} name={presentation.icon} />
      {label ?? presentation.label}
    </span>
  );
}
