'use client';
import { createContext, useContext, useMemo } from 'react';
import { tFor, type Lang, type T } from '@/lib/i18n';

const Ctx = createContext<Lang>('en');

/** The page's language for client components (set once in the root layout). */
export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <Ctx.Provider value={lang}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);

/** t() in a client component. */
export function useT(): T {
  const lang = useContext(Ctx);
  return useMemo(() => tFor(lang), [lang]);
}
