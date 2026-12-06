'use client';
import { useRef, useState } from 'react';
import { INK_H, INK_W, encodeInk, inkPath } from '@/lib/signatureInk';

/** Sign with your finger: draws in a 600×200 box (scaled to the screen); onChange gets the strokes as text, or '' when cleared. */
export default function SignaturePad({ label, onChange }: { label: string; onChange: (ink: string) => void }) {
  const box = useRef<SVGSVGElement | null>(null);
  const [strokes, setStrokes] = useState<{ x: number; y: number }[][]>([]);
  const drawing = useRef(false);
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * INK_W, y: ((e.clientY - r.top) / r.height) * INK_H };
  };
  const update = (next: { x: number; y: number }[][]) => {
    setStrokes(next);
    onChange(next.length ? encodeInk(next) : '');
  };
  const ink = encodeInk(strokes);
  return (
    <div className="space-y-1">
      <p className="text-lg font-semibold">{label}</p>
      <svg
        ref={box}
        role="img"
        aria-label={`${label}: ${strokes.length ? 'signed' : 'empty'}`}
        viewBox={`0 0 ${INK_W} ${INK_H}`}
        className="block h-[120px] w-full touch-none select-none rounded-lg border-2 border-white/40 bg-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          update([...strokes, [at(e)]]);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = at(e);
          const last = strokes[strokes.length - 1] ?? [];
          const prev = last[last.length - 1];
          if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 3) return;
          update([...strokes.slice(0, -1), [...last, p]]);
        }}
        onPointerUp={() => (drawing.current = false)}
        onPointerCancel={() => (drawing.current = false)}
      >
        <line x1="30" x2={INK_W - 30} y1={INK_H - 40} y2={INK_H - 40} stroke="#c7c7cc" strokeWidth="2" />
        {ink && <path d={inkPath(ink)} fill="none" stroke="#0b1f4d" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      <div className="flex items-center justify-between text-sm text-silver-300">
        <span>Sign above the line with your finger.</span>
        <button type="button" onClick={() => update([])} disabled={!strokes.length} className="min-h-[44px] px-2 font-semibold text-white underline disabled:opacity-40">
          Clear
        </button>
      </div>
    </div>
  );
}

/** A saved signature, drawn small. */
export function SignatureInk({ ink, name }: { ink: string; name: string }) {
  return (
    <svg role="img" aria-label={`Signature of ${name}`} viewBox={`0 0 ${INK_W} ${INK_H}`} className="block h-[60px] w-[180px] rounded bg-white">
      <path d={inkPath(ink)} fill="none" stroke="#0b1f4d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
