import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('league chat: a sign-up posts tour news; players post, react and delete; the tab shows a dot for new messages', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events').insert({
    season_id: season!.id, name: 'Huntsville Open', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'net',
    field_limit: 16, registration_deadline: new Date(Date.now() + 7 * 86400_000).toISOString(),
  }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-12', kind: 'stroke' });

  // player03 signs up -> "… signed up for Huntsville Open (1 of 16)."
  const me = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await me.goto(`/events/${ev!.id}`);
  await me.getByRole('button', { name: 'Register' }).click();
  await expect(me.getByRole('button', { name: 'Withdraw' })).toBeVisible();
  await me.getByRole('link', { name: 'Chat' }).click();
  await expect(me.getByRole('listitem', { name: 'Tour news' }).last()).toContainText('signed up for Huntsville Open (1 of 16)');
  await me.getByLabel('Message', { exact: true }).fill('Who’s in for the Open? ⛳');
  await me.getByRole('button', { name: 'Send' }).click();
  await expect(me.getByRole('list', { name: 'Messages' })).toContainText('Who’s in for the Open?');

  // player04 has not opened the chat: the tab shows the dot; reacting and the message are there.
  const other = await (await phoneAs(browser, baseURL, 'player04@example.test')).newPage();
  await other.goto('/events');
  await expect(other.getByTestId('chat-dot')).toBeVisible();
  await other.getByRole('link', { name: 'Chat' }).click();
  const post = other.getByRole('listitem').filter({ hasText: 'Who’s in for the Open?' });
  await post.getByRole('button', { name: 'React 👏' }).click();
  await expect(post.getByRole('button', { name: 'Remove 👏' })).toContainText('1');
  await expect(post.getByRole('button', { name: 'Delete' })).toHaveCount(0); // not theirs
  await other.goto('/events');
  await expect(other.getByTestId('chat-dot')).toHaveCount(0); // read now

  if (process.env.SHOT_DIR) {
    await me.reload();
    await me.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await me.screenshot({ path: `${process.env.SHOT_DIR}/chat.png`, fullPage: true });
  }
  // The author deletes their own message.
  me.on('dialog', (d) => void d.accept());
  await me.getByRole('listitem').filter({ hasText: 'Who’s in for the Open?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(me.getByRole('list', { name: 'Messages' })).not.toContainText('Who’s in for the Open?');
});
