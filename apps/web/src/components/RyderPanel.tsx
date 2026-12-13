import { useT } from '@/components/LangProvider';
import { ryderSegments, type HoleInfo, type RyderLineup, type SegmentKey } from '@hgt/scoring';

const TITLE: Record<SegmentKey, string> = {
  bestBall: 'Best ball · 1–6',
  altShot: 'Alt shot · 7–12',
  singles1: 'Singles · 13–18',
  singles2: 'Singles · 13–18',
};

/** This tee time's four 6-6-6 matches, live, and the points so far. */
export default function RyderPanel({ holes, scores, lineup, names, hole }: { holes: HoleInfo[]; scores: Record<string, (number | null)[]>; lineup: RyderLineup; names: Record<string, string>; hole: number }) {
  const t = useT();
  const r = ryderSegments(holes, scores, lineup);
  const short = (id: string) => (names[id] ?? 'Player').split(' ').slice(-1)[0];
  const who = (k: SegmentKey) =>
    k === 'singles1' ? `${short(lineup.singles[0][0])} v ${short(lineup.singles[0][1])}` : k === 'singles2' ? `${short(lineup.singles[1][0])} v ${short(lineup.singles[1][1])}` : 'Pairs';
  const now: SegmentKey[] = hole <= 6 ? ['bestBall'] : hole <= 12 ? ['altShot'] : ['singles1', 'singles2'];
  const tone = (w: string | null, up: number) => (w === 'red' || (!w && up > 0) ? 'text-red-400' : w === 'blue' || (!w && up < 0) ? 'text-sky-300' : 'text-white');
  return (
    <section aria-label={t("Ryder Cup matches")} className="card-dark space-y-2 p-3">
      <p className="text-center font-label text-lg font-semibold uppercase tracking-wider">
        <span className="text-red-400">Red {fmt(r.red)}</span> <span className="text-silver-400">–</span> <span className="text-sky-300">Blue {fmt(r.blue)}</span>
      </p>
      <ul className="space-y-1">
        {r.segments.map((s) => (
          <li key={s.key} className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-sm ${now.includes(s.key) ? 'bg-navy-700 ring-1 ring-gold-400' : ''}`}>
            <span className="min-w-0">
              <span className="block font-semibold text-white">{t(TITLE[s.key])}</span>
              <span className="block truncate text-xs text-silver-400">{who(s.key)}</span>
            </span>
            <span className={`shrink-0 font-label font-semibold uppercase tracking-wider ${tone(s.winner, s.up)}`}>{s.label}</span>
          </li>
        ))}
      </ul>
      {hole >= 7 && hole <= 12 && <p className="text-xs text-silver-300">{t("Holes 7–12: enter each player’s own ball (the one they teed off with). The better ball counts.")}</p>}
    </section>
  );
}

/** 2.5 -> "2½". */
function fmt(n: number): string {
  const w = Math.floor(n);
  return n - w >= 0.5 ? (w ? `${w}½` : '½') : String(w);
}
