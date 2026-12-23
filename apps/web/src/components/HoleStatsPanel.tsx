'use client';
import { useState } from 'react';
import { setScoreEntry } from '@/actions/rounds';
import Link from 'next/link';
import { PENALTY_TYPES, girOf, type Fairway, type HoleStats, type PenaltyType } from '@/lib/golfStats';
import { DEFAULT_BAG, clubLabel, teeClubs, type Club } from '@/lib/bag';
import { useT } from '@/components/LangProvider';

const chip = 'min-h-[44px] min-w-[44px] rounded-lg px-2 text-base font-bold';
const on = 'bg-gold-400 text-navy-950';
const off = 'border-2 border-white/25 text-white';
const feetField = 'min-h-[44px] w-20 rounded-lg border-2 border-white/20 bg-navy-800/80 px-2 text-center text-lg text-white focus:border-gold-400 focus:outline-none disabled:opacity-30';

/** Quick putt lengths: the button stores a length inside its range. */
export const PUTT_RANGES = [
  { label: '0–3', ft: 2, max: 3 }, { label: '3–6', ft: 5, max: 6 }, { label: '6–10', ft: 8, max: 10 },
  { label: '10–20', ft: 15, max: 20 }, { label: '20–30', ft: 25, max: 30 }, { label: '30+', ft: 35, max: Infinity },
];
export const puttRange = (ft: number) => PUTT_RANGES.findIndex((r) => ft <= r.max);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-start gap-x-2">
      <span className="w-20 shrink-0 pt-3 text-sm font-semibold text-silver-300">{label}</span>
      {/* Beside the label; under it when the phone's text is set large. */}
      <div className="flex min-w-[min(11rem,100%)] flex-1 flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

const MISSES: { key: Fairway; text: string; label: string }[] = [
  { key: 'left', text: '← Left', label: 'left' }, { key: 'hit', text: 'Hit', label: 'hit' }, { key: 'right', text: 'Right →', label: 'right' },
  { key: 'short', text: '↓ Short', label: 'short' }, { key: 'long', text: 'Long ↑', label: 'long' },
];
const short = (t: PenaltyType) => (t === 'ob' ? 'OB' : PENALTY_TYPES.find((p) => p.key === t)!.label);

/** My stats for one hole on the everyday card. Simple: putts. Full: putts and lengths, fairway, green, penalties by type,
 * bunkers, up and down. Each player picks Simple or Full; it's saved for them (Batch 7 step 6). */
