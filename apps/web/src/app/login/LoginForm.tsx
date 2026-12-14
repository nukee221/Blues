'use client';

import { useState } from 'react';
import { useT } from '@/components/LangProvider';
import { requestPasswordReset, requestSignInLink, requestSignUpLink, signInWithCode, signInWithPassword } from '@/actions/login';

export const LINK_SENT = 'If that email is on the roster, a link is on its way.';
export const SIGNUP_SENT = 'Check your email: your sign-in link is on its way.';
export const RESET_SENT = 'If that email is on the roster, a link is on its way. Tap it on this phone and you’ll be asked to choose a new password.';

export function LoginForm({ inApp = false }: { inApp?: boolean }) {
  const t = useT();
  const [mode, setMode] = useState<'in' | 'up' | 'pw' | 'reset'>('in');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('sending');
    try {
      if (mode === 'pw') {
        const r = await signInWithPassword(email, password);
        if (r.ok) {
          window.location.assign(r.data.to);
          return;
        }
        setMessage(t(r.error));
        setStatus('error');
        return;
      }
      const result = mode === 'up' ? await requestSignUpLink(name, email) : mode === 'reset' ? await requestPasswordReset(email) : await requestSignInLink(email);
      if (result.ok) {
        setStatus('sent');
        return;
      }
      setMessage(result.code === 'invalid' ? t(result.error) : t('Could not send the link. Try again.'));
    } catch (e) {
      // A deploy since this page loaded: its old server action is gone. A refresh fixes it.
      const stale = e instanceof Error && e.message.includes('Failed to find Server Action');
      setMessage(t(stale ? 'The site was updated. Please refresh and try again.' : mode === 'pw' ? 'Could not sign in. Try again.' : 'Could not send the link. Try again.'));
    }
    setStatus('error');
  }

  if (status === 'sent') {
    if (inApp) {
      return (
        <div className="space-y-4">
          <CodeForm email={email} label="Type the code from the email" />
          <p role="status" className="text-center text-silver-300">{t('Or tap the link in the email.')}</p>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        <p role="status" className="card-dark p-4 text-lg">{t(mode === 'up' ? SIGNUP_SENT : mode === 'reset' ? RESET_SENT : LINK_SENT)}</p>
        <CodeForm email={email} />
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {mode === 'reset' && (
        <>
          <h2 className="display text-3xl text-white">{t('Forgot your password?')}</h2>
          <p className="text-silver-300">{t('Enter your email. We’ll send a link that signs you in and lets you choose a new password.')}</p>
        </>
      )}
      {mode === 'up' && (
        <>
          <p className="text-silver-300">{t('Track your rounds, stats and League handicap. Clubs can find you and add you to their roster.')}</p>
          <label className="eyebrow block text-silver-300" htmlFor="name">{t('Your name')}</label>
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
      <label className="eyebrow block text-silver-300" htmlFor="email">{t('Email')}</label>
      <input
        id="email"
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none"
      />
      {mode === 'pw' && (
        <>
          <label className="eyebrow block text-silver-300" htmlFor="password">{t('Password')}</label>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            maxLength={72}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none"
          />
        </>
      )}
      <button
        type="submit"
        disabled={status === 'sending'}
        className="btn-red w-full disabled:opacity-60"
      >
        {t(status === 'sending' ? (mode === 'pw' ? 'Signing in...' : 'Sending...') : mode === 'up' ? 'Create my account' : mode === 'pw' ? 'Sign in' : mode === 'reset' ? 'Email me a reset link' : inApp ? 'Email me a sign-in code' : 'Email me a sign-in link')}
      </button>
      {(mode === 'pw' || mode === 'in') && (
        <button
          type="button"
          onClick={() => { setMode('reset'); setStatus('idle'); }}
          className="min-h-[48px] w-full font-semibold text-white underline"
        >
          {t('Forgot password?')}
        </button>
      )}
      {mode !== 'up' && (
        <button
          type="button"
          onClick={() => { setMode(mode === 'in' ? 'pw' : 'in'); setStatus('idle'); }}
          className="min-h-[48px] w-full font-semibold text-white underline"
        >
          {t(mode === 'in' ? 'Sign in with a password' : 'Email me a sign-in link instead')}
        </button>
      )}
      <button
        type="button"
        onClick={() => { setMode(mode === 'up' ? 'in' : 'up'); setStatus('idle'); }}
        className="min-h-[48px] w-full font-semibold text-gold-400 underline"
      >
        {t(mode !== 'up' ? 'New here? Create an account' : 'Already have an account? Sign in')}
      </button>
      {status === 'error' && <p role="alert" className="font-semibold text-brandred-500">{message}</p>}
    </form>
  );
}

/** Or type the code from the same email (for the phone apps, where the link would open the web browser). */
function CodeForm({ email, label = 'Or type the code from the email' }: { email: string; label?: string }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await signInWithCode(email, code);
      if (r.ok) {
        window.location.assign(r.data.to);
        return;
      }
      setErr(t(r.error));
    } catch {
      setErr(t('Could not sign in. Try again.'));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <label className="eyebrow block text-silver-300" htmlFor="code">{t(label)}</label>
      <input
        id="code"
        required
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]{6,10}"
        maxLength={10}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-center font-mono text-2xl tracking-[0.3em] text-white focus:border-gold-400 focus:outline-none"
      />
      <button type="submit" disabled={busy} className="btn-red w-full disabled:opacity-60">{t(busy ? 'Signing in...' : 'Sign in with the code')}</button>
      {err && <p role="alert" className="font-semibold text-brandred-500">{err}</p>}
    </form>
  );
}
