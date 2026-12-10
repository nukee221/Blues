import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import PayForm from './PayForm';

export const dynamic = 'force-dynamic';

/** Venmo / Cash App (0091): my handles, for the Settle up buttons on everyday rounds. */
export default async function PayPage() {
  const { player } = await requireUser();
  const { data, error } = await createAdminClient().from('players').select('venmo, cashapp').eq('id', player.id).maybeSingle();
  const h = (error ? null : data) as { venmo: string | null; cashapp: string | null } | null;
  return (
    <div className="space-y-4">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← Me</Link>
      <div>
        <p className="eyebrow text-gold-400">Settle up</p>
        <h1 className="display text-4xl">Venmo / Cash App</h1>
        <p className="text-silver-300">Add yours so the people who owe you after a round can pay with one tap. Only players in a round with you see them. The app never touches the money.</p>
      </div>
      {error ? <p className="row-card p-3 text-silver-300">Pay buttons aren’t switched on yet (database update 0091).</p> : <PayForm venmo={h?.venmo ?? ''} cashapp={h?.cashapp ?? ''} />}
    </div>
  );
}
