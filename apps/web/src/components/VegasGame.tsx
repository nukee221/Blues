'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useMemo, useState } from 'react';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveVegas } from '@/actions/games';
import { randomTeams, type Team } from '@/lib/games/bestBall';
import { vegasBoard, type VegasSettings } from '@/lib/games/vegas';
import { money, payments } from '@/lib/games/settle';
import { NetText } from '@/lib/handicapAllowance';
import { Choice, DollarField, NetFields, hcpOut, initialHcp, toCents, type GamePlayer, GameSaving, useGameSave } from '@/components/GameParts';
import { useT } from '@/components/LangProvider';
import type { T } from '@/lib/i18n';

type Game = { settings: VegasSettings; stakeCents: number } | null;

/** Vegas in an everyday round (Batch 7 step 4): four players, two teams of two, the two scores make a number. */
export function VegasGame({ roundId, holes, players, scores, game, finished }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: Game; finished: boolean;
}) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  if (players.length !== 4) return null;
  if (!game && !editing) {
    return finished ? null : <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>{tr("Play Vegas")}</button>;
  }
  if (!game || editing) return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  return <Board holes={holes} players={players} scores={scores} game={game} finished={finished} onEdit={() => setEditing(true)} />;
}

const teamName = (t: Team, tr: T) => (t === 'A' ? tr("Team 1") : tr("Team 2"));

function rulesText(s: VegasSettings, tr: T) {
  return [
    s.counts === 'net' ? NetText(s) : 'Gross',
    s.switch === 'six' ? tr("partners change every 6 holes") : tr("same partners all round"),
    s.flip === 'birdie' ? tr("birdie flips") : s.flip === 'eagle' ? tr("eagle flips") : 'no flip',
    s.big === 'high_first' ? tr("10+ goes first") : s.big === 'cap9' ? tr("scores capped at 9") : tr("scores capped at double par"),
  ].join(' · ');
}

function Board({ holes, players, scores, game, finished, onEdit }: {
  holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: NonNullable<Game>; finished: boolean; onEdit: () => void;
}) {
  const tr = useT();
  const s = game.settings;
  const r = useMemo(() => vegasBoard(holes, players, scores, s), [holes, players, scores, s]);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const names = (ids: string[]) => ids.map((id) => nameOf.get(id)).join(' & ');
  const played = r.holes.filter((h) => h.numA !== null);
  const sorted = [...r.order].sort((a, b) => r.totals[b]! - r.totals[a]!);
  const balances = game.stakeCents > 0 ? Object.fromEntries(r.order.map((id) => [id, r.totals[id]! * game.stakeCents])) : null;
  const pays = balances ? payments(balances) : [];
  useGameMoney('vegas', 'Vegas', balances);
  const segments = s.switch === 'six' ? [0, 6, 12].filter((i) => i < holes.length) : [0];
  return (
    <section aria-labelledby="vegas" className="row-card space-y-3 p-3" data-testid="vegas">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="vegas" className="eyebrow text-gold-400">{tr("Vegas")}</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">{tr("Change")}</button>
      </div>
      <p className="text-sm text-silver-300">
        {rulesText(s, tr)}{game.stakeCents > 0 ? ` · ${tr('{money} a point', { money: money(game.stakeCents) })}` : tr(" · points only")}
      </p>
      <ul className="space-y-1 text-sm" aria-label={tr("Vegas teams")}>
        {segments.map((i) => {
          const h = r.holes[i]!;
          const last = Math.min(i + 6, holes.length);
          return (
            <li key={i}>
              {segments.length > 1 && <span className="text-silver-400">Holes {holes[i]!.number}–{holes[last - 1]!.number}: </span>}
              <span className="font-semibold">{names(h.a)}</span> v <span className="font-semibold">{names(h.b)}</span>
            </li>
          );
        })}
      </ul>
      <ul className="divide-y divide-white/10" aria-label={tr("Vegas points")}>
        {sorted.map((id) => (
          <li key={id} className="flex min-h-[44px] items-center justify-between gap-2">
            <span className="truncate font-semibold">{nameOf.get(id)}</span>
            <span className="text-xl font-bold">{r.totals[id]! > 0 ? `+${r.totals[id]}` : r.totals[id]}</span>
          </li>
        ))}
      </ul>
      {played.length > 0 && (
        <ul className="space-y-1 text-sm text-silver-300" data-testid="vegas-holes" aria-label={tr("Vegas holes")}>
          {played.map((h) => (
            <li key={h.hole}>
              <span className="font-semibold text-white">{h.hole}:</span> {h.numA}{h.flippedA ? ' (flipped)' : ''} v {h.numB}{h.flippedB ? ' (flipped)' : ''}
              {' · '}{h.diff === 0 ? tr('halved') : `${names(h.diff > 0 ? h.a : h.b)} +${Math.abs(h.diff)}`}
            </li>
          ))}
        </ul>
      )}
      {played.length > 0 && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label={tr("Settle up")}>
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {pays.length === 0 ? (
            <p className="font-semibold">{r.totals[sorted[0]!] === 0 ? tr("All square") : tr('{names} ahead on points', { names: names(sorted.filter((id) => r.totals[id] === r.totals[sorted[0]!])) })}</p>
          ) : (
            <ul className="space-y-1">{pays.map((x) => <li key={`${x.from}-${x.to}`} className="font-semibold">{nameOf.get(x.from)} pays {nameOf.get(x.to)} {money(x.cents)}</li>)}</ul>
          )}
        </div>
      )}
    </section>
  );
}

