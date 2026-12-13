'use client';
import { useRouter } from 'next/navigation';
import { useT } from '@/components/LangProvider';

/** A season dropdown that opens the same page for the chosen year (?season=<id>). */
export default function SeasonSelect({ seasons, current, path }: { seasons: { id: string; year: number }[]; current: string; path: string }) {
  const t = useT();
  const router = useRouter();
  if (seasons.length < 2) return null;
  return (
    <label className="mx-auto flex w-fit items-center gap-2 text-sm text-silver-300">
      <span className="eyebrow">{t("Season")}</span>
      <select
        aria-label={t("Season")}
        value={current}
        onChange={(e) => router.push(`${path}?season=${e.target.value}`)}
        className="min-h-[44px] rounded-lg border border-white/20 bg-navy-800 px-3 font-label font-semibold tracking-wider text-white"
      >
        {seasons.map((s) => <option key={s.id} value={s.id}>{s.year}</option>)}
      </select>
    </label>
  );
}
