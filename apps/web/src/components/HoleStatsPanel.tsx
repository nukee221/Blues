'use client';
import { gir, type HoleStats } from '@/lib/golfStats';

const chip = 'min-h-[44px] min-w-[44px] rounded-lg px-2 text-base font-bold';
const on = 'bg-gold-400 text-navy-950';
const off = 'border-2 border-white/25 text-white';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-sm font-semibold text-silver-300">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/** My stats for one hole on the everyday card: putts, fairway (par 4/5), penalties, bunker, up and down. */
export default function HoleStatsPanel({ par, gross, stats, disabled, onChange }: { par: number; gross: number | null; stats: HoleStats; disabled: boolean; onChange: (p: Partial<HoleStats>) => void }) {
  const b = (pressed: boolean, label: string, text: string, click: () => void) => (
    <button type="button" disabled={disabled} aria-pressed={pressed} aria-label={label} onClick={click} className={`${chip} ${pressed ? on : off} disabled:opacity-30`}>{text}</button>
  );
  const green = gross === null ? null : gir(gross, par, stats.putts);
  return (
    <details className="rounded-lg bg-navy-950/50 px-2" open={!disabled} data-testid="hole-stats">
      <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-gold-400">
        My stats{stats.putts !== null ? ` · ${stats.putts} putt${stats.putts === 1 ? '' : 's'}` : ''}{green ? ' · green in regulation' : ''}
        {disabled && gross === null ? ' (enter a score first)' : ''}
      </summary>
      <div className="space-y-2 pb-3">
        <Row label="Putts">{[0, 1, 2, 3, 4].map((n) => b(stats.putts === n, `${n} putts`, n === 4 ? '4+' : String(n), () => onChange({ putts: stats.putts === n ? null : n })))}</Row>
        {par >= 4 && (
          <Row label="Fairway">
            {b(stats.fairway === 'left', 'Missed left', '← Left', () => onChange({ fairway: stats.fairway === 'left' ? null : 'left' }))}
            {b(stats.fairway === 'hit', 'Fairway hit', 'Hit', () => onChange({ fairway: stats.fairway === 'hit' ? null : 'hit' }))}
            {b(stats.fairway === 'right', 'Missed right', 'Right →', () => onChange({ fairway: stats.fairway === 'right' ? null : 'right' }))}
          </Row>
        )}
        <Row label="Penalties">{[0, 1, 2, 3].map((n) => b(stats.penalties === n, `${n} penalty strokes`, n === 3 ? '3+' : String(n), () => onChange({ penalties: stats.penalties === n ? null : n })))}</Row>
        <Row label="Bunker">{b(!!stats.sand, 'In a greenside bunker', stats.sand ? 'In bunker ✓' : 'In bunker', () => onChange({ sand: stats.sand ? null : true }))}</Row>
        {green !== true && (
          <Row label="Up & down">
            {b(stats.upDown === true, 'Up and down: yes', 'Yes', () => onChange({ upDown: stats.upDown === true ? null : true }))}
            {b(stats.upDown === false, 'Up and down: no', 'No', () => onChange({ upDown: stats.upDown === false ? null : false }))}
          </Row>
        )}
      </div>
    </details>
  );
}
