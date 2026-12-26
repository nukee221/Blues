import type { Metadata } from 'next';
import { APP_NAME } from '@/lib/brand';
import ShowEmail from './ShowEmail';
import { getT } from '@/lib/i18nServer';

export const metadata: Metadata = { title: `Privacy · ${APP_NAME}` };
export const dynamic = 'force-dynamic';

/** Privacy page (Stephen, 2026-12-13): the Apple and Google app stores need a public link to one. Open without signing in. */
export default async function PrivacyPage() {
  const t = await getT();
  const H = ({ children }: { children: React.ReactNode }) => <h2 className="mt-6 text-xl font-bold">{children}</h2>;
  return (
    <article className="space-y-3 pb-10 leading-relaxed" data-testid="privacy">
      <p className="eyebrow">{APP_NAME}</p>
      <h1 className="display text-4xl">{t('Privacy')}</h1>
      <p>{t('Updated December 26, 2026.')}</p>
      <p>{t('Golf Format Club runs golf leagues and keeps your scores. We only keep what the app needs to do that. We don’t sell your information or show ads.')}</p>

      <H>{t('What we keep')}</H>
      <ul className="list-disc space-y-1 pl-6">
        <li>{t('Your name and email, so you can sign in and your club can find you.')}</li>
        <li>{t('Your scores, rounds, handicap and stats. If someone leaves an everyday round early: the last hole they finished, and when and by whom it was marked.')}</li>
        <li>{t('Things you choose to add: a photo, home club, Venmo or Cash App name, your bag and club yardages, goals, chat messages, comments and likes.')}</li>
        <li>{t('Who you follow and who follows you.')}</li>
      </ul>

      <H>{t('No tracking')}</H>
      <p>{t('We don’t track what you tap or which pages you visit. There are no ads, no analytics and no tracking cookies. The only cookies keep you signed in and remember your language and app style.')}</p>

      <H>{t('Your location')}</H>
      <p>{t('When you turn on GPS or ask for courses near you, your phone’s location is used on your phone to show distances. We don’t store it or send it anywhere.')}</p>
      <p>{t('If your group turns on a link to follow a round, it shows the course and the hole you’re on. That tells people where you are, even though the link never gets your phone’s GPS.')}</p>

      <H>{t('Scores on your phone')}</H>
      <p>{t('Scores you enter are kept on your phone until they reach us, so none are lost without signal. A score we could not accept stays listed on your phone until you tap OK. The card also keeps its last copy, the hole you were on and your unsent hole stats there, so it opens without signal.')}</p>

      <H>{t('Phone notifications')}</H>
      <p>{t('If you use the Golf Format Club app on your phone and turn on notifications, the app keeps a notification code for each phone, so it knows where to send them. The code is deleted when you log out in the app or delete your account.')}</p>
      <p>{t('Notification text (names, tee times) passes through Apple’s and Google’s notification services on its way to your phone. They deliver it; we don’t give them anything else.')}</p>
      <p>{t('You choose which ones you get: turn them off on Me › Notifications or in your phone’s settings.')}</p>

      <H>{t('Who can see it')}</H>
      <p>{t('Other players in the app can see your name, photo, scores, handicap and results. Chat is seen by the people in it. Your email is only seen by the commissioner. You can stop clubs finding you on Clubs.')}</p>
      <p>{t('If you add the schedule to your phone’s calendar, your calendar app gets the event names, dates and courses from a private link. It gets no scores and nobody’s name.')}</p>
      <p>{t('An everyday round can be watched by link only if the player who started it turns that on. Anyone with the link can see the course, the date, the hole the group is on, and everyone’s names and scores, so they can tell where the group is. Bets and stats are not shown. Everyone in the group sees that it is on and can stop it. The link ends at midnight.')}</p>

      <H>{t('Services we use')}</H>
      <ul className="list-disc space-y-1 pl-6">
        <li>{t('Supabase stores the app’s data. Vercel runs the website.')}</li>
        <li>{t('Resend sends our emails (sign-in codes, tee times, results).')}</li>
        <li>{t('Apple and Google deliver phone notifications for the app (Apple Push Notification service and Firebase Cloud Messaging).')}</li>
        <li>{t('Course details come from GolfCourseAPI and GolfCore. Maps come from USGS and OpenStreetMap; outside the US, the aerial photos on the hole map come from Google Maps (your phone asks Google for the pictures, so Google sees your internet address and the area shown). Weather comes from the US National Weather Service. None of these get your personal details.')}</li>
      </ul>

      <H>{t('Deleting your account')}</H>
      <p>{t('You can delete your account at any time on Me › Delete my account. Your sign-in, email, photo, payment names, bag, goals, chat messages, comments, follows, notification codes and everyday rounds are deleted. Your scores in league events stay, so past standings don’t change, but your name is replaced with “Former player”.')}</p>

      <H>{t('Children')}</H>
      <p>{t('The app is not meant for children under 13.')}</p>

      <H>{t('Questions')}</H>
      <p>
        {t('Ask the commissioner by email:')} <ShowEmail />
      </p>
    </article>
  );
}
