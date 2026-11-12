import { useEffect } from "react";
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { MAX_CERTIFICATE_BODY_LENGTH, certificateBodyText } from "../../../../shared/certificateBody.js";

const alignments = ["left", "center", "right", "justify"];

const DecimalLists = Extension.create({
  name: "certificateDecimalLists",
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, _previous, state) {
        if (!transactions.some(transaction => transaction.docChanged)) return null;
        const change = state.tr;
        state.doc.descendants((node, position) => {
          if (node.type.name !== "orderedList") return;
          const { start, type } = node.attrs;
          const validStart = Number.isSafeInteger(start) && start > 0;
          const validType = type === null || type === "1";
          if (!validStart || !validType) {
            change.setNodeMarkup(position, undefined, {
              start: validStart ? start : 1,
              type: validType ? type : null,
            });
          }
        });
        return change.docChanged ? change : null;
      },
    })];
  },
});

const extensions = [
  StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    heading: false,
    horizontalRule: false,
    italic: false,
    link: false,
    strike: false,
    underline: false,
    trailingNode: false,
  }),
  TextAlign.configure({ types: ["paragraph"], alignments, defaultAlignment: "left" }),
  DecimalLists,
];

function FormatButton({ label, pressed, disabled, onClick, children }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="min-h-9 rounded-md px-2.5 text-sm font-medium text-ink-soft hover:bg-canvas-soft focus-visible:outline-2 focus-visible:outline-brand-600 aria-pressed:bg-brand-100 aria-pressed:text-brand-800 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export default function CertificateBodyEditor({ value, onChange, disabled, readOnly }) {
  const editor = useEditor({
    extensions,
    content: value,
    editable: !disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": "Certificate body",
        "aria-multiline": "true",
        class: "min-h-56 min-w-0 px-4 py-3 text-sm leading-relaxed text-ink outline-none [overflow-wrap:anywhere] [&_ol]:list-decimal [&_ul]:list-disc [&_ol]:ps-6 [&_ul]:ps-6 [&>p+p]:mt-2",
      },
    },
    onUpdate: ({ editor: currentEditor }) => onChange(currentEditor.getJSON()),
  });
  const formatting = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      bold: currentEditor?.isActive("bold"),
      alignment: alignments.find(value => currentEditor?.isActive({ textAlign: value })),
      bullets: currentEditor?.isActive("bulletList"),
      numbers: currentEditor?.isActive("orderedList"),
    }),
  });

  useEffect(() => {
    if (!editor) return;
    const next = editor.schema.nodeFromJSON(value);
    if (!editor.state.doc.eq(next)) editor.commands.setContent(next, { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);

  const length = certificateBodyText(value).length;
  const controlsDisabled = disabled || !editor;

  return (
    <div className="space-y-2">
      <div>
        <h3 className="text-sm font-semibold text-ink">Certificate body</h3>
        {!readOnly ? <p className="mt-1 text-xs leading-5 text-ink-soft">Write the certificate here. Include the selected patient’s name.</p> : null}
      </div>
      <div className="overflow-hidden rounded-lg border border-hairline bg-white focus-within:ring-2 focus-within:ring-brand-500/40">
        {!readOnly ? (
          <div role="group" aria-label="Certificate formatting" className="flex flex-wrap gap-1 border-b border-hairline bg-canvas-soft/60 p-2">
            <FormatButton label="Bold" pressed={Boolean(formatting?.bold)} disabled={controlsDisabled} onClick={() => editor.chain().focus().toggleBold().run()}>
              <span className="font-bold">Bold</span>
            </FormatButton>
            {alignments.map((alignment) => (
              <FormatButton
                key={alignment}
                label={alignment === "justify" ? "Justify" : `Align ${alignment}`}
                pressed={formatting?.alignment === alignment}
                disabled={controlsDisabled}
                onClick={() => editor.chain().focus().setTextAlign(alignment).run()}
              >
                {alignment.charAt(0).toUpperCase() + alignment.slice(1)}
              </FormatButton>
            ))}
            <FormatButton label="Bulleted list" pressed={Boolean(formatting?.bullets)} disabled={controlsDisabled} onClick={() => editor.chain().focus().toggleBulletList().run()}>
              Bullets
            </FormatButton>
            <FormatButton label="Numbered list" pressed={Boolean(formatting?.numbers)} disabled={controlsDisabled} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
              Numbering
            </FormatButton>
          </div>
        ) : null}
        <EditorContent editor={editor} />
      </div>
      {!readOnly ? (
        <p className={`text-right text-xs ${length > MAX_CERTIFICATE_BODY_LENGTH ? "text-danger-700" : "text-ink-soft"}`}>
          {length.toLocaleString("en-PH")}/{MAX_CERTIFICATE_BODY_LENGTH.toLocaleString("en-PH")} characters
        </p>
      ) : null}
    </div>
  );
}
