import { Avatar } from '@/components/Avatar';
import type { TeamMemberView } from '@/lib/teamBoard';

/** A team's players' photos (or initials), overlapping, in team order. */
export function TeamAvatars({ members, size = 26 }: { members: TeamMemberView[]; size?: number }) {
  return (
    <span className="flex shrink-0" aria-hidden="true">
      {members.map((m, i) => (
        <span key={m.playerId} className={`rounded-full ring-2 ring-navy-900 ${i > 0 ? '-ml-1.5' : ''}`}>
          <Avatar playerId={m.playerId} name={m.name} photoVersion={m.photoVersion} size={size} />
        </span>
      ))}
    </span>
  );
}

/** "Smith/Edwards" that may wrap after each slash on a narrow phone. */
export function TeamName({ name }: { name: string }) {
  const parts = name.split('/');
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && <>/<wbr /></>}
        </span>
      ))}
    </>
  );
}
