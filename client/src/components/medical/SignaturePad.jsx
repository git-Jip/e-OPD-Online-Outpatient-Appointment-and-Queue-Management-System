import { useEffect, useId, useRef, useState } from "react";

const WIDTH = 600;
const HEIGHT = 180;
const INK_WIDTH = 2.4;

function drawStrokes(canvas, strokes) {
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, WIDTH, HEIGHT);
  context.strokeStyle = "#172723";
  context.fillStyle = "#172723";
  context.lineWidth = INK_WIDTH;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) {
    if (!stroke.length) continue;
    context.beginPath();
    if (stroke.length === 1) {
      context.arc(stroke[0][0], stroke[0][1], INK_WIDTH / 2, 0, Math.PI * 2);
      context.fill();
    } else {
      context.moveTo(...stroke[0]);
      for (const point of stroke.slice(1)) context.lineTo(...point);
      context.stroke();
    }
  }
}

function hasSignature(strokes) {
  return strokes.some((stroke) => {
    if (stroke.length < 2) return false;
    let distance = 0;
    let minX = WIDTH; let maxX = 0; let minY = HEIGHT; let maxY = 0;
    for (let index = 0; index < stroke.length; index++) {
      const [x, y] = stroke[index];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      if (index) distance += Math.hypot(x - stroke[index - 1][0], y - stroke[index - 1][1]);
    }
    return distance >= 12 && Math.max(maxX - minX, maxY - minY) >= 8;
  });
}

async function signatureFile(strokes) {
  const source = document.createElement("canvas");
  source.width = WIDTH; source.height = HEIGHT;
  drawStrokes(source, strokes);
  const pixels = source.getContext("2d").getImageData(0, 0, WIDTH, HEIGHT).data;
  let left = WIDTH; let right = -1; let top = HEIGHT; let bottom = -1;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      if (!pixels[(y * WIDTH + x) * 4 + 3]) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error("Draw your signature before saving.");
  const margin = 8;
  const cropped = document.createElement("canvas");
  cropped.width = Math.max(20, right - left + 1 + margin * 2);
  cropped.height = Math.max(10, bottom - top + 1 + margin * 2);
  cropped.getContext("2d").drawImage(source, left, top, right - left + 1, bottom - top + 1,
    margin, margin, right - left + 1, bottom - top + 1);
  const blob = await new Promise((resolve) => cropped.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Your signature could not be prepared. Please try again.");
  return new File([blob], "signature.png", { type: "image/png" });
}

export function SignaturePad({ disabled = false, saving = false, onSave, onCancel, onDirtyChange }) {
  const canvasRef = useRef(null);
  const pointerRef = useRef(null);
  const pendingStrokeRef = useRef([]);
  const strokesRef = useRef([]);
  const saveRef = useRef(false);
  const [strokes, setStrokes] = useState([]);
  const [drawing, setDrawing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const hintId = useId();
  const locked = disabled || saving || preparing;

  useEffect(() => { if (canvasRef.current) drawStrokes(canvasRef.current, strokes); }, [strokes]);

  function update(next) { strokesRef.current = next; setStrokes(next); setError(""); onDirtyChange?.(Boolean(next.length)); }
  function point(event) {
    const bounds = canvasRef.current.getBoundingClientRect();
    return [Math.max(0, Math.min(WIDTH, (event.clientX - bounds.left) * WIDTH / bounds.width)),
      Math.max(0, Math.min(HEIGHT, (event.clientY - bounds.top) * HEIGHT / bounds.height))];
  }
  function start(event) {
    if (locked || pointerRef.current !== null || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    pointerRef.current = event.pointerId;
    pendingStrokeRef.current = [point(event)];
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrawing(true); setError(""); onDirtyChange?.(true);
    drawStrokes(canvasRef.current, [...strokesRef.current, pendingStrokeRef.current]);
  }
  function move(event) {
    if (locked || pointerRef.current !== event.pointerId) return;
    event.preventDefault();
    pendingStrokeRef.current.push(point(event));
    drawStrokes(canvasRef.current, [...strokesRef.current, pendingStrokeRef.current]);
  }
  function end(event, cancelled = false) {
    if (pointerRef.current !== event.pointerId) return;
    event.preventDefault();
    if (!cancelled) {
      pendingStrokeRef.current.push(point(event));
      update([...strokesRef.current, pendingStrokeRef.current]);
    } else { drawStrokes(canvasRef.current, strokesRef.current); onDirtyChange?.(Boolean(strokesRef.current.length)); }
    pendingStrokeRef.current = []; pointerRef.current = null; setDrawing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  async function save() {
    if (locked || drawing || saveRef.current) return;
    if (!hasSignature(strokesRef.current)) { setError("Draw your signature before saving. A dot or short mark is not enough."); return; }
    saveRef.current = true; setPreparing(true); setError("");
    try {
      const file = await signatureFile(strokesRef.current);
      if (await onSave(file)) update([]);
    } catch (saveError) {
      setError(saveError?.message || "Your signature could not be saved. Please try again.");
    } finally { saveRef.current = false; setPreparing(false); }
  }

  return <div className="space-y-3 rounded-xl border border-hairline bg-white p-3 sm:p-4">
    <p id={hintId} className="text-xs leading-5 text-ink-soft">Draw with your mouse, finger, or stylus. Save once to use this signature on your next certificates.</p>
    <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label="Draw your signature" aria-describedby={hintId}
      aria-disabled={locked} role="img" onPointerDown={start} onPointerMove={move} onPointerUp={(event) => end(event)}
      onPointerCancel={(event) => end(event, true)} onLostPointerCapture={(event) => end(event, true)}
      className={`block aspect-[10/3] w-full touch-none rounded-lg border border-dashed border-brand-300 bg-white ${locked ? "cursor-wait opacity-70" : "cursor-crosshair"}`} />
    {error ? <p role="alert" className="text-sm text-red-800">{error}</p> : null}
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-2">
      <button type="button" disabled={locked || drawing || !strokes.length} onClick={() => update([])} className="quiet-action disabled:opacity-50">Clear signature</button>
      <button type="button" disabled={locked || drawing || !strokes.length} onClick={() => update(strokesRef.current.slice(0, -1))} className="quiet-action disabled:opacity-50">Undo stroke</button>
    </div><div className="flex flex-wrap gap-2">{onCancel ? <button type="button" disabled={locked} onClick={onCancel} className="quiet-action disabled:opacity-50">Cancel drawing</button> : null}
      <button type="button" disabled={locked || drawing} onClick={save} className="primary-action disabled:opacity-50">{saving || preparing ? "Saving signature..." : "Save signature"}</button>
    </div></div>
  </div>;
}
