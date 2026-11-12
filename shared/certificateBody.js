export const CUSTOM_CERTIFICATE_TEMPLATE = "CUSTOM_BODY_V1";
export const PREDEFINED_CERTIFICATE_TEMPLATE = "PATIENT_SCOPE_V1";
export const MAX_CERTIFICATE_BODY_LENGTH = 10000;
const MAX_NODES = 1000;
const MAX_DEPTH = 12;

// PDFKit's standard Helvetica fonts use WinAnsi, including these mapped glyphs.
const printableText = /^[\t\n\r\u0020-\u007e\u00a0-\u00ffŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™]*$/u;

const blockTypes = ["paragraph", "bulletList", "orderedList"];
const childTypes = {
  doc: blockTypes,
  paragraph: ["text", "hardBreak"],
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: blockTypes,
};

export function createEmptyCertificateBody() {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

export function certificateBodyText(body) {
  const paragraphs = [];
  const pending = body ? [body] : [];
  while (pending.length) {
    const node = pending.pop();
    if (node.type === "paragraph") {
      paragraphs.push((node.content ?? []).map(child => child.type === "hardBreak" ? "\n" : child.text.normalize("NFC")).join(""));
    } else {
      const children = node.content ?? [];
      for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
    }
  }
  return paragraphs.join("\n");
}

function hasOnlyKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every(key => keys.includes(key));
}

function validAttributes(node) {
  const { type, attrs } = node;
  if (attrs === undefined) return true;
  if (type === "paragraph") {
    return hasOnlyKeys(attrs, ["textAlign"]) && [undefined, null, "left", "center", "right", "justify"].includes(attrs.textAlign);
  }
  return type === "orderedList" && hasOnlyKeys(attrs, ["start", "type"])
    && (attrs.start === undefined || (Number.isSafeInteger(attrs.start) && attrs.start > 0))
    && [undefined, null, "1"].includes(attrs.type);
}

export function certificateBodyError(body) {
  let count = 0;
  let textLength = 0;
  let hasUnsupportedCharacters = false;
  function validNode(node, allowed, depth) {
    if (++count > MAX_NODES || depth > MAX_DEPTH) return false;
    if (!node || !allowed.includes(node.type)) return false;
    if (node.type === "text" || node.type === "hardBreak") {
      const isText = node.type === "text";
      if (!hasOnlyKeys(node, isText ? ["type", "text", "marks"] : ["type", "marks"])) return false;
      if (isText) {
        if (typeof node.text !== "string" || !node.text) return false;
        textLength += node.text.length;
        if (textLength <= MAX_CERTIFICATE_BODY_LENGTH && !printableText.test(node.text.normalize("NFC"))) {
          hasUnsupportedCharacters = true;
        }
      }
      const marks = node.marks;
      return marks === undefined || (Array.isArray(marks) && marks.length <= 1
        && marks.every(mark => hasOnlyKeys(mark, ["type"]) && mark.type === "bold"));
    }
    if (!hasOnlyKeys(node, ["type", "content", "attrs"]) || !validAttributes(node)) return false;
    if (node.type === "paragraph" && node.content === undefined) return true;
    if (!Array.isArray(node.content) || node.content.length > MAX_NODES) return false;
    if (node.type !== "paragraph" && node.content.length === 0) return false;
    if (node.type === "listItem" && node.content[0]?.type !== "paragraph") return false;
    return node.content.every(child => validNode(child, childTypes[node.type], depth + 1));
  }

  if (!validNode(body, ["doc"], 0)) return "The certificate body contains unsupported formatting or too many blocks.";
  if (textLength > MAX_CERTIFICATE_BODY_LENGTH || certificateBodyText(body).length > MAX_CERTIFICATE_BODY_LENGTH) {
    return "The certificate body must be 10,000 characters or fewer.";
  }
  if (hasUnsupportedCharacters) {
    return "Replace characters that the PDF cannot print, such as emoji, before continuing.";
  }
  return "";
}
