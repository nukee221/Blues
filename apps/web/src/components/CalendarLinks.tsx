'use client';
import { useState } from 'react';
import { useT } from '@/components/LangProvider';

/** Events page: put the tour schedule in the phone's own calendar (a private link the calendar keeps up to date). */
export default function CalendarLinks({ apple, google, copy }: { apple: string; google: string; copy: string }) {
  const t = useT();
  const [msg, setMsg] = useState<string | null>(null);
  const link = 'press flex min-h-[44px] items-center justify-center rounded-lg border-2 border-gold-400/60 px-4 py-2 text-center font-semibold text-gold-400';
  return (
    <details className="row-card p-3" data-testid="calendar">
      <summary className="min-h-[44px] cursor-pointer py-2 font-semibold text-gold-400">{t('Add the schedule to my calendar')}</summary>
      <div className="space-y-3 pt-2">
        <p className="text-sm text-silver-300">{t('New events, new dates and cancellations show up by themselves. Your calendar checks for changes a few times a day; Google can take up to a day.')}</p>
        <a href={apple} className={link}>{t('iPhone, iPad or Mac')}</a>
        <a href={google} target="_blank" rel="noopener noreferrer" className={link}>{t('Google Calendar')}</a>
        <button type="button" className={`${link} w-full`} onClick={() => void (navigator.clipboard?.writeText(copy) ?? Promise.reject()).then(() => setMsg(t('Link copied. In your calendar app, choose “Add by URL” or “Subscribe”.')), () => setMsg(copy))}>{t('Another calendar: copy the link')}</button>
        <p role="status" className="break-all text-sm text-silver-300">{msg}</p>
        <p className="text-xs text-silver-300">{t('It shows event names, dates and courses, not scores or names. The link is yours: anyone who has it can see the schedule.')}</p>
      </div>
    </details>
  );
}
