/* The pager every long list uses: two arrows with the page position between
 * them. The arrows carry no words, so each one keeps a label for screen
 * readers and a disabled state strong enough to read at a glance. */
function ChevronIcon({ direction }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4">
      <path
        d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

const arrowClassName =
  "quiet-action grid h-10 w-10 place-items-center px-0 py-0 disabled:cursor-not-allowed disabled:opacity-40";

export function Pager({
  page,
  // Left out by a cursor-paged list, which cannot know how many pages exist.
  pageCount = null,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  itemName = "records",
  className = "",
}) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <button
        type="button"
        aria-label={`Previous page of ${itemName}`}
        title="Previous page"
        className={arrowClassName}
        disabled={!hasPrevious}
        onClick={onPrevious}
      >
        <ChevronIcon direction="left" />
      </button>
      <span className="text-sm font-medium text-ink-soft">
        Page {page}
        {pageCount ? ` of ${pageCount}` : ""}
      </span>
      <button
        type="button"
        aria-label={`Next page of ${itemName}`}
        title="Next page"
        className={arrowClassName}
        disabled={!hasNext}
        onClick={onNext}
      >
        <ChevronIcon direction="right" />
      </button>
    </div>
  );
}
