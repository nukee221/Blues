'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { appBuild, hasUnsentScores, isScorecardPath, updateState, type AppConfig, type UpdateState } from '@/lib/appVersion';
import { useT } from '@/components/LangProvider';

/**
 * In the store apps only: says when a newer app is out, and when this one is too old to keep working. Never blocks a
 * round: with unsent scores on the phone or a scorecard open it only asks to update after the round (reviewer,
 * 2026-12-15). Asks the server once per page load; no answer means nothing is shown.
 */
export function AppUpdateNotice({ platform }: { platform: 'ios' | 'android' }) {
  const t = useT();
  const path = usePathname();
  const [state, setState] = useState<UpdateState>('none');
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const build = appBuild(navigator.userAgent);
    if (build == null) return;
    let alive = true;
    fetch('/api/app/config', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<AppConfig>) : null))
      .then((config) => {
        if (!alive) return;
        let unsent = true;
        try {
          unsent = hasUnsentScores(window.localStorage);
        } catch {
          /* can't tell: treat as unsent, never block */
        }
        setState(updateState({ build, config, unsent, onCard: isScorecardPath(path) }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [path]);
  const store = platform === 'ios' ? 'App Store' : 'Google Play';
  if (state === 'none' || (hidden && state !== 'required')) return null;
  if (state === 'required') {
    return (
      <div role="alertdialog" aria-labelledby="update-title" data-testid="update-required" className="fixed inset-0 z-[60] flex items-center justify-center bg-navy-950/95 p-6 text-center text-white">
        <div className="max-w-sm space-y-3">
          <h2 id="update-title" className="display text-3xl">{t('Please update the app')}</h2>
          <p>{t('This version no longer works with the tour. Update it in the {store}.', { store })}</p>
        </div>
      </div>
    );
  }
  return (
    <div role="status" data-testid={`update-${state}`} className="fixed inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 mx-auto flex max-w-xl items-center justify-between gap-2 rounded-lg border-2 border-navy-950 bg-gold-400 px-3 py-2 text-sm font-semibold text-navy-950 shadow-lg">
      <span>
        ⓘ {state === 'after-round'
          ? t('Please update the app in the {store} after your round. Your scores are kept.', { store })
          : t('A new version of the app is in the {store}.', { store })}
      </span>
      <button type="button" onClick={() => setHidden(true)} className="min-h-[44px] min-w-[44px] rounded border-2 border-navy-950 px-2">{t('OK')}</button>
    </div>
  );
}
