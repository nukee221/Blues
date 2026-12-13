'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveShamble, setShambleDrive } from '@/actions/games';
import { randomTeams, settleTeams, type Team } from '@/lib/games/bestBall';
import { SHAMBLE_POINTS, shambleBoard, shambleDrives, shambleMargin, type ShambleSettings, type ShambleTeamLine } from '@/lib/games/shamble';
import { STABLEFORD_ROWS, type StablefordPoints } from '@/lib/games/stableford';
import { driveCounts, shortOnDrives } from '@/lib/games/scramble';
import { money, payments } from '@/lib/games/settle';
import { Choice, DollarField, StrokesFields, initialStrokes, numField, parseStrokes, toCents, type GamePlayer, GameSaving, useGameSave } from '@/components/GameParts';
import { useT } from '@/components/LangProvider';
import type { T } from '@/lib/i18n';

type Game = { settings: ShambleSettings; stakeCents: number } | null;

/** Shamble in an everyday round (Batch 7 step 4): pick a drive, play your own ball in; two teams or one. */
export function ShambleGame({ roundId, holes, players, scores, game, finished, holeIdx }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: Game; finished: boolean; holeIdx: number;
}) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  if (players.length < 2) return null;
  if (!game && !editing) {
    return finished ? null : <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>{tr("Play shamble")}</button>;
  }
  if (!game || editing) return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  return <Board roundId={roundId} holes={holes} players={players} scores={scores} game={game} finished={finished} holeIdx={holeIdx} onEdit={() => setEditing(true)} />;
}

const teamName = (t: Team, s: ShambleSettings, tr: T) => (s.mode === 'one' ? tr("Your team") : t === 'A' ? tr("Team 1") : tr("Team 2"));
const toPar = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : String(n));

function rulesText(s: ShambleSettings, tr: T) {
  const standard = STABLEFORD_ROWS.every((r) => s.points[r.key] === SHAMBLE_POINTS[r.key]);
  return [
    s.mode === 'one' ? tr("One team v the course") : tr("Two teams"),
    s.scoring === 'stableford' ? `Stableford${standard ? '' : ' (your points)'}` : s.scoring === 'stroke' ? tr("total strokes") : tr("match play"),
    s.balls === 1 ? tr("best score counts") : 'best 2 count',
    s.counts === 'net' ? `net at ${s.percent}%` : 'gross',
  ].join(' · ');
}

