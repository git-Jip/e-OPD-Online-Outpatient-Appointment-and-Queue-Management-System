function EyeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
    >
      <path d="m3 3 18 18" />
      <path d="M10.58 10.58A2 2 0 0 0 12 14a2 2 0 0 0 1.42-.58" />
      <path d="M9.88 4.24A10.73 10.73 0 0 1 12 4c6.5 0 10 8 10 8a18.5 18.5 0 0 1-3.18 4.31" />
      <path d="M6.61 6.61A18.1 18.1 0 0 0 2 12s3.5 8 10 8a10.9 10.9 0 0 0 5.39-1.39" />
    </svg>
  );
}

export function PasswordField({
  label = "Password",
  error,
  visible,
  onToggleVisibility,
  className = "",
  ...inputProps
}) {
  const errorId = inputProps.name ? `${inputProps.name}-error` : undefined;
  const inputId = inputProps.id ?? inputProps.name;
  const visibilityLabel = visible ? "Hide password" : "Show password";

  return (
    <div className={`block ${className}`}>
      <label
        htmlFor={inputId}
        className="mb-1.5 block text-sm font-bold text-slate-700"
      >
        {label}
      </label>
      <span className="relative block">
        <input
          id={inputId}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={error ? "true" : undefined}
          className={`aesthetic-input pr-14 sm:pr-16 ${
            error
              ? "border-red-300 focus:border-red-500 focus:ring-red-100"
              : "border-slate-200 focus:border-blue-500 focus:ring-blue-100"
          }`}
          type={visible ? "text" : "password"}
          {...inputProps}
        />
        <button
          type="button"
          aria-label={visibilityLabel}
          aria-pressed={visible}
          onClick={onToggleVisibility}
          className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl border border-transparent text-blue-600 transition hover:border-blue-100 hover:bg-blue-50 hover:text-blue-700 sm:right-3"
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </span>
      {error ? (
        <span id={errorId} className="mt-1.5 block text-sm font-semibold text-red-600">
          {error}
        </span>
      ) : null}
    </div>
  );
}
