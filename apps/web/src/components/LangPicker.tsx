'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setLang } from '@/actions/lang';
import { LANGS, LANG_NAMES } from '@/lib/i18n';
import { useLang } from '@/components/LangProvider';

/** English / Español. Each choice says its own name, and the chosen one is marked with a check, not colour alone. */
export function LangPicker() {
  const lang = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label="Language / Idioma" className="grid grid-cols-2 gap-2">
      {LANGS.map((l) => (
        <button key={l} type="button" lang={l} disabled={pending} aria-pressed={l === lang}
          className={`min-h-[48px] rounded-lg border-2 px-3 font-semibold ${l === lang ? 'border-gold-400 bg-gold-400/15 text-gold-400' : 'border-white/20 text-white'}`}
          onClick={() => start(async () => { await setLang(l); router.refresh(); })}>
          {l === lang ? '✓ ' : ''}{LANG_NAMES[l]}
        </button>
      ))}
    </div>
  );
}
