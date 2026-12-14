import { cookies } from 'next/headers';
import { LoginForm } from './LoginForm';
import ForgetSavedPages from './ForgetSavedPages';
import { APP_NAME, CLUB_COOKIE } from '@/lib/brand';
import { tourName } from '@/lib/brandServer';
import { createAdminClient } from '@/lib/supabase/admin';
import { getT } from '@/lib/i18nServer';
import { inAppPlatform } from '@/lib/inApp';

const ERRORS: Record<string, string> = {
  'not-on-roster': 'No account for that email yet. Tap “New here? Create an account”.',
  'invalid-link': 'That sign-in link is invalid or expired. Request a new one.',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; deleted?: string }> }) {
  const { error, deleted } = await searchParams;
  const t = await getT();
  // The tour or club this phone last signed in with, shown along with Golf Format Club.
  const raw = (await cookies()).get(CLUB_COOKIE)?.value;
  const club = raw ? decodeURIComponent(raw).slice(0, 60) : null;
  const onTour = !!club && club === (await tourName(createAdminClient()));
  return (
    <div className="space-y-6">
      <ForgetSavedPages />
      {onTour ? (
        // eslint-disable-next-line @next/next/no-img-element -- static brand art
        <img src="/brand/shield-2027-transparent.webp" alt="" width={512} height={504} className="mx-auto h-auto w-44 drop-shadow-[0_8px_24px_rgba(0,0,0,0.5)]" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- static brand art
        <img src="/brand/flag-icon.webp" alt="" width={96} height={96} className="mx-auto h-24 w-24" />
      )}
      <div className="text-center">
        <p className="eyebrow text-gold-400" data-testid="login-brand">{APP_NAME}</p>
        {club && <p className="eyebrow mt-1 text-white" data-testid="login-club">{club}</p>}
        {onTour && <p className="eyebrow mt-1 text-silver-300">{t('Official 2027 season')}</p>}
        <h1 className="display mt-2 text-5xl text-white">
          {t('Sign')} <span className="text-gold-grad">{t('in')}</span>
        </h1>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border-2 border-brandred-500 bg-brandred-700/30 p-3 font-semibold text-white">
          {t(ERRORS[error] ?? 'Something went wrong.')}
        </p>
      )}
      {deleted && <p role="status" className="card-dark p-3 font-semibold text-white">{t('Your account is deleted.')}</p>}
      {/* In the store apps an emailed link opens the web browser, so the app leads with the code (store apps step 5). */}
      <LoginForm inApp={!!(await inAppPlatform())} />
      <p className="text-center text-silver-300">
        {t('Scoring a round?')}{' '}
        <a href="/c" className="font-semibold text-gold-400 underline">{t('Enter your group code')}</a> {t('— no sign-in needed.')}
      </p>
      <p className="text-center"><a href="/privacy" className="text-sm text-silver-300 underline">{t('Privacy')}</a></p>
    </div>
  );
}
