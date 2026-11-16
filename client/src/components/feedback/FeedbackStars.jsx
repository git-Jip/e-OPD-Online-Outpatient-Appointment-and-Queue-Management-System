export function FeedbackStars({ value }) {
  return <span aria-label={`${value} out of 5 stars`} className="inline-flex text-xl tracking-wider text-amber-600">
    <span aria-hidden="true">{"★".repeat(value)}<span className="text-ink-soft/40">{"☆".repeat(5 - value)}</span></span>
  </span>;
}
