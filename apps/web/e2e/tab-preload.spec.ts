import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

// The tabs and Play load in the background (Stephen, Dec 2026): once a page has settled, the others open with no trip
// to the server. Loading Chat early must not mark it read.
test('tab pages load in the background; a background Chat load leaves the new-messages dot', async ({ browser }) => {
  const me = await freshPlayer('pre', 'Casey Preload');
  const { data: author } = await admin.from('players').select('id').eq('email', 'player01@example.test').single();
  const { data: msg } = await admin.from('chat_messages').insert({ author_id: author!.id, kind: 'user', body: 'Tee times are up' }).select('id').single();
  try {
    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await p.goto('/events');
    await expect(p.getByTestId('chat-dot')).toBeVisible();
    await p.waitForLoadState('networkidle'); // the tabs have loaded by now

    // Chat was loaded in the background, but not opened: still unread.
    await p.reload();
    await expect(p.getByTestId('chat-dot')).toBeVisible();
    await p.waitForLoadState('networkidle');

    // Cut the server off from the tab pages: they still open, from the copies loaded early.
    const asked: string[] = [];
    await p.route(/\/(standings|me|c|chat|rounds\/new)(\?|$)/, (r) => {
      if (r.request().headers()['next-action']) return r.continue(); // a button's save, not a page
      asked.push(r.request().url());
      return r.abort();
    });
    const nav = p.getByRole('navigation', { name: 'Primary' });
    await nav.getByRole('link', { name: 'Standings' }).click();
    await expect(p.getByRole('heading', { level: 1 })).toContainText('Standings');
    await nav.getByRole('link', { name: 'Me', exact: true }).click();
    await expect(p.getByRole('heading', { level: 1, name: 'Me' })).toBeVisible();
    await p.getByRole('link', { name: 'Play', exact: true }).click();
    await expect(p.getByRole('heading', { level: 1, name: 'Start a round' })).toBeVisible();
    expect(asked).toEqual([]);

    // Opening Chat for real marks it read.
    await p.unroute(/\/(standings|me|c|chat|rounds\/new)(\?|$)/);
    await nav.getByRole('link', { name: /Chat/ }).click();
    await expect(p.getByText('Tee times are up')).toBeVisible();
    await expect.poll(async () => (await admin.from('chat_reads').select('player_id').eq('player_id', me.id)).data?.length).toBe(1);
  } finally {
    if (msg) await admin.from('chat_messages').delete().eq('id', msg.id);
    await removePlayer(me);
  }
});
