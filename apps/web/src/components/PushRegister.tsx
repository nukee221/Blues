'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { registerDevice } from '@/actions/push';
import { haptic, isNative, onPushTap, pushAsked, pushToken, savedPushToken, savePushToken, setPushAsked } from '@/lib/native';
import { useT } from '@/components/LangProvider';

/** Turn notifications on for this phone: the phone asks, then the token is saved for me. 'denied' when the phone said no. */
export async function enableOnThisPhone(platform: 'ios' | 'android'): Promise<'on' | 'denied' | 'failed'> {
  const token = await pushToken();
  if (!token) return 'denied';
  const r = await registerDevice(token, platform);
  if (!r.ok) return 'failed';
  savePushToken(token);
  void haptic('success');
  return 'on';
}

/**
 * In the store apps, signed in (store apps step 6): once, a plain card "Get notified…" with Turn on / Not now. Nothing
 * is asked or sent until the player taps Turn on. A phone already turned on re-saves its token each launch (it can
 * change, and another player may have signed in on it). A tapped notification opens its page.
 */
export function PushRegister({ platform }: { platform: 'ios' | 'android' }) {
  const router = useRouter();
  const t = useT();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!isNative()) return;
    const stop = onPushTap((url) => router.push(url));
    if (savedPushToken()) void enableOnThisPhone(platform);
    else if (!pushAsked()) setShow(true);
    return stop;
  }, [platform, router]);

  if (!show) return null;
  const done = () => { setPushAsked(); setShow(false); };
  const turnOn = async () => {
    setBusy(true);
    const r = await enableOnThisPhone(platform);
    setBusy(false);
    if (r === 'on') return done();
    setPushAsked();
    setNote(t(r === 'denied' ? 'Notifications are off for this app. Turn them on in your phone’s Settings.' : 'Could not turn on notifications. Try again in Me.'));
  };
  return (
    <section aria-label={t('Get notified')} className="card-dark fixed inset-x-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-20 mx-auto max-w-xl space-y-3 bg-navy-800 p-4" style={{ boxShadow: '0 8px 32px rgba(0,0,0,0.35)' }} data-testid="push-ask">
      <p className="font-semibold text-white">{t('Get notified about tee times, results and chat')}</p>
      <p className="text-sm text-silver-300">{t('You choose which ones in Me › Notifications.')}</p>
      {note ? (
        <>
          <p role="status" className="text-sm text-white">{note}</p>
          <button type="button" className="btn-gold w-full" onClick={() => setShow(false)}>{t('OK')}</button>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="min-h-[48px] rounded-lg border-2 border-white/25 font-semibold text-white" onClick={done}>{t('Not now')}</button>
          <button type="button" className="btn-gold" disabled={busy} onClick={() => void turnOn()}>{t(busy ? 'Turning on...' : 'Turn on')}</button>
        </div>
      )}
    </section>
  );
}
