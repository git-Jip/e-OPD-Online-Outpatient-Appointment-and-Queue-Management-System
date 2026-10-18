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

export function Pager({ page, pageCount = null, hasPrevious, hasNext, onPrevious, onNext, itemName = "records", className = "" }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <button type="button" aria-label={`Previous page of ${itemName}`} title="Previous page" className="quiet-action grid h-10 w-10 place-items-center px-0 py-0 disabled:cursor-not-allowed disabled:opacity-40" disabled={!hasPrevious} onClick={onPrevious}>
        <ChevronIcon direction="left" />
      </button>
      <span className="text-sm font-medium text-ink-soft">Page {page}{pageCount ? ` of ${pageCount}` : ""}</span>
      <button type="button" aria-label={`Next page of ${itemName}`} title="Next page" className="quiet-action grid h-10 w-10 place-items-center px-0 py-0 disabled:cursor-not-allowed disabled:opacity-40" disabled={!hasNext} onClick={onNext}>
        <ChevronIcon direction="right" />
      </button>
    </div>
  );
}
