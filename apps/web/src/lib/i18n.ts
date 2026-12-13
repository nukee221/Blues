/**
 * Spanish (Stephen, 2026-12-13, for the Panama group): the screens players use come in English or Spanish.
 * The English text is the key: t('Start a round') gives the Spanish from src/i18n/es.ts, or the English when a line
 * isn't translated yet. {name} in a line is filled from vars. Admin screens stay in English.
 */
import { ES } from '@/i18n/es';

export type Lang = 'en' | 'es';
export const LANGS: Lang[] = ['en', 'es'];
export const LANG_COOKIE = 'gfc-lang';
export const LANG_NAMES: Record<Lang, string> = { en: 'English', es: 'Español' };

/** The chosen language (cookie), else the phone's (Accept-Language: Spanish first means Spanish), else English. */
export function pickLang(cookie: string | undefined | null, acceptLanguage: string | undefined | null): Lang {
  if (cookie === 'en' || cookie === 'es') return cookie;
  const first = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  return first.startsWith('es') ? 'es' : 'en';
}

export type Vars = Record<string, string | number>;
export type T = (text: string, vars?: Vars) => string;

export function translate(lang: Lang, text: string, vars?: Vars): string {
  const line = lang === 'es' ? (ES[text] ?? text) : text;
  return vars ? line.replace(/\{(\w+)\}/g, (m: string, k: string) => (k in vars ? String(vars[k]) : m)) : line;
}

export const tFor = (lang: Lang): T => (text, vars) => translate(lang, text, vars);
