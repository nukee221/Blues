'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type * as Leaflet from 'leaflet';
import { fillElevations, setCourseCenter, setCoursePoint } from '@/actions/courseMap';
import { deleteTracedFeature, importCourseFeatures, saveOsmHolePoints, saveTracedFeature, setFeatureHole, type HolePreview } from '@/actions/holeMap';
import { playsLike, yardsBetween } from '@/lib/geo';
import { holePictures, naipUrl } from '@/lib/holeMap';
import { OSM_CREDIT, OSM_TILE, usgsCovers } from '@/lib/mapImagery';
import { parseSpot } from '@/lib/pasteSpot';

export type PointKind = 'tee' | 'green' | 'front' | 'back';
export type MapFeature = { id?: number; kind: 'green' | 'bunker' | 'water'; ring: [number, number][]; hole?: number | null; source?: 'osm' | 'admin' };
type Mode = 'place' | 'trace' | 'pick';
type TraceKind = MapFeature['kind'];
const KIND_WORD: Record<TraceKind, string> = { green: 'green', bunker: 'bunker', water: 'water' };
/** Words for an outline's hole: Stephen is colourblind, so the map and panel say it rather than colour it. */
const holeWord = (f: MapFeature) => (f.kind !== 'green' ? null : f.hole === 0 ? 'Not a hole’s green' : f.hole ? `Hole ${f.hole} green` : null);
export type MapPoint = { hole: number; kind: PointKind; lat: number; lon: number; elevFt: number | null; confidence: string | null; note: string | null };

