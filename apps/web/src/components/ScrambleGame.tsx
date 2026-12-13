'use client';
import { useGameMoney } from '@/components/SettleUp';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { HoleInfo } from '@hgt/scoring';
import { removeGame, saveScramble, saveScrambleScore } from '@/actions/games';
import { STANDARD_PERCENTS, driveCounts, scrambleBoard, scrambleWinner, shortOnDrives, type ScrambleScores, type ScrambleSettings, type ScrambleTeam } from '@/lib/games/scramble';
import { settleTeams } from '@/lib/games/bestBall';
import { money, payments } from '@/lib/games/settle';
import { toParText } from '@/lib/casualRound';
import { Choice, DollarField, numField, toCents, type GamePlayer, GameSaving, useGameSave } from '@/components/GameParts';
import { useT } from '@/components/LangProvider';
import type { T } from '@/lib/i18n';

type Game = { settings: ScrambleSettings; stakeCents: number; scores: ScrambleScores } | null;
const btn = 'flex min-h-[56px] min-w-[56px] items-center justify-center rounded-lg text-2xl font-bold';
const small = 'min-h-[48px] w-16 shrink-0 rounded-lg border-2 border-white/20 bg-navy-800/80 px-1 text-center text-lg text-white focus:border-gold-400 focus:outline-none';
const text = 'min-h-[48px] min-w-0 flex-1 rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white focus:border-gold-400 focus:outline-none';

/** Scramble in an everyday round (Batch 7 step 4): teams of any size, one score a team a hole, drives tracked. */
export function ScrambleGame({ roundId, holes, players, game, finished, holeIdx }: {
  roundId: string; holes: HoleInfo[]; players: GamePlayer[]; game: Game; finished: boolean; holeIdx: number;
}) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  if (!game && !editing) {
    return finished ? null : <button type="button" className="btn-red min-h-[56px] w-full" onClick={() => setEditing(true)}>{tr("Play a scramble")}</button>;
  }
  if (!game || editing) return <Setup roundId={roundId} players={players} game={game} onDone={() => setEditing(false)} />;
  return <Board roundId={roundId} holes={holes} game={game} finished={finished} holeIdx={holeIdx} onEdit={() => setEditing(true)} />;
}

function describe(s: ScrambleSettings, stake: number, tr: T) {
  const parts = [
    s.handicap === 'gross' ? 'Gross' : `${tr('Handicap')} ${s.percents.join('/')}%`,
    s.teams.length === 1 ? tr("against par") : s.format === 'match' ? tr("match play") : tr("total score"),
  ];
  if (s.minDrives) parts.push(tr('{n} drives each', { n: s.minDrives }));
  if (s.teams.length > 1) parts.push(stake > 0 ? `${money(stake)} a player` : tr("points only"));
  return parts.join(' · ');
}

