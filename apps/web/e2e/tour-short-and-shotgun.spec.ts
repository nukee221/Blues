import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shot = (name: string) => (process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/${name}.png` } : null);

/** A two-player event in progress on the first tee, one card. */
async function twoPlayers(event: object, group: { code: string; start_hole?: number }, hcps: [number, number]) {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par, stroke_index)').limit(1).single();
  const holes = (tee!.holes as { number: number; par: number; stroke_index: number }[]).sort((a, b) => a.number - b.number);
  const { data: players } = await admin.from('players').select('id, name').order('email').limit(2);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', ...event }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-03-27', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id, in_nassau: true })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, ...group }).select('id').single();
  await admin.from('group_players').insert(players!.map((p, k) => ({ group_id: g!.id, player_id: p.id, playing_handicap: hcps[k] })));
  return { eventId: ev!.id as string, roundId: rd!.id as string, groupId: g!.id as string, holes, players: players! };
}

test('a quota round cut to nine holes: the leaderboard and the card show the same nine-hole quota', async ({ browser }) => {
  const s = await twoPlayers({ name: 'Quota Rain Day', scoring: 'quota' }, { code: 'QRN234' }, [0, 18]);
  // Pars and bogeys through 11, both exactly to handicap; then only the front nine counts.
  await admin.from('scores').insert(s.players.flatMap((p, k) => s.holes.slice(0, 11).map((h) => ({ group_id: s.groupId, player_id: p.id, hole: h.number, gross: h.par + k }))));
  await admin.from('rounds').update({ holes_counted: [1, 2, 3, 4, 5, 6, 7, 8, 9] }).eq('id', s.roundId);

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${s.eventId}/leaderboard`);
  await expect(page.getByText('Quota 18 · 18 pts')).toBeVisible();
  await expect(page.getByText('Quota 9 · 9 pts')).toBeVisible();
  const a = shot('quota-nine-board'); if (a) await page.screenshot(a);

  const card = await (await anonymousPhone(browser, baseURL)).newPage();
  await card.goto('/c/QRN234');
  await expect(card.getByText(/18 of 18 pts thru 9/)).toBeVisible();
  await expect(card.getByText(/9 of 9 pts thru 9/)).toBeVisible();
});

test('a Nassau for a group that starts on 10: the back nine shows while they play it', async ({ browser }) => {
  const s = await twoPlayers({ name: 'Shotgun Nassau', scoring: 'strokes', nassau_mode: 'gross', nassau_type: 'match', nassau_cents: 500 }, { code: 'SHG234', start_hole: 10 }, [0, 0]);
  // The first player wins 10; the rest of the back nine is halved.
  await admin.from('scores').insert(s.players.flatMap((p, k) => s.holes.slice(9).map((h) => ({ group_id: s.groupId, player_id: p.id, hole: h.number, gross: h.par + (h.number === 10 ? k : 0) }))));

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto(`/events/${s.eventId}`);
  const nassau = page.locator('section[aria-labelledby="nassau"]');
  await nassau.getByText(`${s.players[0]!.name} vs ${s.players[1]!.name}`).or(nassau.getByText(`${s.players[1]!.name} vs ${s.players[0]!.name}`)).click();
  const row = (label: string) => nassau.locator('details li').filter({ hasText: label });
  await expect(row('Back 9')).toContainText(`${s.players[0]!.name} won 1 up`);
  await expect(row('Front 9')).toContainText('All square · 9 to play');
  await expect(row('Overall')).toContainText(`${s.players[0]!.name} 1 up · 9 to play`);
  const a = shot('shotgun-nassau'); if (a) { await nassau.scrollIntoViewIfNeeded(); await page.screenshot(a); }
});