const IMAGERY = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';
const key = (hole: number, kind: string) => `${hole}-${kind}`;
const ft = (n: number | null) => (n === null ? '— ft' : `${n.toFixed(1)} ft`);
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(1)} ft`;

/** Admin › Courses › Course map: tap each hole's tee and green on satellite imagery; elevation is looked up on save. */
export default function CourseMapEditor({ courseId, center: savedCenter, nearby = null, pars, initial, features = [] }: { courseId: string; center: { lat: number; lon: number } | null; /** A course of the same name to start next to. */ nearby?: { name: string; lat: number; lon: number } | null; pars: Record<number, number>; initial: MapPoint[]; features?: MapFeature[] }) {
  const router = useRouter();
  // "Start next to" only opens the map there; the course's own spot is set by its first tee or green (recentreCourse).
  const [lookAt, setLookAt] = useState<{ lat: number; lon: number } | null>(null);
  const center = savedCenter ?? lookAt;
  // USGS photos stop at the US border (black outside it): there the map is the OpenStreetMap drawing, with no photos
  // (Stephen, Tucán, Panama, 2026-12-14).
  const us = !center || usgsCovers(center);
  const [points, setPoints] = useState(() => new Map(initial.map((p) => [key(p.hole, p.kind), p])));
  const [hole, setHole] = useState(() => (Array.from({ length: 18 }, (_, i) => i + 1).find((h) => !initial.some((p) => p.hole === h && p.kind === 'green')) ?? 1));
  const [kind, setKind] = useState<PointKind>(() => (initial.some((p) => p.hole === hole && p.kind === 'tee') ? 'green' : 'tee'));
  const [msg, setMsg] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const tap = useRef<(lat: number, lon: number) => void>(() => {});
  const [ready, setReady] = useState(false);
  const [sharpening, setSharpening] = useState(false);
  /** The chosen hole's own sharp photos (whole hole, close-up of the green) and the boxes they cover once loaded. */
  const pinLayer = useRef<Leaflet.LayerGroup | null>(null);
  const pinned = useRef<Leaflet.LatLngBounds[]>([]);
  const resharpen = useRef<() => void>(() => {});
  const [pasted, setPasted] = useState('');
  const [preview, setPreview] = useState<{ holes: HolePreview[]; twice: number[] } | null>(null);
  // GPS plan steps 3–4: trace an outline by tapping round its edge, or pick an outline and say which hole it belongs to.
  const [mode, setMode] = useState<Mode>('place');
  const [traceKind, setTraceKind] = useState<TraceKind>('green');
  const [verts, setVerts] = useState<[number, number][]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const pickRef = useRef<(id: number) => void>(() => {});
  pickRef.current = (id) => setSelected(id);

  tap.current = (lat, lon) => {
    if (mode === 'trace') return setVerts((v) => (v.length >= 80 ? v : [...v, [lat, lon]]));
    if (mode === 'pick') return setSelected(null);
    if (pending) return;
    start(async () => {
      const r = await setCoursePoint({ courseId, hole, kind, lat, lon });
      if (!r.ok) return setMsg(r.error);
      const saved: MapPoint = { ...r.data, confidence: null, note: null };
      setPoints((m) => new Map(m).set(key(hole, kind), saved));
      setMsg(`Hole ${hole} ${kind} saved · ${r.data.elevFt === null ? 'elevation not found yet' : ft(r.data.elevFt)}`);
      if (kind === 'tee') setKind('green');
      else if (kind === 'green' && hole < 18) {
        setHole(hole + 1);
        setKind('tee');
      }
    });
  };

  // The map is built once, when there is first a place to show. Saving the first tees and greens can move the course's
  // saved spot (recentreCourse); rebuilding then left photos still loading pointed at the old, removed map, which crashed
  // the page (Stephen, Burningtree, 2026-12-13). The map already shows the course, so it stays.
  const hasCenter = !!center;
  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);
  useEffect(() => {
    if (!center || !box.current || map.current) return;
    let cancelled = false;
    import('leaflet').then((mod) => {
      if (cancelled || !box.current) return;
      const Lf = (mod as unknown as { default?: typeof Leaflet }).default ?? (mod as unknown as typeof Leaflet);
      L.current = Lf;
      const m = Lf.map(box.current, { zoomControl: true, attributionControl: false }).setView([center.lat, center.lon], 16);
      // The USGS tile cache is sharp only to zoom 16 (about 2.4 m a pixel); zoomed in it is a blur.
      if (us) Lf.tileLayer(IMAGERY, { maxZoom: 20, maxNativeZoom: 16 }).addTo(m);
      else Lf.tileLayer(OSM_TILE, { maxZoom: 20, maxNativeZoom: 19 }).addTo(m);
      // Photo layers above the tiles (200) and under the outlines (400): view photo, whole-hole photo, green close-up.
      for (const [pane, z] of [['viewPhoto', 340], ['holePhoto', 350], ['greenPhoto', 360]] as const) m.createPane(pane).style.zIndex = String(z);
      // One NAIP photo of the view plus a margin (each USGS request takes seconds, so not tile by tile), swapped in when
      // it arrives; the blurry tiles show meanwhile. Zoomed out, the tile cache is sharp enough. No new photo while the
      // view stays inside the last one at the same zoom or less, or inside the chosen hole's own photos (below).
      let photo: Leaflet.ImageOverlay | null = null;
      let photoBox: { b: Leaflet.LatLngBounds; z: number } | null = null;
      let asked = 0;
      const sharpen = () => {
        if (!us) return;
        if (m.getZoom() < 16) { asked++; photo?.remove(); photo = null; photoBox = null; setSharpening(false); return; }
        const view = m.getBounds();
        if (pinned.current.some((b) => b.contains(view)) || (photoBox && photoBox.b.contains(view) && m.getZoom() <= photoBox.z)) {
          asked++;
          setSharpening(false);
          return;
        }
        const b = view.pad(0.3);
        const sz = m.getSize();
        const w = sz.x * 1.6, h = sz.y * 1.6;
        const k = Math.min(2, 2048 / Math.max(w, h));
        const url = naipUrl({ lat: b.getSouth(), lon: b.getWest() }, { lat: b.getNorth(), lon: b.getEast() }, Math.round(w * k), Math.round(h * k));
        const mine = ++asked;
        const z = m.getZoom();
        const img = new Image();
        setSharpening(true);
        img.onerror = () => { if (mine === asked) setSharpening(false); };
        img.onload = () => {
          if (mine !== asked || !map.current) return;
          setSharpening(false);
          const next = Lf.imageOverlay(url, b, { interactive: false, pane: 'viewPhoto' }).addTo(m);
          photo?.remove();
          photo = next;
          photoBox = { b, z };
        };
        img.src = url;
      };
      resharpen.current = sharpen;
      pinLayer.current = Lf.layerGroup().addTo(m);
      m.on('moveend', sharpen);
      sharpen();
      layer.current = Lf.layerGroup().addTo(m);
      m.on('click', (e: Leaflet.LeafletMouseEvent) => tap.current(e.latlng.lat, e.latlng.lng));
      map.current = m;
      setReady(true);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once; see above
  }, [hasCenter]);

  useEffect(() => {
    const Lf = L.current;
    const g = layer.current;
    if (!ready || !Lf || !g) return;
    g.clearLayers();
    for (const f of features) {
      const color = f.kind === 'green' ? '#86efac' : f.kind === 'water' ? '#38bdf8' : '#fde68a';
      const sel = mode === 'pick' && f.id !== undefined && f.id === selected;
      const pg = Lf.polygon(f.ring, { color: sel ? '#ffffff' : color, weight: sel ? 4 : f.source === 'admin' ? 2.5 : 1.5, dashArray: sel ? '6 4' : undefined, fill: f.kind === 'green' || sel, fillOpacity: sel ? 0.3 : 0.15, interactive: mode === 'pick' && f.id !== undefined }).addTo(g);
      if (mode === 'pick' && f.id !== undefined) {
        const id = f.id;
        pg.on('click', (e: Leaflet.LeafletMouseEvent) => { Lf.DomEvent.stopPropagation(e); pickRef.current(id); });
      }
      const word = holeWord(f);
      if (word) {
        const c = pg.getBounds().getCenter();
        const icon = Lf.divIcon({ className: '', iconSize: [0, 0], html: `<div data-outline-label style="transform:translate(-50%,-50%);white-space:nowrap;background:#fff;color:#0b2154;font:700 11px/1.4 system-ui;padding:1px 5px;border-radius:9px;border:1px solid #0b2154;width:max-content">${word}</div>` });
        Lf.marker(c, { icon, interactive: false, keyboard: false }).addTo(g);
      }
    }
    if (mode === 'trace' && verts.length) {
      const line = verts.length >= 3 ? Lf.polygon(verts, { color: '#ffffff', weight: 3, dashArray: '6 4', fillOpacity: 0.2, interactive: false }) : Lf.polyline(verts, { color: '#ffffff', weight: 3, dashArray: '6 4', interactive: false });
      line.addTo(g);
      verts.forEach((v, i) => {
        const icon = Lf.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: `<div style="width:22px;height:22px;border-radius:4px;background:#fff;color:#0b2154;font:700 11px/18px system-ui;text-align:center;border:2px solid #0b2154">${i + 1}</div>` });
        const m = Lf.marker(v, { icon, draggable: true, keyboard: false, title: `Spot ${i + 1}: drag to move` }).addTo(g);
        m.on('dragend', () => { const q = m.getLatLng(); setVerts((vs) => vs.map((x, k) => (k === i ? [q.lat, q.lng] : x))); });
      });
    }
    for (let h = 1; h <= 18; h++) {
      const t = points.get(key(h, 'tee'));
      const gr = points.get(key(h, 'green'));
      const on = h === hole;
      if (t && gr) Lf.polyline([[t.lat, t.lon], [gr.lat, gr.lon]], { color: on ? '#facc15' : '#ffffff', weight: on ? 3 : 1.5, opacity: on ? 1 : 0.6, interactive: false }).addTo(g);
      for (const p of [t, gr]) {
        if (!p) continue;
        const bg = p.kind === 'tee' ? '#2563eb' : '#facc15';
        const fg = p.kind === 'tee' ? '#fff' : '#0b2154';
        const ring = on ? 'box-shadow:0 0 0 3px #fff;' : '';
        const icon = Lf.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<div style="width:26px;height:26px;border-radius:${p.kind === 'tee' ? '6px' : '50%'};background:${bg};color:${fg};font:700 13px/26px system-ui;text-align:center;border:2px solid #0b2154;${ring}">${h}</div>` });
        Lf.marker([p.lat, p.lon], { icon, interactive: false, keyboard: false }).addTo(g);
      }
      for (const k of ['front', 'back'] as const) {
        const p = points.get(key(h, k));
        if (!p || !on) continue;
        const icon = Lf.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: `<div style="width:18px;height:18px;border-radius:50%;background:#fff;color:#0b2154;font:700 11px/18px system-ui;text-align:center;border:2px solid #0b2154">${k === 'front' ? 'F' : 'B'}</div>` });
        Lf.marker([p.lat, p.lon], { icon, interactive: false, keyboard: false }).addTo(g);
      }
    }
  }, [points, hole, ready, features, mode, selected, verts]);

  // The chosen hole's sharp photos: the same pictures the scorecard's hole map uses (lib/holeMap holePictures), so
  // they may already be loaded, and the next and last holes' start loading now so moving on doesn't wait
  // (Stephen, Dec 2026: tracing "took forever waiting for sharpening").
  const holeSpots = (h: number) => {
    const t = points.get(key(h, 'tee'));
    const g = points.get(key(h, 'green'));
    if (!g || !us) return [];
    const pics = holePictures(t ?? g, g);
    return t ? [pics.hole, pics.green] : [pics.green];
  };
  const pinKey = [hole - 1, hole, hole + 1].map((h) => holeSpots(h).map((p) => p.url).join()).join('|');
  useEffect(() => {
    const Lf = L.current;
    const g = pinLayer.current;
    if (!ready || !Lf || !g) return;
    g.clearLayers();
    pinned.current = [];
    let live = true;
    for (const [i, pic] of holeSpots(hole).entries()) {
      const pane = holeSpots(hole).length === 2 && i === 0 ? 'holePhoto' : 'greenPhoto';
      const img = new Image();
      img.onload = () => {
        if (!live || !map.current || pinLayer.current !== g) return;
        const b = Lf.latLngBounds([pic.sw.lat, pic.sw.lon], [pic.ne.lat, pic.ne.lon]);
        Lf.imageOverlay(pic.url, b, { interactive: false, pane }).addTo(g);
        pinned.current.push(b);
        resharpen.current();
      };
      img.src = pic.url;
    }
    for (const h of [hole + 1, hole - 1]) for (const pic of holeSpots(h)) new Image().src = pic.url;
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pinKey covers the tee and green spots of these holes
  }, [ready, hole, pinKey]);

  // Zoom to the chosen hole once it has a tee or green; otherwise show the whole course.
  useEffect(() => {
    const m = map.current;
    const Lf = L.current;
    if (!ready || !m || !Lf) return;
    const here = [points.get(key(hole, 'tee')), points.get(key(hole, 'green'))].filter((p): p is MapPoint => !!p);
    const all = here.length ? here : [...points.values()];
    if (all.length === 1) m.setView([all[0]!.lat, all[0]!.lon], 17);
    else if (all.length > 1) m.fitBounds(Lf.latLngBounds(all.map((p) => [p.lat, p.lon] as [number, number])), { padding: [40, 40], maxZoom: 17 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the hole changes, not on every tap
  }, [hole, ready]);

  function centerOn(lat: number, lon: number) {
    start(async () => {
      const r = await setCourseCenter(courseId, lat, lon);
      if (!r.ok) return setMsg(r.error);
      router.refresh();
    });
  }

  if (!center) {
    return (
      <section className="space-y-3 rounded border p-3">
        <h2 className="text-lg font-semibold">Find the course</h2>
        <p className="text-sm text-gray-600">{nearby ? `Start next to ${nearby.name} and move the map to this course, or` : 'If you’re standing on the course, use your location. Or'} paste its latitude and longitude (from Google Maps: press and hold the spot).</p>
        {nearby && (
          <button type="button" disabled={pending} className="min-h-[44px] w-full rounded bg-green-700 px-3 font-semibold text-white" onClick={() => setLookAt({ lat: nearby.lat, lon: nearby.lon })}>Start next to {nearby.name}</button>
        )}
        <button type="button" disabled={pending} className={`min-h-[44px] w-full rounded px-3 font-semibold ${nearby ? 'border' : 'bg-green-700 text-white'}`} onClick={() =>
          navigator.geolocation?.getCurrentPosition((p) => centerOn(p.coords.latitude, p.coords.longitude), () => setMsg('Couldn’t get your location'))}>Use my location (only on the course)</button>
        <div className="flex gap-2">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="34.5865, -86.0785" aria-label="Latitude, longitude" className="min-h-[44px] min-w-0 flex-1 rounded border px-2" />
          <button type="button" disabled={pending} className="min-h-[44px] rounded border px-3 font-semibold" onClick={() => {
            const m = typed.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
            if (!m) return setMsg('Type it like 34.5865, -86.0785');
            centerOn(Number(m[1]), Number(m[2]));
          }}>Go</button>
        </div>
        {msg && <p role="status" className="text-sm font-semibold">{msg}</p>}
      </section>
    );
  }

  const missingElev = [...points.values()].some((p) => p.elevFt === null);
  const done = (h: number) => points.has(key(h, 'tee')) && points.has(key(h, 'green'));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Hole">
        {Array.from({ length: 18 }, (_, i) => i + 1).map((h) => (
          <button key={h} type="button" aria-pressed={h === hole} onClick={() => { setHole(h); setKind(points.has(key(h, 'tee')) && !points.has(key(h, 'green')) ? 'green' : 'tee'); }}
            className={`min-h-[44px] rounded border font-semibold ${h === hole ? 'border-green-800 bg-green-700 text-white' : done(h) ? 'bg-green-50 text-green-900' : 'bg-paper'}`}>
            {h}{done(h) ? ' ✓' : ''}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="What to do">
        {([['place', 'Tee & green'], ['trace', 'Trace outline'], ['pick', 'Pick outline']] as const).map(([m, label]) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setSelected(null); setMsg(null); }}
            className={`min-h-[44px] rounded border-2 px-1 text-sm font-semibold ${mode === m ? 'border-green-800 bg-green-700 text-white' : 'bg-paper'}`}>
            {mode === m ? '● ' : ''}{label}
          </button>
        ))}
      </div>
      {mode === 'place' && <>
      <div className="grid grid-cols-4 gap-2">
          {(['tee', 'green', 'front', 'back'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={`min-h-[44px] rounded border-2 font-semibold ${kind === k ? (k === 'tee' ? 'border-blue-700 bg-blue-600 text-white' : 'border-yellow-600 bg-yellow-300 text-slate-900') : 'bg-paper'}`}>
              {k[0]!.toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>
        <p className="font-semibold">Tap the map to place hole {hole}’s {kind === 'tee' ? 'tee (back of the tee box you play)' : kind === 'green' ? 'green (its middle)' : `${kind} edge of the green (only needed where there’s no green outline)`}.</p>
        {/* Or paste the spot from the Google Maps app (press and hold the spot, copy the numbers): needed outside the US,
            where there are no aerial photos to tap on (Stephen, 2026-12-15). */}
        <form className="space-y-1" onSubmit={(e) => {
          e.preventDefault();
          const p = parseSpot(pasted);
          if (!p) return setMsg('That isn’t a spot. In Google Maps, press and hold the spot, then copy the numbers, like 8.95251, -79.63702.');
          map.current?.setView([p.lat, p.lon], Math.max(map.current.getZoom(), 17));
          tap.current(p.lat, p.lon);
          setPasted('');
        }}>
          <label htmlFor="paste-spot" className="block text-sm">Or paste hole {hole}’s {kind} from Google Maps (press and hold the spot, copy the numbers):</label>
          <div className="flex gap-2">
            <input id="paste-spot" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="8.95251, -79.63702" inputMode="text" autoComplete="off" className="min-h-[44px] min-w-0 flex-1 rounded border px-2" />
            <button type="submit" disabled={pending || !pasted.trim()} className="min-h-[44px] rounded bg-green-800 px-3 font-semibold text-white disabled:opacity-50">Save spot</button>
          </div>
        </form>
      </>}
      {mode === 'trace' && (
        <section aria-label="Trace an outline" className="space-y-2 rounded border p-3">
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Outline">
            {(['green', 'bunker', 'water'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={traceKind === k} onClick={() => setTraceKind(k)}
                className={`min-h-[44px] rounded border-2 font-semibold ${traceKind === k ? 'border-green-800 bg-green-700 text-white' : 'bg-paper'}`}>
                {traceKind === k ? '● ' : ''}{k[0]!.toUpperCase() + k.slice(1)}
              </button>
            ))}
          </div>
          <p className="font-semibold" data-testid="trace-help">
            Tap round the edge of {traceKind === 'green' ? `hole ${hole}’s green` : `the ${KIND_WORD[traceKind]}`}: {verts.length} spot{verts.length === 1 ? '' : 's'} so far.
            <span className="block text-sm font-normal text-gray-700">8–20 spots is best. Drag a numbered spot to move it.{traceKind === 'green' ? ' Pick the hole above first.' : ''}</span>
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" disabled={!verts.length} className="min-h-[44px] rounded border px-2 font-semibold disabled:opacity-50" onClick={() => setVerts((v) => v.slice(0, -1))}>Undo spot</button>
            <button type="button" disabled={!verts.length} className="min-h-[44px] rounded border px-2 font-semibold disabled:opacity-50" onClick={() => setVerts([])}>Start again</button>
            <button type="button" disabled={verts.length < 3 || pending} className="min-h-[44px] rounded bg-green-800 px-2 font-semibold text-white disabled:opacity-50" onClick={() => start(async () => {
              const r = await saveTracedFeature(courseId, traceKind, verts, traceKind === 'green' ? hole : null);
              if (!r.ok) return setMsg(r.error);
              setVerts([]);
              setMsg(traceKind === 'green' ? `Hole ${hole} green saved: the hole map uses it now` : `${traceKind === 'bunker' ? 'Bunker' : 'Water'} saved`);
              router.refresh();
            })}>Save {KIND_WORD[traceKind]}</button>
          </div>
        </section>
      )}
      {mode === 'pick' && (() => {
        const f = features.find((x) => x.id !== undefined && x.id === selected);
        const act = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => start(async () => {
          const r = await fn();
          if (!r.ok) return setMsg(r.error ?? 'Something went wrong');
          setMsg(done);
          router.refresh();
        });
        return (
          <section aria-label="Pick an outline" className="space-y-2 rounded border p-3">
            {!f ? <p className="font-semibold">Tap a green, bunker or water outline on the map.</p> : (
              <>
                <p className="font-semibold" data-testid="picked">
                  {f.kind === 'green' ? 'Green' : f.kind === 'bunker' ? 'Bunker' : 'Water'} {f.source === 'admin' ? 'you traced' : 'from OpenStreetMap'}
                  <span className="block text-sm font-normal text-gray-700">{holeWord(f) ?? (f.kind === 'green' ? 'Hole worked out from the green spots' : 'Shown on the hole it’s next to')}</span>
                </p>
                {f.kind === 'green' && (
                  <div className="grid gap-2">
                    <button type="button" disabled={pending || f.hole === hole} className="min-h-[44px] rounded bg-green-800 px-3 font-semibold text-white disabled:opacity-50" onClick={() => act(() => setFeatureHole(courseId, f.id!, hole), `Now hole ${hole}’s green`)}>Make it hole {hole}’s green</button>
                    <button type="button" disabled={pending || f.hole === 0} className="min-h-[44px] rounded border px-3 font-semibold disabled:opacity-50" onClick={() => act(() => setFeatureHole(courseId, f.id!, 0), 'Marked: not a hole’s green')}>Not a hole’s green (practice green)</button>
                    {f.hole != null && <button type="button" disabled={pending} className="min-h-[44px] rounded border px-3 font-semibold" onClick={() => act(() => setFeatureHole(courseId, f.id!, null), 'Back to matching by the green spots')}>Let the app match it</button>}
                  </div>
                )}
                {f.source === 'admin' && <button type="button" disabled={pending} className="min-h-[44px] w-full rounded border-2 border-red-700 px-3 font-semibold text-red-800" onClick={() => act(() => deleteTracedFeature(courseId, f.id!), 'Outline deleted')}>Delete this outline</button>}
              </>
            )}
          </section>
        );
      })()}
      <div className="relative">
        <div ref={box} aria-label="Course map" className="h-[60vh] min-h-[320px] w-full overflow-hidden rounded border bg-slate-800" />
        {sharpening && <p className="pointer-events-none absolute bottom-2 left-2 z-[1000] rounded bg-black/70 px-2 py-1 text-sm font-semibold text-white" aria-hidden="true" data-testid="map-sharpening">Sharpening the picture…</p>}
      </div>
      {!us && <p className="text-sm text-gray-700" data-testid="no-photos">Outside the US there are no aerial photos, so this is a street-map drawing. Paste each tee and green from the Google Maps app in the box above, or, if OpenStreetMap has this course’s holes, “Bring in outlines from OpenStreetMap” below can place them for you. Elevation and “plays like” are US only.</p>}
      {us ? <p className="text-xs text-gray-600">Imagery: USGS The National Map. Elevation: USGS 3DEP. Course data © OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI.</p>
        : <p className="text-xs text-gray-600">Map {OSM_CREDIT}. Course data © OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI.</p>}
      <p role="status" className="min-h-[1.5rem] text-sm font-semibold">{pending ? 'Saving…' : msg}</p>
      <section aria-label="Outlines" className="space-y-2 rounded border p-3">
        <p className="text-sm">{features.length ? `${features.filter((f) => f.kind === 'green').length} greens, ${features.filter((f) => f.kind === 'bunker').length} bunkers and ${features.filter((f) => f.kind === 'water').length} water outlines` : 'No green, bunker or water outlines yet'} for the hole map (front and back of the green, reach and carry).</p>
        <button type="button" disabled={pending} className="min-h-[44px] w-full rounded border px-3 font-semibold" onClick={() => start(async () => {
          const r = await importCourseFeatures(courseId);
          setMsg(r.ok ? `Found ${r.data.green} greens, ${r.data.bunker} bunkers, ${r.data.water} water${r.data.holes.length ? ` and ${r.data.holes.length} numbered holes` : ''}` : r.error);
          if (r.ok) {
            setPreview(r.data.holes.length || r.data.twice.length ? { holes: r.data.holes, twice: r.data.twice } : null);
            router.refresh();
          }
        })}>{features.length ? 'Update outlines from OpenStreetMap' : 'Bring in outlines from OpenStreetMap'}</button>
        {preview && (() => {
          const fill = preview.holes.filter((h) => !h.have.tee || !h.have.green);
          const off = preview.holes.filter((h) => h.par !== null && pars[h.hole] !== undefined && h.par !== pars[h.hole]);
          return (
            <div aria-label="Hole positions from OpenStreetMap" role="region" className="space-y-2 rounded border-2 border-green-700 bg-green-50 p-3">
              <p className="font-semibold">OpenStreetMap has {preview.holes.length} numbered hole{preview.holes.length === 1 ? '' : 's'}: a tee and a green for each{preview.holes.some((h) => !h.outline) ? ` (${preview.holes.filter((h) => h.outline).length} with a green outline)` : ', each with its green outline'}.</p>
              {preview.twice.length > 0 && <p className="text-sm">Drawn twice (another course nearby), left for you to place: hole{preview.twice.length === 1 ? '' : 's'} {preview.twice.join(', ')}.</p>}
              {off.length > 0 && <p className="text-sm font-semibold text-red-800" data-testid="osm-par-warning">Check the numbering: OpenStreetMap’s par differs from the card on hole{off.length === 1 ? '' : 's'} {off.map((h) => `${h.hole} (${h.par} vs ${pars[h.hole]})`).join(', ')}.</p>}
              <ul className="grid grid-cols-3 gap-1 text-sm">
                {preview.holes.map((h) => (
                  <li key={h.hole} className="rounded border bg-white px-2 py-1">
                    <span className="font-semibold">Hole {h.hole}</span>{h.par ? ` · par ${h.par}` : ''}
                    <span className="block text-xs text-gray-600">{h.have.tee && h.have.green ? 'placed already: kept' : h.have.tee || h.have.green ? `adds the ${h.have.tee ? 'green' : 'tee'}` : 'adds tee + green'}</span>
                  </li>
                ))}
              </ul>
              {fill.length ? (
                <button type="button" disabled={pending} className="min-h-[48px] w-full rounded bg-green-800 px-3 font-semibold text-white" onClick={() => start(async () => {
                  const r = await saveOsmHolePoints(courseId, fill.map((h) => ({ hole: h.hole, tee: h.tee, green: h.green })));
                  if (!r.ok) return setMsg(r.error);
                  setPoints((m) => {
                    const next = new Map(m);
                    for (const h of fill) for (const k of ['tee', 'green'] as const) {
                      if (!h.have[k]) next.set(key(h.hole, k), { hole: h.hole, kind: k, lat: h[k].lat, lon: h[k].lon, elevFt: null, confidence: 'medium', note: 'From the OpenStreetMap hole line' });
                    }
                    return next;
                  });
                  setPreview(null);
                  setMsg(`Placed ${r.data.placed} tee and green points from OpenStreetMap${r.data.kept ? ` (${r.data.kept} already placed, kept)` : ''}. Check them on the map; tap to move any.${r.data.noElev ? ` ${r.data.noElev} elevations didn’t come back from USGS: tap “Look up missing elevations”.` : ''}`);
                  router.refresh();
                })}>Use these for {fill.length} hole{fill.length === 1 ? '' : 's'}</button>
              ) : <p className="text-sm">Every hole already has its tee and green: nothing to add.</p>}
              <button type="button" className="min-h-[44px] w-full rounded border px-3" onClick={() => setPreview(null)}>Not now</button>
            </div>
          );
        })()}
      </section>
      {missingElev && (
        <button type="button" disabled={pending} className="min-h-[44px] w-full rounded border px-3 font-semibold" onClick={() => start(async () => {
          const r = await fillElevations(courseId);
          setMsg(r.ok ? `Elevation found for ${r.data.filled}${r.data.left ? `; ${r.data.left} still missing (USGS is slow): tap again in a minute` : ''}` : r.error);
          if (r.ok) router.refresh();
        })}>Look up missing elevations</button>
      )}
      <section aria-label="Holes" className="divide-y rounded border">
        {Array.from({ length: 18 }, (_, i) => i + 1).map((h) => {
          const t = points.get(key(h, 'tee'));
          const g = points.get(key(h, 'green'));
          const yds = t && g ? Math.round(yardsBetween(t, g)) : null;
          const climb = t?.elevFt != null && g?.elevFt != null ? g.elevFt - t.elevFt : null;
          const conf = t?.confidence ?? g?.confidence;
          return (
            <div key={h} className="px-3 py-2">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold">Hole {h}</span>
                {pars[h] && <span className="text-sm text-gray-600">Par {pars[h]}</span>}
                {yds !== null && <span>{yds} yds on the map</span>}
                {conf && conf !== 'high' && <span className="rounded bg-amber-200 px-1.5 text-xs font-semibold text-amber-900">check: {conf} match</span>}
                {!t && !g && <span className="text-sm text-gray-500">not placed</span>}
              </p>
              {(t || g) && (
                <p className="text-sm text-gray-700">
                  Tee {t ? ft(t.elevFt) : 'not placed'} → green {g ? ft(g.elevFt) : 'not placed'}
                  {climb !== null && <> · {signed(climb)}{yds !== null && <> · plays like {playsLike(yds, climb)}</>}</>}
                </p>
              )}
              {t?.note && <p className="text-xs text-gray-500">{t.note}</p>}
            </div>
          );
        })}
      </section>
    </div>
  );
}