function Board({ roundId, holes, game, finished, holeIdx, onEdit }: {
  roundId: string; holes: HoleInfo[]; game: NonNullable<Game>; finished: boolean; holeIdx: number; onEdit: () => void;
}) {
  const tr = useT();
  const router = useRouter();
  const s = game.settings;
  const [scores, setScores] = useState<ScrambleScores>(game.scores);
  const [msg, setMsg] = useState<string | null>(null);
  // Scores from other phones arrive with the page's refresh.
  useEffect(() => setScores(game.scores), [game.scores]);
  const hole = holes[holeIdx]!;
  const r = useMemo(() => scrambleBoard(holes, s, scores), [holes, s, scores]);
  const winner = scrambleWinner(s, r);
  const hasHcp = s.handicap === 'percent';
  const order = [...r.lines].sort((a, b) => (a.thru === 0 ? 1 : 0) - (b.thru === 0 ? 1 : 0) || (a.net - a.par) - (b.net - b.par));

  const put = (team: number, score: number | null, drive: string | null) => {
    const before = scores;
    setScores((x) => ({ ...x, [team]: { score: x[team]!.score.map((v, k) => (k === holeIdx ? score : v)), drive: x[team]!.drive.map((v, k) => (k === holeIdx ? drive : v)) } }));
    setMsg(null);
    void saveScrambleScore(roundId, team, hole.number, score, drive).then((res) => {
      if (!res.ok) { setScores(before); setMsg(tr(res.error)); } else router.refresh();
    });
  };

  const winners = winner === null ? [] : s.teams[winner]!.members.map((m) => m.key);
  const losers = winner === null ? [] : s.teams.flatMap((t, i) => (i === winner ? [] : t.members.map((m) => m.key)));
  const nameOf = new Map(s.teams.flatMap((t) => t.members.map((m) => [m.key, m.name] as const)));
  const balances = winner !== null && game.stakeCents > 0 ? settleTeams(winners, losers, game.stakeCents) : null;
  const pays = balances ? payments(balances) : [];
  useGameMoney('scramble', 'Scramble', balances);

  return (
    <section aria-labelledby="scramble" className="row-card space-y-3 p-3" data-testid="scramble">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="scramble" className="eyebrow text-gold-400">{tr("Scramble")}</h2>
        <button type="button" onClick={onEdit} className="min-h-[44px] text-sm text-silver-300 underline">{tr("Change")}</button>
      </div>
      <p className="text-sm text-silver-300">{describe(s, game.stakeCents, tr)}</p>

      {!finished && (
        <div className="space-y-3" aria-label={`Scramble hole ${hole.number}`}>
          <h3 className="font-label text-lg font-semibold uppercase tracking-wider">Hole {hole.number} · par {hole.par}</h3>
          {s.teams.map((t, ti) => {
            const g = scores[ti]?.score[holeIdx] ?? null;
            const d = scores[ti]?.drive[holeIdx] ?? null;
            return (
              <div key={ti} className="space-y-2 rounded-lg border border-white/10 p-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate text-lg font-bold">{t.name}</p>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label={`${t.name} minus one`} onClick={() => put(ti, g == null ? hole.par : Math.max(1, g - 1), d)} className={`${btn} border-2 border-white/50 text-white`}>−</button>
                    <span className="display min-w-[2ch] text-center text-4xl" aria-label={`${t.name} score`}>{g ?? '–'}</span>
                    <button type="button" aria-label={`${t.name} plus one`} onClick={() => put(ti, g == null ? hole.par : Math.min(20, g + 1), d)} className={`${btn} bg-gold-400 text-navy-950`}>+</button>
                  </div>
                </div>
                {s.minDrives > 0 && (
                  <label className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-silver-300">{tr("Drive used")}</span>
                    <select value={d ?? ''} disabled={g == null} onChange={(e) => put(ti, g, e.target.value || null)} aria-label={`${t.name} drive used`}
                      className="min-h-[44px] rounded-lg border-2 border-white/20 bg-navy-800 px-2 text-white disabled:opacity-40">
                      <option value="">{tr("Pick a player")}</option>
                      {t.members.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
            );
          })}
        </div>
      )}

      <table className="w-full text-left" aria-label={tr("Scramble standings")}>
        <thead>
          <tr className="text-xs uppercase tracking-wider text-silver-400">
            <th className="py-1 font-semibold">{tr("Team")}</th>
            <th className="py-1 text-right font-semibold">{tr("Gross")}</th>
            {hasHcp && <th className="py-1 text-right font-semibold text-gold-400">{tr("Net")}</th>}
            <th className="py-1 text-right font-semibold">{tr("Thru")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {order.map((l) => (
            <tr key={l.team}>
              <td className="py-2">
                <span className="block font-semibold">{s.teams[l.team]!.name}</span>
                <span className="block text-xs text-silver-400">{s.teams[l.team]!.members.map((m) => m.name).join(', ')}{hasHcp ? ` · hcp ${l.hcp}` : ''}</span>
              </td>
              <td className="py-2 text-right text-lg">{l.thru ? <>{l.gross} <span className="text-sm text-silver-300">{toParText(l.gross - l.par)}</span></> : '—'}</td>
              {hasHcp && <td className="py-2 text-right text-lg font-bold">{l.thru ? toParText(l.net - l.par) : '—'}</td>}
              <td className="py-2 text-right text-silver-300">{l.thru}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {r.match && r.match.thru > 0 && (
        <p className="text-lg font-bold" data-testid="scramble-match">
          {r.match.status === 0 ? tr("All square") : tr('{team} is {n} up', { team: s.teams[r.match.status > 0 ? 0 : 1]!.name, n: Math.abs(r.match.status) })}
          {r.match.thru < holes.length ? ` thru ${holes[r.match.thru - 1]!.number}` : ''}
        </p>
      )}

      {s.minDrives > 0 && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label={tr("Drives used")}>
          <h3 className="eyebrow text-silver-300">Drives used (need {s.minDrives} each)</h3>
          {s.teams.map((t, ti) => {
            const c = driveCounts(t, scores[ti]?.drive ?? []);
            const short = shortOnDrives(t, (scores[ti]?.drive ?? []).map((d, k) => (scores[ti]?.score[k] == null ? null : d ?? '')), s.minDrives);
            return (
              <p key={ti} className="text-sm">
                <span className="font-semibold">{t.name}:</span> {t.members.map((m) => `${m.name} ${c[m.key]}`).join(' · ')}
                {short.length > 0 && <span className="block font-semibold text-amber-300">Not enough holes left for {short.join(', ')}</span>}
              </p>
            );
          })}
        </div>
      )}

      {s.teams.length > 1 && r.lines.some((l) => l.thru > 0) && (
        <div className="space-y-1 border-t border-white/10 pt-2" aria-label={tr("Settle up")}>
          <h3 className="eyebrow text-silver-300">Settle up{finished ? '' : ' (so far)'}</h3>
          {winner === null ? <p className="font-semibold">{tr("No winner yet")}</p>
            : pays.length === 0 ? <p className="font-semibold">{s.teams[winner]!.name} wins</p>
            : <ul className="space-y-1">{pays.map((x) => <li key={`${x.from}-${x.to}`} className="font-semibold">{nameOf.get(x.from)} pays {nameOf.get(x.to)} {money(x.cents)}</li>)}</ul>}
        </div>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}

let seq = 0;
const newKey = () => `g:${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function Setup({ roundId, players, game, onDone }: { roundId: string; players: GamePlayer[]; game: Game; onDone: () => void }) {
  const tr = useT();
  const [teams, setTeams] = useState<ScrambleTeam[]>(() => game?.settings.teams ?? [{ name: tr("Team 1"), members: players.map((p) => ({ key: p.id, name: p.name, hcp: p.courseHandicap ?? 0 })) }]);
  const [handicap, setHandicap] = useState<ScrambleSettings['handicap']>(game?.settings.handicap ?? 'gross');
  const [percents, setPercents] = useState((game?.settings.percents ?? STANDARD_PERCENTS).join(', '));
  const [track, setTrack] = useState<boolean>(!!game?.settings.minDrives);
  const [minDrives, setMinDrives] = useState(String(game?.settings.minDrives || 3));
  const [format, setFormat] = useState<ScrambleSettings['format']>(game?.settings.format ?? 'total');
  const [stake, setStake] = useState(game ? String(game.stakeCents / 100) : '0');
  const [adding, setAdding] = useState<Record<number, { name: string; hcp: string }>>({});
  const { busy, msg, setMsg, run } = useGameSave(game, onDone, 'scramble');

  const setTeam = (i: number, t: ScrambleTeam) => setTeams(teams.map((x, k) => (k === i ? t : x)));
  const move = (from: number, key: string, to: number) => {
    const m = teams[from]!.members.find((x) => x.key === key)!;
    setTeams(teams.map((t, k) => (k === from ? { ...t, members: t.members.filter((x) => x.key !== key) } : k === to ? { ...t, members: [...t.members, m] } : t)));
  };
  const shuffle = () => {
    const all = teams.flatMap((t) => t.members);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; }
    setTeams(teams.map((t, k) => ({ ...t, members: all.filter((_, n) => n % teams.length === k) })));
  };
  const save = () => run('save', async () => {
    const pct = percents.split(/[,\s/]+/).filter(Boolean).map((x) => Math.round(Number(x) || 0));
    const r = await saveScramble(roundId, { teams, handicap, percents: pct, minDrives: track ? Math.round(Number(minDrives) || 0) : 0, format }, toCents(stake));
    return r;
  });

  if (busy) return <GameSaving text={busy} />;
  return (
    <section aria-labelledby="scramble-setup" className="row-card space-y-4 p-3">
      <h2 id="scramble-setup" className="eyebrow text-gold-400">{tr("Scramble")}</h2>
      <p className="text-sm text-silver-300">{tr("Teams can be any size. Add people who aren’t in this round by name. One team plays against par.")}</p>

      {teams.map((t, ti) => (
        <fieldset key={ti} className="min-w-0 space-y-2 rounded-lg border border-white/15 p-2" aria-label={t.name || `Team ${ti + 1}`}>
          <div className="flex items-center gap-2">
            <label htmlFor={`team-name-${ti}`} className="sr-only">{tr("Team name")}</label>
            <input id={`team-name-${ti}`} value={t.name} maxLength={40} onChange={(e) => setTeam(ti, { ...t, name: e.target.value })} className={text} />
            {teams.length > 1 && (
              <button type="button" onClick={() => { const to = ti === 0 ? 1 : ti - 1; setTeams(teams.map((x, k) => (k === to ? { ...x, members: [...x.members, ...t.members] } : x)).filter((_, k) => k !== ti)); }}
                className="min-h-[44px] px-2 text-sm text-silver-300 underline">{tr("Remove team")}</button>
            )}
          </div>
          <ul className="divide-y divide-white/10">
            {t.members.map((m) => (
              <li key={m.key} className="flex min-h-[52px] flex-wrap items-center gap-2 py-1">
                <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
                <label className="sr-only" htmlFor={`hcp-${m.key}`}>{m.name} handicap</label>
                <input id={`hcp-${m.key}`} type="number" inputMode="numeric" min={-10} max={54} value={m.hcp} aria-label={`${m.name} handicap`}
                  onChange={(e) => setTeam(ti, { ...t, members: t.members.map((x) => (x.key === m.key ? { ...x, hcp: Math.round(Number(e.target.value) || 0) } : x)) })} className={small} />
                {teams.length > 1 && (
                  <select aria-label={`${m.name}’s team`} value={ti} onChange={(e) => move(ti, m.key, Number(e.target.value))} className="min-h-[44px] max-w-[7rem] rounded-lg border-2 border-white/20 bg-navy-800 px-1 text-white">
                    {teams.map((x, k) => <option key={k} value={k}>{x.name || `Team ${k + 1}`}</option>)}
                  </select>
                )}
                <button type="button" aria-label={`Take ${m.name} off`} onClick={() => setTeam(ti, { ...t, members: t.members.filter((x) => x.key !== m.key) })} className="min-h-[44px] min-w-[44px] text-xl text-silver-300">×</button>
              </li>
            ))}
          </ul>
          <div className="space-y-2">
            <label htmlFor={`add-${ti}`} className="sr-only">Add a player to {t.name}</label>
            <input id={`add-${ti}`} placeholder={tr("Add a player")} value={adding[ti]?.name ?? ''} maxLength={60}
              onChange={(e) => setAdding({ ...adding, [ti]: { name: e.target.value, hcp: adding[ti]?.hcp ?? '0' } })} className={`${text} w-full`} />
            <div className="flex items-center gap-2">
            <span className="text-sm text-silver-300">{tr("Handicap")}</span>
            <input type="number" inputMode="numeric" aria-label={`New player’s handicap for ${t.name}`} value={adding[ti]?.hcp ?? '0'}
              onChange={(e) => setAdding({ ...adding, [ti]: { name: adding[ti]?.name ?? '', hcp: e.target.value } })} className={small} />
            <button type="button" disabled={!(adding[ti]?.name ?? '').trim()} className="min-h-[48px] rounded-lg border-2 border-white/30 px-3 font-semibold disabled:opacity-40" onClick={() => {
              const a = adding[ti]!;
              setTeam(ti, { ...t, members: [...t.members, { key: newKey(), name: a.name.trim(), hcp: Math.round(Number(a.hcp) || 0) }] });
              setAdding({ ...adding, [ti]: { name: '', hcp: '0' } });
            }}>{tr("Add")}</button>
            </div>
          </div>
        </fieldset>
      ))}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={teams.length >= 20} onClick={() => setTeams([...teams, { name: `Team ${teams.length + 1}`, members: [] }])} className="min-h-[48px] rounded-lg border-2 border-white/30 font-semibold">{tr("Add a team")}</button>
        <button type="button" disabled={teams.length < 2} onClick={shuffle} className="min-h-[48px] rounded-lg border-2 border-white/30 font-semibold disabled:opacity-40">{tr("Pick random teams")}</button>
      </div>

      <Choice legend="Handicap" value={handicap} onChange={setHandicap}
        options={[{ value: 'gross', label: tr("No handicap") }, { value: 'percent', label: tr("Share of handicaps") }]} />
      {handicap === 'percent' && (
        <div className="space-y-1">
          <label htmlFor="scr-pct" className="eyebrow block text-silver-300">{tr("Percents, lowest handicap first")}</label>
          <p className="text-sm text-silver-300">{tr("The team gets this share of each player’s handicap. Players past the list count 0.")}</p>
          <input id="scr-pct" value={percents} onChange={(e) => setPercents(e.target.value)} className={text} />
        </div>
      )}
      <Choice legend="Drives" value={track} onChange={setTrack}
        help={track ? tr("Pick whose drive was used on each hole; it warns if someone can’t reach the minimum.") : tr("Drives aren’t tracked.")}
        options={[{ value: true, label: tr("Minimum drives each") }, { value: false, label: tr("No minimum") }]} />
      {track && (
        <div className="flex min-h-[56px] items-center justify-between gap-3">
          <label htmlFor="scr-min" className="font-semibold">{tr("Drives each player needs")}</label>
          <input id="scr-min" type="number" inputMode="numeric" min={1} max={9} value={minDrives} onChange={(e) => setMinDrives(e.target.value)} className={numField} />
        </div>
      )}
      {teams.length === 2 && (
        <Choice legend="Format" value={format} onChange={setFormat}
          options={[{ value: 'total', label: tr("Total score") }, { value: 'match', label: tr("Match play") }]} />
      )}
      {teams.length > 1 && (
        <DollarField id="scramble-stake" label={tr("Dollars a player")} help={tr("Each player on a losing team pays this, split among the winning team. Leave at 0 for points only.")} value={stake} onChange={setStake} />
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onDone} className="min-h-[56px] rounded-lg border-2 border-white/30 font-semibold">{tr("Cancel")}</button>
        <button type="button" onClick={save} className="btn-gold min-h-[56px]">{game ? 'Save' : tr("Start scramble")}</button>
      </div>
      {game && (
        <button type="button" className="min-h-[44px] w-full text-sm text-silver-300 underline" onClick={() => {
          if (!window.confirm(tr("Stop playing the scramble in this round? Its scores go too."))) return;
          run('stop', () => removeGame(roundId, 'scramble'));
        }}>{tr("Stop playing the scramble")}</button>
      )}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
