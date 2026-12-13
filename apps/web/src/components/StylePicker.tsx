'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setAppStyle } from '@/actions/appStyle';
import { APP_STYLES, STYLE_INFO, type AppStyle } from '@/lib/appStyle';
import { useT } from '@/components/LangProvider';

/** Me page: pick how the app looks (Batch 7 step 3). The page switches at once; saved for every phone you sign in on. */
export function StylePicker({ current }: { current: AppStyle }) {
  const router = useRouter();
  const t = useT();
  const [style, setStyle] = useState(current);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const pick = (s: AppStyle) => {
    if (s === style) return;
    const before = style;
    setStyle(s);
    setError(null);
    document.documentElement.dataset.theme = s;
    start(async () => {
      const r = await setAppStyle(s);
      if (!r.ok) {
        setStyle(before);
        document.documentElement.dataset.theme = before;
        setError(r.error);
      }
      router.refresh();
    });
  };
  return (
    <div className="space-y-2" role="group" aria-label="App style">
      {APP_STYLES.map((s) => {
        const info = STYLE_INFO[s];
        const on = s === style;
        return (
          <button
            key={s}
            type="button"
            aria-pressed={on}
            disabled={pending}
            onClick={() => pick(s)}
            className={`flex min-h-[64px] w-full items-center gap-3 rounded-lg border-2 p-3 text-left ${on ? 'border-gold-400 bg-white/10' : 'border-white/15'}`}
          >
            <span className="flex shrink-0 overflow-hidden rounded-md border border-white/20" aria-hidden>
              {info.swatch.map((c) => <span key={c} className="h-10 w-5" style={{ background: c }} />)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-white">{t(info.name)}</span>
              <span className="block text-sm text-silver-300">{t(info.about)}</span>
            </span>
            {on && <span className="text-sm font-semibold text-gold-400">{t("On")}</span>}
          </button>
        );
      })}
      {error && <p role="alert" className="text-sm text-brandred-500">{error}</p>}
    </div>
  );
}
