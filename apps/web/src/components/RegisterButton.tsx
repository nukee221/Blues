'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { register, withdraw } from '@/actions/registration';

/** Sign up / withdraw. `state`: in the field, on the waitlist, or neither; `full`: a new sign-up joins the waitlist. */
export default function RegisterButton({ eventId, state, full = false }: { eventId: string; state: 'registered' | 'waitlist' | 'none'; full?: boolean }) {
  const registered = state !== 'none';
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function go() {
    setError(null);
    start(async () => {
      try {
        const result = await (registered ? withdraw(eventId) : register(eventId));
        if (!result.ok) {
          setError(result.error);
          return;
        }
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Update failed');
      }
    });
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending}
        onClick={go}
        className={`w-full disabled:opacity-50 ${
          registered
            ? 'inline-flex min-h-[48px] items-center justify-center rounded-lg border-2 border-white/25 px-5 font-label text-lg font-semibold uppercase tracking-wider text-silver-300'
            : 'btn-gold'
        }`}
      >
        {state === 'registered' ? 'Withdraw' : state === 'waitlist' ? 'Leave the waitlist' : full ? 'Join the waitlist' : 'Register'}
      </button>
      {error && <p role="alert" className="text-sm font-semibold text-brandred-500">{error}</p>}
    </div>
  );
}
