import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { centralInputToIso } from '../src/lib/time';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('pace by player: slow players listed, flagged and kept apart by Make groups', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { count: holeCount } = await admin.from('holes').select('id', { count: 'exact', head: true }).eq('tee_id', tee!.id);
  const emails = Array.from({ length: 8 }, (_, i) => `player0${i + 1}@example.test`);
  const { data: ps } = await admin.from('players').select('id, name, email').in('email', emails);
  const by = (n: number) => ps!.find((p) => p.email === emails[n - 1])!;
  const [slowA, slowB] = [by(2), by(6)];

  // Two past rounds 20 and 30 days ago (target 4:15): every group takes 4:50.
  const { data: past } = await admin.from('events').insert({ season_id: season!.id, name: 'Past Pace', event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'net', registration_deadline: new Date().toISOString() }).select('id').single();
  for (const [k, daysAgo] of [20, 30].entries()) {
    const date = new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10);
    const { data: rd } = await admin.from('rounds').insert({ event_id: past!.id, round_number: k + 1, tee_id: tee!.id, play_date: date, kind: 'stroke' }).select('id').single();
    const lineups = [[2, 1, 3, 4], [6, 5, 7, 8]];
    for (const [i, line] of lineups.entries()) {
      const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: `PP${'AB'[k]}${'CD'[i]}34`, tee_time: '08:00', play_date: date }).select('id').single();
      await admin.from('group_players').insert(line.map((n) => ({ group_id: g!.id, player_id: by(n).id, playing_handicap: 0 })));
      // both groups take 4:50
      const tee0 = Date.parse(centralInputToIso(`${date}T08:00`));
      const rows = line.flatMap((n) => Array.from({ length: holeCount! }, (_, h) => ({
        group_id: g!.id, player_id: by(n).id, hole: h + 1, gross: 4,
        created_at: new Date(tee0 + ((h + 1) / holeCount!) * 290 * 60000).toISOString(),
      })));
      expect((await admin.from('scores').insert(rows)).error).toBeNull();
    }
  }
  // A fast round for everyone but the two slow players: 3:50, pulling their averages under 15 over.
  const date = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
  const { data: rd3 } = await admin.from('rounds').insert({ event_id: past!.id, round_number: 3, tee_id: tee!.id, play_date: date, kind: 'stroke' }).select('id').single();
  for (const [i, line] of [[1, 3, 4], [5, 7, 8]].entries()) {
    const { data: g } = await admin.from('groups').insert({ round_id: rd3!.id, code: `PPF${'CD'[i]}34`, tee_time: '08:00', play_date: date }).select('id').single();
    await admin.from('group_players').insert(line.map((n) => ({ group_id: g!.id, player_id: by(n).id, playing_handicap: 0 })));
    const tee0 = Date.parse(centralInputToIso(`${date}T08:00`));
    const rows = line.flatMap((n) => Array.from({ length: holeCount! }, (_, h) => ({ group_id: g!.id, player_id: by(n).id, hole: h + 1, gross: 4, created_at: new Date(tee0 + ((h + 1) / holeCount!) * 200 * 60000).toISOString() })));
    expect((await admin.from('scores').insert(rows)).error).toBeNull();
  }

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin');
  await c.getByRole('link', { name: 'Pace by player' }).click();
  await expect(c.getByText('2 slow players · 8 with timed rounds')).toBeVisible();
  const items = c.getByRole('listitem');
  await expect(items.nth(0)).toContainText('slow');
  await expect(items.filter({ hasText: slowA.name })).toContainText('2 rounds · average 4:50');
  await expect(items.filter({ hasText: slowA.name })).toContainText('35 min over');
  await expect(items.filter({ hasText: by(1).name })).toContainText('3 rounds · average 4:20');
  await expect(items.filter({ hasText: by(1).name })).not.toContainText('slow');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.screenshot({ path: `${shots}/pace-players.png`, fullPage: true });
  }

  // Next event: Make groups (by handicap, 4s) keeps players 2 and 6 apart.
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Next Pace', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: new Date(Date.now() + 864e5 * 7).toISOString() }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-01', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  await c.goto(`/admin/events/${ev!.id}/rounds/${rd!.id}`);
  const apart = c.getByRole('checkbox', { name: /Keep slow players apart/ });
  await expect(apart).toBeChecked();
  await c.getByRole('button', { name: 'Make groups' }).click();
  const group = (n: number) => c.locator('section[data-drop]').filter({ has: c.getByRole('heading', { name: `Group ${n}` }) });
  for (const n of [1, 2]) await expect(group(n).getByText('slow', { exact: true })).toHaveCount(1);
  await expect(c.getByText(/slow players in this group/)).toHaveCount(0);
  if (shots) {
    await apart.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/pace-make-groups.png` });
    await group(1).scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/pace-groups.png` });
  }
});
