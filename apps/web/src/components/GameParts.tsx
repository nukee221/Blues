'use client';
/** Setup pieces shared by the everyday-round games (Batch 7 step 4). */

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
export function StrokesFields({ players, strokes, onChange, prefix }: {
  players: GamePlayer[]; strokes: Record<string, string>; onChange: (s: Record<string, string>) => void; prefix: string;
}) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="eyebrow text-silver-300">Strokes for net</legend>
      <p className="text-sm text-silver-300">Course handicaps for this round. Guests start at 0; type theirs in.</p>
      <ul className="divide-y divide-white/10">
        {players.map((p) => (
          <li key={p.id} className="flex min-h-[56px] items-center justify-between gap-3">
            <label htmlFor={`${prefix}-st-${p.id}`} className="truncate font-semibold">{p.name}</label>
            <input id={`${prefix}-st-${p.id}`} type="number" inputMode="numeric" min={-10} max={54} value={strokes[p.id] ?? '0'}
              onChange={(e) => onChange({ ...strokes, [p.id]: e.target.value })} className={numField} />
          </li>
        ))}
      </ul>
    </fieldset>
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
