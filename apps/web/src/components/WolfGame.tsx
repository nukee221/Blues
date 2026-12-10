'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveWolf, setWolfPick } from '@/actions/games';
import { shuffled, wolfBoard, type WolfPick, type WolfSettings } from '@/lib/games/wolf';
import { money, payments } from '@/lib/games/settle';
import { NetText } from '@/lib/handicapAllowance';
import { Choice, DollarField, NetFields, hcpOut, initialHcp, toCents, type GamePlayer } from '@/components/GameParts';

type Game = { settings: WolfSettings; stakeCents: number } | null;

/** Wolf in an everyday round (Batch 7 step 4): 3 to 5 players, the wolf picks on each hole, points and settle up. */
export function WolfGame({ roundId, holes, players, scores, game, finished, holeIdx }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: Game; finished: boolean; holeIdx: number;
}) {
  const [editing, setEditing] = useState(false);
  if (players.length < 3 || players.length > 5) return null;
  if (!game && !editing) {
    return finished ? null : <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>Play wolf</button>;
  }
  if (!game || editing) return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  return <Board roundId={roundId} holes={holes} players={players} scores={scores} game={game} finished={finished} holeIdx={holeIdx} onEdit={() => setEditing(true)} />;
}

function Board({ roundId, holes, players, scores, game, finished, holeIdx, onEdit }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: NonNullable<Game>; finished: boolean; holeIdx: number; onEdit: () => void;
}) {
  const router = useRouter();
  const [picks, setPicks] = useState(game.settings.picks ?? {});
  useEffect(() => setPicks(game.settings.picks ?? {}), [game.settings.picks]);
  const [msg, setMsg] = useState<string | null>(null);
  const s = useMemo(() => ({ ...game.settings, picks }), [game.settings, picks]);
  const r = useMemo(() => wolfBoard(holes, players, scores, s), [holes, players, scores, s]);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const hole = r.holes[holeIdx]!;
  const choose = (pick: WolfPick | null) => {
    const key = String(hole.hole);
    const before = picks;
    const next = { ...picks };
    if (pick === null) delete next[key];
    else next[key] = pick;
    setPicks(next);
    setMsg(null);
    void setWolfPick(roundId, hole.hole, pick).then((res) => {
      if (!res.ok) { setPicks(before); setMsg(res.error); } else router.refresh();
    });
  };
  const pickText = (p: WolfPick | null) => (p === null ? 'no pick yet' : p === 'lone' ? 'lone wolf (×2)' : p === 'blind' ? 'blind wolf (×3)' : `with ${nameOf.get(p)}`);
  const sorted = [...r.order].sort((a, b) => r.totals[b]! - r.totals[a]!);
  const balances = game.stakeCents > 0 ? Object.fromEntries(r.order.map((id) => [id, r.totals[id]! * game.stakeCents])) : null;
  const pays = balances ? payments(balances) : [];
  useGameMoney('wolf', 'Wolf', balances);
  const any = r.holes.some((h) => h.result !== 'open');
  const btnCls = (on: boolean) => `min-h-[48px] rounded-lg border-2 px-2 font-semibold ${on ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`;
  return (
    <section aria-labelledby="wolf" className="row-card space-y-3 p-3" data-testid="wolf">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="wolf" className="eyebrow text-gold-400">Wolf</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">Change</button>
      </div>
      <p className="text-sm text-silver-300">
        {s.counts === 'net' ? NetText(s) : 'Gross'} · {s.blind ? 'blind wolf allowed' : 'no blind wolf'}{s.lastPlaceWolf ? ' · last place is the wolf on the last two holes' : ''}
        {game.stakeCents > 0 ? ` · ${money(game.stakeCents)} a point` : ' · points only'}
      </p>

      {!finished && (
        <div className="space-y-2" aria-label={`Wolf hole ${hole.hole}`}>
          <p className="font-label text-lg font-semibold uppercase tracking-wider" data-testid="wolf-now">Hole {hole.hole}: {nameOf.get(hole.wolf)} is the wolf</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="The wolf’s pick">
            {r.order.filter((id) => id !== hole.wolf).map((id) => (
              <button key={id} type="button" aria-pressed={hole.pick === id} onClick={() => choose(hole.pick === id ? null : id)} className={btnCls(hole.pick === id)}>
                Partner: {nameOf.get(id)}
              </button>
            ))}
            <button type="button" aria-pressed={hole.pick === 'lone'} onClick={() => choose(hole.pick === 'lone' ? null : 'lone')} className={btnCls(hole.pick === 'lone')}>Lone wolf ×2</button>
            {s.blind && <button type="button" aria-pressed={hole.pick === 'blind'} onClick={() => choose(hole.pick === 'blind' ? null : 'blind')} className={btnCls(hole.pick === 'blind')}>Blind wolf ×3</button>}
          </div>
        </div>
      )}

      <ul className="divide-y divide-white/10" aria-label="Wolf points">
        {sorted.map((id) => (
          <li key={id} className="flex min-h-[44px] items-center justify-between gap-2">
            <span className="truncate font-semibold">{nameOf.get(id)}</span>
            <span className="text-xl font-bold">{r.totals[id]! > 0 ? `+${r.totals[id]}` : r.totals[id]}</span>
          </li>
        ))}
      </ul>
      {any && (
        <p className="text-sm text-silver-300" data-testid="wolf-holes">
          {r.holes.filter((h) => h.result !== 'open').map((h) => `${h.hole}: ${nameOf.get(h.wolf)} ${pickText(h.pick)}, ${h.result === 'halved' ? 'halved' : h.result}`).join(' · ')}
        </p>
      )}
      {any && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label="Settle up">
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {pays.length === 0 ? (
            <p className="font-semibold">{r.totals[sorted[0]!] === 0 ? 'All square' : `${nameOf.get(sorted[0]!)} leads on points`}</p>
          ) : (
            <ul className="space-y-1">{pays.map((x) => <li key={`${x.from}-${x.to}`} className="font-semibold">{nameOf.get(x.from)} pays {nameOf.get(x.to)} {money(x.cents)}</li>)}</ul>
          )}
        </div>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}

function Setup({ roundId, players, game, onDone }: { roundId: string; players: GamePlayer[]; game: Game; onDone: () => void }) {
  const router = useRouter();
  const [order, setOrder] = useState<string[]>(() => {
    const saved = game?.settings.order ?? [];
    return saved.length === players.length && players.every((p) => saved.includes(p.id)) ? saved : players.map((p) => p.id);
  });
  const [blind, setBlind] = useState<boolean>(game?.settings.blind ?? true);
  const [lastPlace, setLastPlace] = useState<boolean>(game?.settings.lastPlaceWolf ?? false);
  const [counts, setCounts] = useState<'net' | 'gross'>(game?.settings.counts ?? 'net');
  const [hcp, setHcp] = useState(() => initialHcp(players, game?.settings));
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const up = (i: number) => setOrder(order.map((id, k) => (k === i - 1 ? order[i]! : k === i ? order[i - 1]! : id)));
  const save = () => start(async () => {
    const r = await saveWolf(roundId, { order, blind, lastPlaceWolf: lastPlace, counts, ...hcpOut(hcp) }, toCents(stake));
    if (!r.ok) return setMsg(r.error);
    onDone();
    router.refresh();
  });
  return (
    <section aria-labelledby="wolf-setup" className="row-card space-y-4 p-3">
      <h2 id="wolf-setup" className="eyebrow text-gold-400">Wolf</h2>
      <p className="text-sm text-silver-300">Players take turns as the wolf in this order. The wolf picks a partner after the tee shots, or plays alone for double.</p>
      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">Wolf order</legend>
        <ol className="divide-y divide-white/10" aria-label="Wolf order">
          {order.map((id, i) => (
            <li key={id} className="flex min-h-[52px] items-center justify-between gap-2">
              <span className="truncate font-semibold">{i + 1}. {nameOf.get(id)}</span>
              {i > 0 && <button type="button" aria-label={`Move ${nameOf.get(id)} up`} onClick={() => up(i)} className="min-h-[44px] min-w-[44px] rounded-lg border-2 border-white/30 text-lg">↑</button>}
            </li>
          ))}
        </ol>
        <button type="button" onClick={() => setOrder(shuffled(order))} className="min-h-[44px] w-full rounded-lg border-2 border-white/30 font-semibold">Random order</button>
      </fieldset>
      <Choice legend="Blind wolf" value={blind} onChange={setBlind}
        help="The wolf goes alone before anyone tees off, for triple points."
        options={[{ value: true, label: 'Allow blind wolf' }, { value: false, label: 'No blind wolf' }]} />
      <Choice legend="Last two holes" value={lastPlace} onChange={setLastPlace}
        help={lastPlace ? 'Whoever is in last place on points is the wolf (ties keep the order).' : 'The order keeps going.'}
        options={[{ value: true, label: 'Last place is wolf' }, { value: false, label: 'Keep the order' }]} />
      <Choice legend="Scores" value={counts} onChange={setCounts} options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />
      {counts === 'net' && <NetFields prefix="wf" players={players} hcp={hcp} onChange={setHcp} />}
      <DollarField id="wolf-stake" label="Dollars a point" help="Each player on the losing side pays each winner a point (×2 lone, ×3 blind). Leave at 0 for points only." value={stake} onChange={setStake} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={pending} onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">Cancel</button>
        <button type="button" disabled={pending} onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : 'Start wolf'}</button>
      </div>
      {game && (
        <button type="button" disabled={pending} className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm('Stop playing wolf in this round?')) return;
          start(async () => {
            const r = await removeGame(roundId, 'wolf');
            if (!r.ok) return setMsg(r.error);
            onDone();
            router.refresh();
          });
        }}>Stop playing wolf</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
