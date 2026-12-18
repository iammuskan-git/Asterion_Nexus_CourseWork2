import React, { useEffect, useRef, useState } from 'react';
import type { SignatureStrokePoint } from '@shared/domain';

interface SignaturePadProps {
  onChange: (strokes: SignatureStrokePoint[][], dataUrl: string) => void;
  disabled?: boolean;
}

export function SignaturePad({ onChange, disabled = false }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<SignatureStrokePoint[][]>([]);
  const activeStroke = useRef<SignatureStrokePoint[]>([]);
  const drawing = useRef(false);
  const startTime = useRef(Date.now());

  const draw = (list: SignatureStrokePoint[][]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(20, canvas.height - 28);
    ctx.lineTo(canvas.width - 20, canvas.height - 28);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of list) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x, stroke[i].y);
      if (stroke.length === 1) ctx.lineTo(stroke[0].x + 0.5, stroke[0].y + 0.5);
      ctx.stroke();
    }
  };

  useEffect(() => {
    draw([]);
  }, []);

  const toPoint = (e: React.PointerEvent<HTMLCanvasElement>): SignatureStrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) * canvas.width) / rect.width),
      y: Math.round(((e.clientY - rect.top) * canvas.height) / rect.height),
      t: Date.now() - startTime.current,
    };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (strokes.length === 0) startTime.current = Date.now();
    drawing.current = true;
    activeStroke.current = [toPoint(e)];
    draw([...strokes, activeStroke.current]);
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || disabled) return;
    activeStroke.current.push(toPoint(e));
    draw([...strokes, activeStroke.current]);
  };

  const onUp = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (activeStroke.current.length > 0) {
      const next = [...strokes, [...activeStroke.current]];
      activeStroke.current = [];
      setStrokes(next);
      draw(next);
      onChange(next, canvasRef.current?.toDataURL('image/png') ?? '');
    }
  };

  const clear = () => {
    setStrokes([]);
    activeStroke.current = [];
    draw([]);
    onChange([], '');
  };

  const useSample = () => {
    const sample: SignatureStrokePoint[] = [
      { x: 46, y: 112, t: 10 },
      { x: 74, y: 50, t: 45 },
      { x: 96, y: 106, t: 85 },
      { x: 132, y: 66, t: 120 },
      { x: 178, y: 98, t: 160 },
      { x: 224, y: 60, t: 205 },
      { x: 288, y: 92, t: 255 },
      { x: 360, y: 74, t: 310 },
    ];
    const next = [sample];
    setStrokes(next);
    draw(next);
    onChange(next, canvasRef.current?.toDataURL('image/png') ?? '');
  };

  const points = strokes.reduce((sum, s) => sum + s.length, 0);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="label mb-0">Client signature</span>
        <span className="text-xs text-slate-500">
          {points > 0 ? `${strokes.length} stroke(s), ${points} points` : 'Sign inside the box'}
        </span>
      </div>

      <div className="border border-slate-300 rounded overflow-hidden bg-white">
        <canvas
          ref={canvasRef}
          width={560}
          height={150}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className="w-full h-[150px] touch-none cursor-crosshair block"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={clear}
          disabled={disabled || strokes.length === 0}
          className="btn btn-sm"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={useSample}
          disabled={disabled}
          className="btn btn-sm"
        >
          Use sample signature
        </button>
      </div>
    </div>
  );
}
