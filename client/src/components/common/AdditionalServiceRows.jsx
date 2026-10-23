export function AdditionalServiceRows({ services, onChange, onRemove, removeIcon = "×" }) {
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
