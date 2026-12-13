'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useMemo, useState } from 'react';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveBestBall } from '@/actions/games';
import { bestBallBoard, randomTeams, settleTeams, type BestBallSettings, type Team } from '@/lib/games/bestBall';
import { money, payments } from '@/lib/games/settle';
import { netText } from '@/lib/handicapAllowance';
import { Choice, DollarField, NetFields, hcpOut, initialHcp, toCents, type GamePlayer, GameSaving, useGameSave } from '@/components/GameParts';
import { useT } from '@/components/LangProvider';
import type { T } from '@/lib/i18n';

type Game = { settings: BestBallSettings; stakeCents: number } | null;

/** Best ball in an everyday round (Batch 7 step 4): two teams, best 1 or 2 balls a hole, match play or total. */
export function BestBallGame({ roundId, holes, players, scores, game, finished }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: Game; finished: boolean;
}) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  if (!game && !editing) {
    return finished || players.length < 2 ? null : <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>{tr("Play best ball")}</button>;
  }
  if (!game || editing) return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  return <Board holes={holes} players={players} scores={scores} game={game} finished={finished} onEdit={() => setEditing(true)} />;
}

const teamName = (t: Team, tr: T) => (t === 'A' ? tr("Team 1") : tr("Team 2"));

function Board({ holes, players, scores, game, finished, onEdit }: {
  holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: NonNullable<Game>; finished: boolean; onEdit: () => void;
}) {
  const tr = useT();
  const s = game.settings;
  const r = useMemo(() => bestBallBoard(holes, players, scores, s), [holes, players, scores, s]);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const names = (ids: string[]) => ids.map((id) => nameOf.get(id)).join(' & ');
  const leader = r.status > 0 ? 'A' : r.status < 0 ? 'B' : null;
  const n = Math.abs(r.status);
  const state = r.thru === 0 ? tr("Not started")
    : leader === null ? (s.format === 'match' ? tr("All square") : 'Tied')
    : s.format === 'match' ? tr('{team} is {n} up', { team: teamName(leader, tr), n }) : tr('{team} leads by {n}', { team: teamName(leader, tr), n });
  const balances = leader && game.stakeCents > 0 ? settleTeams(leader === 'A' ? r.a : r.b, leader === 'A' ? r.b : r.a, game.stakeCents) : {};
  const pays = payments(balances);
  useGameMoney('best_ball', tr("Best ball"), balances);
  return (
    <section aria-labelledby="best-ball" className="row-card space-y-3 p-3" data-testid="best-ball">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="best-ball" className="eyebrow text-gold-400">{tr("Best ball")}</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">{tr("Change")}</button>
      </div>
      <p className="text-sm text-silver-300">
        {s.balls === 1 ? tr("Best ball") : tr("Best 2 balls")} · {s.format === 'match' ? tr("match play") : tr("total score")} · {s.counts === 'net' ? netText(s) : 'gross'}
        {game.stakeCents > 0 ? ` · ${tr('{money} a player', { money: money(game.stakeCents) })}` : tr(" · points only")}
      </p>
      <ul className="divide-y divide-white/10">
        {(['A', 'B'] as const).map((t) => (
          <li key={t} className="flex min-h-[52px] items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block text-xs uppercase tracking-wider text-silver-400">{teamName(t, tr)}</span>
              <span className="block truncate font-semibold">{names(t === 'A' ? r.a : r.b)}</span>
            </span>
            {s.format === 'total' && r.thru > 0 && <span className="text-xl font-bold">{t === 'A' ? r.totalA : r.totalB}</span>}
          </li>
        ))}
      </ul>
      <p className="text-lg font-bold" data-testid="best-ball-state">{state}{r.thru > 0 && !r.done ? ` thru ${holes[r.thru - 1]!.number}` : ''}</p>
      {r.thru > 0 && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label={tr("Settle up")}>
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {pays.length === 0 ? (
            <p className="font-semibold">{leader ? tr('{team} wins', { team: teamName(leader, tr) }) : tr("All square")}</p>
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
  const tr = useT();
  const [teams, setTeams] = useState<Record<string, Team>>(() => game?.settings.teams ?? Object.fromEntries(players.map((p, i) => [p.id, i < Math.ceil(players.length / 2) ? 'A' : 'B'])));
  const [balls, setBalls] = useState<1 | 2>(game?.settings.balls ?? 1);
  const [format, setFormat] = useState<BestBallSettings['format']>(game?.settings.format ?? 'match');
  const [counts, setCounts] = useState<'net' | 'gross'>(game?.settings.counts ?? 'net');
  const [hcp, setHcp] = useState(() => initialHcp(players, game?.settings));
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const { busy, msg, setMsg, run } = useGameSave(game, onDone, tr("best ball"));
  const size = (t: Team) => players.filter((p) => teams[p.id] === t).length;
  const two = size('A') >= 2 && size('B') >= 2;
  const save = () => run('save', async () => {
    const r = await saveBestBall(roundId, { teams, balls: two ? balls : 1, format, counts, ...hcpOut(hcp) }, toCents(stake));
    return r;
  });
  if (busy) return <GameSaving text={busy} />;
  return (
    <section aria-labelledby="best-ball-setup" className="row-card space-y-4 p-3">
      <h2 id="best-ball-setup" className="eyebrow text-gold-400">{tr("Best ball")}</h2>
      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">{tr("Teams")}</legend>
        <ul className="divide-y divide-white/10">
          {players.map((p) => (
            <li key={p.id} className="flex min-h-[56px] items-center justify-between gap-2">
              <span className="min-w-0 truncate font-semibold">{p.name}</span>
              <span className="flex shrink-0 gap-1" role="group" aria-label={`${p.name}’s team`}>
                {(['A', 'B'] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={teams[p.id] === t} onClick={() => setTeams({ ...teams, [p.id]: t })}
                    className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${teams[p.id] === t ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
                    {teamName(t, tr)}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setTeams(randomTeams(players.map((p) => p.id)))} className="min-h-[44px] w-full rounded-lg border-2 border-white/30 font-semibold">{tr("Pick random teams")}</button>
      </fieldset>
      {two && (
        <Choice legend={tr("Balls that count")} value={balls} onChange={setBalls}
          help={balls === 1 ? tr("Each hole: the team’s best score.") : tr("Each hole: the team’s two best scores added together.")}
          options={[{ value: 1, label: tr("Best ball") }, { value: 2, label: tr("Best 2 balls") }]} />
      )}
      <Choice legend="Format" value={format} onChange={setFormat}
        help={format === 'match' ? tr("Win holes: the team that wins more holes wins.") : tr("Add up the team’s scores: the lower total wins.")}
        options={[{ value: 'match', label: tr("Match play") }, { value: 'total', label: tr("Total score") }]} />
      <Choice legend="Scores" value={counts} onChange={setCounts} options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />
      {counts === 'net' && <NetFields prefix="bb" players={players} hcp={hcp} onChange={setHcp} />}
      <DollarField id="best-ball-stake" label={tr("Dollars a player")} help={tr("Each player on the losing team pays this, split among the winners. Leave at 0 for points only.")} value={stake} onChange={setStake} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">{tr("Cancel")}</button>
        <button type="button" onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : tr("Start best ball")}</button>
      </div>
      {game && (
        <button type="button" className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm(tr("Stop playing best ball in this round?"))) return;
          run('stop', () => removeGame(roundId, 'best_ball'));
        }}>{tr("Stop playing best ball")}</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
