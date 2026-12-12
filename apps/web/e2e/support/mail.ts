import { expect } from '@playwright/test';

const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

/** Link in the newest Supabase sign-in email to `to` that arrived after `since` (read from the local Mailpit). */
export async function magicLinkFor(to: string, since: number): Promise<string> {
  let link = '';
  await expect
    .poll(
      async () => {
        const list = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()) as {
          messages: { ID: string; Created: string }[];
        };
        const fresh = list.messages.filter((m) => new Date(m.Created).getTime() >= since).sort((a, b) => b.Created.localeCompare(a.Created))[0];
        if (!fresh) return '';
        const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${fresh.ID}`)).json()) as { HTML: string; Text: string };
        const m = (msg.HTML + msg.Text).match(/https?:\/\/[^"'\s<>]*\/auth\/v1\/verify[^"'\s<>]*/);
        link = (m?.[0] ?? '').replace(/&amp;/g, '&');
        return link;
      },
      { timeout: 30_000, message: `no sign-in email for ${to} in Mailpit` },
    )
    .not.toBe('');
  return link;
}