export default function HoleStatsPanel({ par, gross, stats, disabled, locked = disabled, onChange, mode: initial, bag = DEFAULT_BAG, bagSet = true, title }: {
  par: number; gross: number | null; stats: HoleStats; disabled: boolean; onChange: (p: Partial<HoleStats>) => void; mode: 'simple' | 'full';
  /** My bag (0088): the clubs to offer off the tee; bagSet false shows a "Set up My bag" link. */
  bag?: Club[]; bagSet?: boolean;
  /** Finished round: nothing can change. The club off the tee can be tapped before the score (it's hit first). */
  locked?: boolean;
  /** Instead of "My stats": says which hole, now that the panel is away from the hole bar. */
  title?: string;
}) {
  const t = useT();
  const [mode, setMode] = useState(initial);
  const b = (pressed: boolean, label: string, text: string, click: () => void) => (
    <button key={label} type="button" disabled={disabled} aria-pressed={pressed} aria-label={label} onClick={click} className={`${chip} ${pressed ? on : off} disabled:opacity-30`}>{text}</button>
  );
  const tee = (k: Club) => (
    <button key={k} type="button" disabled={locked} aria-pressed={stats.teeClub === k} aria-label={`Off the tee: ${clubLabel(k)}`} onClick={() => onChange({ teeClub: stats.teeClub === k ? null : k })}
      className={`${chip} ${stats.teeClub === k ? on : off} disabled:opacity-30`}>{k === 'D' ? 'Driver' : k === 'MD' ? t("Mini D") : k === 'Ch' ? 'Chipper' : k}</button>
  );
  const green = gross === null ? null : girOf(gross, par, stats);
  const pick = (m: 'simple' | 'full') => {
    setMode(m);
    void setScoreEntry(m);
  };
  const types = stats.penaltyTypes ?? [];
  const setTypes = (t: PenaltyType[]) => onChange({ penaltyTypes: t.length ? t : null, penalties: t.length ? t.length : null });
  const feet = (key: 'firstPutt' | 'madePutt', name: string) => {
    const v = stats[key];
    const set = (ft: number | null) => onChange(key === 'firstPutt' && stats.putts === 1 ? { firstPutt: ft, madePutt: ft } : { [key]: ft });
    return (
      <Row label={name}>
        {PUTT_RANGES.map((r, i) => b(v !== null && puttRange(v) === i, `${name} ${r.label} feet`, r.label, () => set(v !== null && puttRange(v) === i ? null : r.ft)))}
        <span className="flex items-center gap-1">
          <input type="number" inputMode="numeric" min={0} max={300} disabled={disabled} aria-label={`${name} in feet`} value={v ?? ''} placeholder={t("ft")}
            onChange={(e) => set(e.target.value === '' ? null : Math.max(0, Math.min(300, Math.round(Number(e.target.value) || 0))))} className={feetField} />
          <span className="text-sm text-silver-300">{t("ft")}</span>
        </span>
      </Row>
    );
  };
  return (
    <details className="rounded-lg bg-navy-950/50 px-2" open={!locked} data-testid="hole-stats">
      <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-gold-400">
        {title ?? t('My stats')}{stats.teeClub ? ` · ${clubLabel(stats.teeClub)}` : ''}{stats.putts !== null ? ` · ${t(stats.putts === 1 ? '{n} putt' : '{n} putts', { n: stats.putts })}` : ''}{green ? ` · ${t('green in regulation')}` : ''}
        {!locked && gross === null ? t(" (score first for the rest)") : ''}
      </summary>
      <div className="space-y-2 pb-3">
        <div role="group" aria-label={t("How much to enter")} className="flex flex-wrap gap-1.5">
          {(['simple', 'full'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => pick(m)} className={`min-h-[44px] min-w-[7rem] flex-1 rounded-lg px-2 text-sm font-bold ${mode === m ? on : off}`}>
              {m === 'simple' ? 'Simple' : t("Full stats")}
            </button>
          ))}
        </div>
        <Row label={t("Off the tee")}>
          {teeClubs(bag, stats.teeClub).map(tee)}
          {!bagSet && <Link href="/me/bag" className="flex min-h-[44px] items-center text-sm text-gold-400 underline">{t("Set up My bag")}</Link>}
        </Row>
        <Row label={t("Putts")}>{[0, 1, 2, 3, 4].map((n) => b(stats.putts === n, `${n} putts`, n === 4 ? '4+' : String(n), () => onChange({ putts: stats.putts === n ? null : n })))}</Row>
        {mode === 'full' && (
          <>
            {stats.putts !== 0 && feet('firstPutt', t("First putt"))}
            {stats.putts !== 0 && stats.putts !== 1 && feet('madePutt', t("Putt made"))}
            {par >= 4 && (
              <Row label={t("Fairway")}>{MISSES.map((m) => b(stats.fairway === m.key, m.key === 'hit' ? t("Fairway hit") : `Fairway missed ${m.label}`, t(m.text), () => onChange({ fairway: stats.fairway === m.key ? null : m.key })))}</Row>
            )}
            <Row label={t("Green")}>{MISSES.map((m) => b(stats.green === m.key, m.key === 'hit' ? t("Green hit") : `Green missed ${m.label}`, t(m.text), () => onChange({ green: stats.green === m.key ? null : m.key })))}</Row>
            <Row label={t("Penalties")}>
              {b(stats.penalties === 0, t("0 penalty strokes"), 'None', () => onChange({ penalties: stats.penalties === 0 ? null : 0, penaltyTypes: null }))}
              {PENALTY_TYPES.map((t) => b(false, `Add a penalty: ${t.label}`, `+ ${short(t.key)}`, () => setTypes([...types, t.key].slice(0, 10))))}
              {types.length > 0 && (
                <span className="flex w-full items-center gap-2 text-sm">
                  <span className="font-semibold text-white" data-testid="penalty-list">{types.map(short).join(', ')}</span>
                  <button type="button" disabled={disabled} onClick={() => setTypes([])} className="min-h-[44px] text-silver-300 underline">{t("Clear")}</button>
                </span>
              )}
            </Row>
            <Row label={t("Bunker")}>
              {b(!!stats.fairwayBunker, t("In a fairway bunker"), stats.fairwayBunker ? t("Fairway ✓") : 'Fairway', () => onChange({ fairwayBunker: stats.fairwayBunker ? null : true }))}
              {b(!!stats.sand, t("In a greenside bunker"), stats.sand ? t("Greenside ✓") : 'Greenside', () => onChange({ sand: stats.sand ? null : true }))}
            </Row>
            {green !== true && (
              <Row label={stats.sand ? t("Sand save") : t("Up & down")}>
                {b(stats.upDown === true, t("Up and down: yes"), 'Yes', () => onChange({ upDown: stats.upDown === true ? null : true }))}
                {b(stats.upDown === false, t("Up and down: no"), 'No', () => onChange({ upDown: stats.upDown === false ? null : false }))}
              </Row>
            )}
          </>
        )}
      </div>
    </details>
  );
}
