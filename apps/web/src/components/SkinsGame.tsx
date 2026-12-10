'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveSkins } from '@/actions/games';
import { settleSkins, skinsBoard, type SkinsSettings } from '@/lib/games/skins';
import { money, payments } from '@/lib/games/settle';
import { NetText } from '@/lib/handicapAllowance';
import { Choice, DollarField, NetFields, hcpOut, initialHcp, toCents, type GamePlayer } from '@/components/GameParts';

type Game = { settings: SkinsSettings; stakeCents: number } | null;

/** Skins in an everyday round (Batch 7 step 4): set up, skins as they're won, settle up. */
export function SkinsGame({ roundId, holes, players, scores, game, finished }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: Game; finished: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (!game && !editing) {
    return finished || players.length < 2 ? null : <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>Play skins</button>;
  }
  if (!game || editing) return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  return <Board holes={holes} players={players} scores={scores} game={game} finished={finished} onEdit={() => setEditing(true)} />;
}

function describe(s: SkinsSettings, stake: number) {
  const m = stake === 0 ? 'points only' : s.money === 'pot' ? `${money(stake)} each in the pot` : `${money(stake)} a skin`;
  return `${s.counts === 'net' ? NetText(s) : 'Gross'} · ties ${s.carryover ? 'carry over' : 'are lost'} · ${m}`;
}

function Board({ holes, players, scores, game, finished, onEdit }: {
  holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: NonNullable<Game>; finished: boolean; onEdit: () => void;
}) {
  const s = game.settings;
  const res = useMemo(() => skinsBoard(holes, players, scores, s), [holes, players, scores, s]);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const sorted = [...players].sort((a, b) => res.won[b.id]! - res.won[a.id]!);
  const balances = settleSkins(res.won, s.money, game.stakeCents);
  const pays = game.stakeCents > 0 ? payments(balances) : [];
  useGameMoney('skins', 'Skins', game.stakeCents > 0 ? balances : null);
  const wonHoles = res.holes.filter((h) => h.result === 'won');
  return (
    <section aria-labelledby="skins" className="row-card space-y-3 p-3" data-testid="skins">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="skins" className="eyebrow text-gold-400">Skins</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">Change</button>
      </div>
      <p className="text-sm text-silver-300">{describe(s, game.stakeCents)}</p>
      <ul className="divide-y divide-white/10" aria-label="Skins won">
        {sorted.map((p) => (
          <li key={p.id} className="flex min-h-[44px] items-center justify-between gap-2">
            <span className="truncate font-semibold">{p.name}</span>
            <span className="text-xl font-bold">{res.won[p.id]}</span>
          </li>
        ))}
      </ul>
      {wonHoles.length > 0 && (
        <p className="text-sm text-silver-300" data-testid="skins-holes">
          Won on {wonHoles.map((h) => `${h.hole}: ${nameOf.get(h.winner!)}${h.skins > 1 ? ` (${h.skins})` : ''}`).join(' · ')}
        </p>
      )}
      {res.carried > 0 && <p className="text-sm font-semibold text-gold-400">{res.carried} skin{res.carried === 1 ? '' : 's'} carrying{finished ? ', not won' : ''}</p>}
      {res.total > 0 && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label="Settle up">
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {pays.length === 0 ? (
            <p className="font-semibold">{game.stakeCents === 0 ? `${nameOf.get(sorted[0]!.id)} has the most skins` : 'All square'}</p>
          ) : (
            <ul className="space-y-1">
              {pays.map((p) => <li key={`${p.from}-${p.to}`} className="font-semibold">{nameOf.get(p.from)} pays {nameOf.get(p.to)} {money(p.cents)}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Setup({ roundId, players, game, onDone }: { roundId: string; players: GamePlayer[]; game: Game; onDone: () => void }) {
  const router = useRouter();
  const [counts, setCounts] = useState<'net' | 'gross'>(game?.settings.counts ?? 'net');
  const [carryover, setCarryover] = useState<boolean>(game?.settings.carryover ?? true);
  const [mode, setMode] = useState<SkinsSettings['money']>(game?.settings.money ?? 'per_skin');
  const [hcp, setHcp] = useState(() => initialHcp(players, game?.settings));
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await saveSkins(roundId, { counts, carryover, money: mode, ...hcpOut(hcp) }, toCents(stake));
    if (!r.ok) return setMsg(r.error);
    onDone();
    router.refresh();
  });
  return (
    <section aria-labelledby="skins-setup" className="row-card space-y-4 p-3">
      <h2 id="skins-setup" className="eyebrow text-gold-400">Skins</h2>
      <Choice legend="Scores" value={counts} onChange={setCounts} options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />
      <Choice legend="When a hole is tied" value={carryover} onChange={setCarryover}
        options={[{ value: true, label: 'Carry over' }, { value: false, label: 'Skin is lost' }]} />
      {counts === 'net' && <NetFields prefix="sk" players={players} hcp={hcp} onChange={setHcp} />}
      <Choice legend="Money" value={mode} onChange={setMode}
        help={mode === 'pot' ? 'Everyone puts the same amount in; the pot is split by skins won.' : 'Each other player pays the winner this much for every skin.'}
        options={[{ value: 'per_skin', label: 'Set amount a skin' }, { value: 'pot', label: 'Pot split by skins' }]} />
      <DollarField id="skins-stake" label={mode === 'pot' ? 'Each player puts in' : 'Dollars a skin'} help="Leave at 0 to play for skins only." value={stake} onChange={setStake} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={pending} onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">Cancel</button>
        <button type="button" disabled={pending} onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : 'Start skins'}</button>
      </div>
      {game && (
        <button type="button" disabled={pending} className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm('Stop playing skins in this round?')) return;
          start(async () => {
            const r = await removeGame(roundId, 'skins');
            if (!r.ok) return setMsg(r.error);
            onDone();
            router.refresh();
          });
        }}>Stop playing skins</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
