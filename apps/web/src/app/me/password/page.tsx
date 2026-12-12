import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import PasswordForm from './PasswordForm';

export const dynamic = 'force-dynamic';

/** Set or change the password for "Sign in with a password". */
export default async function PasswordPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  await requireUser();
  // From a "Forgot password?" link (Dave, Dec 2026): signed in, now choose a new one.
  const reset = (await searchParams).reset === '1';
  return (
    <div className="space-y-4">
      <Link href={reset ? '/' : '/me'} className="inline-flex min-h-[44px] items-center text-silver-300">{reset ? '← Skip for now' : '← Me'}</Link>
      {reset ? (
        <div>
          <p className="eyebrow text-gold-400">You’re signed in</p>
          <h1 className="display text-4xl">Choose a new password</h1>
          <p className="text-silver-300">Type it twice and save. Next time, sign in with your email and this password.</p>
        </div>
      ) : (
        <div>
          <p className="eyebrow text-gold-400">Signing in</p>
          <h1 className="display text-4xl">Password</h1>
          <p className="text-silver-300">With a password you can sign in without waiting for an email. If you forget it, tap “Forgot password?” on the sign-in page.</p>
          <p className="mt-1 text-sm text-silver-300">Already have one? Saving here changes it.</p>
        </div>
      )}
      <PasswordForm reset={reset} />
    </div>
  );
}
