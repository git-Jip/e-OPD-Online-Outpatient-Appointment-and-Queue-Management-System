const MIN_COLUMN_WIDTH = 46;

/* Relative column weights. Diagnosis can contain 1000 characters and wraps
   rather than truncating, so it takes the widest share. */
const COLUMN_WEIGHTS = {
  diagnosis: 3.4,
  patient: 1.5,
  doctor: 1.5,
  date: 0.9,
  time: 0.9,
  number: 0.7,
};

export function columnWidths(headers, available) {
  const weights = headers.map((header) => COLUMN_WEIGHTS[header.key] ?? 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) =>
    Math.max(MIN_COLUMN_WIDTH, (weight / total) * available),
  );
}

export function cellText(value) {
  if (value === null || value === undefined) return "";
  return String(value);
}

export function wrapCellLines(doc, text, width) {
  const lines = [];
  for (const paragraph of text.replace(/\r\n?/gu, "\n").split("\n")) {
    if (!paragraph) {
      lines.push("");
      continue;
    }
    let remaining = Array.from(paragraph);
    while (remaining.length) {
      let low = 1;
      let high = remaining.length;
      let fit = 1;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        if (doc.widthOfString(remaining.slice(0, middle).join("")) <= width) {
          fit = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      if (fit < remaining.length) {
        const breakAt = remaining.lastIndexOf(" ", fit - 1);
        if (breakAt > 0) fit = breakAt + 1;
      }
      lines.push(remaining.slice(0, fit).join("").trimEnd());
      remaining = remaining.slice(fit);
      while (remaining[0] === " ") remaining.shift();
    }
  }
  return lines;
}
