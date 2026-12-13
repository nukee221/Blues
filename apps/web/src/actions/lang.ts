'use server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { LANG_COOKIE, type Lang } from '@/lib/i18n';

/** English / Español on Me: kept on this phone for a year. */
export async function setLang(lang: Lang): Promise<void> {
  if (lang !== 'en' && lang !== 'es') return;
  (await cookies()).set(LANG_COOKIE, lang, { path: '/', maxAge: 365 * 86400, sameSite: 'lax' });
  revalidatePath('/', 'layout');
}
