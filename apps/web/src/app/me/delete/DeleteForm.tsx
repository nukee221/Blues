'use client';

import { useState } from 'react';
import { useT } from '@/components/LangProvider';
import { deleteMyAccount } from '@/actions/account';

export default function DeleteForm() {
  const t = useT();
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await deleteMyAccount(word);
      if (r.ok) {
        window.location.assign('/login?deleted=1');
        return;
      }
      setErr(t(r.error));
    } catch {
      setErr(t('Could not delete the account. Try again.'));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <label htmlFor="confirm-delete" className="block font-semibold">{t('Type DELETE to confirm')}</label>
      <input id="confirm-delete" required autoComplete="off" autoCapitalize="characters" value={word} onChange={(e) => setWord(e.target.value)}
        className="min-h-[52px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white focus:border-gold-400 focus:outline-none" />
      <button type="submit" disabled={busy || word.trim().toUpperCase() !== 'DELETE'} className="btn-red w-full disabled:opacity-50">
        {t(busy ? 'Deleting...' : 'Delete my account for good')}
      </button>
      {err && <p role="alert" className="font-semibold text-brandred-500">{err}</p>}
    </form>
  );
}
