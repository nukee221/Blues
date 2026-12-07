import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('feed: follow a player from their page, see their round with highlights, like and comment; followers list', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const evan = await freshPlayer('feedevan', 'Ellis Feed');

  // Evan's finished everyday round: par everywhere except a birdie on 4 and a bogey on 9.
  const { data: r } = await admin.from('casual_rounds').insert({
    created_by: evan.id, tee_id: tee!.id, play_date: '2026-12-05', holes: 18, finished_at: new Date().toISOString(),
    weather: { tempF: 61, windMph: 8, gustMph: null, windDir: 'NW', rainIn: 0, summary: 'Sunny', source: 'nws', from: '', to: '' },
  }).select('id').single();
  const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: evan.id, position: 1 }).select('id').single();
  await admin.from('casual_scores').insert(holes.map((h) => ({ round_player_id: rp!.id, hole: h.number, gross: h.par + (h.number === 4 ? -1 : h.number === 9 ? 1 : 0) })));

  // Sam signed up on their own and follows nobody yet.
  const sam = `zfeedsam${Date.now()}@example.test`;
  await admin.from('players').insert({ name: 'Sam Lofton', email: sam, on_tour: false });
  const s = await (await phoneAs(browser, baseURL, sam)).newPage();
  await s.goto('/feed');
  await expect(s.getByText('You’re not following anyone yet.')).toBeVisible();

  // Evan's page: the round, then Follow.
  await s.goto(`/players/${evan.id}`);
  const card = s.getByTestId('feed-item').first();
  await expect(card).toContainText('Cherokee Ridge Country Club');
  await expect(card.getByTestId('feed-best')).toHaveText('Birdie on 4');
  await s.getByRole('button', { name: `Follow ${evan.name}` }).click();
  await expect(s.getByRole('button', { name: `Unfollow ${evan.name}` })).toBeVisible();

  // The feed: Evan's round; like and comment.
  await s.goto('/feed');
  const item = s.getByTestId('feed-item').first();
  await expect(item).toContainText(evan.name);
  await expect(item).toContainText('72');
  await expect(item).toContainText('E');
  await expect(item).toContainText('1 birdie · 16 pars · 1 bogey');
  await expect(item).toContainText('Played in 61°F');
  await item.getByRole('button', { name: 'Like' }).click();
  await expect(item.getByRole('button', { name: 'Unlike' })).toContainText('1');
  await item.getByLabel(`Comment on ${evan.name}’s round`).fill('Nice birdie on 4!');
  await item.getByRole('button', { name: 'Post' }).click();
  await expect(item.getByRole('list', { name: 'Comments' })).toContainText('Sam Lofton Nice birdie on 4!');
  if (shots) {
    await s.addStyleTag({ content: flow });
    await s.screenshot({ path: `${shots}/feed.png`, fullPage: true });
  }

  // Evan: a follower; the comment on his own round, which he can delete.
  const e = await (await phoneAs(browser, baseURL, evan.email)).newPage();
  await e.goto('/me');
  await e.getByRole('link', { name: '1 followers' }).click();
  await expect(e.getByRole('list', { name: 'Followers' })).toContainText('Sam Lofton');
  if (shots) await e.screenshot({ path: `${shots}/feed-followers.png` });
  await e.goto(`/players/${evan.id}`);
  if (shots) {
    await e.addStyleTag({ content: flow });
    await e.screenshot({ path: `${shots}/feed-player.png`, fullPage: true });
  }
  await e.getByRole('button', { name: 'Delete comment by Sam Lofton' }).click();
  await expect(e.getByRole('list', { name: 'Comments' })).toHaveCount(0);

  await removePlayer(evan);
});
