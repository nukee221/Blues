'use client';
/** Setup pieces shared by the everyday-round games (Batch 7 step 4). */
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clampPercent, playStrokes } from '@/lib/handicapAllowance';
import type { ActionResult } from '@/lib/actionResult';

export type GamePlayer = { id: string; name: string; courseHandicap: number | null };

export const numField = 'min-h-[48px] w-20 rounded-lg border-2 border-white/20 bg-navy-800/80 px-2 text-center text-lg text-white focus:border-gold-400 focus:outline-none';

/** Two or more side-by-side choices, one picked. */
export function Choice<T extends string | number | boolean>({ legend, help, value, options, onChange }: {
  legend: string; help?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="eyebrow text-silver-300">{legend}</legend>
      {help && <p className="text-sm text-silver-300">{help}</p>}
      <div className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
            className={`min-h-[48px] rounded-lg border-2 px-2 font-semibold ${value === o.value ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export const initialStrokes = (players: GamePlayer[], saved?: Record<string, number>) =>
  Object.fromEntries(players.map((p) => [p.id, String(saved?.[p.id] ?? p.courseHandicap ?? 0)]));

export const parseStrokes = (strokes: Record<string, string>) =>
  Object.fromEntries(Object.entries(strokes).map(([id, v]) => [id, Math.round(Number(v) || 0)]));

/** Strokes per player for net: course handicaps for this round; guests start at 0. */
export function StrokesFields({ players, strokes, onChange, prefix, playsOff }: {
  players: GamePlayer[]; strokes: Record<string, string>; onChange: (s: Record<string, string>) => void; prefix: string; playsOff?: Record<string, number>;
}) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="eyebrow text-silver-300">Strokes for net</legend>
      <p className="text-sm text-silver-300">Course handicaps for this round. Guests start at 0; type theirs in.</p>
      <ul className="divide-y divide-white/10">
        {players.map((p) => (
          <li key={p.id} className="flex min-h-[56px] items-center justify-between gap-3">
            <label htmlFor={`${prefix}-st-${p.id}`} className="min-w-0 flex-1 truncate font-semibold">{p.name}</label>
            {playsOff && <span className="shrink-0 text-sm text-silver-300" data-testid={`${prefix}-off-${p.id}`}>plays off <strong className="text-white">{playsOff[p.id] ?? 0}</strong></span>}
            <input id={`${prefix}-st-${p.id}`} type="number" inputMode="numeric" min={-10} max={54} value={strokes[p.id] ?? '0'}
              onChange={(e) => onChange({ ...strokes, [p.id]: e.target.value })} className={numField} />
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/** Net setup with the handicap percent (everyday games): full course handicaps, the percent and off the low man. */
export type Hcp = { strokes: Record<string, string>; percent: string; offLow: boolean };

export const initialHcp = (players: GamePlayer[], saved?: { strokes?: Record<string, number>; fullStrokes?: Record<string, number>; percent?: number; offLow?: boolean }): Hcp => ({
  strokes: initialStrokes(players, saved?.fullStrokes ?? saved?.strokes),
  percent: String(saved?.percent ?? 100),
  offLow: saved?.offLow ?? false,
});

/** What the save actions take: the full handicaps; the server works out the strokes played. */
export const hcpOut = (h: Hcp) => ({ strokes: parseStrokes(h.strokes), percent: clampPercent(Number(h.percent)), offLow: h.offLow });

export function NetFields({ players, hcp, onChange, prefix }: { players: GamePlayer[]; hcp: Hcp; onChange: (h: Hcp) => void; prefix: string }) {
  const out = hcpOut(hcp);
  const adjusted = out.percent !== 100 || out.offLow;
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <label htmlFor={`${prefix}-pct`} className="eyebrow block text-silver-300">Handicap %</label>
        <p className="text-sm text-silver-300">Share of each course handicap that counts. 100 is full.</p>
        <input id={`${prefix}-pct`} type="number" inputMode="numeric" min={0} max={100} value={hcp.percent}
          onChange={(e) => onChange({ ...hcp, percent: e.target.value })} className={numField} />
      </div>
      <Choice legend="Off the low man" help="The lowest handicap plays off 0; everyone else gets the difference." value={hcp.offLow}
        onChange={(v) => onChange({ ...hcp, offLow: v })} options={[{ value: false, label: 'No' }, { value: true, label: 'Yes' }]} />
      <StrokesFields prefix={prefix} players={players} strokes={hcp.strokes} onChange={(strokes) => onChange({ ...hcp, strokes })}
        playsOff={adjusted ? playStrokes(out.strokes, out.percent, out.offLow) : undefined} />
    </div>
  );
}

/** A dollar amount (0 = points only). */
export function DollarField({ id, label, help, value, onChange }: { id: string; label: string; help: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="eyebrow block text-silver-300">{label}</label>
      <p className="text-sm text-silver-300">{help}</p>
      <input id={id} type="number" inputMode="decimal" min={0} max={1000} step="0.25" value={value} onChange={(e) => onChange(e.target.value)} className={numField} />
    </div>
  );
}

export const toCents = (v: string) => Math.max(0, Math.round((Number(v) || 0) * 100));

/**
 * Start, Save and Stop on a game's setup (Stephen, Dec 2026: "buttons that wait for the server"). The setup closes into
 * a one-line "Starting Stableford…" at once while the save runs in the background; the board shows as soon as the
 * round's new copy arrives. If the save fails, the setup comes back with what was entered and the reason.
 */
export function useGameSave(game: unknown, onDone: () => void, name: string) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const before = useRef<unknown>(undefined);
  const waiting = useRef(false);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!waiting.current || game === before.current) return;
    waiting.current = false;
    setBusy(null);
    done.current();
  }, [game]);
  const run = (kind: 'save' | 'stop', fn: () => Promise<ActionResult<null> | void>) => {
    setBusy(kind === 'stop' ? `Stopping ${name}…` : `${game ? 'Saving' : 'Starting'} ${name}…`);
    setMsg(null);
    before.current = game;
    fn().then((r) => {
      if (!r) return setBusy(null); // stopped before saving, with its own message
      if (!r.ok) { setBusy(null); setMsg(r.error); return; }
      waiting.current = true;
      router.refresh();
    }, () => { setBusy(null); setMsg('Couldn’t save: check your signal and try again.'); });
  };
  return { busy, msg, setMsg, run };
}

/** What a game's setup shows while it saves: words, not only a spinner. */
export function GameSaving({ text }: { text: string }) {
  return <section className="row-card p-3" role="status" data-testid="game-saving"><p className="font-semibold text-silver-200">{text}</p></section>;
}
