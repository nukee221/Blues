import { cookies, headers } from 'next/headers';
import { LANG_COOKIE, pickLang, tFor, type Lang, type T } from '@/lib/i18n';

/** This request's language: the English / Español choice on Me, else the phone's language. */
export async function getLang(): Promise<Lang> {
  const [c, h] = await Promise.all([cookies(), headers()]);
  return pickLang(c.get(LANG_COOKIE)?.value, h.get('accept-language'));
}

/** t() for a server page. */
export async function getT(): Promise<T> {
  return tFor(await getLang());
}
