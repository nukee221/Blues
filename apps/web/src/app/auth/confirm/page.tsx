import { ConfirmSignInForm } from './ConfirmSignInForm';
import { redirect } from 'next/navigation';
import { isEmailOtpType } from './otpType';

export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string }>;
}) {
  const { token_hash, type } = await searchParams;
  if (!token_hash || !isEmailOtpType(type)) redirect('/login?error=invalid-link');

  return (
    <div className="space-y-6">
      {/* eslint-disable-next-line @next/next/no-img-element -- static brand art */}
      <img
        src="/brand/shield-2027-transparent.webp"
        alt=""
        width={512}
        height={504}
        className="mx-auto h-auto w-44 drop-shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
      />
      <div className="text-center">
        <p className="eyebrow text-gold-400">Official 2027 season</p>
        <h1 className="display mt-2 text-5xl text-white">
          Finish <span className="text-gold-grad">signing in</span>
        </h1>
      </div>
      <p className="text-center text-lg text-silver-300">
        Email apps sometimes open sign-in links on their own, which uses them up. Tap the button
        below to confirm it&apos;s you.
      </p>
      <ConfirmSignInForm tokenHash={token_hash} type={type} />
    </div>
  );
}
