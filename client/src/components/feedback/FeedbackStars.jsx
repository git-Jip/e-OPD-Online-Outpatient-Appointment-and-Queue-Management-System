const labels = ["Very poor", "Poor", "Fair", "Good", "Excellent"];

export function FeedbackStars({ value, onChange, disabled = false }) {
  if (!onChange) return <span aria-label={`${value} out of 5 stars`} className="inline-flex text-xl tracking-wider text-amber-600">
    <span aria-hidden="true">{"★".repeat(value)}<span className="text-ink-soft/40">{"☆".repeat(5 - value)}</span></span>
  </span>;
  return <fieldset disabled={disabled}>
    <legend className="text-sm font-semibold text-ink">Your rating <span className="text-ink-soft">(required)</span></legend>
    <div className="mt-2 flex flex-wrap gap-2">
      {labels.map((label, index) => <label key={label} className="relative cursor-pointer">
        <input type="radio" name="feedback-rating" value={index + 1} checked={value === index + 1}
          onChange={() => onChange(index + 1)} aria-label={`${index + 1} ${index ? "stars" : "star"} — ${label}`}
          className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed" />
        <span aria-hidden="true" className={`grid h-11 w-11 place-items-center rounded-lg border text-3xl peer-focus-visible:ring-2 peer-focus-visible:ring-brand-600 ${index < value ? "border-amber-300 bg-amber-50 text-amber-600" : "border-hairline text-ink-soft"}`}>★</span>
      </label>)}
    </div>
    <p className="mt-2 text-sm text-ink-soft">{value ? `${value} / 5 — ${labels[value - 1]}` : "Select a star rating."}</p>
  </fieldset>;
}
