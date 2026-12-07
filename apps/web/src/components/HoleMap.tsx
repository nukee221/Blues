'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HoleGeo, LatLon } from '@/lib/geo';
import { bearing, centroid, frame, greenDepth, hazardYards, naipUrl, ringYards, USGS_CREDIT, yds } from '@/lib/holeMap';
import { myHoleNotes, saveHoleNote } from '@/actions/holeMap';

const YD = 0.9144;
type Pt = [number, number];

/** Front, middle and back of the green from a spot: the outline first, else the commissioner's front and back points. */
export function greenYards(from: LatLon, geo: HoleGeo): { front: number | null; middle: number; back: number | null } | null {
  if (!geo.green) return null;
  const middle = yds(from, geo.green);
  const d = geo.greenRing ? greenDepth(from, geo.green, geo.greenRing) : null;
  if (d) return { front: d.front, middle, back: d.back };
  return { front: geo.front ? yds(from, geo.front) : null, middle, back: geo.back ? yds(from, geo.back) : null };
}

/**
 * Full-screen satellite map of one hole (Batch 7 step 7): USGS NAIP imagery turned so the tee is at the bottom and the
 * green at the top. Tap or drag to set a target: yards from you (or the tee, when you're not on this hole) to it and
 * from it to the green. Rings every 50 yards, front/middle/back of the green, reach and carry for bunkers and water,
 * and my private note for the hole.
 */
