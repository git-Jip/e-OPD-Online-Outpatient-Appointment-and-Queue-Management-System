const FONT_SIZE = 11;
const INDENT = 20;

/** Render the validated, bounded certificate document as text, never as HTML. */
export function renderCertificateBody(doc, body, { left, width, ensureSpace, bodyFont }) {
  function measure(text, bold) {
    return doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(FONT_SIZE).widthOfString(text);
  }

  function paragraph(node, indent, marker, markerX) {
    const x = left + indent;
    const available = width - indent;
    const align = node.attrs?.textAlign ?? "left";
    const lines = [];
    let line = [];
    let used = 0;
    function finish(hardBreak = false) {
      lines.push({ tokens: line, used, hardBreak });
      line = [];
      used = 0;
    }
    function add(text, bold) {
      const tokenWidth = measure(text, bold);
      line.push({ text, bold, width: tokenWidth });
      used += tokenWidth;
    }
    for (const child of node.content ?? []) {
      if (child.type === "hardBreak") { finish(true); continue; }
      const bold = child.marks?.some((mark) => mark.type === "bold") ?? false;
      const tokens = child.text.normalize("NFC").replace(/\r\n?/gu, "\n").replace(/\t/gu, "    ").match(/\n|[^\S\n]+|[^\s]+/gu) ?? [];
      for (const text of tokens) {
        if (text === "\n") { finish(true); continue; }
        const tokenWidth = measure(text, bold);
        if (tokenWidth <= available) {
          if (used + tokenWidth > available && line.length) finish();
          // A wrapped word starts the next line without the separator space.
          if (!line.length && /^\s+$/u.test(text) && lines.length) continue;
          add(text, bold);
          continue;
        }
        // Split only oversized tokens; regular words retain their spelling.
        for (const character of text) {
          const characterWidth = measure(character, bold);
          if (used + characterWidth > available && line.length) finish();
          add(character, bold);
        }
      }
    }
    finish();
    bodyFont();
    const lineHeight = doc.currentLineHeight(true) + 3;
    for (const [index, current] of lines.entries()) {
      ensureSpace(lineHeight);
      const y = doc.y;
      bodyFont();
      if (marker && index === 0) {
        doc.text(marker, markerX, y, { lineBreak: false });
      }
      let cursor = x + (align === "center" ? (available - current.used) / 2
        : align === "right" ? available - current.used : 0);
      const justify = align === "justify" && index < lines.length - 1 && !current.hardBreak;
      const spaces = justify ? current.tokens.reduce((total, token) => total + (/^\s+$/u.test(token.text) ? token.text.length : 0), 0) : 0;
      const extra = spaces ? Math.max(0, available - current.used) / spaces : 0;
      // Combine adjoining tokens in one font so extraction and copy/paste retain
      // natural words; justification keeps separators separate to position them.
      const runs = [];
      for (const token of current.tokens) {
        const previous = runs.at(-1);
        if (!justify && previous?.bold === token.bold) {
          previous.text += token.text;
          previous.width += token.width;
        } else runs.push({ ...token });
      }
      for (const run of runs) {
        doc.font(run.bold ? "Helvetica-Bold" : "Helvetica").fontSize(FONT_SIZE)
          .text(run.text, cursor, y, { lineBreak: false });
        cursor += run.width + (/^\s+$/u.test(run.text) ? extra * run.text.length : 0);
      }
      doc.x = left;
      doc.y = y + lineHeight;
    }
    doc.y += 5;
  }

  function blocks(nodes, indent = 0) {
    for (const node of nodes ?? []) {
      if (node.type === "paragraph") { paragraph(node, indent); continue; }
      const start = node.type === "orderedList" ? node.attrs?.start ?? 1 : 1;
      const markers = (node.content ?? []).map((_, index) => node.type === "orderedList" ? `${BigInt(start) + BigInt(index)}.` : "\u2022");
      const gutter = Math.max(INDENT, ...markers.map((marker) => measure(marker, false) + 7));
      const childIndent = Math.min(indent + gutter, width - 40);
      const markerX = left + Math.max(0, childIndent - gutter);
      for (const [index, item] of (node.content ?? []).entries()) {
        for (const [childIndex, child] of (item.content ?? []).entries()) {
          if (child.type === "paragraph") paragraph(child, childIndent, childIndex === 0 ? markers[index] : undefined, markerX);
          else blocks([child], childIndent);
        }
      }
    }
  }

  bodyFont();
  blocks(body.content);
  bodyFont();
  doc.x = left;
}
