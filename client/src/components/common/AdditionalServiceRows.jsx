const money = (value) => new Intl.NumberFormat("en-PH", {
  style: "currency", currency: "PHP",
}).format(value);

export function AdditionalServiceRows({ services, onChange, onRemove, removeIcon = "×", quantityEnabled = false, disabled = false }) {
  if (quantityEnabled) return services.map((service, index) => (
    <div key={index} className="min-w-0 space-y-3 rounded-xl border border-hairline bg-canvas-soft p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-ink">Service {index + 1}</p>
        <button type="button" disabled={disabled} onClick={() => onRemove(index)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-danger-200 bg-white text-danger-700 hover:bg-danger-50 disabled:opacity-50"
          aria-label={`Remove additional service ${index + 1}`} title="Remove additional service">{removeIcon}</button>
      </div>
      <label className="block text-sm text-ink">
        Service name
        <input required maxLength={150} value={service.label} disabled={disabled}
          onChange={(event) => onChange(index, "label", event.target.value)}
          className="aesthetic-input mt-1 rounded-lg" placeholder="Enter service name" aria-label={`Service name ${index + 1}`} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm text-ink">
          Unit price
          <input required min="0.01" max="1000000" step="0.01" type="number" value={service.amount} disabled={disabled}
            onChange={(event) => onChange(index, "amount", event.target.value)}
            className="aesthetic-input mt-1 rounded-lg" aria-label={`Service unit price ${index + 1}`} />
        </label>
        <label className="text-sm text-ink">
          Quantity
          <input required min="1" max="999" step="1" type="number" value={service.quantity ?? "1"} disabled={disabled}
            onChange={(event) => onChange(index, "quantity", event.target.value)}
            className="aesthetic-input mt-1 rounded-lg" aria-label={`Service quantity ${index + 1}`} />
        </label>
      </div>
      <p className="flex items-center justify-between gap-3 text-sm text-ink-soft">
        <span>Service total</span>
        <span className="font-semibold tabular-nums text-ink">{money(Math.round(Number(service.amount || 0) * 100) * Number(service.quantity || 0) / 100)}</span>
      </p>
    </div>
  ));

  return services.map((service, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] gap-2">
    <input value={service.label} onChange={event => onChange(index, "label", event.target.value)}
      className="aesthetic-input rounded-lg" placeholder="Service name" aria-label={`Service name ${index + 1}`} />
    <input min="0" step="0.01" type="number" value={service.amount} onChange={event => onChange(index, "amount", event.target.value)}
      className="aesthetic-input rounded-lg" placeholder="Amount" aria-label={`Service amount ${index + 1}`} />
    <button type="button" onClick={() => onRemove(index)}
      className="grid h-11 w-11 place-items-center rounded-lg border border-danger-200 bg-white text-danger-700 hover:bg-danger-50"
      aria-label="Remove additional service" title="Remove additional service">{removeIcon}</button>
  </div>);
}
