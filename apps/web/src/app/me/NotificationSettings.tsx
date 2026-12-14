'use client';
import { useEffect, useState } from 'react';
import { setNotifySettings, type NotifySettings } from '@/actions/push';
import { enableOnThisPhone } from '@/components/PushRegister';
import { haptic, savedPushToken } from '@/lib/native';
import { useT } from '@/components/LangProvider';

/** One On/Off switch. The word On or Off is always written, so it never depends on colour. */
function Switch({ label, on, onChange, small }: { label: string; on: boolean; onChange: (v: boolean) => void; small?: boolean }) {
  const t = useT();
  return (
    <div className={`flex min-h-[52px] items-center justify-between gap-3 ${small ? 'pl-4' : ''}`}>
      <span className={small ? 'text-sm text-silver-300' : 'font-semibold text-white'}>{t(label)}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={t(label)}
        onClick={() => onChange(!on)}
        className={`min-h-[44px] min-w-[72px] rounded-full border-2 px-3 text-sm font-bold ${on ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-white/30 text-silver-300'}`}
      >
        {on ? `● ${t('On')}` : `○ ${t('Off')}`}
      </button>
    </div>
  );
}

/**
 * Me › Notifications, in the store apps only (store apps step 6): which kinds reach my phone. Tee times also has
 * "Also email me" (there is no results email to switch). Saved at once; a failed save puts the switch back.
 */
export function NotificationSettings({ initial, platform }: { initial: NotifySettings; platform: 'ios' | 'android' }) {
  const t = useT();
  const [s, setS] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [phoneOn, setPhoneOn] = useState(true);
  const [phoneNote, setPhoneNote] = useState<string | null>(null);
  useEffect(() => setPhoneOn(!!savedPushToken()), []);

  const change = (key: keyof NotifySettings) => (v: boolean) => {
    const before = s;
    const next = { ...s, [key]: v };
    setS(next);
    setError(null);
    void haptic('light');
    setNotifySettings(next).then((r) => {
      if (!r.ok) { setS(before); setError(t('Could not save. Try again.')); }
    }, () => { setS(before); setError(t('Could not save. Try again.')); });
  };
  const turnOnPhone = async () => {
    const r = await enableOnThisPhone(platform);
    if (r === 'on') { setPhoneOn(true); setPhoneNote(null); }
    else setPhoneNote(t(r === 'denied' ? 'Notifications are off for this app. Turn them on in your phone’s Settings.' : 'Could not turn on notifications. Try again.'));
  };

  return (
    <section aria-label={t('Notifications')} className="card-dark space-y-1 p-4">
      <h2 className="eyebrow text-silver-300">{t('Notifications')}</h2>
      {!phoneOn && (
        <div className="space-y-2 pb-2">
          <p className="text-sm text-silver-300">{t('Notifications are not on for this phone yet.')}</p>
          <button type="button" className="btn-gold w-full" onClick={() => void turnOnPhone()}>{t('Turn on for this phone')}</button>
          {phoneNote && <p role="status" className="text-sm text-white">{phoneNote}</p>}
        </div>
      )}
      <Switch label="Tee times and reminders" on={s.tee} onChange={change('tee')} />
      <Switch label="Also email me" on={s.emailTee} onChange={change('emailTee')} small />
      <Switch label="Results" on={s.results} onChange={change('results')} />
      <Switch label="Chat" on={s.chat} onChange={change('chat')} />
      <Switch label="Followed players" on={s.follows} onChange={change('follows')} />
      {error && <p role="alert" className="text-sm font-semibold text-brandred-500">{error}</p>}
    </section>
  );
}
