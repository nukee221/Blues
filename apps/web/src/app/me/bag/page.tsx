import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { CLUBS, cleanYards, clubYards } from '@/lib/bag';
import { readMyBag } from '@/lib/bagServer';
import BagForm from './BagForm';

export const dynamic = 'force-dynamic';

/** My bag (0088): the clubs I carry; the card offers them for the club off the tee. */
export default async function BagPage() {
  const { player } = await requireUser();
  const b = await readMyBag(createAdminClient(), player.id);
  // Grey hints in the yards boxes: a guess from my handicap index for every club.
  const guess = clubYards(CLUBS.map((c) => c.key), null, b.index).yards;
  return (
    <div className="space-y-4">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← Me</Link>
      <div>
        <p className="eyebrow text-gold-400">Everyday rounds</p>
        <h1 className="display text-4xl">My bag</h1>
        <p className="text-silver-300">Tick the clubs you carry (up to 14). On the scorecard you tap which one you hit off the tee, and My stats shows fairways hit by club. Add how far you hit each one, and the GPS suggests a club.</p>
        {!b.bagSet && <p className="mt-1 text-sm text-silver-300">Not set yet: this is a typical bag.</p>}
      </div>
      <BagForm initial={b.bag} initialYards={cleanYards(b.saved, b.bag)} guess={guess} yardsOn={b.yardsOn} />
    </div>
  );
}
