'use client';

import { useState } from 'react';
import { requestSignInLink, requestSignUpLink } from '@/actions/login';

export const LINK_SENT = 'If that email is on the roster, a link is on its way.';
export const SIGNUP_SENT = 'Check your email: your sign-in link is on its way.';

export function LoginForm() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('sending');
    try {
      const result = mode === 'up' ? await requestSignUpLink(name, email) : await requestSignInLink(email);
      if (result.ok) {
        setStatus('sent');
        return;
      }
      setMessage(result.code === 'invalid' ? result.error : 'Could not send the link. Try again.');
    } catch (e) {
      // A deploy since this page loaded: its old server action is gone. A refresh fixes it.
      const stale = e instanceof Error && e.message.includes('Failed to find Server Action');
      setMessage(stale ? 'The site was updated. Please refresh and try again.' : 'Could not send the link. Try again.');
    }
    setStatus('error');
  }

  if (status === 'sent') {
    return <p role="status" className="card-dark p-4 text-lg">{mode === 'up' ? SIGNUP_SENT : LINK_SENT}</p>;
  }
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {mode === 'up' && (
        <>
          <p className="text-silver-300">Track your rounds, stats and League handicap. Clubs can find you and add you to their roster.</p>
          <label className="eyebrow block text-silver-300" htmlFor="name">Your name</label>
          <input
            id="name"
            required
            autoComplete="name"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none"
          />
        </>
      )}
      <label className="eyebrow block text-silver-300" htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none"
      />
      <button
        type="submit"
        disabled={status === 'sending'}
        className="btn-red w-full disabled:opacity-60"
      >
        {status === 'sending' ? 'Sending...' : mode === 'up' ? 'Create my account' : 'Email me a sign-in link'}
      </button>
      <button
        type="button"
        onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setStatus('idle'); }}
        className="min-h-[48px] w-full font-semibold text-gold-400 underline"
      >
        {mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}
      </button>
      {status === 'error' && <p role="alert" className="font-semibold text-brandred-500">{message}</p>}
    </form>
  );
}
