'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveNassau } from '@/actions/games';
import { betText, nassauBoard, settleNassau, type NassauSettings } from '@/lib/games/nassau';
import { money, payments } from '@/lib/games/settle';
import { netText } from '@/lib/handicapAllowance';
import { Choice, DollarField, NetFields, hcpOut, initialHcp, toCents, type GamePlayer } from '@/components/GameParts';

type Game = { settings: NassauSettings; stakeCents: number } | null;

/** Nassau in an everyday round (Batch 7 step 4): every pair plays front, back and total (and presses), settle up. */
export function NassauGame({ roundId, holes, players, scores, game, finished }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: Game; finished: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (holes.length !== 18) return null;
  if (!game && !editing) {
    return finished || players.length < 2 ? null : <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>Play Nassau</button>;
  }
  if (!game || editing) return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  return <Board holes={holes} players={players} scores={scores} game={game} finished={finished} onEdit={() => setEditing(true)} />;
}

function Board({ holes, players, scores, game, finished, onEdit }: {
  holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: NonNullable<Game>; finished: boolean; onEdit: () => void;
}) {
  const s = game.settings;
  const pairs = useMemo(() => nassauBoard(holes, players, scores, s), [holes, players, scores, s]);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const { won, cents } = settleNassau(pairs, players.map((p) => p.id), game.stakeCents);
  const pays = game.stakeCents > 0 ? payments(cents) : [];
  useGameMoney('nassau', 'Nassau', game.stakeCents > 0 ? cents : null);
  const any = pairs.some((p) => p.bets.some((b) => b.thru > 0));
  const top = Math.max(...Object.values(won));
  const leaders = players.filter((p) => won[p.id] === top).map((p) => p.name);
  return (
    <section aria-labelledby="nassau" className="row-card space-y-3 p-3" data-testid="nassau">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="nassau" className="eyebrow text-gold-400">Nassau</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">Change</button>
      </div>
      <p className="text-sm text-silver-300">
        {s.format === 'match' ? 'Match play' : 'Stroke play'} · {s.counts === 'net' ? netText(s) : 'gross'} · {s.presses ? 'presses at 2 down' : 'no presses'}
        {game.stakeCents > 0 ? ` · ${money(game.stakeCents)} a bet` : ' · points only'}
      </p>
      {pairs.map((p) => (
        <div key={`${p.a}-${p.b}`} className="space-y-1 border-t border-white/10 pt-2" aria-label={`${nameOf.get(p.a)} v ${nameOf.get(p.b)}`}>
          <h3 className="font-semibold">{nameOf.get(p.a)} v {nameOf.get(p.b)}</h3>
          <ul className="text-sm">
            {p.bets.map((b, i) => (
              <li key={i} className="flex min-h-[32px] items-center justify-between gap-2">
                <span className="text-silver-300">{b.name === 'Press' ? `Press (${b.from}–${b.to})` : b.name}</span>
                <span className={b.thru === 0 ? 'text-silver-400' : 'font-semibold text-white'}>
                  {b.thru === 0 ? 'Not started' : `${b.status === 0 ? '' : `${nameOf.get(b.status > 0 ? p.a : p.b)} `}${betText(b.status, s.format)}${b.done ? '' : ` thru ${b.from + b.thru - 1}`}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {any && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label="Settle up">
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {game.stakeCents === 0 || pays.length === 0 ? (
            <p className="font-semibold">{top === 0 ? 'All square' : leaders.length === 1 ? `${leaders[0]} has won the most bets (${top})` : `Tied: ${leaders.join(', ')}`}</p>
          ) : (
            <ul className="space-y-1">
              {pays.map((x) => <li key={`${x.from}-${x.to}`} className="font-semibold">{nameOf.get(x.from)} pays {nameOf.get(x.to)} {money(x.cents)}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Setup({ roundId, players, game, onDone }: { roundId: string; players: GamePlayer[]; game: Game; onDone: () => void }) {
  const router = useRouter();
  const [format, setFormat] = useState<NassauSettings['format']>(game?.settings.format ?? 'match');
  const [counts, setCounts] = useState<'net' | 'gross'>(game?.settings.counts ?? 'net');
  const [presses, setPresses] = useState<boolean>(game?.settings.presses ?? false);
  const [hcp, setHcp] = useState(() => initialHcp(players, game?.settings));
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await saveNassau(roundId, { format, counts, presses, ...hcpOut(hcp) }, toCents(stake));
    if (!r.ok) return setMsg(r.error);
    onDone();
    router.refresh();
  });
  return (
    <section aria-labelledby="nassau-setup" className="row-card space-y-4 p-3">
      <h2 id="nassau-setup" className="eyebrow text-gold-400">Nassau</h2>
      <p className="text-sm text-silver-300">Everyone plays everyone: front nine, back nine and all 18 are three bets.</p>
      <Choice legend="Format" value={format} onChange={setFormat}
        help={format === 'match' ? 'Win holes: whoever wins more holes wins the bet.' : 'Lowest total score on those holes wins the bet.'}
        options={[{ value: 'match', label: 'Match play' }, { value: 'stroke', label: 'Stroke play' }]} />
      <Choice legend="Scores" value={counts} onChange={setCounts} options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />
      <Choice legend="Presses" value={presses} onChange={setPresses}
        help="A press is a new bet that starts on the next hole when someone goes 2 down, to the end of that nine."
        options={[{ value: true, label: 'Allow presses' }, { value: false, label: 'No presses' }]} />
      {counts === 'net' && <NetFields prefix="na" players={players} hcp={hcp} onChange={setHcp} />}
      <DollarField id="nassau-stake" label="Dollars a bet" help="Each bet: front, back, total and each press. Leave at 0 for points only." value={stake} onChange={setStake} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={pending} onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">Cancel</button>
        <button type="button" disabled={pending} onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : 'Start Nassau'}</button>
      </div>
      {game && (
        <button type="button" disabled={pending} className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm('Stop playing Nassau in this round?')) return;
          start(async () => {
            const r = await removeGame(roundId, 'nassau');
            if (!r.ok) return setMsg(r.error);
            onDone();
            router.refresh();
          });
        }}>Stop playing Nassau</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
