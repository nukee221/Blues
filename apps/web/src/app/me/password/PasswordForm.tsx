'use client';
import { useState, useTransition } from 'react';
import { setPassword } from '@/actions/account';

const field = 'min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white focus:border-gold-400 focus:outline-none';

export default function PasswordForm({ reset = false }: { reset?: boolean }) {
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await setPassword(pw, again);
        setMsg(r.ok ? { ok: true, text: 'Password saved. Next time, choose “Sign in with a password”.' } : { ok: false, text: r.error });
        if (r.ok) { setPw(''); setAgain(''); }
      });
    }}>
      <label className="eyebrow block text-silver-300" htmlFor="pw">New password</label>
      <input id="pw" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={72} value={pw} onChange={(e) => setPw(e.target.value)} className={field} />
      <label className="eyebrow block text-silver-300" htmlFor="pw2">Type it again</label>
      <input id="pw2" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={72} value={again} onChange={(e) => setAgain(e.target.value)} className={field} />
      <label className="flex min-h-[44px] items-center gap-2 text-silver-300">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-5 w-5" /> Show password
      </label>
      <p className="text-sm text-silver-400">At least 8 characters.</p>
      <button type="submit" disabled={pending} className="btn-gold min-h-[56px] w-full disabled:opacity-50">Save password</button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`font-semibold ${msg.ok ? 'text-gold-400' : 'text-red-300'}`}>{msg.text}</p>}
      {reset && msg?.ok && <a href="/" className="btn-red flex min-h-[56px] w-full items-center justify-center">Go to the app</a>}
    </form>
  );
}
