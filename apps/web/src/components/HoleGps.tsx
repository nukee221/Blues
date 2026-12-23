'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gpsReading, type HoleGeo } from '@/lib/geo';
import HoleMap, { greenYards } from '@/components/HoleMap';
import { keepFix, weakSignal, type Fix } from '@/lib/gpsFix';
import { holePictures } from '@/lib/holeMap';
import { usgsCovers } from '@/lib/mapImagery';
import { suggestClub, suggestionText, teeSuggestion, type ClubYards } from '@/lib/bag';
import { yardsBetween } from '@/lib/geo';
import { accYards, clubDistance } from '@/lib/clubDistance';
import { useT } from '@/components/LangProvider';

/** My club yards for the suggestions (0094), fetched once a minute at most; null when signed out or unavailable. */
let yardsCache: { at: number; p: Promise<ClubYards | null> } | null = null;
function loadClubYards(): Promise<ClubYards | null> {
  if (yardsCache && Date.now() - yardsCache.at < 60_000) return yardsCache.p;
  const p = fetch('/api/me/club-yards', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<ClubYards | null>;
  yardsCache = { at: Date.now(), p };
  return p;
}
/** Within this many yards of the tee counts as on the tee, for the tee-shot suggestion. */
const ON_TEE = 40;

const KEY = 'hgt_gps';
const read = () => { try { return window.localStorage.getItem(KEY) === 'on'; } catch { return false; } };
const write = (on: boolean) => { try { window.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };

/** Where the course data comes from (its licence asks for this wherever it is used). */
export function GpsCredit() {
  return <p className="mt-1 text-[11px] text-silver-400">Course data © OpenStreetMap contributors (ODbL 1.0) via OpenGolfAPI · heights USGS</p>;
}

/** Scorecard: yards from the phone to the middle of this hole's green, and "plays like" with the height change. */
export default function HoleGps({ hole, geo, par = null, compact = false, liveClub = false }: {
  hole: number; geo: HoleGeo | undefined; par?: number | null;
  /** Everyday card: the same numbers and buttons in less height; the card shows <GpsCredit /> lower down. */
  compact?: boolean;
  /** Everyday card: club advice from the live distance, and none when the phone isn't sure of its place (lib/clubDistance). */
  liveClub?: boolean;
}) {
  const tr = useT();
  const [on, setOn] = useState(false);
  const [pos, setPos] = useState<{ lat: number; lon: number; acc: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [map, setMap] = useState(false);
  const box = useRef<HTMLElement>(null);
  const last = useRef<Fix | null>(null);
  const onAt = useRef(0);
  const [now, setNow] = useState(0);
  const origin = useCallback(() => box.current?.getBoundingClientRect() ?? null, []);
  const closeMap = useCallback(() => setMap(false), []);

  useEffect(() => setOn(read()), []);
  // Club suggestions (Stephen, Dec 2026): my yards for each club, once GPS or the map is on.
  const [cy, setCy] = useState<ClubYards | null>(null);
  useEffect(() => {
    if (!on && !map) return;
    let live = true;
    void loadClubYards().then((v) => { if (live) setCy(v && Object.keys(v.yards ?? {}).length ? v : null); });
    return () => { live = false; };
  }, [on, map]);
  // With GPS on (out on the course), start loading this hole's sharp map pictures now, so the hole map has them
  // ready when it opens. USGS lets phones keep them for 12 hours.
  const tee = geo?.tee, green = geo?.green;
  useEffect(() => {
    if (!on || !tee || !green || !usgsCovers(tee)) return; // no USGS photos outside the US
    const p = holePictures(tee, green);
    for (const u of [p.hole.url, p.green.url]) new Image().src = u;
  }, [on, tee?.lat, tee?.lon, green?.lat, green?.lon]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!on) return;
    setBlocked(!navigator.geolocation);
    if (!navigator.geolocation) {
      setErr(tr("This phone can’t share its location."));
      return;
    }
    onAt.current = Date.now();
    last.current = null;
    // Poor fixes are dropped while a better recent one shows, and the numbers change at most once a second (lib/gpsFix).
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
        setErr(null);
        setBlocked(false);
        if (!keepFix(last.current, fix)) return;
        last.current = fix;
        setPos({ lat: fix.lat, lon: fix.lon, acc: fix.acc });
      },
      (e) => {
        setBlocked(e.code === 1);
        setErr(e.code === 1 ? tr("Location is blocked for this site. Allow it in your phone’s settings, then try again.") : tr("Finding you…"));
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => { navigator.geolocation.clearWatch(id); window.clearInterval(t); };
  }, [on]);

  // Keep the screen awake while GPS or the hole map is on (iPhone Safari 16.4+, most Androids); quietly skipped elsewhere.
  useEffect(() => {
    if (!on && !map) return;
    type Lock = { release: () => Promise<void> };
    const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<Lock> } }).wakeLock;
    if (!wl) return;
    let lock: Lock | null = null;
    let live = true;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      wl.request('screen').then((l) => { if (live) lock = l; else void l.release(); }).catch(() => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => {});
    };
  }, [on, map]);

  if (!geo?.green) return null;
  const toggle = (v: boolean) => { setOn(v); write(v); if (!v) setPos(null); };
  const r = pos ? gpsReading(pos, geo) : null;
  const far = r !== null && r.toGreen > 700;
  const fb = pos && !far ? greenYards(pos, geo) : null;
  const holeYards = r?.teeToGreen ?? null;
  const teeClub = cy && holeYards ? teeSuggestion(holeYards, par, cy) : null;
  const onTee = !!(pos && geo.tee && yardsBetween(pos, geo.tee) <= ON_TEE);
  const club = cy && r && !far ? (onTee ? teeClub : suggestClub(r.playsLike ?? r.toGreen, cy)) : null;
  const guessNote = cy?.guessed ? <> · <a href="/me/bag" className="underline">{tr("a guess: set my yards")}</a></> : null;
  const weak = on && !err && now > 0 && weakSignal(last.current, onAt.current, now);
  // The everyday card: one place decides which yards the advice uses. Location blocked: today's message, no advice.
  const cd = liveClub && !(blocked && !r)
    ? clubDistance({ reading: r, mapped: geo.tee ? Math.round(yardsBetween(geo.tee, geo.green)) : null, accM: pos?.acc ?? null, weak, onTee })
    : null;
  const unsure = cd && 'unsure' in cd ? cd.unsure : null;
  const tile = (label: string, n: number | null, id: string, big = false) => (
    <div className={`rounded-lg border-2 ${compact ? `flex-auto ${big ? 'px-2' : 'px-1'}` : 'flex-1 px-2'} py-1 text-center ${big ? 'border-gold-400 bg-gold-400/10' : 'border-white/25'}`} aria-label={`${label} ${n ?? 'not known'} yards`}>
      <span className="block font-label text-xs font-semibold uppercase tracking-wider text-silver-300">{label}</span>
      <span className={`display block tabular-nums ${big ? 'text-5xl text-gold-grad' : 'text-3xl text-white'}`} data-testid={id}>{n ?? '—'}</span>
    </div>
  );
  const mapButton = geo.tee ? (
    <button type="button" onClick={() => setMap(true)} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border-2 border-gold-400/60 font-label text-lg font-semibold uppercase tracking-wider text-gold-400">
      🗺 {tr('Hole map')}
    </button>
  ) : null;
  const holeMap = map ? <HoleMap hole={hole} geo={geo} me={pos} clubs={cy} clubFromMe={!unsure} onClose={closeMap} origin={origin} onGps={on ? null : () => toggle(true)} /> : null;
  /** Words on every number, not colour alone (Stephen is colourblind). */
  const tiles = r && !far ? (
    <div className={`flex items-stretch ${compact ? 'flex-wrap gap-1' : 'gap-2'}`} data-testid="gps-tiles">
      {fb && (fb.front !== null || fb.back !== null) ? (
        <>
          {tile('Front', fb.front, 'gps-front')}
          {tile('Middle', r.toGreen, 'gps-yards', true)}
          {tile('Back', fb.back, 'gps-back')}
        </>
      ) : tile(tr("Middle of the green"), r.toGreen, 'gps-yards', true)}
    </div>
  ) : null;
  const within = unsure === 'unknown' ? null : <>±{accYards(pos?.acc ?? 0)} yds</>;
  const plays = r ? <>{r.playsLike !== null && r.playsLike !== r.toGreen ? <>Plays like <strong className="text-white">{r.playsLike}</strong>{within && ' · '}</> : null}{within}</> : null;
  const clubText = club ? <>{onTee ? tr("Off the tee") : 'Club'}: {suggestionText(club)}<span className="font-normal text-silver-300">{guessNote}</span></> : null;
  const teeText = teeClub ? <>Off the tee: {suggestionText(teeClub)}<span className="font-normal text-silver-300">{guessNote}</span></> : null;
  const note = <span className="font-normal text-silver-300">{guessNote}</span>;
  /** The everyday card's one line of club advice: which yards it is for, or why there is none. */
  const liveText = !cd || !cy ? null
    : 'unsure' in cd ? (cd.unsure === 'rough' ? tr('GPS is within {n} yds: too rough for a club yet', { n: accYards(pos!.acc) }) : cd.unsure === 'unknown' ? tr('Your phone didn’t say how exact GPS is: no club yet') : null)
    : cd.from === 'map' ? <>{tr('From the mapped tee ({n} yds)', { n: cd.yards })}: {suggestionText(teeSuggestion(cd.yards, par, cy))}{note}</>
    : <>{cd.tee ? tr("Off the tee") : 'Club'}: {suggestionText(cd.tee ? teeSuggestion(cd.yards, par, cy) : suggestClub(cd.yards, cy))}{note}</>;
  const advice = liveText && <span className="font-semibold text-white" data-testid={unsure ? 'gps-no-club' : 'gps-club'}>{liveText}</span>;
  const weakNote = weak ? <p className="mt-1 font-semibold text-amber-200" role="status" data-testid="gps-weak">{tr("GPS signal weak: numbers may be out of date")}</p> : null;

  if (compact) {
    const small = 'flex min-h-[44px] items-center justify-center rounded-lg px-2 text-sm font-semibold';
    const mapSmall = geo.tee && <button type="button" onClick={() => setMap(true)} className={`${small} border-2 border-gold-400/60 text-gold-400`}>🗺 {tr('Hole map')}</button>;
    return (
      <section ref={box} aria-label={tr("GPS")} className="rounded-xl border border-white/15 bg-navy-800 p-2 text-white">
        {!on ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => toggle(true)} className={`${small} flex-1 text-base text-gold-400`}>📍 {tr('GPS distance to the green')}</button>
            {mapSmall}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-stretch gap-2">
              <div className="min-w-[min(12rem,100%)] flex-1" aria-live="polite">
                {tiles ?? (
                  <>
                    <p className="text-silver-300">{r && far ? <>Not on hole {hole} yet. Tee to green {r.teeToGreen ?? '—'} yds.</> : (err ?? tr("Finding you…"))}</p>
                    {advice && <p className="mt-1 text-sm">{advice}</p>}
                  </>
                )}
              </div>
              <div className="flex max-w-[6.5rem] flex-col gap-1">
                {mapSmall}
                <button type="button" onClick={() => toggle(false)} className={`${small} border border-white/25`}>{tr("GPS off")}</button>
              </div>
            </div>
            {tiles && <p className="mt-1 text-sm leading-tight text-silver-300">{plays}{plays && advice && ' · '}{advice}</p>}
            {weakNote}
          </>
        )}
        {holeMap}
      </section>
    );
  }

  return (
    <section ref={box} aria-label={tr("GPS")} className="rounded-xl border border-white/15 bg-navy-800 px-4 py-3 text-white">
      {!on ? (
        <button type="button" onClick={() => toggle(true)} className="flex min-h-[48px] w-full items-center justify-center gap-2 font-label text-lg font-semibold uppercase tracking-wider text-gold-400">
          📍 {tr('GPS distance to the green')}
        </button>
      ) : (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            {r && !far ? (
              <>
                {tiles}
                <p className="mt-1 text-silver-300">
                  {plays}
                </p>
                {club && <p className="mt-1 font-semibold text-white" data-testid="gps-club">{clubText}</p>}
              </>
            ) : r && far ? (
              <>
                <p className="text-silver-300">Not on hole {hole} yet. Tee to green {r.teeToGreen ?? '—'} yds.</p>
                {teeClub && <p className="mt-1 font-semibold text-white" data-testid="gps-club">{teeText}</p>}
              </>
            ) : (
              <p className="text-silver-300">{err ?? tr("Finding you…")}</p>
            )}
            {weakNote}
          </div>
          <button type="button" onClick={() => toggle(false)} className="min-h-[44px] shrink-0 rounded-lg border border-white/25 px-3 text-sm font-semibold">{tr("GPS off")}</button>
        </div>
      )}
      {mapButton && <div className="mt-2">{mapButton}</div>}
      {holeMap}
      <GpsCredit />
    </section>
  );
}
