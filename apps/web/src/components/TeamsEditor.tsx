'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveTeams, setPartnerChoice } from '@/actions/teams';
import { drawByStandings, drawTeams, drawWithPicks, teamName, type PartnerPick } from '@/lib/teams';
import { formatHandicap } from '@/lib/handicapFormat';

/** points: season points before this event (null = none yet). */
type Player = { id: string; name: string; index: number | null; points?: number | null };
type Method = 'balanced' | 'random' | 'picks' | 'standings';
type Team = { name: string; playerIds: string[]; /** name typed by hand: keep it when players move */ custom?: boolean };

const btn = 'min-h-[44px] rounded px-3 font-semibold disabled:opacity-50';
const field = 'block min-h-[44px] w-full rounded border px-2 text-base';

export default function TeamsEditor({ eventId, locked, partnerChoice, picks, initialSize, players, initialTeams }: {
  eventId: string; locked: boolean; partnerChoice: boolean; picks: PartnerPick[]; initialSize: 2 | 3 | 4; players: Player[]; initialTeams: Team[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [size, setSize] = useState<2 | 3 | 4>(initialSize);
  const [method, setMethod] = useState<Method>(picks.length ? 'picks' : 'balanced');
  const [unmet, setUnmet] = useState<string[]>([]);
  const [picksOn, setPicksOn] = useState(partnerChoice);
  const [teams, setTeams] = useState<Team[]>(() => initialTeams.map((t) => ({ ...t, custom: t.name !== teamName(t.playerIds.map((id) => players.find((p) => p.id === id)?.name ?? '')) })));
  const [selected, setSelected] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const autoName = (ids: string[]) => teamName(ids.map((id) => byId.get(id)?.name ?? ''));
  const onTeam = new Set(teams.flatMap((t) => t.playerIds));
  const loose = players.filter((p) => !onTeam.has(p.id));

  function draw() {
    if (teams.length && !window.confirm('Replace the current teams? Nothing is saved until you tap Save teams.')) return;
    const field = players.map((p) => ({ id: p.id, index: p.index }));
    let drawn: string[][];
    if (method === 'picks') {
      const r = drawWithPicks(field, size, picks.filter((p) => byId.has(p.player) && byId.has(p.partner)));
      drawn = r.teams;
      setUnmet(r.unmet.map((p) => `${byId.get(p.player)?.name ?? 'Player'} with ${byId.get(p.partner)?.name ?? 'Player'}`));
    } else if (method === 'standings') {
      drawn = drawByStandings(players.map((p) => ({ id: p.id, points: p.points ?? null, index: p.index })), size);
      setUnmet([]);
    } else {
      drawn = drawTeams(field, size, method);
      setUnmet([]);
    }
    setTeams(drawn.map((ids) => ({ name: autoName(ids), playerIds: ids })));
    setSelected(null);
    setMsg(null);
  }

  function moveTo(target: number | null) {
    if (!selected) return;
    setTeams((ts) => {
      const next = ts.map((t) => ({ ...t, playerIds: t.playerIds.filter((p) => p !== selected) }));
      if (target === null) {
        /* back to not on a team */
      } else if (target === next.length) next.push({ name: '', playerIds: [selected] });
      else next[target] = { ...next[target]!, playerIds: [...next[target]!.playerIds, selected] };
      return next.filter((t) => t.playerIds.length > 0).map((t) => (t.custom ? t : { ...t, name: autoName(t.playerIds) }));
    });
    setSelected(null);
  }

  function save() {
    setMsg(null);
    start(async () => {
      const r = await saveTeams({ eventId, teamSize: size, teams: teams.map((t) => ({ name: t.name, playerIds: t.playerIds })) });
      if (!r.ok) setMsg({ ok: false, text: r.error });
      else {
        setMsg({ ok: true, text: 'Teams saved' });
        router.refresh();
      }
    });
  }

  const chip = (id: string) => {
    const p = byId.get(id);
    const sel = selected === id;
    return (
      <button key={id} type="button" disabled={locked || pending} aria-pressed={sel} onClick={() => setSelected(sel ? null : id)}
        className={`min-h-[44px] rounded border px-3 text-left ${sel ? 'border-green-700 bg-green-100' : 'bg-paper'}`}>
        {p?.name ?? 'Player'} <span className="text-sm text-gray-600">{formatHandicap(p?.index ?? null)}{method === 'standings' ? ` · ${p?.points != null ? `${p.points} pts` : 'no points yet'}` : ''}</span>
      </button>
    );
  };
  const moveBtn = (target: number | null, label: string) =>
    selected && !locked ? (
      <button type="button" onClick={() => moveTo(target)} className={`${btn} w-full border border-dashed border-green-700 text-green-800`}>
        Move {byId.get(selected)?.name ?? 'player'} {label}
      </button>
    ) : null;

  return (
    <div className="space-y-4">
      {locked && <p className="rounded bg-yellow-100 p-3">This event is final; reopen it to change teams.</p>}
      <section aria-labelledby="picks-heading" className="space-y-2 rounded border p-3">
        <h2 id="picks-heading" className="text-lg font-semibold">Partner picks</h2>
        <label className="flex min-h-[44px] items-center gap-3">
          <input type="checkbox" className="h-5 w-5" checked={picksOn} disabled={locked || pending}
            onChange={(e) => {
              const on = e.target.checked;
              setPicksOn(on);
              start(async () => {
                const r = await setPartnerChoice(eventId, on);
                if (!r.ok) {
                  setPicksOn(!on);
                  setMsg({ ok: false, text: r.error });
                }
                router.refresh();
              });
            }} />
          <span>
            Let players choose a partner
            <span className="block text-sm text-gray-600">They pick on the event page while registration is open.</span>
          </span>
        </label>
        {picks.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {picks.map((p) => (
              <li key={p.player} className="rounded bg-gray-50 px-2 py-2">
                <span className="font-semibold">{byId.get(p.player)?.name ?? 'Player'}</span> picked{' '}
                <span className="font-semibold">{byId.get(p.partner)?.name ?? 'Player'}</span>
                {picks.some((q) => q.player === p.partner && q.partner === p.player) && <span className="ml-1 text-green-800">· both picked</span>}
              </li>
            ))}
          </ul>
        ) : (
          picksOn && <p className="text-sm text-gray-600">No picks yet.</p>
        )}
      </section>

      <section aria-labelledby="draw-heading" className="space-y-3 rounded border p-3">
        <h2 id="draw-heading" className="text-lg font-semibold">Draw teams</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            Players per team
            <select className={field} value={size} disabled={locked || pending} onChange={(e) => setSize(Number(e.target.value) as 2 | 3 | 4)}>
              <option value={2}>2</option>
              <option value={3}>3</option>
              <option value={4}>4</option>
            </select>
          </label>
          <label className="text-sm">
            How
            <select className={field} value={method} disabled={locked || pending} onChange={(e) => setMethod(e.target.value as Method)}>
              <option value="picks">Players’ picks</option>
              <option value="balanced">Balanced</option>
              <option value="standings">By standings</option>
              <option value="random">Random</option>
            </select>
          </label>
        </div>
        <p className="text-sm text-gray-600">
          {method === 'picks'
            ? 'Everyone who picked a partner plays with them; the rest are balanced.'
            : method === 'balanced'
              ? 'The lowest handicap is paired with the highest, so the teams come out even.'
              : method === 'standings'
                ? 'Teams based on points: 1st in the season standings plays with last, 2nd with second-to-last, and so on (players with no points yet go last).'
                : 'Teams are drawn at random.'}{' '}
          You can move players afterwards.
        </p>
        <button type="button" onClick={draw} disabled={locked || pending || players.length < 2} className={`${btn} w-full bg-green-700 text-white`}>
          Draw teams ({players.length} players)
        </button>
      </section>

      {unmet.length > 0 && (
        <p role="alert" className="rounded bg-yellow-100 p-2 text-sm">Couldn’t follow every pick: {unmet.join('; ')}. You can move players by hand.</p>
      )}
      {selected && <p className="text-sm text-gray-700">Tap a team’s “Move” button to place the selected player.</p>}

      {loose.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Not on a team ({loose.length})</h2>
          <div className="flex flex-wrap gap-2">{loose.map((p) => chip(p.id))}</div>
        </section>
      )}
      {selected && onTeam.has(selected) && moveBtn(null, 'off its team')}

      {teams.map((t, i) => (
        <section key={i} className="space-y-2 rounded border p-3">
          <label className="block text-sm">
            Team {i + 1} name
            <input className={field} value={t.name} maxLength={60} disabled={locked || pending}
              onChange={(e) => setTeams((ts) => ts.map((x, k) => (k === i ? { ...x, name: e.target.value, custom: true } : x)))} />
          </label>
          <div className="flex flex-wrap gap-2">{t.playerIds.map(chip)}</div>
          {t.playerIds.length > size && <p className="text-sm text-red-700">More than {size} players</p>}
          {!t.playerIds.includes(selected ?? '') && moveBtn(i, `to ${t.name || `team ${i + 1}`}`)}
        </section>
      ))}
      {moveBtn(teams.length, 'to a new team')}

      <div className="sticky bottom-0 space-y-2 bg-paper py-2">
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-green-800' : 'text-red-700'}>{msg.text}</p>}
        <button type="button" onClick={save} disabled={locked || pending} className={`${btn} w-full bg-green-700 text-white`}>
          Save teams
        </button>
      </div>
    </div>
  );
}
