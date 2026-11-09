import { inflateSync } from "node:zlib";

// PDFKit writes each stream with a direct byte length. Honor that length:
// matching an optional CR before endstream can accidentally trim a compressed
// checksum byte and make text extraction fail depending on the report content.
export function pdfStreams(bytes) {
  const source = bytes.toString("latin1");
  const streams = [];
  const pattern = /\/Length\s+(\d+)\b[\s\S]*?\bstream\r?\n/gu;
  for (let match; (match = pattern.exec(source));) {
    const start = pattern.lastIndex;
    const end = start + Number(match[1]);
    pattern.lastIndex = end;
    try {
      streams.push(inflateSync(bytes.subarray(start, end)).toString("latin1"));
    } catch {
      // Images may use a different encoding from the compressed page content.
    }
  }
  return streams;
}
