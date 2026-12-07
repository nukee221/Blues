'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionResult } from '@/lib/actionResult';

/** A button that runs a (bound) server action, then refreshes the page; shows the error under it. */
export default function ActionButton({ action, children, kind = 'gold', label, confirm }: {
  action: () => Promise<ActionResult<unknown>>;
  children: React.ReactNode;
  kind?: 'gold' | 'red' | 'plain';
  label?: string;
  confirm?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const cls = kind === 'gold' ? 'bg-gold-400 text-navy-950' : kind === 'red' ? 'bg-brandred-600 text-white' : 'border-2 border-white/30 text-white';
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        disabled={pending}
        aria-label={label}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          start(async () => {
            const r = await action();
            if (!r.ok) return setErr(r.error);
            setErr('');
            router.refresh();
          });
        }}
        className={`inline-flex min-h-[44px] min-w-[72px] items-center justify-center rounded-lg px-3 font-label text-sm font-semibold uppercase tracking-wider disabled:opacity-50 ${cls}`}
      >
        {children}
      </button>
      {err && <span role="alert" className="mt-1 text-sm font-semibold text-brandred-500">{err}</span>}
    </span>
  );
}
