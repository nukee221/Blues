/** "Following" at the top of a leaderboard: the viewer's followed players (or their teams), compact. */
import { useT } from '@/components/LangProvider';
export default function FollowingStrip({ items }: { items: { key: string; pos: string; name: string; score: string; thru: string }[] }) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <section aria-label={t("Following")} className="rounded-lg border-l-4 border-gold-400 bg-navy-800 px-3 py-2">
      <h2 className="eyebrow text-xs text-gold-400">★ Following</h2>
      <ul className="mt-1 divide-y divide-white/10">
        {items.map((i) => (
          <li key={i.key} className="flex min-h-[40px] items-center gap-2 text-sm">
            <span className="display w-10 shrink-0 text-lg text-gold-grad">{i.pos}</span>
            <span className="min-w-0 flex-1 truncate font-semibold text-white">{i.name}</span>
            <span className="shrink-0 tabular-nums text-silver-300">{i.thru}</span>
            <span className="w-12 shrink-0 text-right font-bold tabular-nums text-white">{i.score}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