export default function HoleMap({ hole, geo, me, onClose, onGps }: { hole: number; geo: HoleGeo; me: LatLon | null; onClose: () => void; onGps: (() => void) | null }) {
  const tee = geo.tee!;
  const green = geo.green!;
  const [view, setView] = useState<'hole' | 'green'>('hole');
  const [target, setTarget] = useState<LatLon | null>(null);
  const [size, setSize] = useState({ w: 390, h: 640 });
  const [imgOk, setImgOk] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef(false);

  const onHole = me !== null && yds(me, green) <= 700;
  const from: LatLon = onHole ? me! : tee;

  // Hole frame in metres: X across (right), Y up the hole is negative (green at the top). B = tee-to-green bearing.
  const B = (bearing(tee, green) * Math.PI) / 180;
  const mid = { lat: (tee.lat + green.lat) / 2, lon: (tee.lon + green.lon) / 2 };
  const f = useMemo(() => frame(mid), [mid.lat, mid.lon]); // eslint-disable-line react-hooks/exhaustive-deps
  const P = (p: LatLon): Pt => {
    const [e, n] = f.xy(p);
    return [e * Math.cos(B) - n * Math.sin(B), -(e * Math.sin(B) + n * Math.cos(B))];
  };
  const L = ([X, Y]: Pt): LatLon => f.ll(X * Math.cos(B) - Y * Math.sin(B), -(X * Math.sin(B) + Y * Math.cos(B)));

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 390, h: el.clientHeight || 640 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // The view: the whole hole (tee to just past the green), or the green close up.
  const [tx, ty] = P(tee);
  const [gx, gy] = P(green);
  const aspect = size.w / size.h;
  let vb: { x: number; y: number; w: number; h: number };
  if (view === 'green') {
    const h = 80;
    vb = { x: gx - (h * aspect) / 2, y: gy - h / 2, w: h * aspect, h };
  } else {
    const top = gy - 45;
    const bottom = Math.max(ty, onHole ? P(me!)[1] : ty) + 40;
    const h = bottom - top;
    const w = Math.max(h * aspect, 90);
    vb = { x: (tx + gx) / 2 - w / 2, y: top, w, h: w === h * aspect ? h : w / aspect };
  }
  const s = Math.min(vb.w / size.w, vb.h / size.h); // one screen pixel in metres, for text and marks

  // The image: the lat/lon box around the view's corners, drawn in the turned frame.
  const corners = [[vb.x, vb.y], [vb.x + vb.w, vb.y], [vb.x, vb.y + vb.h], [vb.x + vb.w, vb.y + vb.h]].map((c) => L(c as Pt));
  const sw = { lat: Math.min(...corners.map((c) => c.lat)), lon: Math.min(...corners.map((c) => c.lon)) };
  const ne = { lat: Math.max(...corners.map((c) => c.lat)), lon: Math.max(...corners.map((c) => c.lon)) };
  const [ex0, ny0] = f.xy(sw);
  const [ex1, ny1] = f.xy(ne);
  const px = Math.min(1600, Math.round(Math.max(size.w, size.h) * 2));
  const ratio = (ex1 - ex0) / (ny1 - ny0);
  const img = naipUrl(sw, ne, ratio >= 1 ? px : Math.round(px * ratio), ratio >= 1 ? Math.round(px / ratio) : px);
  useEffect(() => setImgOk(true), [img]);

  const toLocal = (ev: React.PointerEvent): LatLon | null => {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    return L([p.x, p.y]);
  };
  const down = (ev: React.PointerEvent) => { drag.current = true; (ev.target as Element).setPointerCapture?.(ev.pointerId); const p = toLocal(ev); if (p) setTarget(p); };
  const move = (ev: React.PointerEvent) => { if (!drag.current) return; const p = toLocal(ev); if (p) setTarget(p); };
  const up = () => { drag.current = false; };

  const gy3 = greenYards(from, geo)!;
  const toTarget = target ? yds(from, target) : null;
  const targetToGreen = target ? yds(target, green) : null;
  const toGreen = gy3.middle;
  const fromPt = P(from);
  const hazards = (geo.hazards ?? [])
    .map((h) => ({ ...h, y: hazardYards(from, green, h.ring), at: P(centroid(h.ring)) }))
    .filter((h) => h.y && h.y.reach <= toGreen + 25)
    .sort((a, b) => a.y!.reach - b.y!.reach)
    .slice(0, 8);
  const line = (pts: Pt[]) => pts.map((p) => p.join(',')).join(' ');
  const font = 13 * s;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Hole ${hole} map`} className="fixed inset-0 z-50 flex flex-col bg-navy-950 text-white" data-testid="hole-map">
      <div className="flex items-center gap-2 px-3 py-2">
        <h2 className="display text-2xl">Hole {hole}</h2>
        <div role="group" aria-label="Map view" className="ml-auto flex gap-1">
          {(['hole', 'green'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-[44px] rounded-lg px-3 text-sm font-bold ${view === v ? 'bg-gold-400 text-navy-950' : 'border-2 border-white/25'}`}>
              {v === 'hole' ? 'Hole' : 'Green'}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Close the map" className="min-h-[44px] min-w-[44px] rounded-lg border-2 border-white/25 text-xl">✕</button>
      </div>

      <div ref={box} className="relative min-h-0 flex-1 touch-none bg-[#1f3a22]">
        <svg ref={svg} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid slice" className="h-full w-full select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="hole-map-svg">
          <g transform={`rotate(${(-B * 180) / Math.PI} ${0} ${0})`}>
            {imgOk && <image href={img} x={ex0} y={-ny1} width={ex1 - ex0} height={ny1 - ny0} preserveAspectRatio="none" onError={() => setImgOk(false)} />}
          </g>
          {ringYards(Math.min(toGreen + 40, 400)).map((r) => {
            const rad = r * YD;
            return (
              <g key={r} pointerEvents="none">
                <circle cx={fromPt[0]} cy={fromPt[1]} r={rad} fill="none" stroke="#fff" strokeOpacity={0.45} strokeWidth={1.2} vectorEffect="non-scaling-stroke" strokeDasharray="4 4" />
                <text x={fromPt[0] - rad * 0.5} y={fromPt[1] - rad * 0.866} fontSize={font * 0.9} fill="#fff" stroke="#000" strokeWidth={3} paintOrder="stroke" vectorEffect="non-scaling-stroke" textAnchor="middle">{r}</text>
              </g>
            );
          })}
          {geo.greenRing && <polygon points={line(geo.greenRing.map((p) => P({ lat: p[0], lon: p[1] })))} fill="#4ade80" fillOpacity={0.15} stroke="#bbf7d0" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
          {hazards.map((h, i) => (
            <g key={i} pointerEvents="none" data-testid="hazard">
              <polygon points={line(h.ring.map((p) => P({ lat: p[0], lon: p[1] })))} fill="none" stroke={h.kind === 'water' ? '#38bdf8' : '#fde68a'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              <text x={h.at[0]} y={h.at[1]} fontSize={font} fontWeight={700} fill={h.kind === 'water' ? '#bae6fd' : '#fef3c7'} stroke="#000" strokeWidth={3} paintOrder="stroke" vectorEffect="non-scaling-stroke" textAnchor="middle" dominantBaseline="middle">
                {h.y!.reach}/{h.y!.carry}
              </text>
            </g>
          ))}
          <polyline points={line(target ? [fromPt, P(target), P(green)] : [fromPt, P(green)])} fill="none" stroke="#facc15" strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <rect x={tx - 4 * s} y={ty - 4 * s} width={8 * s} height={8 * s} fill="#2563eb" stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <circle cx={gx} cy={gy} r={4 * s} fill="#facc15" stroke="#0b2154" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          {onHole && <circle cx={fromPt[0]} cy={fromPt[1]} r={7 * s} fill="#38bdf8" stroke="#fff" strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" data-testid="me-dot" />}
          {target && (() => {
            const [x, y] = P(target);
            return (
              <g pointerEvents="none" data-testid="map-target">
                <circle cx={x} cy={y} r={11 * s} fill="#facc15" fillOpacity={0.25} stroke="#facc15" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
                <circle cx={x} cy={y} r={2.5 * s} fill="#facc15" />
                <text x={x + 15 * s} y={y - 4 * s} fontSize={font * 1.25} fontWeight={800} fill="#fff" stroke="#000" strokeWidth={3} paintOrder="stroke" vectorEffect="non-scaling-stroke">{toTarget}</text>
                <text x={x + 15 * s} y={y + 14 * s} fontSize={font} fill="#fde68a" stroke="#000" strokeWidth={3} paintOrder="stroke" vectorEffect="non-scaling-stroke">{targetToGreen} to go</text>
              </g>
            );
          })()}
        </svg>
        {!imgOk && <p className="absolute inset-x-0 top-2 text-center text-sm text-silver-300">Satellite picture didn’t load. Distances still work.</p>}
      </div>

      <div className="space-y-2 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2">
        <div className="grid grid-cols-3 gap-2 text-center" aria-label="Yards to the green" data-testid="fmb">
          {([['Front', gy3.front], ['Middle', gy3.middle], ['Back', gy3.back]] as const).map(([k, v]) => (
            <div key={k} className="rounded-lg bg-navy-800 py-1">
              <p className="text-[11px] uppercase tracking-wider text-silver-300">{k}</p>
              <p className={`display leading-none ${k === 'Middle' ? 'text-4xl text-gold-400' : 'text-3xl'}`}>{v ?? '—'}</p>
            </div>
          ))}
        </div>
        <p className="text-sm text-silver-300" aria-live="polite" data-testid="map-reading">
          {onHole ? 'From you' : 'From the tee'}
          {target ? <> · to target <strong className="text-white">{toTarget}</strong> · then <strong className="text-white">{targetToGreen}</strong> to the middle</> : ' · tap the map to measure'}
          {!onHole && onGps && <> · <button type="button" onClick={onGps} className="min-h-[44px] font-semibold text-gold-400 underline">Use my GPS</button></>}
        </p>
        {hazards.length > 0 && <p className="text-xs text-silver-400">Bunker and water numbers: yards to reach / to carry.</p>}
        {geo.courseId && <HoleNote courseId={geo.courseId} hole={hole} />}
        <p className="text-[10px] leading-tight text-silver-400">{USGS_CREDIT} Outlines © OpenStreetMap contributors.</p>
      </div>
    </div>,
    document.body,
  );
}

function HoleNote({ courseId, hole }: { courseId: string; hole: number }) {
  const [notes, setNotes] = useState<Record<number, string> | null | undefined>(undefined);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void myHoleNotes(courseId).then((n) => { if (live) { setNotes(n); setText(n?.[hole] ?? ''); } });
    return () => { live = false; };
  }, [courseId, hole]);
  if (notes === null) return null; // signed out
  const save = async () => {
    if (text.trim() === (notes?.[hole] ?? '')) return;
    const r = await saveHoleNote(courseId, hole, text);
    setSaved(r.ok ? 'Saved' : r.error);
    if (r.ok) setNotes({ ...(notes ?? {}), [hole]: text.trim() });
  };
  return (
    <details className="rounded-lg bg-navy-800 px-3">
      <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-gold-400">My note for hole {hole}{notes?.[hole] ? ' ✓' : ''} <span className="font-normal text-silver-400">· only you see it</span></summary>
      <textarea aria-label={`My note for hole ${hole}`} value={text} maxLength={500} rows={2} disabled={notes === undefined} onChange={(e) => { setText(e.target.value); setSaved(null); }} onBlur={() => void save()}
        placeholder="e.g. Aim at the left bunker. Green runs back to front."
        className="w-full rounded-lg border-2 border-white/20 bg-navy-950 p-2 text-base text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none" />
      <div className="flex items-center gap-3 pb-2">
        <button type="button" onClick={() => void save()} className="min-h-[44px] rounded-lg bg-gold-400 px-4 text-sm font-bold text-navy-950">Save note</button>
        {saved && <span className="text-sm text-silver-300" role="status">{saved}</span>}
      </div>
    </details>
  );
}
