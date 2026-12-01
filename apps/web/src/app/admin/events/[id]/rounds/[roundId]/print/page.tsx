import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeeInfo } from '@/lib/courses';
import { formatHandicap } from '@/lib/handicapFormat';
import { formatRoundDate, formatTeeTime } from '@/lib/time';
import { orderGroups } from '@/lib/teeSheetView';
import { checkInList, strokeDots, type PrintGroup } from '@/lib/printSheets';
import { clubRule } from '@/lib/clubRule';
import PrintButton from '@/components/PrintButton';

export const dynamic = 'force-dynamic';

type Sheet = 'tee' | 'cards' | 'checkin';
const SHEETS: { key: Sheet; label: string }[] = [
  { key: 'tee', label: 'Tee sheet' },
  { key: 'cards', label: 'Scorecards' },
  { key: 'checkin', label: 'Check-in list' },
];

/** Commissioner: printable tee sheet, one scorecard per group, and a check-in list for a round. */
export default async function PrintPage({ params, searchParams }: { params: Promise<{ id: string; roundId: string }>; searchParams: Promise<{ sheet?: string }> }) {
  await requireCommissioner();
  const { id, roundId } = await params;
  const { sheet: raw } = await searchParams;
  const sheet: Sheet = raw === 'cards' || raw === 'checkin' ? raw : 'tee';
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(id) || !uuid.test(roundId)) notFound();
  const admin = createAdminClient();
  const { data: round } = await admin.from('rounds').select('id, round_number, play_date, tee_id').eq('id', roundId).eq('event_id', id).maybeSingle();
  if (!round) notFound();
  const [{ data: event }, { data: groups }, tee, { data: teeRow }] = await Promise.all([
    admin.from('events').select('id, name, handicap_mode, club_limit').eq('id', id).single(),
    admin.from('groups').select('id, code, tee_time, start_hole').eq('round_id', roundId),
    getTeeInfo(round.tee_id, admin),
    admin.from('tees').select('name, courses(name)').eq('id', round.tee_id).maybeSingle(),
  ]);
  if (!event) notFound();
  const ordered = orderGroups((groups ?? []) as { id: string; code: string | null; tee_time: string | null; start_hole: number }[]);
  const gids = ordered.map((g) => g.id);
  const { data: members } = gids.length
    ? await admin.from('group_players').select('group_id, player_id, playing_handicap, withdrawn').in('group_id', gids)
    : { data: [] };
  const pids = [...new Set((members ?? []).map((m) => m.player_id as string))];
  const { data: people } = pids.length ? await admin.from('players').select('id, name').in('id', pids) : { data: [] };
  const nameOf = new Map((people ?? []).map((p) => [p.id as string, p.name as string]));
  const printGroups: PrintGroup[] = ordered.map((g, i) => ({
    label: `Group ${i + 1}`,
    teeTime: g.tee_time ? formatTeeTime(round.play_date, g.tee_time) : null,
    startHole: g.start_hole ?? 1,
    code: g.code,
    players: (members ?? [])
      .filter((m) => m.group_id === g.id && !m.withdrawn)
      .map((m) => ({ id: m.player_id as string, name: nameOf.get(m.player_id as string) ?? 'Player', playing: (m.playing_handicap as number | null) ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
  const gross = event.handicap_mode === 'gross';
  const course = [(teeRow?.courses as unknown as { name: string } | null)?.name, teeRow?.name ? `${teeRow.name} tees` : null].filter(Boolean).join(' · ');
  const rule = clubRule(event.club_limit as number | null);
  const heading = (
    <div className="mb-3">
      <h2 className="text-xl font-bold">{event.name} · Round {round.round_number}</h2>
      <p className="text-sm">{formatRoundDate(round.play_date)}{course ? ` · ${course}` : ''}{rule ? ` · ${rule}` : ''}</p>
    </div>
  );
  const hcp = (n: number | null) => (gross ? '' : n == null ? '–' : formatHandicap(n));
  const cell = 'border border-gray-400 px-1 py-1 text-center';

  return (
    <div className="space-y-4 text-black">
      <div className="no-print space-y-3">
        <Link href={`/admin/events/${id}/rounds/${roundId}`} className="inline-flex min-h-[44px] items-center text-green-800">
          ← Round {round.round_number} groups
        </Link>
        <h1 className="text-2xl font-bold">Print round {round.round_number}</h1>
        <nav aria-label="Print sheets" className="flex flex-wrap gap-2">
          {SHEETS.map((s) => (
            <Link key={s.key} href={`?sheet=${s.key}`} aria-current={s.key === sheet ? 'page' : undefined}
              className={`flex min-h-[44px] items-center rounded border-2 px-3 font-semibold ${s.key === sheet ? 'border-green-800 bg-green-800 text-white' : 'border-green-800 text-green-800'}`}>
              {s.label}
            </Link>
          ))}
        </nav>
        <PrintButton />
        <p className="text-sm text-gray-600">Prints on plain paper (or choose “Save as PDF”). Scorecards print one group per page; landscape fits best.</p>
      </div>

      {printGroups.length === 0 && <p>No groups yet.</p>}

      {sheet === 'tee' && printGroups.length > 0 && (
        <section className="print-page">
          {heading}
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-gray-100">
                <th className={`${cell} text-left`}>Group</th>
                <th className={cell}>Tee time</th>
                <th className={cell}>Start</th>
                <th className={`${cell} text-left`}>Players{gross ? '' : ' (playing handicap)'}</th>
              </tr>
            </thead>
            <tbody>
              {printGroups.map((g) => (
                <tr key={g.label}>
                  <td className={`${cell} text-left font-semibold`}>{g.label}</td>
                  <td className={cell}>{g.teeTime ?? 'TBD'}</td>
                  <td className={cell}>Hole {g.startHole}</td>
                  <td className={`${cell} text-left`}>{g.players.map((p) => `${p.name}${gross ? '' : ` (${hcp(p.playing)})`}`).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {sheet === 'cards' &&
        printGroups.map((g) => {
          const dots = strokeDots(g.players, tee.holes, gross);
          const front = tee.holes.filter((h) => h.number <= 9);
          const back = tee.holes.filter((h) => h.number > 9);
          return (
            <section key={g.label} className="print-page" aria-label={`${g.label} scorecard`}>
              {heading}
              <p className="mb-2 text-sm font-semibold">
                {g.label} · {g.teeTime ?? 'Tee time TBD'} · start hole {g.startHole}{g.code ? ` · group code ${g.code} (enter scores at the app’s Code tab)` : ''}
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className={`${cell} text-left`}>Hole</th>
                      {front.map((h) => <th key={h.number} className={cell}>{h.number}</th>)}
                      <th className={cell}>Out</th>
                      {back.map((h) => <th key={h.number} className={cell}>{h.number}</th>)}
                      <th className={cell}>In</th>
                      <th className={cell}>Tot</th>
                    </tr>
                    <tr>
                      <th className={`${cell} text-left`}>Par</th>
                      {front.map((h) => <td key={h.number} className={cell}>{h.par}</td>)}
                      <td className={cell}>{front.reduce((s, h) => s + h.par, 0)}</td>
                      {back.map((h) => <td key={h.number} className={cell}>{h.par}</td>)}
                      <td className={cell}>{back.reduce((s, h) => s + h.par, 0)}</td>
                      <td className={cell}>{tee.holes.reduce((s, h) => s + h.par, 0)}</td>
                    </tr>
                    <tr>
                      <th className={`${cell} text-left`}>SI</th>
                      {front.map((h) => <td key={h.number} className={cell}>{h.strokeIndex}</td>)}
                      <td className={cell} />
                      {back.map((h) => <td key={h.number} className={cell}>{h.strokeIndex}</td>)}
                      <td className={cell} />
                      <td className={cell} />
                    </tr>
                  </thead>
                  <tbody>
                    {g.players.map((p) => {
                      const box = (h: { number: number }) => {
                        const n = dots[p.id]![tee.holes.findIndex((x) => x.number === h.number)] ?? 0;
                        return (
                          <td key={h.number} className={`${cell} h-10 align-top`}>
                            <span className="block text-left text-[10px] leading-none" aria-label={n ? `${n} stroke${n > 1 ? 's' : ''}` : undefined}>{'•'.repeat(n)}</span>
                          </td>
                        );
                      };
                      return (
                        <tr key={p.id}>
                          <th className={`${cell} whitespace-nowrap text-left`}>
                            {p.name}
                            {!gross && <span className="block font-normal">Hcp {hcp(p.playing)}</span>}
                          </th>
                          {front.map(box)}
                          <td className={cell} />
                          {back.map(box)}
                          <td className={cell} />
                          <td className={cell} />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-6 text-sm">Scorer ____________________ &nbsp;&nbsp; Attest ____________________</p>
            </section>
          );
        })}

      {sheet === 'checkin' && printGroups.length > 0 && (
        <section className="print-page">
          {heading}
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-gray-100">
                <th className={cell}>✓</th>
                <th className={`${cell} text-left`}>Player</th>
                <th className={cell}>Group</th>
                <th className={cell}>Tee time</th>
                {!gross && <th className={cell}>Hcp</th>}
              </tr>
            </thead>
            <tbody>
              {checkInList(printGroups).map((r) => (
                <tr key={r.name + r.group}>
                  <td className={`${cell} w-10`}>☐</td>
                  <td className={`${cell} text-left`}>{r.name}</td>
                  <td className={cell}>{r.group}</td>
                  <td className={cell}>{r.teeTime ?? 'TBD'}</td>
                  {!gross && <td className={cell}>{hcp(r.playing)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
