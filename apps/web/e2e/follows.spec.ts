import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('following: people you may know (group mates first), follow one, see them on Me and their follower count', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(6);
  const byEmail = (e: string) => players!.find((p) => p.email === e)!;
  const me = byEmail('player03@example.test');
  const mate = byEmail('player04@example.test');
  // A past round where player03 played with player04; an upcoming event with player05 signed up too.
  const { data: past } = await admin.from('events').insert({ season_id: season!.id, name: 'Spring Classic', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: past!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-03-01', kind: 'stroke' }).select('id').single();
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: 'FLWGA2' }).select('id').single();
  await admin.from('group_players').insert([me, mate].map((p) => ({ group_id: g!.id, player_id: p.id })));
  const { data: next } = await admin.from('events').insert({ season_id: season!.id, name: 'Summer Open', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: new Date(Date.now() + 7 * 86400_000).toISOString() }).select('id').single();
  await admin.from('rounds').insert({ event_id: next!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-04', kind: 'stroke' });
  await admin.from('registrations').insert([me, mate, byEmail('player05@example.test')].map((p) => ({ event_id: next!.id, player_id: p.id })));

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto('/me');
  const may = page.getByRole('region', { name: 'People you may know' });
  await expect(may.getByRole('listitem').first()).toContainText(mate.name);
  await expect(may.getByRole('listitem').first()).toContainText('Played in your group');
  await may.getByRole('button', { name: `Follow ${mate.name}` }).click();
  const following = page.getByRole('region', { name: 'Following' });
  await expect(following).toContainText(mate.name);
  await expect(following).toContainText('next: '); // the earliest upcoming event they are signed up for (other checks may add earlier ones)
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await following.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/follows.png`, fullPage: true });
  }
  await page.goto(`/standings/${mate.id}`);
  await expect(page.getByText(/1\s+follower ·/)).toBeVisible();
  await page.getByRole('button', { name: `Unfollow ${mate.name}` }).click();
  await expect(page.getByRole('button', { name: `Follow ${mate.name}` })).toBeVisible();
  await expect(page.getByText(/0\s+followers ·/)).toBeVisible();
});

test('leaderboard: followed players are pinned in a Following strip and starred', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name, email').order('email').limit(8);
  const me = players!.find((p) => p.email === 'player03@example.test')!;
  const friend = players!.find((p) => p.email === 'player08@example.test')!;
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Follow Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-01', kind: 'stroke' }).select('id').single();
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code: 'FLWLB2' }).select('id').single();
  await admin.from('group_players').insert(players!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
  // Everyone pars 9 holes; the friend bogeys two, so they sit near the bottom of the board.
  await admin.from('scores').insert(pars.slice(0, 9).flatMap((h) => players!.map((p) => ({ group_id: g!.id, player_id: p.id, hole: h.number, gross: h.par + (p.id === friend.id && h.number <= 2 ? 1 : 0) }))));
  await admin.from('follows').insert({ follower_id: me.id, followee_id: friend.id });

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${ev!.id}/leaderboard`);
  const strip = page.getByRole('region', { name: 'Following' });
  await expect(strip).toContainText(friend.name);
  await expect(strip).toContainText('+2');
  await expect(page.locator('tbody tr').filter({ hasText: friend.name }).getByLabel('Following')).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/following-strip.png`, fullPage: true });
  }
});

test('find friends: search anyone with an account by name on Me, then follow (Stephen, 2026-12-13)', async ({ browser }) => {
  // Evan signs in once, so he has an account; a roster player who never signed in isn't found.
  await (await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage()).goto('/me');
  const { data: evan } = await admin.from('players').select('id').eq('email', 'player05@example.test').single();
  const { data: ghost } = await admin.from('players').insert({ name: 'Evangeline Nobody', email: 'ghost.find@example.test' }).select('id').single();
  try {
    const page = await (await phoneAs(browser, baseURL, 'player06@example.test')).newPage();
    await page.goto('/me');
    const find = page.getByRole('region', { name: 'Find friends' });
    await find.getByLabel('Search players by name').fill('evan');
    await find.getByRole('button', { name: 'Search' }).click();
    const list = find.getByRole('list', { name: 'Players found' });
    await expect(list).toContainText('Evan Brooks');
    await expect(list).not.toContainText('Evangeline Nobody');
    await expect(list).not.toContainText('@'); // no emails
    await list.getByRole('button', { name: 'Follow Evan Brooks' }).click();
    await expect(page.getByRole('region', { name: 'Following' })).toContainText('Evan Brooks');
    await find.getByLabel('Search players by name').fill('zzqq');
    await find.getByRole('button', { name: 'Search' }).click();
    await expect(find).toContainText('No one on the app by that name yet.');
    // Also on my own Following page (Stephen, 2026-12-13); a search keeps the Following tab.
    const { data: meRow } = await admin.from('players').select('id').eq('email', 'player06@example.test').single();
    await page.goto(`/players/${meRow!.id}/follows?tab=following`);
    const find2 = page.getByRole('region', { name: 'Find friends' });
    await find2.getByLabel('Search players by name').fill('evan');
    await find2.getByRole('button', { name: 'Search' }).click();
    await expect(find2.getByRole('list', { name: 'Players found' })).toContainText('Evan Brooks');
    await expect(page).toHaveURL(/tab=following/);
    await expect(page.getByRole('list', { name: 'Following' })).toContainText('Evan Brooks');
    // Not on someone else's page.
    await page.goto(`/players/${evan!.id}/follows?tab=following`);
    await expect(page.getByRole('region', { name: 'Find friends' })).toHaveCount(0);
  } finally {
    const { data: me } = await admin.from('players').select('id').eq('email', 'player06@example.test').single();
    await admin.from('follows').delete().eq('follower_id', me!.id).eq('followee_id', evan!.id);
    await admin.from('players').delete().eq('id', ghost!.id);
  }
});
