import Link from 'next/link';
import { requireCommissioner } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const FILES: [string, string, string][] = [
  ['points', 'Season points', 'Every event of every season: who got how many points (and which were set by hand).'],
  ['scores', 'Scorecards', 'Every card: event, round, course, tee time, player, playing handicap and the score on each hole.'],
  ['matches', 'Match play results', 'Every imported match: round, pod or playoff, who played whom, the winner.'],
  ['cups', 'Team cups', 'Each Hackers Cup and Ryder Cup: the teams, their players and the final score.'],
  ['players', 'Players', 'Names, emails, handicap index and home club. Keep this one private: it has emails.'],
];

/** Commissioner: download the tour's records as spreadsheets (the switch-over backup). */
export default async function ExportPage() {
  await requireCommissioner();
  return (
    <div className="space-y-4">
      <Link href="/admin" className="inline-flex min-h-[44px] items-center text-green-800">← Admin</Link>
      <h1 className="text-2xl font-bold">Download records</h1>
      <p className="text-gray-700">A copy of the tour&rsquo;s records as spreadsheet files (they open in Excel, Numbers or Google Sheets). Download them before a season&rsquo;s switch-over and at the end of each season, and keep them somewhere safe.</p>
      <ul className="space-y-2">
        {FILES.map(([kind, title, note]) => (
          <li key={kind} className="rounded border p-3">
            <a href={`/admin/export/${kind}`} download className="flex min-h-[44px] items-center justify-between gap-2 font-semibold text-green-800">
              <span>{title}</span>
              <span className="rounded bg-green-700 px-3 py-1 text-sm text-white">Download</span>
            </a>
            <p className="text-sm text-gray-600">{note}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
