'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HoleGeo, LatLon } from '@/lib/geo';
import { GOOGLE_CREDIT, OSM_CREDIT, usgsCovers, type GoogleSession } from '@/lib/mapImagery';
import { googleCopyright, googlePhotosOn, googleSession } from '@/lib/googleMaps';
import { bearing, centroid, frame, greenDepth, hazardYards, holePictures, ringYards, roughTiles, USGS_CREDIT, yds, type MapPic } from '@/lib/holeMap';
import { myHoleNotes, saveHoleNote } from '@/actions/holeMap';
import { EASE, SPRING, lerp, reduceMotion, runSpring, runTween } from '@/lib/motion';
import { suggestClub, suggestionText, type ClubYards } from '@/lib/bag';
import { useT } from '@/components/LangProvider';

const YD = 0.9144;
type Pt = [number, number];
type VB = { x: number; y: number; w: number; h: number };
type Pic = { href: string; x: number; y: number; w: number; h: number };
const glideLL = (a: LatLon, b: LatLon, k: number): LatLon => ({ lat: lerp(a.lat, b.lat, k), lon: lerp(a.lon, b.lon, k) });
/** The clip that shows only the GPS box the map grows out of (and shrinks back into). */
const clipTo = (o: DOMRect | null) => {
  if (!o) return 'inset(100% 0px 0px 0px round 12px)';
  const W = window.innerWidth, H = window.innerHeight;
  const c = (n: number, max: number) => Math.max(0, Math.min(max, n));
  return `inset(${c(o.top, H)}px ${c(W - o.right, W)}px ${c(H - o.bottom, H)}px ${c(o.left, W)}px round 12px)`;
};
const OPEN = 'inset(0px 0px 0px 0px round 0px)';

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
 *
 * Motion (docs/ROADMAP.md, hole map motion plan): grows out of the GPS box and shrinks back into it; a swipe down on
 * the top bar closes it; the target glides to a tapped spot and stays under a dragging finger; Hole ↔ Green zooms;
 * the photo fades in; the blue dot glides. Numbers never move. Reduce motion: none of it.
 */
