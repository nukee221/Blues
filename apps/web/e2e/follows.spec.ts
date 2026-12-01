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
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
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
    await page.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/following-strip.png`, fullPage: true });
  }
});
