'use client';
import { useState } from 'react';
import { useT } from '@/components/LangProvider';
import type { CasualPlayer } from '@/lib/casualRoundServer';
import { holesText, pastLeft } from '@/lib/roundCompletion';

const outline = 'min-h-[44px] rounded-lg border-2 border-white/30 px-3 text-sm font-semibold disabled:opacity-40';

/**
 * Left early on a player's row in Edit group (HQ #34). Everyone sees "Left after hole 12"; only the player who started
 * the round gets the buttons. The last hole with a score is suggested, never applied by itself.
 */
export default function LeftEarly({ player, order, scored, owner, pending, open, setOpen, onMark, onUndo }: {
  player: CasualPlayer;
  /** The round's holes in playing order. */
  order: number[];
  /** Holes this player has a score on. */
  scored: Set<number>;
  owner: boolean;
  pending: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  onMark: (hole: number) => void;
  onUndo: () => void;
}) {
  const t = useT();
  const name = player.name;
  const last = order.filter((h) => scored.has(h)).at(-1);
  const end = order.at(-1);
  const [picked, setPicked] = useState<number | null>(null);
  // Not before a hole with a score (the server refuses that), and not the last hole: that is a finished round.
  const from = last === undefined ? -1 : order.indexOf(last);
  const choices = from < 0 ? [] : order.slice(from, -1);
  const hole = picked !== null && choices.includes(picked) ? picked : (last ?? 0);
  const upTo = order.slice(0, order.indexOf(hole) + 1);
  const after = order.slice(order.indexOf(hole) + 1);
  const blanks = upTo.filter((h) => !scored.has(h));
  const n = scored.size;
  const late = order.filter((h) => scored.has(h) && pastLeft(order, player.leftAfter, h)).at(-1);
  return (
    <>
      {player.leftAfter !== null && (
        <div className="flex items-center justify-between gap-2">
          <p data-testid="left-after" className="font-semibold text-gold-400">{t('Left after hole {n}', { n: player.leftAfter })}</p>
          {owner && <button type="button" disabled={pending} aria-label={t('Undo left early for {name}', { name })} className={outline} onClick={onUndo}>{t('Undo')}</button>}
        </div>
      )}
      {owner && late !== undefined && !open && (
        <div role="status" data-testid="late-score" className="space-y-2 rounded-lg border-2 border-amber-400 bg-amber-400/15 p-2 text-sm">
          <p className="font-semibold">{late === end
            ? t('{name} has a score on {hole}, the last hole. If they finished the round, tap Undo.', { name, hole: late })
            : t('{name} has a score on {hole}. Change the last hole?', { name, hole: late })}</p>
          {late !== end && <button type="button" disabled={pending} className={outline} onClick={() => setOpen(true)}>{t('Change the last hole')}</button>}
        </div>
      )}
      {owner && open && choices.length > 0 && (
        <div role="group" aria-label={t('Left early: {name}', { name })} className="space-y-3 rounded-lg border-2 border-white/25 p-3">
          <label className="block space-y-1 font-semibold">
            <span className="block">{t('What was the last hole they finished?')}</span>
            <select value={hole} disabled={pending} onChange={(e) => setPicked(Number(e.target.value))} className="min-h-[48px] w-full rounded-lg border-2 border-white/25 bg-navy-900 px-2 text-white">
              {choices.map((h) => <option key={h} value={h}>{h === last ? t('Hole {n} (their last score)', { n: h }) : t('Hole {n}', { n: h })}</option>)}
            </select>
          </label>
          {blanks.length > 0 && <p data-testid="left-blanks" className="text-sm text-silver-300">{t('Blank before that: {holes}. You can still fill those in.', { holes: holesText(order, blanks) })}</p>}
          <p data-testid="left-summary" className="text-sm">
            {t('{name} left after hole {n}.', { name, n: hole })} {n === 1 ? t('Their 1 score stays.') : t('Their {n} scores stay.', { n })}{' '}
            {after.length === 1 ? t('Hole {holes} stays blank.', { holes: holesText(order, after) }) : t('Holes {holes} stay blank.', { holes: holesText(order, after) })} {t('This won’t count as a full round.')}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} className={outline} onClick={() => setOpen(false)}>{t('Cancel')}</button>
            <button type="button" disabled={pending} className="min-h-[44px] rounded-lg bg-gold-400 px-3 text-sm font-bold text-navy-950 disabled:opacity-40" onClick={() => onMark(hole)}>{t('Mark left early')}</button>
          </div>
        </div>
      )}
    </>
  );
}
