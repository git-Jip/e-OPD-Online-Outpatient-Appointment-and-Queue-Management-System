export function FormField({ label, error, showRequiredIndicator = false, className = "", ...inputProps }) {
  const errorId = inputProps.name ? `${inputProps.name}-error` : undefined;
  const inputId = inputProps.id ?? inputProps.name;

  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-semibold text-ink">
        {label}
        {showRequiredIndicator && inputProps.required ? (
          <span aria-hidden="true" className="text-danger-600"> *</span>
        ) : null}
      </span>
      <input
        id={inputId}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? "true" : undefined}
        className={`aesthetic-input ${
          error
            ? "border-danger-500 focus:border-danger-500 focus:ring-danger-100"
            : "border-hairline focus:border-brand-deep-500 focus:ring-brand-deep-100"
        }`}
        {...inputProps}
      />
      {error ? (
        <span id={errorId} className="mt-1.5 block text-sm font-semibold text-danger-600">
          {error}
        </span>
      ) : null}
    </label>
  );
}
