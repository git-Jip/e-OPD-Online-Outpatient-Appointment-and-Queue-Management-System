import { useId, useRef } from "react";
import "./CertificateScopeField.css";

export function CertificateScopeField({ value, onChange, disabled, bulleted }) {
  const fieldId = useId();
  const bulletMirror = useRef(null);

  function syncBulletScroll(event) {
    const mirror = bulletMirror.current;
    if (mirror) mirror.scrollTop = event.currentTarget.scrollTop;
  }

  const input = (
    <textarea
      id={fieldId}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onScroll={bulleted ? syncBulletScroll : undefined}
      disabled={disabled}
      maxLength={2000}
      minLength={10}
      rows={bulleted ? 1 : 6}
      className={bulleted
        ? "certificate-scope-text text-ink placeholder:text-ink-soft"
        : "aesthetic-input mt-1.5 w-full rounded-lg leading-6 disabled:bg-canvas-soft disabled:opacity-80"}
      placeholder={bulleted
        ? "Enter the medical findings, scope, or advice. Press Enter for the next bullet."
        : "Enter the medical findings, scope, or advice you confirm for this patient. Use a new line for each point."}
    />
  );

  return (
    <div className="text-sm text-ink">
      <label htmlFor={fieldId} className="font-medium">Scope / remarks</label>
      {bulleted ? (
        <div className={`certificate-scope-editor mt-1.5 rounded-lg border border-hairline focus-within:border-accent-500 focus-within:ring-4 focus-within:ring-accent-100 ${disabled ? "bg-canvas-soft opacity-80" : "bg-white"}`}>
          {input}
          {/* Match the textarea's wrapping so each marker stays beside the start of its line. */}
          <div ref={bulletMirror} aria-hidden="true" className="certificate-scope-text certificate-scope-mirror">
            {value.split(/\r\n?|\n/u).map((line, index) => (
              <div key={index} className="certificate-scope-line">
                {!/^\s*(?:•|[-*–—](?:\s|$))/u.test(line) && <span className="certificate-scope-marker">•</span>}
                <span className="certificate-scope-line-text">{line || "\u00a0"}</span>
              </div>
            ))}
          </div>
        </div>
      ) : input}
      <p className="mt-1.5 text-right text-xs text-ink-soft">{value.length}/2,000 characters</p>
    </div>
  );
}
