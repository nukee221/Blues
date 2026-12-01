import { clubRule } from '@/lib/clubRule';

/** The event's club-limit honor rule (e.g. 4-club), as a gold-edged note; nothing when there is no limit. */
export function ClubRuleNote({ limit }: { limit: number | null | undefined }) {
  const text = clubRule(limit);
  if (!text) return null;
  return (
    <p role="note" className="rounded-r-lg border-l-4 border-gold-400 bg-navy-800 px-3 py-2 text-base font-semibold text-white">
      {text}
    </p>
  );
}
