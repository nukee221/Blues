'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gpsReading, type HoleGeo } from '@/lib/geo';
import HoleMap, { greenYards } from '@/components/HoleMap';

const KEY = 'hgt_gps';
const read = () => { try { return window.localStorage.getItem(KEY) === 'on'; } catch { return false; } };
const write = (on: boolean) => { try { window.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };

/** Scorecard: yards from the phone to the middle of this hole's green, and "plays like" with the height change. */
export default function HoleGps({ hole, geo }: { hole: number; geo: HoleGeo | undefined }) {
  const [on, setOn] = useState(false);
  const [pos, setPos] = useState<{ lat: number; lon: number; acc: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [map, setMap] = useState(false);
  const box = useRef<HTMLElement>(null);
  const origin = useCallback(() => box.current?.getBoundingClientRect() ?? null, []);
  const closeMap = useCallback(() => setMap(false), []);

  useEffect(() => setOn(read()), []);
  useEffect(() => {
    if (!on) return;
    if (!navigator.geolocation) {
      setErr('This phone can’t share its location.');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => { setErr(null); setPos({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }); },
      (e) => setErr(e.code === 1 ? 'Location is blocked for this site. Allow it in your phone’s settings, then try again.' : 'Finding you…'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [on]);

  if (!geo?.green) return null;
  const toggle = (v: boolean) => { setOn(v); write(v); if (!v) setPos(null); };
  const r = pos ? gpsReading(pos, geo) : null;
  const far = r !== null && r.toGreen > 700;
  const fb = pos && !far ? greenYards(pos, geo) : null;
  const mapButton = geo.tee ? (
    <button type="button" onClick={() => setMap(true)} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border-2 border-gold-400/60 font-label text-lg font-semibold uppercase tracking-wider text-gold-400">
      🗺 Hole map
    </button>
  ) : null;

  return (
    <section ref={box} aria-label="GPS" className="rounded-xl border border-white/15 bg-navy-800 px-4 py-3 text-white">
      {!on ? (
        <button type="button" onClick={() => toggle(true)} className="flex min-h-[48px] w-full items-center justify-center gap-2 font-label text-lg font-semibold uppercase tracking-wider text-gold-400">
          📍 GPS distance to the green
        </button>
      ) : (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            {r && !far ? (
              <>
                <p className="flex items-baseline gap-2">
                  <span className="display text-5xl text-gold-grad" data-testid="gps-yards">{r.toGreen}</span>
                  <span className="font-label uppercase tracking-wider text-silver-300">yds to the middle</span>
                </p>
                {fb && (fb.front !== null || fb.back !== null) && (
                  <p className="text-silver-300" data-testid="gps-fb">Front <strong className="text-white">{fb.front ?? '—'}</strong> · Back <strong className="text-white">{fb.back ?? '—'}</strong></p>
                )}
                <p className="text-silver-300">
                  {r.playsLike !== null && r.playsLike !== r.toGreen ? <>Plays like <strong className="text-white">{r.playsLike}</strong> · </> : null}
                  ±{Math.max(1, Math.round((pos?.acc ?? 0) / 0.9144))} yds
                </p>
              </>
            ) : r && far ? (
              <p className="text-silver-300">Not on hole {hole} yet. Tee to green {r.teeToGreen ?? '—'} yds.</p>
            ) : (
              <p className="text-silver-300">{err ?? 'Finding you…'}</p>
            )}
          </div>
          <button type="button" onClick={() => toggle(false)} className="min-h-[44px] shrink-0 rounded-lg border border-white/25 px-3 text-sm font-semibold">GPS off</button>
        </div>
      )}
      {mapButton && <div className="mt-2">{mapButton}</div>}
      {map && <HoleMap hole={hole} geo={geo} me={pos} onClose={closeMap} origin={origin} onGps={on ? null : () => toggle(true)} />}
      <p className="mt-1 text-[11px] text-silver-400">Course data © OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI · heights USGS</p>
    </section>
  );
}
