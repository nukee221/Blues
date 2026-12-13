import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTourPlayer } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeeInfo } from '@/lib/courses';
import { centralInputToIso, TOUR_TZ } from '@/lib/time';
import { hm, pacePosition, type PaceResult, type PaceStatus } from '@/lib/pace';
import LiveRefresh from '@/components/LiveRefresh';
import PaceTarget from '@/components/PaceTarget';
import { getT } from '@/lib/i18nServer';
import type { T } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

const COLOR: Record<PaceStatus, string> = {
  waiting: 'bg-silver-400 text-navy-950',
  on_pace: 'bg-green-500 text-navy-950',
  behind: 'bg-amber-400 text-navy-950',
  slow: 'bg-red-500 text-white',
  done: 'bg-white/20 text-white',
};

const short = (t: string | null) => {
  const m = t?.match(/^(\d{2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]}`;
};

function statusText(r: PaceResult, t: T): string {
  if (r.status === 'waiting') return t('Not started');
  if (r.status === 'done') return r.elapsed !== null ? t('Finished in {time}', { time: hm(r.elapsed) }) : t('Finished');
  const where = r.onHole ? t('On {hole} · thru {n}', { hole: r.onHole, n: r.thru }) : t('Thru {n}', { n: r.thru });
  return `${where} · ${r.behind < 5 ? t('on pace') : t('{n} min behind', { n: r.behind })}`;
}

/** Live pace of play: each group on a course strip, coloured by how far behind its target it is. */
export default async function PacePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ round?: string }> }) {
  const t = await getT();
  const { player } = await requireTourPlayer();
  const { id } = await params;
  const { round: roundParam } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createServerClient();
  const { data: event } = await supabase.from('events').select('id, name, status, rounds(id, round_number, play_date, tee_id, cancelled_at)').eq('id', id).maybeSingle();
  if (!event) notFound();
  const { data: paceRow } = await supabase.from('events').select('pace_minutes').eq('id', id).maybeSingle();
  const paceMinutes = Number(paceRow?.pace_minutes ?? 255);
  const rounds = ((event.rounds ?? []) as { id: string; round_number: number; play_date: string | null; tee_id: string | null; cancelled_at: string | null }[])
    .filter((r) => !r.cancelled_at && r.tee_id)
    .sort((a, b) => a.round_number - b.round_number);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TOUR_TZ }).format(new Date());
  const round = rounds.find((r) => String(r.round_number) === roundParam) ?? rounds.find((r) => r.play_date === today) ?? [...rounds].reverse().find((r) => !r.play_date || r.play_date <= today) ?? rounds[0];
  const back = <Link href={`/events/${id}`} className="inline-flex min-h-[44px] items-center text-silver-300">← {event.name}</Link>;
  if (!round) return <div className="space-y-4">{back}<p>{t("No rounds yet.")}</p></div>;

  const admin = createAdminClient();
  const [tee, { data: groups }] = await Promise.all([
    getTeeInfo(round.tee_id!, admin),
    admin.from('groups').select('id, tee_time, start_hole, play_date, group_players(player_id, withdrawn)').eq('round_id', round.id).order('tee_time'),
  ]);
  const gs = (groups ?? []) as { id: string; tee_time: string | null; start_hole: number; play_date: string | null; group_players: { player_id: string; withdrawn: boolean | null }[] }[];
  const pids = [...new Set(gs.flatMap((g) => g.group_players.map((m) => m.player_id)))];
  const [{ data: ppl }, scoreLists] = await Promise.all([
    pids.length ? admin.from('public_players').select('id, name').in('id', pids) : Promise.resolve({ data: [] }),
    Promise.all(gs.map(async (g) => (await admin.from('scores').select('player_id, hole, gross, created_at, client_ts').eq('group_id', g.id)).data ?? [])),
  ]);
  const nameOf = new Map(((ppl ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const holes = tee.holes.map((h) => h.number);
  const now = Date.now();
  const rows = gs.map((g, i) => {
    const scores = scoreLists[i] as { player_id: string; hole: number; gross: number | null; created_at: string; client_ts: string | null }[];
    // A hole is finished once everyone who is keeping a score has one on it (a one-ball team card has blank partners).
    const active = g.group_players.filter((m) => !m.withdrawn).map((m) => m.player_id);
    const scoring = active.filter((pid) => scores.some((s) => s.player_id === pid && s.gross != null));
    const doneAt = new Map<number, number>();
    for (const h of holes) {
      const on = scores.filter((s) => s.hole === h && s.gross != null);
      if (scoring.length && scoring.every((pid) => on.some((s) => s.player_id === pid))) {
        doneAt.set(h, Math.max(...on.map((s) => {
          const c = s.client_ts ? Date.parse(s.client_ts) : NaN;
          return Number.isFinite(c) && c <= now ? c : Date.parse(s.created_at);
        })));
      }
    }
    const start = Math.max(0, holes.indexOf(g.start_hole));
    const order = holes.map((_, k) => holes[(start + k) % holes.length]!);
    const date = g.play_date ?? round.play_date;
    const tm = g.tee_time?.match(/^(\d{2}):(\d{2})/);
    const iso = date && tm ? centralInputToIso(`${date}T${tm[1]}:${tm[2]}`) : '';
    const pace = pacePosition({ teeMs: iso ? Date.parse(iso) : null, order, paceMinutes, doneAt, now });
    const names = active.map((pid) => (nameOf.get(pid) ?? 'Player').split(' ').slice(-1)[0]).join(', ');
    return { id: g.id, label: short(g.tee_time) ?? `Group ${i + 1}`, startHole: g.start_hole, names, mine: active.includes(player.id), pace };
  });
  const onHole = (h: number) => rows.filter((r) => r.pace.onHole === h);
  const counts = (s: PaceStatus[]) => rows.filter((r) => s.includes(r.pace.status)).length;

  return (
    <div className="space-y-4">
      <LiveRefresh seconds={30} />
      {back}
      <div>
        <p className="eyebrow text-xs text-gold-400">Pace of play · Round {round.round_number}</p>
        <h1 className="display text-3xl">{event.name}</h1>
        <p className="text-sm text-silver-300">Target {hm(paceMinutes)} for 18 · {hm(Math.round(paceMinutes / 18))} a hole · updates every 30 s</p>
      </div>
      {rounds.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {rounds.map((r) => (
            <Link key={r.id} href={`/events/${id}/pace?round=${r.round_number}`} aria-current={r.id === round.id ? 'page' : undefined}
              className={`min-h-[44px] rounded-lg border-2 px-3 py-2 font-semibold ${r.id === round.id ? 'border-gold-400 text-gold-400' : 'border-white/25'}`}>Round {r.round_number}</Link>
          ))}
        </div>
      )}
      {player.is_commissioner && <PaceTarget eventId={id} minutes={paceMinutes} />}
      <p className="text-sm">
        <span className="font-semibold text-green-400">{counts(['on_pace'])} on pace</span> · <span className="font-semibold text-amber-300">{counts(['behind'])} behind</span> · <span className="font-semibold text-red-400">{counts(['slow'])} slow</span> · {counts(['done'])} finished · {counts(['waiting'])} not started
      </p>
      <section aria-label={t("Course map")} className="grid grid-cols-6 gap-1.5">
        {tee.holes.map((h) => (
          <div key={h.number} className="min-h-[72px] rounded-lg border border-white/15 bg-navy-800 p-1" aria-label={`Hole ${h.number}`}>
            <p className="flex items-baseline justify-between text-xs text-silver-400"><span className="display text-base text-white">{h.number}</span><span>P{h.par}</span></p>
            <div className="mt-1 flex flex-col gap-1">
              {onHole(h.number).map((r) => (
                <span key={r.id} className={`rounded px-1 text-center text-xs font-bold ${COLOR[r.pace.status]} ${r.mine ? 'ring-2 ring-gold-400' : ''}`}>{r.label}</span>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section aria-label={t("Groups")}>
        <ul className="divide-y divide-white/10">
          {rows.map((r) => (
            <li key={r.id} className="flex min-h-[56px] items-center gap-3 py-2">
              <span className={`w-14 shrink-0 rounded px-1 py-1 text-center text-sm font-bold ${COLOR[r.pace.status]}`}>{r.label}</span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{r.names}{r.startHole !== 1 ? ` · starts ${r.startHole}` : ''}</span>
                <span className="block text-sm text-silver-300">{statusText(r.pace, t)}</span>
              </span>
            </li>
          ))}
        </ul>
        {rows.length === 0 && <p className="text-silver-300">{t("No groups for this round yet.")}</p>}
      </section>
    </div>
  );
}
