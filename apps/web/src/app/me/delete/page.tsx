import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { getT } from '@/lib/i18nServer';
import DeleteForm from './DeleteForm';

export const dynamic = 'force-dynamic';

/** Delete my account (Stephen, 2026-12-13): the app stores require it. What goes and what stays is on /privacy too. */
export default async function DeleteAccountPage() {
  const { player } = await requireUser();
  const t = await getT();
  return (
    <div className="space-y-4">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← {t('Me')}</Link>
      <div>
        <p className="eyebrow text-gold-400">{t('Your account')}</p>
        <h1 className="display text-4xl">{t('Delete my account')}</h1>
      </div>
      <section className="card-dark space-y-2 p-4">
        <h2 className="font-bold">{t('Deleted for good')}</h2>
        <p className="text-silver-300">{t('Your sign-in, email, photo, payment names, bag, goals, chat messages, comments, likes, follows, clubs and everyday rounds.')}</p>
        <h2 className="pt-2 font-bold">{t('Kept, without your name')}</h2>
        <p className="text-silver-300">{t('Your scores in league events, so past standings don’t change. They show as “Former player”.')}</p>
        <p className="pt-2 font-semibold">{t('This can’t be undone.')}</p>
      </section>
      {player.is_commissioner
        ? <p role="status" className="card-dark p-4 font-semibold">{t('A commissioner can’t delete their account. Make someone else commissioner first.')}</p>
        : <DeleteForm />}
      <Link href="/privacy" className="inline-flex min-h-[44px] items-center font-semibold underline">{t('Privacy')}</Link>
    </div>
  );
}