function Board({ roundId, holes, players, scores, game, finished, holeIdx, onEdit }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; scores: Record<string, (number | null)[]>; game: NonNullable<Game>; finished: boolean; holeIdx: number; onEdit: () => void;
}) {
  const tr = useT();
  const router = useRouter();
  const [used, setUsed] = useState(game.settings.driveUsed ?? {});
  useEffect(() => setUsed(game.settings.driveUsed ?? {}), [game.settings.driveUsed]);
  const [msg, setMsg] = useState<string | null>(null);
  const s = useMemo(() => ({ ...game.settings, driveUsed: used }), [game.settings, used]);
  const r = useMemo(() => shambleBoard(holes, players, scores, s), [holes, players, scores, s]);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const names = (ids: string[]) => ids.map((id) => nameOf.get(id)).join(ids.length > 2 ? ', ' : ' & ');
  const hole = holes[holeIdx]!;
  const pickDrive = (t: Team, who: string | null) => {
    const key = `${t}:${hole.number}`;
    const before = used;
    const next = { ...used };
    if (who === null) delete next[key];
    else next[key] = who;
    setUsed(next);
    setMsg(null);
    void setShambleDrive(roundId, t, hole.number, who).then((res) => {
      if (!res.ok) { setUsed(before); setMsg(tr(res.error)); } else router.refresh();
    });
  };
  const margin = shambleMargin(s, r);
  const unit = s.scoring === 'stableford' ? 'points' : s.scoring === 'stroke' ? 'strokes' : 'holes';
  const [la, lb] = r.lines;
  let state = '';
  if (s.mode === 'two') {
    if (margin === null) state = tr("Not started");
    else if (margin === 0) state = s.scoring === 'match' ? tr("All square") : 'Tied';
    else state = s.scoring === 'match' ? tr('{team} is {n} up', { team: teamName(margin > 0 ? 'A' : 'B', s, tr), n: Math.abs(margin) }) : `${tr('{team} leads by {n}', { team: teamName(margin > 0 ? 'A' : 'B', s, tr), n: Math.abs(margin) })} ${tr(unit)}`;
  }
  const balances = (() => {
    if (!margin || game.stakeCents === 0 || !lb) return null;
    const [w, l] = margin > 0 ? [la!.ids, lb.ids] : [lb.ids, la!.ids];
    return settleTeams(w, l, s.money === 'point' ? game.stakeCents * Math.abs(margin) : game.stakeCents);
  })();
  const pays = balances ? payments(balances) : [];
  useGameMoney('shamble', 'Shamble', balances);
  const score = (l: ShambleTeamLine) => (l.thru === 0 ? '—' : s.scoring === 'stableford' ? `${l.total} ${tr('pts')}` : `${l.total} (${toPar(l.total - l.par)})`);
  return (
    <section aria-labelledby="shamble" className="row-card space-y-3 p-3" data-testid="shamble">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="shamble" className="eyebrow text-gold-400">{tr("Shamble")}</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">{tr("Change")}</button>
      </div>
      <p className="text-sm text-silver-300">
        {rulesText(s, tr)}
        {s.mode === 'two' ? (game.stakeCents > 0 ? ` · ${money(game.stakeCents)} ${s.money === 'point' ? `a ${unit === 'points' ? 'point' : unit === 'strokes' ? 'stroke' : 'hole'}` : 'a player'}` : tr(" · points only")) : ''}
      </p>
      {s.fourClub && <p className="rounded-lg border border-gold-400/50 px-2 py-1 text-sm font-semibold text-gold-400">{tr("4-club rule: each player carries 4 clubs (honor rule).")}</p>}

      {!finished && s.drives !== 'off' && (
        <div className="space-y-2" aria-label={`Shamble drives hole ${hole.number}`}>
          <h3 className="font-label text-lg font-semibold uppercase tracking-wider">Hole {hole.number}: drive used</h3>
          {r.lines.map((l) => (
            <label key={l.team} className="flex items-center justify-between gap-2">
              <span className="font-semibold">{teamName(l.team, s, tr)}</span>
              <select value={used[`${l.team}:${hole.number}`] ?? ''} onChange={(e) => pickDrive(l.team, e.target.value || null)} aria-label={`${teamName(l.team, s, tr)} drive used`}
                className="min-h-[44px] rounded-lg border-2 border-white/20 bg-navy-800 px-2 text-white">
                <option value="">{tr("Pick a player")}</option>
                {l.ids.map((id) => <option key={id} value={id}>{nameOf.get(id)}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}

      <ul className="divide-y divide-white/10" aria-label={tr("Shamble teams")}>
        {r.lines.map((l) => (
          <li key={l.team} className="flex min-h-[52px] items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block text-xs uppercase tracking-wider text-silver-400">{teamName(l.team, s, tr)}{l.thru > 0 && l.thru < holes.length ? ` · thru ${l.thru}` : ''}</span>
              <span className="block truncate font-semibold">{names(l.ids)}</span>
            </span>
            <span className="shrink-0 text-xl font-bold">{score(l)}</span>
          </li>
        ))}
      </ul>
      {s.mode === 'two' && <p className="text-lg font-bold" data-testid="shamble-state">{state}</p>}

      {s.drives !== 'off' && r.lines.some((l) => l.thru > 0) && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label={tr("Drives used")}>
          <h3 className="eyebrow text-silver-300">{tr('Drives used')}{s.drives === 'min' ? ` (${tr('need {n} each', { n: s.minDrives })})` : ''}</h3>
          {r.lines.map((l) => {
            const team = { name: teamName(l.team, s, tr), members: l.ids.map((id) => ({ key: id, name: nameOf.get(id) ?? '', hcp: 0 })) };
            const ds = shambleDrives(holes, s, l);
            const c = driveCounts(team, ds);
            const short = s.drives === 'min' ? shortOnDrives(team, ds, s.minDrives) : [];
            return (
              <p key={l.team} className="text-sm">
                <span className="font-semibold">{team.name}:</span> {team.members.map((m) => `${m.name} ${c[m.key]}`).join(' · ')}
                {short.length > 0 && <span className="block font-semibold text-amber-300">Not enough holes left for {short.join(', ')}</span>}
              </p>
            );
          })}
        </div>
      )}

      {s.mode === 'two' && margin !== null && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label={tr("Settle up")}>
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {pays.length === 0 ? (
            <p className="font-semibold">{margin === 0 ? tr("All square") : tr('{team} wins', { team: teamName(margin > 0 ? 'A' : 'B', s, tr) })}</p>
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
  const tr = useT();
  const g = game?.settings;
  const canTwo = players.length >= 4;
  const [mode, setMode] = useState<ShambleSettings['mode']>(g?.mode ?? (canTwo ? 'two' : 'one'));
  const [teams, setTeams] = useState<Record<string, Team>>(() => g?.teams ?? Object.fromEntries(players.map((p, i) => [p.id, i < Math.ceil(players.length / 2) ? 'A' : 'B'])));
  const [scoring, setScoring] = useState<ShambleSettings['scoring']>(g?.scoring ?? 'stableford');
  const [balls, setBalls] = useState<1 | 2>(g?.balls ?? 1);
  const [points, setPoints] = useState<StablefordPoints>(g?.points ?? SHAMBLE_POINTS);
  const [counts, setCounts] = useState<'net' | 'gross'>(g?.counts ?? 'net');
  const [percent, setPercent] = useState(String(g?.percent ?? 75));
  const [strokes, setStrokes] = useState(() => initialStrokes(players, g?.strokes));
  const [drives, setDrives] = useState<ShambleSettings['drives']>(g?.drives ?? 'off');
  const [minDrives, setMinDrives] = useState(String(g?.minDrives || 3));
  const [fourClub, setFourClub] = useState<boolean>(g?.fourClub ?? false);
  const [moneyBy, setMoneyBy] = useState<ShambleSettings['money']>(g?.money ?? 'player');
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const { busy, msg, setMsg, run } = useGameSave(game, onDone, 'shamble');
  const two = mode === 'two';
  const sc = !two && scoring === 'match' ? 'stableford' : scoring;
  const unit = sc === 'stableford' ? 'point' : sc === 'stroke' ? 'stroke' : 'hole';
  const save = () => run('save', async () => {
    const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    const r = await saveShamble(roundId, {
      mode, teams, scoring: sc, balls, points, counts, percent: pct, strokes: parseStrokes(strokes),
      drives, minDrives: Math.max(0, Math.min(9, Math.round(Number(minDrives) || 0))), fourClub, money: moneyBy,
    }, two ? toCents(stake) : 0);
    return r;
  });
  if (busy) return <GameSaving text={busy} />;
  return (
    <section aria-labelledby="shamble-setup" className="row-card space-y-4 p-3">
      <h2 id="shamble-setup" className="eyebrow text-gold-400">{tr("Shamble")}</h2>
      <p className="text-sm text-silver-300">{tr("Everyone tees off, the team picks the best drive, then each player plays their own ball in.")}</p>
      {canTwo && (
        <Choice legend="Teams" value={mode} onChange={setMode}
          help={two ? tr("Two teams play each other.") : tr("Everyone on one team, playing the course.")}
          options={[{ value: 'two', label: tr("Two teams") }, { value: 'one', label: tr("One team") }]} />
      )}
      {two && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="eyebrow text-silver-300">{tr("Who’s on which team")}</legend>
          <ul className="divide-y divide-white/10">
            {players.map((p) => (
              <li key={p.id} className="flex min-h-[56px] items-center justify-between gap-2">
                <span className="min-w-0 truncate font-semibold">{p.name}</span>
                <span className="flex shrink-0 gap-1" role="group" aria-label={`${p.name}’s team`}>
                  {(['A', 'B'] as const).map((t) => (
                    <button key={t} type="button" aria-pressed={teams[p.id] === t} onClick={() => { setTeams({ ...teams, [p.id]: t }); setMsg(null); }}
                      className={`min-h-[44px] rounded-lg border-2 px-3 text-sm font-semibold ${teams[p.id] === t ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-white'}`}>
                      {t === 'A' ? tr("Team 1") : tr("Team 2")}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => { setTeams(randomTeams(players.map((p) => p.id))); setMsg(null); }} className="min-h-[44px] w-full rounded-lg border-2 border-white/30 font-semibold">{tr("Pick random teams")}</button>
        </fieldset>
      )}
      <Choice legend="Scoring" value={sc} onChange={setScoring}
        help={sc === 'stableford' ? tr("Points for each counting score; most points wins.") : sc === 'stroke' ? tr("Add up the counting scores; lowest wins.") : tr("Win holes with the counting scores.")}
        options={[{ value: 'stableford', label: 'Stableford' }, { value: 'stroke', label: tr("Total strokes") }, ...(two ? [{ value: 'match' as const, label: tr("Match play") }] : [])]} />
      {sc === 'stableford' && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="eyebrow text-silver-300">{tr("Points")}</legend>
          <ul className="divide-y divide-white/10">
            {STABLEFORD_ROWS.map((row) => (
              <li key={row.key} className="flex min-h-[52px] items-center justify-between gap-3">
                <label htmlFor={`sh-pts-${row.key}`} className="font-semibold">{row.label}</label>
                <input id={`sh-pts-${row.key}`} type="number" inputMode="numeric" min={-10} max={10} value={points[row.key]}
                  onChange={(e) => setPoints({ ...points, [row.key]: Math.max(-10, Math.min(10, Math.round(Number(e.target.value) || 0))) })} className={numField} />
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setPoints(SHAMBLE_POINTS)} className="min-h-[44px] text-sm text-gold-400 underline">{tr("Use the tour’s points")}</button>
        </fieldset>
      )}
      <Choice legend={tr("Scores that count")} value={balls} onChange={setBalls}
        help={balls === 1 ? tr("Each hole: the team’s best score.") : tr("Each hole: the team’s two best scores.")}
        options={[{ value: 1, label: tr("Best 1") }, { value: 2, label: tr("Best 2") }]} />
      <Choice legend="Handicap" value={counts} onChange={setCounts} options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />
      {counts === 'net' && (
        <>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="sh-pct" className="font-semibold">{tr("Share of handicap (%)")}</label>
            <input id="sh-pct" type="number" inputMode="numeric" min={0} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} className={numField} />
          </div>
          <StrokesFields prefix="sh" players={players} strokes={strokes} onChange={setStrokes} />
        </>
      )}
      <Choice legend="Drives" value={drives} onChange={setDrives}
        help={drives === 'off' ? tr("Drives aren’t tracked.") : drives === 'track' ? tr("Pick whose drive was used on each hole.") : tr("Pick whose drive was used; it warns if someone can’t reach the minimum.")}
        options={[{ value: 'off', label: tr("Don’t track") }, { value: 'track', label: tr("Track drives") }, { value: 'min', label: tr("Minimum each") }]} />
      {drives === 'min' && (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="sh-min" className="font-semibold">{tr("Drives each player needs")}</label>
          <input id="sh-min" type="number" inputMode="numeric" min={1} max={9} value={minDrives} onChange={(e) => setMinDrives(e.target.value)} className={numField} />
        </div>
      )}
      <Choice legend={tr("4-club rule")} value={fourClub} onChange={setFourClub}
        help={fourClub ? tr("Each player carries 4 clubs. Shown on the board as an honor rule.") : tr("Any clubs.")}
        options={[{ value: false, label: tr("Any clubs") }, { value: true, label: '4 clubs' }]} />
      {two && (
        <>
          <Choice legend="Money" value={moneyBy} onChange={setMoneyBy}
            help={moneyBy === 'player' ? tr("Each player on the losing team pays this, split among the winners.") : `Each player on the losing team pays this for every ${unit} they lose by, split among the winners.`}
            options={[{ value: 'player', label: 'A player' }, { value: 'point', label: `A ${unit}` }]} />
          <DollarField id="shamble-stake" label={tr("Dollars")} help={tr("Leave at 0 for points only.")} value={stake} onChange={setStake} />
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">{tr("Cancel")}</button>
        <button type="button" onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : tr("Start shamble")}</button>
      </div>
      {game && (
        <button type="button" className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm(tr("Stop playing shamble in this round?"))) return;
          run('stop', () => removeGame(roundId, 'shamble'));
        }}>{tr("Stop playing shamble")}</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
