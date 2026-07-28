export function FormField({ label, error, className = "", ...inputProps }) {
  const errorId = inputProps.name ? `${inputProps.name}-error` : undefined;
  const inputId = inputProps.id ?? inputProps.name;

  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-bold text-slate-700">
        {label}
      </span>
      <input
        id={inputId}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? "true" : undefined}
        className={`aesthetic-input ${
          error
            ? "border-red-300 focus:border-red-500 focus:ring-red-100"
            : "border-slate-200 focus:border-blue-500 focus:ring-blue-100"
        }`}
        {...inputProps}
      />
      {error ? (
        <span id={errorId} className="mt-1.5 block text-sm font-semibold text-red-600">
          {error}
        </span>
      ) : null}
    </label>
  );
}
