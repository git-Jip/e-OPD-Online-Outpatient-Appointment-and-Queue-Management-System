export function CancellationReasonField({ value, onChange, disabled }) {
  return (
    <label className="block text-sm font-medium text-ink">
      Cancellation reason
      <textarea
        className="aesthetic-input mt-1.5 w-full rounded-lg text-sm"
        rows={3}
        required
        maxLength={500}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
    </label>
  );
}
