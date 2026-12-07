import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { casualRoundView, roundForMe } from '@/lib/casualRoundServer';
import CasualCard from '@/components/CasualCard';
import { otherWolfGroups, reactionsFor } from '@/lib/wolfGroupsServer';

export const dynamic = 'force-dynamic';

export default async function RoundPage({ params }: { params: Promise<{ id: string }> }) {
  const { player } = await requireUser();
  const { id } = await params;
  const admin = createAdminClient();
  const r = await roundForMe(admin, id, player.id);
  if (!r) notFound();
  const view = await casualRoundView(admin, r, player.id);
  // Wolf across groups (0084): the other groups and the reactions this one got.
  const [groups, reactions] = view.wolf ? await Promise.all([otherWolfGroups(admin, r.id), reactionsFor(admin, [r.id])]) : [[], new Map()];
  return (
    <div className="space-y-2">
      <Link href="/rounds" className="inline-flex min-h-[44px] items-center text-silver-300">← My rounds</Link>
      <CasualCard view={view} me={player.id} groups={groups} reactions={reactions.get(r.id) ?? []} />
    </div>
  );
}
