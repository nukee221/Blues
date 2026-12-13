'use client';

import { useState } from 'react';
import { useT } from '@/components/LangProvider';
import { privacyContact } from '@/actions/privacy';

/** The commissioner's email appears only after a tap (spam robots don't tap). */
export default function ShowEmail() {
  const t = useT();
  const [email, setEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  if (email) return <a className="font-semibold underline" href={`mailto:${email}`}>{email}</a>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} className="min-h-[44px] rounded border-2 px-3 font-semibold disabled:opacity-50"
        onClick={async () => { setBusy(true); const e = await privacyContact().catch(() => null); setEmail(e); setErr(!e); setBusy(false); }}>
        {t('Show email')}
      </button>
      {err && <span role="alert">{t('Try again in a few minutes.')}</span>}
    </span>
  );
}
