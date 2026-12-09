import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import PasswordForm from './PasswordForm';

export const dynamic = 'force-dynamic';

/** Set or change the password for "Sign in with a password". */
export default async function PasswordPage() {
  await requireUser();
  return (
    <div className="space-y-4">
      <Link href="/me" className="inline-flex min-h-[44px] items-center text-silver-300">← Me</Link>
      <div>
        <p className="eyebrow text-gold-400">Signing in</p>
        <h1 className="display text-4xl">Password</h1>
        <p className="text-silver-300">With a password you can sign in without waiting for an email. The emailed sign-in link still works, so if you forget it, use the link and set a new one here.</p>
        <p className="mt-1 text-sm text-silver-300">Already have one? Saving here changes it.</p>
      </div>
      <PasswordForm />
    </div>
  );
}
