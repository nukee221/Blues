'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { makeSchedule, setMemberGuest, setMgWinner, setTeamFlights } from '@/actions/memberGuest';
import type { MgFormat, MgSettings, MgTeam } from '@/lib/memberGuest';

const FORMATS: { value: MgFormat; label: string; help: string }[] = [
  { value: 'four_ball', label: 'Four-ball', help: 'Each player plays their own ball; the team’s better net score wins the hole (each player’s full handicap).' },
  { value: 'shamble', label: 'Shamble', help: 'Both tee off, the team picks the best drive, then each finishes their own ball. Each player keeps their own score; the better net score wins the hole (each player’s full handicap).' },
  { value: 'scramble', label: 'Scramble', help: 'One team ball: both hit, pick the best shot, repeat. One score per team on the card, off the team handicap (35% of the lower + 15% of the higher); the higher team gets the difference.' },
  { value: 'alt_shot', label: 'Alt shot', help: 'One team ball, partners take turns hitting it. One score per team on the card, off the team handicap (50% of the two added); the higher team gets the difference.' },
];

type Props = { eventId: string; settings: MgSettings; teams: MgTeam[]; matchCount: number; leaders: { flight: string; teamId: string | null }[] };

const btn = (on: boolean) => `h-11 rounded border font-bold ${on ? 'border-green-800 bg-green-700 text-white' : 'border-gray-300 text-gray-800'}`;
const go = 'min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50';

/** Admin: member/guest settings, team flights, the round-robin schedule and the shoot-out winner. */
export default function MemberGuestAdmin({ eventId, settings, teams, matchCount, leaders }: Props) {
  const router = useRouter();
  const [holes, setHoles] = useState<6 | 9 | 18 | null>(settings.holes);
  const [format, setFormat] = useState<MgFormat>(settings.format);
  const [flights, setFlights] = useState<Record<string, string | null>>(() => Object.fromEntries(teams.map((t) => [t.id, t.flight])));
  const [count, setCount] = useState(2);
  const [winner, setWinner] = useState(settings.winnerTeamId ?? '');
  const [msg, setMsg] = useState<Record<string, string | null>>({});
  const [pending, start] = useTransition();
  const run = (key: string, f: () => Promise<{ ok: boolean; error?: string }>, ok = 'Saved') =>
    start(async () => {
      setMsg((m) => ({ ...m, [key]: null }));
      const r = await f();
      setMsg((m) => ({ ...m, [key]: r.ok ? ok : r.error ?? 'Not saved' }));
      if (r.ok) router.refresh();
    });
  const status = (key: string) => msg[key] && <p role="status" className="text-sm font-semibold text-gray-800">{msg[key]}</p>;
  const nameOf = new Map(teams.map((t) => [t.id, t.name]));

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded border p-3" aria-labelledby="mg-set">
        <h2 id="mg-set" className="text-lg font-bold">Matches</h2>
        <p className="text-sm text-gray-600">Teams of two play a round-robin inside their flight. A win is 1 point, a halve ½.</p>
        <div className="grid grid-cols-4 gap-1" role="group" aria-label="Match length">
          <button type="button" aria-pressed={holes === null} onClick={() => setHoles(null)} className={btn(holes === null)}>Off</button>
          {([6, 9, 18] as const).map((h) => (
            <button key={h} type="button" aria-pressed={holes === h} onClick={() => setHoles(h)} className={btn(holes === h)}>{h} holes</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1" role="group" aria-label="How a hole is won">
          {FORMATS.map((f) => (
            <button key={f.value} type="button" aria-pressed={format === f.value} onClick={() => setFormat(f.value)} className={btn(format === f.value)}>{f.label}</button>
          ))}
        </div>
        <p className="text-sm text-gray-600">{FORMATS.find((f) => f.value === format)?.help}</p>
        <div className="flex items-center gap-3">
          <button type="button" disabled={pending} onClick={() => run('set', () => setMemberGuest(eventId, { holes, format }))} className={go}>Save matches</button>
          {status('set')}
        </div>
      </section>

      <section className="space-y-3 rounded border p-3" aria-labelledby="mg-flights">
        <h2 id="mg-flights" className="text-lg font-bold">Flights</h2>
        {teams.length === 0 ? <p className="text-sm text-gray-600">Make the teams first (guests can be added by name on the Players page).</p> : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">By team handicap into</span>
              <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="Number of flights" className="h-11 rounded border border-gray-300 px-2">
                {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} flight{n === 1 ? '' : 's'}</option>)}
              </select>
              <button type="button" disabled={pending} onClick={() => start(async () => {
                const r = await setTeamFlights(eventId, { auto: count });
                if (r.ok) setFlights(r.data);
                setMsg((m) => ({ ...m, fl: r.ok ? 'Flights set' : r.error }));
                if (r.ok) router.refresh();
              })} className={go}>Set flights</button>
            </div>
            <ul className="divide-y">
              {[...teams].sort((a, b) => (a.hcp ?? 999) - (b.hcp ?? 999)).map((t) => (
                <li key={t.id} className="flex min-h-[52px] items-center justify-between gap-2 py-1">
                  <span className="min-w-0">
                    <span className="font-semibold">{t.name}</span>
                    <span className="block text-sm text-gray-600">{t.members.join(' & ')} · team hcp {t.hcp ?? '—'}</span>
                  </span>
                  <select value={flights[t.id] ?? ''} onChange={(e) => setFlights({ ...flights, [t.id]: e.target.value || null })} aria-label={`Flight for ${t.name}`} className="h-11 rounded border border-gray-300 px-2">
                    <option value="">—</option>
                    {['A', 'B', 'C', 'D'].map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-3">
              <button type="button" disabled={pending} onClick={() => run('fl', () => setTeamFlights(eventId, flights))} className={go}>Save flights</button>
              {status('fl')}
            </div>
          </>
        )}
      </section>

      <section className="space-y-3 rounded border p-3" aria-labelledby="mg-sched">
        <h2 id="mg-sched" className="text-lg font-bold">Schedule</h2>
        <p className="text-sm text-gray-600">{matchCount ? `${matchCount} matches scheduled. Making it again replaces them (do it before play starts).` : 'Every team plays every other team in its flight once, filling the rounds in order.'}</p>
        <div className="flex items-center gap-3">
          <button type="button" disabled={pending || !settings.holes} onClick={() => start(async () => {
            const r = await makeSchedule(eventId);
            setMsg((m) => ({ ...m, sc: r.ok ? `${r.data.matches} matches made${r.data.unplaced ? ` · ${r.data.unplaced} did not fit: add a round or shorten the matches` : ''}` : r.error }));
            if (r.ok) router.refresh();
          })} className={go}>{matchCount ? 'Make the schedule again' : 'Make the schedule'}</button>
          {status('sc')}
        </div>
      </section>

      <section className="space-y-3 rounded border p-3" aria-labelledby="mg-win">
        <h2 id="mg-win" className="text-lg font-bold">Shoot-out winner</h2>
        <p className="text-sm text-gray-600">Flight leaders now: {leaders.map((l) => `${l.flight}: ${l.teamId ? nameOf.get(l.teamId) : '—'}`).join(' · ') || '—'}</p>
        <select value={winner} onChange={(e) => setWinner(e.target.value)} aria-label="Overall winner" className="h-11 w-full rounded border border-gray-300 px-2">
          <option value="">Not decided</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <div className="flex items-center gap-3">
          <button type="button" disabled={pending} onClick={() => run('win', () => setMgWinner(eventId, winner || null))} className={go}>Save winner</button>
          {status('win')}
        </div>
      </section>
    </div>
  );
}
