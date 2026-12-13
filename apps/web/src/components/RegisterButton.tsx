'use client';
import { useT } from '@/components/LangProvider';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { register, withdraw } from '@/actions/registration';

/** Sign up / withdraw. `state`: in the field, on the waitlist, or neither; `full`: a new sign-up joins the waitlist. */
export default function RegisterButton({ eventId, state: fromPage, full = false }: { eventId: string; state: 'registered' | 'waitlist' | 'none'; full?: boolean }) {
  const t = useT();
  // Shows the new state at once (Stephen, Dec 2026); the page's copy takes over when it arrives, a failure goes back.
  const [state, setState] = useState(fromPage);
  useEffect(() => setState(fromPage), [fromPage]);
  const registered = state !== 'none';
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function go() {
    setError(null);
    const was = state;
    setState(registered ? 'none' : full ? 'waitlist' : 'registered');
    start(async () => {
      try {
        const result = await (registered ? withdraw(eventId) : register(eventId));
        if (!result.ok) {
          setState(was);
          setError(result.error);
          return;
        }
        router.refresh();
      } catch (e) {
        setState(was);
        setError(e instanceof Error ? e.message : t("Update failed"));
      }
    });
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending}
        onClick={go}
        className={`w-full ${
          registered
            ? 'inline-flex min-h-[48px] items-center justify-center rounded-lg border-2 border-white/25 px-5 font-label text-lg font-semibold uppercase tracking-wider text-silver-300'
            : 'btn-gold'
        }`}
      >
        {state === 'registered' ? 'Withdraw' : state === 'waitlist' ? t("Leave the waitlist") : full ? t("Join the waitlist") : 'Register'}
      </button>
      {error && <p role="alert" className="text-sm font-semibold text-brandred-500">{error}</p>}
    </div>
  );
}