function Setup({ roundId, players, game, onDone }: { roundId: string; players: GamePlayer[]; game: Game; onDone: () => void }) {
  const tr = useT();
  const [teams, setTeams] = useState<Record<string, Team>>(() => game?.settings.teams ?? Object.fromEntries(players.map((p, i) => [p.id, i < 2 ? 'A' : 'B'])));
  const [sw, setSw] = useState<VegasSettings['switch']>(game?.settings.switch ?? 'none');
  const [flip, setFlip] = useState<VegasSettings['flip']>(game?.settings.flip ?? 'birdie');
  const [big, setBig] = useState<VegasSettings['big']>(game?.settings.big ?? 'high_first');
  const [counts, setCounts] = useState<'net' | 'gross'>(game?.settings.counts ?? 'net');
  const [hcp, setHcp] = useState(() => initialHcp(players, game?.settings));
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const { busy, msg, setMsg, run } = useGameSave(game, onDone, 'Vegas');
  const size = (t: Team) => players.filter((p) => teams[p.id] === t).length;
  const save = () => run('save', async () => {
    if (size('A') !== 2) return setMsg(tr("Put two players on each team"));
    const r = await saveVegas(roundId, { teams, switch: sw, flip, big, counts, ...hcpOut(hcp) }, toCents(stake));
    return r;
  });
  if (busy) return <GameSaving text={busy} />;
  return (
    <section aria-labelledby="vegas-setup" className="row-card space-y-4 p-3">
      <h2 id="vegas-setup" className="eyebrow text-gold-400">{tr("Vegas")}</h2>
      <p className="text-sm text-silver-300">{tr("Each team puts its two scores together, low one first: a 4 and a 5 make 45. The lower number wins the difference in points.")}</p>
      <fieldset className="min-w-0 space-y-2">
        <legend className="eyebrow text-silver-300">{tr("Teams of two")}</legend>
        <ul className="divide-y divide-white/10">
          {players.map((p) => (
            <li key={p.id} className="flex min-h-[56px] items-center justify-between gap-2">
              <span className="min-w-0 truncate font-semibold">{p.name}</span>
              <span className="flex shrink-0 gap-1" role="group" aria-label={`${p.name}’s team`}>
                {(['A', 'B'] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={teams[p.id] === t} onClick={() => { setTeams({ ...teams, [p.id]: t }); setMsg(null); }}
                    className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${teams[p.id] === t ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
                    {teamName(t, tr)}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => { setTeams(randomTeams(players.map((p) => p.id))); setMsg(null); }} className="min-h-[44px] w-full rounded-lg border-2 border-white/30 font-semibold">{tr("Pick random teams")}</button>
      </fieldset>
      <Choice legend="Partners" value={sw} onChange={setSw}
        help={sw === 'six' ? tr("Everyone partners everyone: new teams on holes 7 and 13.") : tr("The same teams all round.")}
        options={[{ value: 'none', label: tr("Same all round") }, { value: 'six', label: tr("Change every 6") }]} />
      <Choice legend="Flip" value={flip} onChange={setFlip}
        help={flip === 'none' ? tr("Numbers always go low digit first.") : `A ${flip === 'birdie' ? 'birdie or better' : 'eagle or better'} (real score) turns the other team’s number high digit first: 45 becomes 54. If both teams make one, nothing flips.`}
        options={[{ value: 'birdie', label: tr("Birdie flips") }, { value: 'eagle', label: tr("Eagle flips") }, { value: 'none', label: tr("No flip") }]} />
      <Choice legend={tr("Scores of 10 or more")} value={big} onChange={setBig}
        help={big === 'high_first' ? tr("The big score goes first: a 4 and an 11 make 114.") : big === 'cap9' ? tr("Any score over 9 counts as 9.") : tr("No score counts worse than double par.")}
        options={[{ value: 'high_first', label: tr("Big one first") }, { value: 'cap9', label: tr("Cap at 9") }, { value: 'double_par', label: tr("Cap at double par") }]} />
      <Choice legend="Scores" value={counts} onChange={setCounts} options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />
      {counts === 'net' && <NetFields prefix="vg" players={players} hcp={hcp} onChange={setHcp} />}
      <DollarField id="vegas-stake" label={tr("Dollars a point")} help={tr("Each player on the losing team pays a winner the difference in points. Leave at 0 for points only.")} value={stake} onChange={setStake} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">{tr("Cancel")}</button>
        <button type="button" onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : tr("Start Vegas")}</button>
      </div>
      {game && (
        <button type="button" className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm(tr("Stop playing Vegas in this round?"))) return;
          run('stop', () => removeGame(roundId, 'vegas'));
        }}>{tr("Stop playing Vegas")}</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