export default function HoleMap({ hole, geo, me, onClose, onGps, origin, clubs = null, clubFromMe = true }: { hole: number; geo: HoleGeo; me: LatLon | null; onClose: () => void; onGps: (() => void) | null; origin?: () => DOMRect | null; clubs?: ClubYards | null; /** false: the phone is not sure of its place, so no club from there. */ clubFromMe?: boolean }) {
  const t = useT();
  const tee = geo.tee!;
  const green = geo.green!;
  const [view, setView] = useState<'hole' | 'green'>('hole');
  const [target, setTarget] = useState<LatLon | null>(null);
  const [size, setSize] = useState({ w: 390, h: 640 });
  const [imgOk, setImgOk] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const downAt = useRef<{ x: number; y: number } | null>(null);

  // 1, 2. Opens out of the GPS box (280ms ease-out); ✕ and Escape shrink it back in (180ms ease-in).
  const closing = useRef(false);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el?.animate || reduceMotion()) return;
    el.animate([{ clipPath: clipTo(origin?.() ?? null), opacity: 0.5 }, { clipPath: OPEN, opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const el = root.current;
    if (!el?.animate || reduceMotion()) return onClose();
    const a = el.animate([{ clipPath: OPEN, opacity: 1 }, { clipPath: clipTo(origin?.() ?? null), opacity: 0.5 }], { duration: 180, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    a.onfinish = onClose;
    a.oncancel = onClose;
  }, [onClose, origin]);

  // 3. Swipe down on the top bar: follows the finger; let go past a third of the way or with a flick and it closes,
  // otherwise it springs back, keeping the swipe's speed either way.
  const sheetY = useRef(0);
  const swipe = useRef<{ y0: number; pts: [number, number][] } | null>(null);
  const stopSheet = useRef<() => void>(() => {});
  const setSheet = (y: number) => {
    sheetY.current = y;
    if (root.current) root.current.style.transform = y > 0.5 ? `translateY(${y}px)` : '';
  };
  const barDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (closing.current || (e.target as Element).closest('button')) return;
    stopSheet.current();
    swipe.current = { y0: e.clientY - sheetY.current, pts: [[e.timeStamp, e.clientY]] };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const barMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sw = swipe.current;
    if (!sw) return;
    setSheet(Math.max(0, e.clientY - sw.y0));
    sw.pts.push([e.timeStamp, e.clientY]);
    while (sw.pts.length > 2 && e.timeStamp - sw.pts[0]![0] > 100) sw.pts.shift();
  };
  const barUp = () => {
    const sw = swipe.current;
    if (!sw) return;
    swipe.current = null;
    const [t0, y0] = sw.pts[0]!;
    const [t1, y1] = sw.pts[sw.pts.length - 1]!;
    const v = t1 > t0 ? ((y1 - y0) / (t1 - t0)) * 1000 : 0; // px a second
    const h = root.current?.clientHeight ?? window.innerHeight;
    if (sheetY.current > h / 3 || v > 900) {
      closing.current = true;
      stopSheet.current = runSpring(sheetY.current, h, Math.max(v, 0), SPRING.sheet, setSheet, onClose, 0.01);
    } else {
      stopSheet.current = runSpring(sheetY.current, 0, v, SPRING.sheet, setSheet);
    }
  };
  useEffect(() => () => stopSheet.current(), []);

  // 5. Where the target is drawn: glides to a tapped spot, sits under a dragging finger. The numbers use the real spot.
  const [shown, setShownState] = useState<LatLon | null>(null);
  const shownRef = useRef<LatLon | null>(null);
  const setShown = (p: LatLon | null) => { shownRef.current = p; setShownState(p); };
  const stopGlide = useRef<() => void>(() => {});
  useEffect(() => () => stopGlide.current(), []);

  // 9. The blue dot glides to each new GPS reading (300ms ease-out); a jump of more than 30 yards just jumps.
  const [dot, setDotState] = useState<LatLon | null>(me);
  const dotRef = useRef<LatLon | null>(me);
  const setDot = (p: LatLon | null) => { dotRef.current = p; setDotState(p); };
  useEffect(() => {
    const start = dotRef.current;
    if (!me || !start || yds(start, me) > 30) return setDot(me);
    const to = { lat: me.lat, lon: me.lon };
    return runTween(300, EASE.out, (k) => setDot(glideLL(start, to, k)));
  }, [me?.lat, me?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close]);

  // The view: the whole hole (tee to just past the green), or the green close up.
  const [tx, ty] = P(tee);
  const [gx, gy] = P(green);
  const aspect = size.w / size.h;
  let final: VB;
  if (view === 'green') {
    const h = 80;
    final = { x: gx - (h * aspect) / 2, y: gy - h / 2, w: h * aspect, h };
  } else {
    const top = gy - 45;
    const bottom = Math.max(ty, onHole ? P(me!)[1] : ty) + 40;
    const h = bottom - top;
    const w = Math.max(h * aspect, 90);
    final = { x: (tx + gx) / 2 - w / 2, y: top, w, h: w === h * aspect ? h : w / aspect };
  }
  // 7. Hole ↔ Green: the view zooms between the two (350ms ease-in-out); the photo for the new view fades in after.
  const [zoom, setZoom] = useState<{ from: VB; p: number } | null>(null);
  const shownVb = useRef<VB>(final);
  const stopZoom = useRef<() => void>(() => {});
  useEffect(() => () => stopZoom.current(), []);
  const vb: VB = zoom ? { x: lerp(zoom.from.x, final.x, zoom.p), y: lerp(zoom.from.y, final.y, zoom.p), w: lerp(zoom.from.w, final.w, zoom.p), h: lerp(zoom.from.h, final.h, zoom.p) } : final;
  shownVb.current = vb;
  const pick = (v: 'hole' | 'green') => {
    if (v === view) return;
    const from = shownVb.current;
    stopZoom.current();
    setView(v);
    stopZoom.current = runTween(350, EASE.inOut, (p) => setZoom(p >= 1 ? null : { from, p }));
  };
  const s = Math.min(vb.w / size.w, vb.h / size.h); // one screen pixel in metres, for text and marks

  // The pictures. The quick, rougher USGS tiles for the view show at once; the sharp one (the same picture the
  // scorecard started loading when you reached this hole) fades in over them when it arrives.
  const corners = [[final.x, final.y], [final.x + final.w, final.y], [final.x, final.y + final.h], [final.x + final.w, final.y + final.h]].map((c) => L(c as Pt));
  const sw = { lat: Math.min(...corners.map((c) => c.lat)), lon: Math.min(...corners.map((c) => c.lon)) };
  const ne = { lat: Math.max(...corners.map((c) => c.lat)), lon: Math.max(...corners.map((c) => c.lon)) };
  const place = (m: MapPic, pad = 0): Pic => {
    const [ex0, ny0] = f.xy(m.sw);
    const [ex1, ny1] = f.xy(m.ne);
    return { href: m.url, x: ex0 - pad, y: -ny1 - pad, w: ex1 - ex0 + 2 * pad, h: ny1 - ny0 + 2 * pad };
  };
  // Outside the US: Google's aerial photos once switched on (lib/googleMaps.ts), else the OpenStreetMap drawing.
  const us = usgsCovers(tee);
  const [google, setGoogle] = useState<GoogleSession | null>(null);
  const [googleCopy, setGoogleCopy] = useState('');
  useEffect(() => {
    if (us || !googlePhotosOn()) return;
    let live = true;
    googleSession().then((g) => live && setGoogle(g));
    return () => { live = false; };
  }, [us]);
  const roughList = roughTiles(sw, ne, undefined, google);
  const rough = roughList.map((t) => place(t, 0.3));
  const googleZoom = google && roughList[0] ? Number(roughList[0].url.split('/')[5]) : 0;
  useEffect(() => {
    if (!google || !googleZoom) return;
    let live = true;
    googleCopyright(google, sw, ne, googleZoom).then((c) => live && setGoogleCopy(c));
    return () => { live = false; };
  }, [google, googleZoom, view, hole]); // eslint-disable-line react-hooks/exhaustive-deps // a hair of overlap so no seams show between tiles
  // Outside the US there are no USGS photos: the rough tiles (Google's or the drawing) are all there is.
  const sharp = useMemo(() => holePictures(tee, green), [tee.lat, tee.lon, green.lat, green.lon]); // eslint-disable-line react-hooks/exhaustive-deps
  const img = (view === 'green' ? sharp.green : sharp.hole).url;
  // 8. Each new sharp photo loads out of sight, then fades in (180ms) over the one before, which stays until it has;
  // nothing waits on it.
  const [pics, setPics] = useState<Pic[]>([]);
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    setImgOk(true);
    if (!us) return;
    let live = true;
    const pic = place(view === 'green' ? sharp.green : sharp.hole);
    const im = new Image();
    im.onload = () => {
      if (!live) return;
      setLoaded(img);
      setPics((ps) => [...ps.filter((q) => q.href !== img).slice(-1), pic]);
      setTimeout(() => live && setPics((ps) => ps.slice(-1)), 220);
    };
    im.onerror = () => live && setImgOk(false);
    im.src = img;
    return () => { live = false; };
  }, [img]); // eslint-disable-line react-hooks/exhaustive-deps

  const toLocal = (ev: React.PointerEvent): LatLon | null => {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    return L([p.x, p.y]);
  };
  // 4, 5. A tap: the target glides there (spring). A drag: it sits under the finger.
  const down = (ev: React.PointerEvent) => {
    drag.current = true;
    downAt.current = { x: ev.clientX, y: ev.clientY };
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
    const p = toLocal(ev);
    if (!p) return;
    setTarget(p);
    stopGlide.current();
    const start = shownRef.current;
    if (!start) return setShown(p);
    stopGlide.current = runSpring(0, 1, 0, SPRING.target, (k) => setShown(glideLL(start, p, k)));
  };
  const move = (ev: React.PointerEvent) => {
    if (!drag.current) return;
    const d = downAt.current;
    if (d && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
    downAt.current = null;
    stopGlide.current();
    const p = toLocal(ev);
    if (p) { setTarget(p); setShown(p); }
  };
  const up = () => { drag.current = false; };

  const gy3 = greenYards(from, geo)!;
  const toTarget = target ? yds(from, target) : null;
  const targetToGreen = target ? yds(target, green) : null;
  const toGreen = gy3.middle;
  // Club suggestions for the tapped spot (0094): to it (a tee shot when measured from the tee) and for what's left.
  const fromTee = yds(from, tee) <= 40;
  const clubTo = clubs && toTarget && (!onHole || clubFromMe) ? suggestionText(suggestClub(toTarget, clubs, fromTee)) : '';
  const clubThen = clubs && targetToGreen ? suggestionText(suggestClub(targetToGreen, clubs)) : '';
  const fromPt = P(from);
  const hazards = (geo.hazards ?? [])
    .map((h) => ({ ...h, y: hazardYards(from, green, h.ring), at: P(centroid(h.ring)) }))
    .filter((h) => h.y && h.y.reach <= toGreen + 25)
    .sort((a, b) => a.y!.reach - b.y!.reach)
    .slice(0, 8);
  const line = (pts: Pt[]) => pts.map((p) => p.join(',')).join(' ');
  const font = 13 * s;

  return createPortal(
    <div ref={root} role="dialog" aria-modal="true" aria-label={t('Hole {n} map', { n: hole })} className="fixed inset-0 z-50 flex flex-col bg-navy-950 text-white" data-testid="hole-map">
      <div className="flex touch-none items-center gap-2 px-3 py-2" onPointerDown={barDown} onPointerMove={barMove} onPointerUp={barUp} onPointerCancel={barUp} data-testid="hole-map-bar">
        <span aria-hidden="true" className="absolute left-1/2 top-1 h-1 w-9 -translate-x-1/2 rounded-full bg-white/30" />
        <h2 className="display text-2xl">Hole {hole}</h2>
        <div role="group" aria-label={t("Map view")} className="ml-auto flex gap-1">
          {(['hole', 'green'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => pick(v)} className={`press min-h-[44px] rounded-lg px-3 text-sm font-bold ${view === v ? 'bg-gold-400 text-navy-950' : 'border-2 border-white/25'}`}>
              {v === 'hole' ? 'Hole' : 'Green'}
            </button>
          ))}
        </div>
        <button type="button" onClick={close} aria-label={t("Close the map")} className="press min-h-[44px] min-w-[44px] rounded-lg border-2 border-white/25 text-xl">✕</button>
      </div>

      <div ref={box} className="relative min-h-0 flex-1 touch-none bg-[#1f3a22]">
        <svg ref={svg} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid slice" className="h-full w-full select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="hole-map-svg">
          <g transform={`rotate(${(-B * 180) / Math.PI} ${0} ${0})`}>
            {rough.map((q) => (
              <image key={q.href} href={q.href} x={q.x} y={q.y} width={q.w} height={q.h} preserveAspectRatio="none" data-testid="rough-tile" />
            ))}
            {pics.map((q) => (
              <image key={q.href} href={q.href} x={q.x} y={q.y} width={q.w} height={q.h} preserveAspectRatio="none" className="fade-in" />
            ))}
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
          <polyline points={line(shown ? [fromPt, P(shown), P(green)] : [fromPt, P(green)])} fill="none" stroke="#facc15" strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <rect x={tx - 4 * s} y={ty - 4 * s} width={8 * s} height={8 * s} fill="#2563eb" stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <circle cx={gx} cy={gy} r={4 * s} fill="#facc15" stroke="#0b2154" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          {onHole && dot && <circle cx={P(dot)[0]} cy={P(dot)[1]} r={7 * s} fill="#38bdf8" stroke="#fff" strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" data-testid="me-dot" />}
          {target && shown && (() => {
            const [x, y] = P(shown);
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
        {google && <span className="pointer-events-none absolute bottom-1 left-2 text-xs font-semibold text-white [text-shadow:0_1px_2px_#000]" aria-label="Google Maps" data-testid="google-maps-credit">Google Maps</span>}
        {!imgOk ? <p className="pointer-events-none absolute inset-x-0 top-2 text-center text-sm text-silver-300">{t("Sharp picture didn’t load. Distances still work.")}</p>
          : us && loaded !== img && <p className="pointer-events-none absolute inset-x-0 top-2 text-center text-xs text-white/80 [text-shadow:0_1px_2px_#000]" data-testid="sharp-loading">Sharper picture loading…</p>}
      </div>

      <div className="space-y-2 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2">
        <div className="grid grid-cols-3 gap-2 text-center" aria-label={t("Yards to the green")} data-testid="fmb">
          {([['Front', gy3.front], ['Middle', gy3.middle], ['Back', gy3.back]] as const).map(([k, v]) => (
            <div key={k} className="rounded-lg bg-navy-800 py-1">
              <p className="text-[11px] uppercase tracking-wider text-silver-300">{k}</p>
              <p className={`display leading-none ${k === 'Middle' ? 'text-4xl text-gold-400' : 'text-3xl'}`}>{v ?? '—'}</p>
            </div>
          ))}
        </div>
        <p className="text-sm text-silver-300" aria-live="polite" data-testid="map-reading">
          {onHole ? t("From you") : t("From the tee")}
          {target ? <> · to target <strong className="text-white">{toTarget}</strong>{clubTo && <span data-testid="map-club-to"> ({clubTo})</span>} · then <strong className="text-white">{targetToGreen}</strong> to the middle{clubThen && <span data-testid="map-club-then"> ({clubThen})</span>}</> : t(" · tap the map to measure")}
          {!onHole && onGps && <> · <button type="button" onClick={onGps} className="press min-h-[44px] font-semibold text-gold-400 underline">{t("Use my GPS")}</button></>}
        </p>
        {hazards.length > 0 && <p className="text-xs text-silver-400">{t("Bunker and water numbers: yards to reach / to carry.")}</p>}
        {geo.courseId && <HoleNote courseId={geo.courseId} hole={hole} />}
        <p className="text-[10px] leading-tight text-silver-400">{us ? <>{USGS_CREDIT} Outlines © OpenStreetMap contributors.</> : google ? <>Imagery: {GOOGLE_CREDIT}{googleCopy ? ` · ${googleCopy}` : ''}. Outlines © OpenStreetMap contributors.</> : <>Map {OSM_CREDIT}. No aerial photos outside the US.</>}</p>
      </div>
    </div>,
    document.body,
  );
}

function HoleNote({ courseId, hole }: { courseId: string; hole: number }) {
  const t = useT();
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
      <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-gold-400">{t('My note for hole {n}', { n: hole })}{notes?.[hole] ? ' ✓' : ''} <span className="font-normal text-silver-400">{t("· only you see it")}</span></summary>
      <textarea aria-label={t('My note for hole {n}', { n: hole })} value={text} maxLength={500} rows={2} disabled={notes === undefined} onChange={(e) => { setText(e.target.value); setSaved(null); }} onBlur={() => void save()}
        placeholder={t("e.g. Aim at the left bunker. Green runs back to front.")}
        className="w-full rounded-lg border-2 border-white/20 bg-navy-950 p-2 text-base text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none" />
      <div className="flex items-center gap-3 pb-2">
        <button type="button" onClick={() => void save()} className="press min-h-[44px] rounded-lg bg-gold-400 px-4 text-sm font-bold text-navy-950">{t("Save note")}</button>
        {saved && <span className="text-sm text-silver-300" role="status">{saved}</span>}
      </div>
    </details>
  );
}
