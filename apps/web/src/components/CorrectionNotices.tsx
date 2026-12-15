'use client';
import { useEffect, useState } from 'react';
import type { Correction } from '@/actions/scorecard';
import { useT } from '@/components/LangProvider';

const seenKey = (code: string) => `hgt_fixes_seen_${code}`;
const fixId = (c: Correction) => `${c.playerId}:${c.hole}:${c.revision}`;

/**
 * Stephen (2026-12-15): the scorer's card says when the commissioner corrected a score ("Hole 7 for Kyle corrected to
 * 5 by the commissioner"), until it is dismissed on this phone. `others`: scores another phone set instead of ours.
 */
export function CorrectionNotices({ code, corrections, names, others, onDismissOthers }: {
  code: string;
  corrections: Correction[];
  names: Record<string, string>;
  others: string[];
  onDismissOthers: () => void;
}) {
  const tr = useT();
  const [seen, setSeen] = useState<Set<string> | null>(null);
  useEffect(() => {
    try {
      setSeen(new Set(JSON.parse(localStorage.getItem(seenKey(code)) ?? '[]') as string[]));
    } catch {
      setSeen(new Set());
    }
  }, [code]);
  if (!seen) return null;
  const fresh = corrections.filter((c) => !seen.has(fixId(c)));
  if (!fresh.length && !others.length) return null;
  function ok() {
    const next = new Set([...seen!, ...corrections.map(fixId)]);
    setSeen(next);
    try {
      localStorage.setItem(seenKey(code), JSON.stringify([...next].slice(-200)));
    } catch {
      /* full or blocked: it shows again next time, which is safe */
    }
    onDismissOthers();
  }
  return (
    <div role="status" data-testid="corrections" className="rounded-lg border-2 border-gold-400 bg-navy-800 p-3 text-base text-white">
      <p className="font-bold">✎ {tr('Scores changed')}</p>
      <ul className="mt-1 space-y-1">
        {fresh.map((c) => (
          <li key={fixId(c)}>{tr('Hole {n} for {name} corrected to {gross} by the commissioner', { n: c.hole, name: names[c.playerId] ?? '?', gross: c.gross })}</li>
        ))}
        {others.map((o, i) => <li key={`o${i}`}>{o}</li>)}
      </ul>
      <button type="button" onClick={ok} className="mt-2 min-h-[44px] rounded-lg border-2 border-white/40 px-3 text-sm font-semibold">{tr('OK, got it')}</button>
    </div>
  );
}
