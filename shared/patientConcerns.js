export function normalizeConcernLabel(label) {
  return label.trim().replace(/\s+/gu, " ");
}

export function concernText(selections, otherConcern = "") {
  const labels = selections
    .map((selection) => selection.label)
    .sort((left, right) =>
      left.localeCompare(right, "en", { sensitivity: "base" }) || left.localeCompare(right, "en"));
  const other = otherConcern.trim();
  return [...labels, ...(other ? [`Other concern: ${other}`] : [])].join("; ");
}
