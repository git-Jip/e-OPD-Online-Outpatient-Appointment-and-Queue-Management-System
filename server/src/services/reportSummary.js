const RECORD_LABELS = {
  APPOINTMENTS: ["appointment", "appointments"],
  QUEUE: ["queue entry", "queue entries"],
  DOCTOR_SCHEDULES: ["schedule", "schedules"],
  PATIENT_VISITS: ["completed visit", "completed visits"],
};

export function reportSummary(type, rows) {
  if (type === "PAYMENTS") {
    // Add the exported amounts in cents, avoiding floating point accumulation.
    const sum = key => (rows.reduce((cents, row) => {
      const amount = Number(row[key]);
      return cents + (Number.isFinite(amount) ? Math.round(amount * 100) : 0);
    }, 0) / 100).toFixed(2);
    return { label: "Total", values: { due: sum("due"), paid: sum("paid") } };
  }
  const labels = RECORD_LABELS[type] ?? ["record", "records"];
  return { label: `Total: ${rows.length} ${labels[rows.length === 1 ? 0 : 1]}`, values: null };
}
