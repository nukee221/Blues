'use client';
import { useState, useTransition } from 'react';
import { requestSpectatorLink } from '@/actions/login';

/** Spectator sign-up: name and email; we email a sign-in link. */
export default function JoinForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (sent) {
    return (
      <p role="status" className="rounded-lg border-2 border-gold-400 bg-navy-800 p-4 text-white">
        Check your email for a sign-in link. Open it on this phone to finish. (No email? Check spam, or try again in a minute.)
      </p>
    );
  }
  const field = 'min-h-[52px] w-full rounded-lg border-2 border-white/30 bg-navy-900 px-3 text-lg text-white placeholder:text-silver-400';
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await requestSpectatorLink(name, email);
          if (r.ok) setSent(true);
          else setError(r.error);
        });
      }}
    >
      <label className="block space-y-1">
        <span className="eyebrow text-silver-300">Your name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} required className={field} />
      </label>
      <label className="block space-y-1">
        <span className="eyebrow text-silver-300">Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" required className={field} />
      </label>
      <button type="submit" disabled={pending} className="btn-gold w-full disabled:opacity-50">Email me a sign-in link</button>
      {error && <p role="alert" className="font-semibold text-brandred-500">{error}</p>}
    </form>
  );
}
