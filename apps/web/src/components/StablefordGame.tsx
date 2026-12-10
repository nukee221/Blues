'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveStableford } from '@/actions/games';
import { STABLEFORD_ROWS, STANDARD_STABLEFORD, isStandard, stablefordBoard, type StablefordPoints, type StablefordSettings } from '@/lib/games/stableford';
import { money, payments, settlePoints } from '@/lib/games/settle';
import { netText } from '@/lib/handicapAllowance';
import { Choice, DollarField, NetFields, hcpOut, initialHcp, numField, toCents, type GamePlayer } from '@/components/GameParts';

type Player = GamePlayer;
type Game = { settings: StablefordSettings; stakeCents: number } | null;


/** Stableford in an everyday round (Batch 7 step 4): set up, live points (net and gross), settle up. */
export function StablefordGame({ roundId, holes, players, scores, game, finished }: {
  roundId: string; holes: HoleInfo[]; players: Player[]; scores: Record<string, (number | null)[]>; game: Game; finished: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (!game || editing) {
    if (!game && !editing) {
      return finished ? null : (
        <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>Play Stableford</button>
      );
    }
    return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  }
  return <Board holes={holes} players={players} scores={scores} game={game} finished={finished} onEdit={() => setEditing(true)} />;
}

function Board({ holes, players, scores, game, finished, onEdit }: {
  holes: HoleInfo[]; players: Player[]; scores: Record<string, (number | null)[]>; game: NonNullable<Game>; finished: boolean; onEdit: () => void;
}) {
  const s = game.settings;
  const lines = useMemo(() => stablefordBoard(holes, players, scores, s), [holes, players, scores, s]);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const counted = (l: (typeof lines)[number]) => (s.counts === 'net' ? l.net : l.gross);
  const sorted = [...lines].sort((a, b) => counted(b) - counted(a));
  const any = lines.some((l) => l.thru > 0);
  const pts = Object.fromEntries(lines.map((l) => [l.id, counted(l)]));
  const balances = settlePoints(pts, game.stakeCents);
  const pays = payments(balances);
  useGameMoney('stableford', 'Stableford', game.stakeCents > 0 ? balances : null);
  const top = Math.max(...lines.map(counted));
  const leaders = lines.filter((l) => counted(l) === top).map((l) => nameOf.get(l.id));
  return (
    <section aria-labelledby="stableford" className="row-card space-y-3 p-3" data-testid="stableford">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="stableford" className="eyebrow text-gold-400">Stableford</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">Change</button>
      </div>
      <p className="text-sm text-silver-300">
        {isStandard(s.points) ? 'Standard points' : 'Your own points'} · {s.counts === 'net' ? netText(s) : 'gross'} settles up
        {game.stakeCents > 0 ? ` · ${money(game.stakeCents)} a point` : ' · points only'}
      </p>
      <table className="w-full text-left">
        <thead>
          <tr className="text-xs uppercase tracking-wider text-silver-400">
            <th className="py-1 font-semibold">Player</th>
            <th className={`py-1 text-right font-semibold ${s.counts === 'net' ? 'text-gold-400' : ''}`}>Net</th>
            <th className={`py-1 text-right font-semibold ${s.counts === 'gross' ? 'text-gold-400' : ''}`}>Gross</th>
            <th className="py-1 text-right font-semibold">Thru</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {sorted.map((l) => (
            <tr key={l.id} className="min-h-[44px]">
              <td className="truncate py-2 font-semibold">{nameOf.get(l.id)}</td>
              <td className={`py-2 text-right text-xl ${s.counts === 'net' ? 'font-bold text-white' : 'text-silver-300'}`}>{l.net}</td>
              <td className={`py-2 text-right text-xl ${s.counts === 'gross' ? 'font-bold text-white' : 'text-silver-300'}`}>{l.gross}</td>
              <td className="py-2 text-right text-silver-300">{l.thru}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {any && players.length > 1 && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label="Settle up">
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {game.stakeCents === 0 || pays.length === 0 ? (
            <p className="font-semibold">{leaders.length === 1 ? `${leaders[0]} wins by points` : `Tied: ${leaders.join(', ')}`}</p>
          ) : (
            <ul className="space-y-1">
              {pays.map((p) => (
                <li key={`${p.from}-${p.to}`} className="font-semibold">{nameOf.get(p.from)} pays {nameOf.get(p.to)} {money(p.cents)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Setup({ roundId, players, game, onDone }: { roundId: string; players: Player[]; game: Game; onDone: () => void }) {
  const router = useRouter();
  const [points, setPoints] = useState<StablefordPoints>(game?.settings.points ?? STANDARD_STABLEFORD);
  const [counts, setCounts] = useState<'net' | 'gross'>(game?.settings.counts ?? 'net');
  const [hcp, setHcp] = useState(() => initialHcp(players, game?.settings));
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await saveStableford(roundId, { points, counts, ...hcpOut(hcp) }, toCents(stake));
    if (!r.ok) return setMsg(r.error);
    onDone();
    router.refresh();
  });
  return (
    <section aria-labelledby="stableford-setup" className="row-card space-y-4 p-3">
      <h2 id="stableford-setup" className="eyebrow text-gold-400">Stableford</h2>

      <Choice legend="Settles up on" help="Both are shown; this one decides who wins." value={counts} onChange={setCounts}
        options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />

      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">Points</legend>
        <ul className="divide-y divide-white/10">
          {STABLEFORD_ROWS.map((r) => (
            <li key={r.key} className="flex min-h-[56px] items-center justify-between gap-3">
              <label htmlFor={`pts-${r.key}`} className="font-semibold">{r.label}</label>
              <input id={`pts-${r.key}`} type="number" inputMode="numeric" min={-10} max={10} value={points[r.key]}
                onChange={(e) => setPoints({ ...points, [r.key]: Math.max(-10, Math.min(10, Math.round(Number(e.target.value) || 0))) })} className={numField} />
            </li>
          ))}
        </ul>
        {!isStandard(points) && (
          <button type="button" onClick={() => setPoints(STANDARD_STABLEFORD)} className="min-h-[44px] text-sm text-gold-400 underline">Use standard points</button>
        )}
      </fieldset>

      <NetFields prefix="sf" players={players} hcp={hcp} onChange={setHcp} />

      <DollarField id="stake" label="Dollars a point" help="Leave at 0 to play for points only." value={stake} onChange={setStake} />

      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={pending} onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">Cancel</button>
        <button type="button" disabled={pending} onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : 'Start Stableford'}</button>
      </div>
      {game && (
        <button type="button" disabled={pending} className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm('Stop playing Stableford in this round?')) return;
          start(async () => {
            const r = await removeGame(roundId, 'stableford');
            if (!r.ok) return setMsg(r.error);
            onDone();
            router.refresh();
          });
        }}>Stop playing Stableford</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
