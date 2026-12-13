import type { Metadata } from 'next';
import { APP_NAME } from '@/lib/brand';
import { createAdminClient } from '@/lib/supabase/admin';
import { getT } from '@/lib/i18nServer';

export const metadata: Metadata = { title: `Privacy · ${APP_NAME}` };
export const dynamic = 'force-dynamic';

/**
 * Privacy page (Stephen, 2026-12-13): the Apple and Google app stores need a public link to one. Open without signing in.
 * The contact is the commissioner's own sign-in email, read from the roster (never written in code); PRIVACY_EMAIL overrides it.
 */
async function contactEmail(): Promise<string | null> {
  if (process.env.PRIVACY_EMAIL) return process.env.PRIVACY_EMAIL;
  const { data } = await createAdminClient().from('players').select('email').eq('is_commissioner', true).order('created_at').limit(1).maybeSingle();
  return (data?.email as string | undefined) ?? null;
}

export default async function PrivacyPage() {
  const t = await getT();
  const email = await contactEmail();
  const H = ({ children }: { children: React.ReactNode }) => <h2 className="mt-6 text-xl font-bold">{children}</h2>;
  return (
    <article className="space-y-3 pb-10 leading-relaxed" data-testid="privacy">
      <p className="eyebrow">{APP_NAME}</p>
      <h1 className="display text-4xl">{t('Privacy')}</h1>
      <p>{t('Updated December 13, 2026.')}</p>
      <p>{t('Golf Format Club runs golf leagues and keeps your scores. We only keep what the app needs to do that. We don’t sell your information or show ads.')}</p>

      <H>{t('What we keep')}</H>
      <ul className="list-disc space-y-1 pl-6">
        <li>{t('Your name and email, so you can sign in and your club can find you.')}</li>
        <li>{t('Your scores, rounds, handicap and stats.')}</li>
        <li>{t('Things you choose to add: a photo, home club, Venmo or Cash App name, your bag and club yardages, goals, chat messages, comments and likes.')}</li>
        <li>{t('Who you follow and who follows you.')}</li>
      </ul>

      <H>{t('No tracking')}</H>
      <p>{t('We don’t track what you tap or which pages you visit. There are no ads, no analytics and no tracking cookies. The only cookies keep you signed in and remember your language and app style.')}</p>

      <H>{t('Your location')}</H>
      <p>{t('When you turn on GPS or ask for courses near you, your phone’s location is used on your phone to show distances. We don’t store it or send it anywhere.')}</p>

      <H>{t('Who can see it')}</H>
      <p>{t('Other players in the app can see your name, photo, scores, handicap and results. Chat is seen by the people in it. Your email is only seen by the commissioner. You can stop clubs finding you on Clubs.')}</p>

      <H>{t('Services we use')}</H>
      <ul className="list-disc space-y-1 pl-6">
        <li>{t('Supabase stores the app’s data. Vercel runs the website.')}</li>
        <li>{t('Resend sends our emails (sign-in codes, tee times, results).')}</li>
        <li>{t('Course details come from GolfCourseAPI and GolfCore. Maps come from USGS and OpenStreetMap. Weather comes from the US National Weather Service. None of these get your personal details.')}</li>
      </ul>

      <H>{t('Deleting your account')}</H>
      <p>{t('You can delete your account at any time on Me › Delete my account. Your sign-in, email, photo, payment names, bag, goals, chat messages, comments, follows and everyday rounds are deleted. Your scores in league events stay, so past standings don’t change, but your name is replaced with “Former player”.')}</p>

      <H>{t('Children')}</H>
      <p>{t('The app is not meant for children under 13.')}</p>

      <H>{t('Questions')}</H>
      <p>
        {t('Ask the commissioner')}
        {email && <> {t('at')} <a className="font-semibold underline" href={`mailto:${email}`}>{email}</a></>}.
      </p>
    </article>
  );
}
