'use client';
import { DEFAULT_QUOTA, DEFAULT_STABLEFORD, DEFAULT_TEAM_HCP, type StablefordTable } from '@hgt/scoring';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { saveEvent } from '@/actions/events';
import { centralInputToIso, isoToCentralInput } from '@/lib/time';
import { eventSchema, type EventInput } from '@/lib/eventSchema';
import { EVENT_TYPES } from '@/lib/eventStatus';
import EventStatusButtons from '@/components/EventStatusButtons';
import type { EventStatus } from '@/lib/eventStatus';

export type EventFormValue = EventInput;

const POINT_ROWS: { key: keyof StablefordTable; label: string }[] = [
  { key: 'albatross', label: 'Albatross' },
  { key: 'eagle', label: 'Eagle' },
  { key: 'birdie', label: 'Birdie' },
  { key: 'par', label: 'Par' },
  { key: 'bogey', label: 'Bogey' },
  { key: 'double', label: 'Double bogey' },
  { key: 'worse', label: 'Triple or worse' },
];
export type SeasonOption = { id: string; year: number };
export type TeeOption = { id: string; label: string };

const input = 'min-h-[44px] w-full rounded border px-3 text-base';

export default function EventForm({
  initial,
  status,
  seasons,
  tees,
  players = [],
}: {
  initial: EventFormValue;
  status?: EventStatus;
  seasons: SeasonOption[];
  tees: TeeOption[];
  /** The roster (Ryder Cup captains). */
  players?: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [ev, setEv] = useState<EventFormValue>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, start] = useTransition();
  /** Fields the server says change recorded results; set while the confirm step is showing. */
  const [confirmFields, setConfirmFields] = useState<string[] | null>(null);
  const [recalcSeason, setRecalcSeason] = useState<string | null>(null);
  const set = (patch: Partial<EventFormValue>) => {
    setConfirmFields(null);
    setEv((e) => ({ ...e, ...patch }));
  };
  const setRound = (i: number, patch: Partial<EventFormValue['rounds'][number]>) => {
    setConfirmFields(null);
    setEv((e) => ({ ...e, rounds: e.rounds.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  };

  function submit(confirmResultsChange = false) {
    const parsed = eventSchema.safeParse(ev);
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((is) => is.message));
      return;
    }
    setErrors([]);
    setRecalcSeason(null);
    start(async () => {
      try {
        const result = await saveEvent(confirmResultsChange ? { ...parsed.data, confirmResultsChange: true } : parsed.data);
        if (!result.ok) {
          if (result.code === 'needs_confirm') {
            setConfirmFields(result.fields ?? []);
            return;
          }
          setConfirmFields(null);
          setErrors([result.error]);
          return;
        }
        setConfirmFields(null);
        if (confirmResultsChange && status === 'final') setRecalcSeason(parsed.data.seasonId);
        const { id } = result.data;
        setEv((e) => ({ ...e, id }));
        router.replace(`/admin/events/${id}`);
        router.refresh();
      } catch (e) {
        setErrors([e instanceof Error ? e.message : 'Save failed']);
      }
    });
  }

  return (
    <div id="event-form" className="space-y-6">
      <h1 className="text-2xl font-bold">{ev.id ? 'Edit event' : 'New event'}</h1>
      {!ev.id && (
        <p className="rounded bg-gray-50 p-3 text-sm text-gray-700">
          Team event? Choose <strong>Teams</strong> below. Once players have signed up, open <strong>Make the teams</strong> on the event&apos;s page.
        </p>
      )}
      {ev.id && status && (
        <section id="event-status" className="scroll-mt-20 space-y-2 rounded border p-3">
          <div className="text-sm">Status: <span className="font-semibold">{status.replace('_', ' ')}</span></div>
          <EventStatusButtons eventId={ev.id} status={status} />
        </section>
      )}

      <Fold folded={!!ev.id}>

      <label className="block">
        <span className="text-sm font-medium">Event name</span>
        <input className={input} value={ev.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Season</span>
        <select className={input} value={ev.seasonId} onChange={(e) => set({ seasonId: e.target.value })}>
          <option value="">Choose season</option>
          {seasons.map((s) => <option key={s.id} value={s.id}>{s.year}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-sm font-medium">Event type</span>
          <select className={input} value={ev.eventType} onChange={(e) => set({ eventType: e.target.value as EventFormValue['eventType'] })}>
            {EVENT_TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Format</span>
          <select className={input} value={ev.format} onChange={(e) => {
            const format = e.target.value as EventFormValue['format'];
            if (format === 'ryder_cup') {
              // Red v Blue, gross, one round: the other team and scoring settings do not apply.
              set({
                format, eventType: 'ryder_cup', handicapMode: 'gross', teamSize: null, partnerChoice: false, teamMatch: null, teamHcp: null,
                scoring: 'strokes', stablefordPoints: null, bracketType: 'single', podAdvance: null,
                ryderCup: ev.ryderCup ?? { redCaptain: null, blueCaptain: null, firstPick: 'red', pointsPerPoint: NaN, winnerBonus: NaN },
              });
              return;
            }
            // Keep a team event a team event when the format changes.
            const teams = ev.teamSize != null;
            set({
              format,
              ryderCup: null,
              ...(ev.format === 'ryder_cup' ? { eventType: 'regular' as const } : {}),
              ...(teams && format === 'match_play' && !ev.teamMatch ? { teamMatch: 'best_ball' as const } : {}),
              ...(teams && format === 'stroke' && ev.scoring !== 'best_ball' && ev.scoring !== 'shamble' ? { scoring: 'best_ball' as const, stablefordPoints: null } : {}),
            });
          }}>
            <option value="stroke">Stroke</option>
            <option value="match_play">Match play</option>
            <option value="ryder_cup">Ryder Cup 6-6-6</option>
          </select>
        </label>
        {ev.format !== 'ryder_cup' && (
        <label className="block">
          <span className="text-sm font-medium">Individual or teams</span>
          <select className={input} value={ev.teamSize == null ? 'individual' : 'teams'}
            onChange={(e) => {
              if (e.target.value === 'teams') {
                set({
                  teamSize: ev.teamSize ?? 2,
                  ...(ev.format === 'stroke' && ev.scoring !== 'best_ball' && ev.scoring !== 'shamble' ? { scoring: 'best_ball' as const, stablefordPoints: null } : {}),
                  ...(ev.format === 'match_play' && !ev.teamMatch ? { teamMatch: 'best_ball' as const, bracketType: 'single' as const, podAdvance: null } : {}),
                });
              } else {
                set({
                  teamSize: null, partnerChoice: false, teamMatch: null, teamHcp: null,
                  ...(ev.scoring === 'best_ball' || ev.scoring === 'shamble' ? { scoring: 'strokes' as const, stablefordPoints: null } : {}),
                });
              }
            }}>
            <option value="individual">Individual</option>
            <option value="teams">Teams</option>
          </select>
        </label>
        )}
        {ev.teamSize != null && (
          <label className="block">
            <span className="text-sm font-medium">Players per team</span>
            <select className={input} value={ev.teamSize} onChange={(e) => set({ teamSize: Number(e.target.value) as 2 | 3 | 4 })}>
              <option value={2}>2</option>
              <option value={3}>3</option>
              <option value={4}>4</option>
            </select>
          </label>
        )}
        <label className="block">
          <span className="text-sm font-medium">Handicap mode</span>
          <select className={input} value={ev.handicapMode} onChange={(e) => set({ handicapMode: e.target.value as EventFormValue['handicapMode'] })}>
            <option value="net">Net</option>
            <option value="gross">Gross</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Allowance %</span>
          <input className={input} inputMode="numeric" value={Number.isNaN(ev.allowancePct) ? '' : ev.allowancePct}
            onChange={(e) => set({ allowancePct: e.target.value.trim() === '' ? NaN : Number(e.target.value) })} />
        </label>
        <label className="block">
          <span className="text-sm font-medium">Handicap basis</span>
          <select className={input} value={ev.handicapBasis ?? 'index'} onChange={(e) => set({ handicapBasis: e.target.value as 'index' | 'course' })}>
            <option value="index">Index</option>
            <option value="course">Course handicap</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Match strokes</span>
          <select className={input} value={ev.matchStrokes} onChange={(e) => set({ matchStrokes: e.target.value as EventFormValue['matchStrokes'] })}>
            <option value="full">Full</option>
            <option value="offLow">Off the low</option>
          </select>
        </label>
      </div>
      {ev.format === 'ryder_cup' && ev.ryderCup && (() => {
        const rc = ev.ryderCup!;
        const setRc = (patch: Partial<typeof rc>) => set({ ryderCup: { ...rc, ...patch } });
        const num = (v: number) => (Number.isNaN(v) ? '' : v);
        const captain = (key: 'redCaptain' | 'blueCaptain', label: string) => (
          <label className="block">
            <span className="text-sm font-medium">{label}</span>
            <select className={input} value={rc[key] ?? ''} onChange={(e) => setRc({ [key]: e.target.value || null })}>
              <option value="">Choose…</option>
              {players.map((p) => (
                <option key={p.id} value={p.id} disabled={(key === 'redCaptain' ? rc.blueCaptain : rc.redCaptain) === p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        );
        return (
          <section className="space-y-3 rounded border p-3" aria-labelledby="ryder-cup">
            <h2 id="ryder-cup" className="font-semibold">Ryder Cup: Red v Blue</h2>
            <p className="text-sm text-gray-600">Gross, one round. Each tee time is 2 v 2 for 4 points: best ball 1–6, modified alternate shot 7–12, two singles 13–18. The captains draft their teams in the app (snake order), then set lineups.</p>
            {captain('redCaptain', 'Red captain')}
            {captain('blueCaptain', 'Blue captain')}
            <label className="block">
              <span className="text-sm font-medium">First pick in the draft</span>
              <select className={input} value={rc.firstPick} onChange={(e) => setRc({ firstPick: e.target.value === 'blue' ? 'blue' : 'red' })}>
                <option value="red">Red</option>
                <option value="blue">Blue</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-sm font-medium">Season points per match point</span>
                <input className={input} inputMode="decimal" placeholder="e.g. 25" value={num(rc.pointsPerPoint)} onChange={(e) => setRc({ pointsPerPoint: e.target.value.trim() === '' ? NaN : Number(e.target.value) })} />
              </label>
              <label className="block">
                <span className="text-sm font-medium">Bonus for each winner</span>
                <input className={input} inputMode="decimal" placeholder="e.g. 50" value={num(rc.winnerBonus)} onChange={(e) => setRc({ winnerBonus: e.target.value.trim() === '' ? NaN : Number(e.target.value) })} />
              </label>
            </div>
            <p className="text-sm text-gray-600">Each player gets the per-point amount for every point they win (a halved segment is ½), plus the bonus if their team wins the cup.</p>
          </section>
        );
      })()}
      {ev.teamSize != null && (
        <label className="flex min-h-[44px] items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={ev.partnerChoice ?? false} onChange={(e) => set({ partnerChoice: e.target.checked })} />
          <span>Let players pick their partner when they sign up</span>
        </label>
      )}
      {ev.format === 'stroke' && (
        <section className="space-y-3 rounded border p-3">
          <label className="block">
            <span className="text-sm font-medium">Scoring</span>
            <select className={input} value={ev.scoring ?? 'strokes'}
              onChange={(e) => {
                const scoring = e.target.value as 'strokes' | 'stableford' | 'quota' | 'best_ball' | 'shamble';
                set({ scoring, stablefordPoints: scoring === 'stableford' || scoring === 'shamble' ? DEFAULT_STABLEFORD : scoring === 'quota' ? DEFAULT_QUOTA : null });
              }}>
              {ev.teamSize == null ? (
                <>
                  <option value="strokes">Stroke play (fewest strokes)</option>
                  <option value="stableford">Stableford (most points)</option>
                  <option value="quota">Quota (points vs 36 − handicap)</option>
                </>
              ) : (
                <>
                  <option value="best_ball">Best ball (fewest strokes)</option>
                  <option value="shamble">Shamble (Stableford points)</option>
                </>
              )}
            </select>
          </label>
          {(ev.scoring === 'stableford' || ev.scoring === 'quota' || ev.scoring === 'shamble') && (
            <div className="space-y-2">
              <p className="text-sm text-gray-600">
                {ev.scoring === 'quota'
                  ? 'Points for each gross result on a hole. Each player’s quota is 36 minus their playing handicap (allowance % applies); the result is points minus quota.'
                  : `Points for each ${ev.handicapMode === 'net' ? `net (at ${Number.isNaN(ev.allowancePct) ? '' : ev.allowancePct}% of handicap)` : 'gross'} result on a hole.`}
              </p>
              <div className="divide-y rounded border">
                {POINT_ROWS.map(({ key, label }) => (
                  <label key={key} className="flex min-h-[52px] items-center justify-between gap-3 px-3 text-sm">
                    <span>{label}</span>
                    <input className="min-h-[44px] w-20 shrink-0 rounded border px-3 text-right text-base" inputMode="numeric" aria-label={`${label} points`}
                      value={Number.isNaN(ev.stablefordPoints?.[key]) ? '' : (ev.stablefordPoints?.[key] ?? (ev.scoring === 'quota' ? DEFAULT_QUOTA : DEFAULT_STABLEFORD)[key])}
                      onChange={(e) => set({ stablefordPoints: { ...(ev.stablefordPoints ?? (ev.scoring === 'quota' ? DEFAULT_QUOTA : DEFAULT_STABLEFORD)), [key]: e.target.value.trim() === '' ? NaN : Number(e.target.value) } })} />
                  </label>
                ))}
              </div>
            </div>
          )}
          {(ev.scoring === 'best_ball' || ev.scoring === 'shamble') && (
            <div className="space-y-3">
              <p className="text-sm text-gray-600">
                Make the teams with “Make the teams” on the event’s page once players sign up. {ev.scoring === 'shamble'
                  ? `On each hole the team’s best ${ev.scoresPerHole === 2 ? 'two players’ points count' : 'player’s points count'}; most points wins.`
                  : <>On each hole the team’s best {ev.handicapMode === 'net' ? 'net' : 'gross'} score{ev.scoresPerHole === 2 ? 's count' : ' counts'}.</>}
              </p>
              <label className="block">
                <span className="text-sm font-medium">Scores that count on each hole</span>
                <select className={input} value={ev.scoresPerHole ?? 1} onChange={(e) => set({ scoresPerHole: Number(e.target.value) === 2 ? 2 : 1 })}>
                  <option value={1}>1 (the best score)</option>
                  <option value={2}>2 (the two best scores)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-sm font-medium">Season points for each player</span>
                <select className={input} value={ev.teamPoints ?? 'average'} onChange={(e) => set({ teamPoints: e.target.value === 'full' || e.target.value === 'winners_share' ? e.target.value : 'average' })}>
                  <option value="average">Average of the places the team covers</option>
                  <option value="full">The team place’s full points</option>
                  <option value="winners_share">Winners share 1st and 2nd; other teams full points</option>
                </select>
              </label>
              <p className="text-sm text-gray-600">
                {(ev.teamPoints ?? 'average') === 'average'
                  ? 'Example: a team of 2 that wins covers 1st and 2nd, so each player gets the average of those points. Tied teams share the places they cover.'
                  : ev.teamPoints === 'winners_share'
                    ? 'Example: the winning team’s players each get the average of 1st and 2nd; the team in 2nd gets 2nd-place points for each player, and so on.'
                    : 'Example: a team that wins gets 1st-place points for each player. Tied teams share the team places they cover.'}
              </p>
            </div>
          )}
        </section>
      )}
      {ev.format === 'match_play' && (
        <section className="space-y-3 rounded border p-3">
          {ev.teamSize != null && (
            <label className="block">
              <span className="text-sm font-medium">Team format</span>
              <select className={input} value={ev.teamMatch ?? 'best_ball'} onChange={(e) => {
                const teamMatch = e.target.value as 'best_ball' | 'scramble' | 'alt_shot';
                set({ teamMatch, teamHcp: teamMatch === 'scramble' || teamMatch === 'alt_shot' ? DEFAULT_TEAM_HCP[teamMatch] : null });
              }}>
                <option value="best_ball">Best ball</option>
                <option value="scramble">Scramble</option>
                <option value="alt_shot">Alternate shot</option>
              </select>
            </label>
          )}
          {!ev.teamMatch && (
            <>
              <label className="block">
                <span className="text-sm font-medium">Bracket</span>
                <select className={input} value={ev.bracketType ?? 'single'} onChange={(e) => set({ bracketType: e.target.value === 'pods' ? 'pods' : 'single', podAdvance: e.target.value === 'pods' ? (ev.podAdvance ?? 7) : null })}>
                  <option value="single">Stroke play-in, then bracket</option>
                  <option value="pods">Pods (round robin), then knockout</option>
                </select>
              </label>
              {ev.bracketType === 'pods' && (
                <label className="block">
                  <span className="text-sm font-medium">Players advancing to the knockout</span>
                  <input className={input} inputMode="numeric" value={ev.podAdvance == null || Number.isNaN(ev.podAdvance) ? '' : ev.podAdvance}
                    onChange={(e) => set({ podAdvance: e.target.value.trim() === '' ? NaN : Number(e.target.value) })} />
                  <span className="mt-1 block text-sm text-gray-600">Pods are drawn on the event’s Pods page once registration closes (any number of pods, any size). Win 1, halve ½. Two tied players are split by their head-to-head match; other ties are the commissioner’s call. Top seeds get the byes.</span>
                </label>
              )}
            </>
          )}
          {ev.teamMatch && (
            <>
              <p className="text-sm text-gray-600">No play-in: make the teams on the event’s Teams page, then draw the bracket from them.</p>
              {(ev.teamMatch === 'scramble' || ev.teamMatch === 'alt_shot') && (() => {
                const rule = ev.teamHcp ?? DEFAULT_TEAM_HCP[ev.teamMatch];
                const pct = (key: 'pct1' | 'pct2', label: string) => (
                  <label className="block">
                    <span className="text-sm font-medium">{label}</span>
                    <input className={input} inputMode="numeric" value={Number.isNaN(rule[key]) ? '' : rule[key]}
                      onChange={(e) => set({ teamHcp: { ...rule, [key]: e.target.value.trim() === '' ? NaN : Number(e.target.value) } })} />
                  </label>
                );
                return (
                  <div className="space-y-3">
                    <label className="block">
                      <span className="text-sm font-medium">Team handicap</span>
                      <select className={input} value={rule.method}
                        onChange={(e) => {
                          const method = e.target.value as 'low_high' | 'average' | 'combined' | 'gross';
                          const d = { low_high: { pct1: 35, pct2: 15 }, average: { pct1: 50, pct2: 0 }, combined: { pct1: 50, pct2: 0 }, gross: { pct1: 0, pct2: 0 } }[method];
                          set({ teamHcp: { method, ...d } });
                        }}>
                        <option value="low_high">Lower % + higher %</option>
                        <option value="average">Average × %</option>
                        <option value="combined">Added together × %</option>
                        <option value="gross">Gross (no strokes)</option>
                      </select>
                    </label>
                    {rule.method === 'low_high' && (
                      <div className="grid grid-cols-2 gap-3">
                        {pct('pct1', 'Lower handicap %')}
                        {pct('pct2', 'Higher handicap %')}
                      </div>
                    )}
                    {(rule.method === 'average' || rule.method === 'combined') && pct('pct1', 'Percent')}
                    <p className="text-sm text-gray-600">
                      One score per team on each hole. Works from each player’s playing handicap (the Allowance % above applies first, so 100% is usual).
                      Strokes between the teams follow Match strokes (Full or Off the low).
                    </p>
                  </div>
                );
              })()}
              <label className="block">
                <span className="text-sm font-medium">Season points for each player</span>
                <select className={input} value={ev.teamPoints ?? 'average'} onChange={(e) => set({ teamPoints: e.target.value === 'full' || e.target.value === 'winners_share' ? e.target.value : 'average' })}>
                  <option value="average">Average of the places the team covers</option>
                  <option value="full">The team place’s full points</option>
                  <option value="winners_share">Winners share 1st and 2nd; other teams full points</option>
                </select>
              </label>
            </>
          )}
        </section>
      )}
      <label className="block">
        <span className="text-sm font-medium">Field limit</span>
        <input className={input} inputMode="numeric" placeholder="No limit" value={ev.fieldLimit == null || Number.isNaN(ev.fieldLimit) ? '' : ev.fieldLimit}
          onChange={(e) => set({ fieldLimit: e.target.value.trim() === '' ? null : Number(e.target.value) })} />
        <span className="mt-1 block text-sm text-gray-600">Once the field is full, players join the waitlist. While registration is open, when someone withdraws the first on the waitlist moves up and gets an email. Leave blank for no limit.</span>
      </label>
      <div className="space-y-2">
        <label className="block">
          <span className="text-sm font-medium">Max score per hole</span>
          <select className={input} aria-label="Max score per hole" value={ev.maxScore?.kind ?? ''}
            onChange={(e) => {
              const k = e.target.value;
              set({ maxScore: k === '' ? null : { kind: k as 'fixed' | 'gross' | 'net', value: k === 'fixed' ? (ev.maxScore?.kind === 'fixed' ? ev.maxScore.value : 10) : (ev.maxScore && ev.maxScore.kind !== 'fixed' ? ev.maxScore.value : 2) } });
            }}>
            <option value="">No max</option>
            <option value="fixed">A number (e.g. 10)</option>
            <option value="gross">Over par, gross (e.g. double bogey)</option>
            <option value="net">Over par, net (e.g. net double bogey)</option>
          </select>
        </label>
        {ev.maxScore?.kind === 'fixed' && (
          <label className="block">
            <span className="text-sm font-medium">Most strokes on any hole</span>
            <input className={input} inputMode="numeric" aria-label="Max strokes" value={String(ev.maxScore.value)}
              onChange={(e) => set({ maxScore: { kind: 'fixed', value: Number(e.target.value) || 0 } })} />
          </label>
        )}
        {ev.maxScore && ev.maxScore.kind !== 'fixed' && (
          <label className="block">
            <span className="text-sm font-medium">How far over par</span>
            <select className={input} aria-label="Over par" value={ev.maxScore.value} onChange={(e) => set({ maxScore: { kind: ev.maxScore!.kind, value: Number(e.target.value) } })}>
              {[[1, 'Bogey (+1)'], [2, 'Double bogey (+2)'], [3, 'Triple bogey (+3)'], [4, 'Quadruple bogey (+4)'], [5, 'Par + 5'], [6, 'Par + 6']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        )}
        <span className="block text-sm text-gray-600">
          {ev.maxScore?.kind === 'net'
            ? 'Net: the player’s handicap strokes on the hole are added (a 1-stroke hole with net double bogey allows par + 3).'
            : 'The phone scorecard stops at the max, and the score sheet will not take more.'}
        </span>
      </div>
      <label className="block">
        <span className="text-sm font-medium">Club limit</span>
        <select className={input} value={ev.clubLimit ?? ''} onChange={(e) => set({ clubLimit: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">No limit</option>
          {[3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>{n} clubs ({n}-club event)</option>
          ))}
        </select>
        <span className="mt-1 block text-sm text-gray-600">An honor rule shown on the event page, tee sheet, tee-sheet email and scorecard. For a forward-tee event, pick the forward tees for each round below.</span>
      </label>
      <label className="block">
        <span className="text-sm font-medium">Registration deadline (Central time)</span>
        <input type="datetime-local" className={input}
          value={ev.registrationDeadline ? isoToCentralInput(ev.registrationDeadline) : ''}
          onChange={(e) => set({ registrationDeadline: e.target.value ? centralInputToIso(e.target.value) : '' })} />
      </label>

      {ev.rounds.map((r, i) => (
        <section key={i} id={i === 0 ? 'event-rounds' : undefined} className="scroll-mt-20 space-y-3 rounded border p-3">
          <div className="font-semibold">
            Round {r.roundNumber}
            {ev.format === 'match_play' && r.roundNumber === 1 && <span className="ml-2 text-sm font-normal text-gray-600">(stroke play-in)</span>}
          </div>
          <label className="block">
            <span className="text-sm font-medium">Tee</span>
            <select className={input} value={r.teeId} onChange={(e) => setRound(i, { teeId: e.target.value })}>
              <option value="">Choose tee</option>
              {tees.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium">Play date</span>
            <input type="date" className={input} value={r.playDate ?? ''} onChange={(e) => setRound(i, { playDate: e.target.value || null })} />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Kind</span>
            <select className={input} value={ev.format === 'match_play' && r.roundNumber === 1 ? 'stroke' : r.kind}
              disabled={ev.format === 'match_play' && r.roundNumber === 1}
              onChange={(e) => setRound(i, { kind: e.target.value as 'stroke' | 'match' })}>
              <option value="stroke">Stroke</option>
              <option value="match">Match</option>
            </select>
          </label>
        </section>
      ))}
      <button type="button" className="min-h-[44px] w-full rounded border px-4 font-semibold"
        onClick={() => setEv((e) => ({
          ...e,
          rounds: [...e.rounds, { roundNumber: Math.max(0, ...e.rounds.map((r) => r.roundNumber)) + 1, teeId: '', playDate: null, kind: e.format === 'match_play' ? 'match' : 'stroke' }],
        }))}>
        Add round
      </button>

      {errors.length > 0 && (
        <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-red-700">
          {errors.map((m, i) => <li key={i}>{m}</li>)}
        </ul>
      )}
      {confirmFields && (
        <section role="alertdialog" aria-label="Confirm results change" className="space-y-3 rounded border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            This changes results already recorded for this event (leaderboard, cut, match results, points). Handicaps already
            locked in on sent tee sheets stay as they were. Continue?
          </p>
          {confirmFields.length > 0 && <p>Changed: {confirmFields.join(', ')}.</p>}
          <div className="grid grid-cols-2 gap-3">
            <button type="button" disabled={pending} onClick={() => submit(true)}
              className="min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">
              Continue
            </button>
            <button type="button" disabled={pending} onClick={() => setConfirmFields(null)}
              className="min-h-[44px] rounded border px-4 font-semibold">
              Cancel
            </button>
          </div>
        </section>
      )}
      {recalcSeason && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm">
          Saved. Points already awarded for this event still use the old settings:{' '}
          <Link href={`/admin/seasons/${recalcSeason}/points`} className="font-semibold text-green-800 underline">Recalculate points</Link>
        </p>
      )}
      <button type="button" disabled={pending} onClick={() => submit()}
        className="min-h-[44px] w-full rounded bg-green-700 px-4 font-semibold text-white disabled:opacity-50">
        {pending ? 'Saving…' : 'Save event'}
      </button>
      </Fold>
    </div>
  );
}

/**
 * On an existing event the details form starts closed behind "Edit event details" (Stephen, 2026-12-14: the page was
 * about 11 phone screens long). The setup list's "Event details" link (#event-form) opens it. A new event shows it open.
 */
function Fold({ folded, children }: { folded: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const check = () => { if (window.location.hash === '#event-form') setOpen(true); };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);
  if (!folded) return <>{children}</>;
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="rounded border">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-3 font-semibold [&::-webkit-details-marker]:hidden">
        <span>Edit event details</span>
        <span aria-hidden="true">{open ? '▲ Close' : '▼ Open'}</span>
      </summary>
      <div className="space-y-6 p-3">{children}</div>
    </details>
  );
}
