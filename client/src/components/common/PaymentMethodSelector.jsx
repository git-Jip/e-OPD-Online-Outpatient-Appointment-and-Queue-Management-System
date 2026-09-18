export function PaymentMethodSelector({
  title,
  methods,
  selectedId,
  onSelectionChange,
  disabled = false,
  className = "",
}) {
  return (
    <fieldset
      aria-busy={disabled}
      className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/5 sm:p-5 ${className}`}
    >
      <legend className="sr-only">{title}</legend>
      <div>
        <h3 className="text-base font-black text-slate-950">{title}</h3>
        <p className="mt-1 text-xs font-semibold text-slate-500">
          Select one option to continue.
        </p>
      </div>

      <div
        className="mt-4 grid gap-3 md:grid-cols-2"
        role="radiogroup"
        aria-label={title}
      >
        {methods.map((method) => {
          const isSelected = selectedId === method.id;

          return (
            <button
              key={method.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onSelectionChange(method.id)}
              className={`group flex min-w-0 items-center gap-3 rounded-xl border p-4 text-left outline-none transition duration-200 hover:-translate-y-0.5 hover:border-cyan-300 hover:bg-cyan-50/50 focus-visible:ring-4 focus-visible:ring-cyan-100 disabled:translate-y-0 disabled:cursor-wait disabled:opacity-60 ${
                isSelected
                  ? "border-cyan-600 bg-cyan-50/70 shadow-sm shadow-cyan-900/10 ring-2 ring-cyan-100"
                  : "border-slate-200 bg-white"
              }`}
            >
              <span
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl transition ${
                  isSelected
                    ? "bg-gradient-to-br from-cyan-600 to-blue-700 text-white"
                    : "bg-slate-100 text-slate-500 group-hover:bg-white group-hover:text-cyan-700"
                }`}
              >
                {method.icon}
              </span>

              <span className="min-w-0 flex-1">
                <span className="block font-black text-slate-950">
                  {method.label}
                </span>
                <span className="mt-1 block text-xs font-medium leading-5 text-slate-500">
                  {method.description}
                </span>
              </span>

              <span
                aria-hidden="true"
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition ${
                  isSelected
                    ? "border-cyan-600 bg-white"
                    : "border-slate-300 bg-white"
                }`}
              >
                <span
                  className={`h-3 w-3 rounded-full bg-cyan-600 transition duration-200 ${
                    isSelected ? "scale-100 opacity-100" : "scale-0 opacity-0"
                  }`}
                />
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
