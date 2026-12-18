import React, { useRef, useState, useEffect } from 'react';
import { Eraser, PenTool, CheckCircle2 } from 'lucide-react';
import type { SignatureStrokePoint } from '@shared/domain';

interface TouchSignatureCanvasProps {
  onSignatureChange: (
    strokes: SignatureStrokePoint[][],
    dataUrl: string
  ) => void;
  disabled?: boolean;
  daylightMode?: boolean;
}

/**
 * Mobile Web Client UI — Touch Signature Canvas (CW1 Figure 6.0, FR-06, BR-04 & NFR-06)
 * Captures high-precision pointer/touch stroke vectors {x, y, t} + raster image
 * for cryptographic SHA-256 binding to inspection findings.
 */
export const TouchSignatureCanvas: React.FC<TouchSignatureCanvasProps> = ({
  onSignatureChange,
  disabled = false,
  daylightMode = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<SignatureStrokePoint[][]>([]);
  const activeStrokeRef = useRef<SignatureStrokePoint[]>([]);
  const isDrawingRef = useRef(false);
  const startTimeRef = useRef<number>(Date.now());

  const redrawCanvas = (allStrokes: SignatureStrokePoint[][]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = daylightMode ? '#ffffff' : '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle signature baseline
    ctx.strokeStyle = daylightMode ? '#cbd5e1' : '#334155';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(24, canvas.height - 34);
    ctx.lineTo(canvas.width - 24, canvas.height - 34);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = daylightMode ? '#0f172a' : '#38bdf8';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of allStrokes) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) {
        ctx.lineTo(stroke[i].x, stroke[i].y);
      }
      if (stroke.length === 1) {
        ctx.lineTo(stroke[0].x + 0.5, stroke[0].y + 0.5);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    redrawCanvas(strokes);
  }, [daylightMode]);

  const getPoint = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): SignatureStrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: Math.round((e.clientX - rect.left) * scaleX),
      y: Math.round((e.clientY - rect.top) * scaleY),
      t: Date.now() - startTimeRef.current,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (strokes.length === 0) {
      startTimeRef.current = Date.now();
    }
    isDrawingRef.current = true;
    const pt = getPoint(e);
    activeStrokeRef.current = [pt];
    redrawCanvas([...strokes, activeStrokeRef.current]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || disabled) return;
    const pt = getPoint(e);
    activeStrokeRef.current.push(pt);
    redrawCanvas([...strokes, activeStrokeRef.current]);
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (activeStrokeRef.current.length > 0) {
      const updated = [...strokes, [...activeStrokeRef.current]];
      activeStrokeRef.current = [];
      setStrokes(updated);
      redrawCanvas(updated);
      const dataUrl = canvasRef.current?.toDataURL('image/png') ?? '';
      onSignatureChange(updated, dataUrl);
    }
  };

  const handleClear = () => {
    setStrokes([]);
    activeStrokeRef.current = [];
    redrawCanvas([]);
    onSignatureChange([], '');
  };

  const handleQuickWitnessDemoSignature = () => {
    const demoStroke: SignatureStrokePoint[] = [
      { x: 46, y: 118, t: 12 },
      { x: 74, y: 52, t: 48 },
      { x: 96, y: 112, t: 88 },
      { x: 132, y: 68, t: 126 },
      { x: 178, y: 104, t: 165 },
      { x: 224, y: 62, t: 210 },
      { x: 288, y: 95, t: 260 },
      { x: 365, y: 78, t: 315 },
    ];
    const updated = [demoStroke];
    setStrokes(updated);
    redrawCanvas(updated);
    const dataUrl = canvasRef.current?.toDataURL('image/png') ?? '';
    onSignatureChange(updated, dataUrl);
  };

  const totalVectorPoints = strokes.reduce((acc, s) => acc + s.length, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <PenTool className="w-4 h-4 text-sky-400" />
          <span>On-Site Client Witness Touch Signature Pad (BR-04)</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {totalVectorPoints > 0 ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-mono">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {strokes.length} stroke(s) · {totalVectorPoints} vector pts
            </span>
          ) : (
            <span className="opacity-70 font-mono">Awaiting touch stroke vector</span>
          )}
        </div>
      </div>

      <div
        className={`rounded-xl border-2 overflow-hidden ${
          daylightMode
            ? 'border-slate-400 bg-white'
            : 'border-slate-700 bg-slate-900'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={560}
          height={170}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="w-full h-[170px] touch-none cursor-crosshair block"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleClear}
          disabled={disabled || strokes.length === 0}
          className={`inline-flex items-center gap-2 px-4 rounded-lg text-sm font-semibold border transition cursor-pointer disabled:opacity-40 ${
            daylightMode
              ? 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
              : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
          }`}
        >
          <Eraser className="w-4 h-4" />
          Clear Pad
        </button>

        <button
          type="button"
          onClick={handleQuickWitnessDemoSignature}
          disabled={disabled}
          className={`inline-flex items-center gap-2 px-4 rounded-lg text-sm font-semibold border transition cursor-pointer disabled:opacity-40 ${
            daylightMode
              ? 'bg-sky-50 border-sky-300 text-sky-900 hover:bg-sky-100'
              : 'bg-sky-500/10 border-sky-500/30 text-sky-300 hover:bg-sky-500/20'
          }`}
        >
          <PenTool className="w-4 h-4" />
          Apply Calibrated Demo Stroke Vector
        </button>
      </div>
    </div>
  );
};
