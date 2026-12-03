import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('best round only: the commissioner turns it on; the event leaderboard ranks by each player’s better round', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const par = new Map((tee!.holes as { number: number; par: number }[]).map((x) => [x.number, x.par]));
  const { data: players } = await admin.from('players').select('id, name').order('email').range(1, 3);
  const ps = players!;
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Season Kick-off', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  // A: E then +4. B: +3 then -2. C: +1 in round 1, not back for round 2.
  const over = [[0, 4], [3, -2], [1, null]];
  for (const round of [1, 2]) {
    const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: round, tee_id: tee!.id, play_date: `2027-02-${round === 1 ? '07' : '21'}`, kind: 'stroke' }).select('id').single();
    const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: round === 1 ? 'KOA234' : 'KOB234', tee_time: '09:00' }).select('id').single();
    const who = ps.filter((_, i) => over[i]![round - 1] !== null);
    await admin.from('group_players').insert(who.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
    await admin.from('scores').insert(who.flatMap((p) => {
      const o = over[ps.indexOf(p)]![round - 1]!;
      return [...par.entries()].map(([hole, pr]) => ({ group_id: g!.id, player_id: p.id, hole, gross: pr + (hole <= Math.abs(o) ? Math.sign(o) : 0) }));
    }));
  }

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Which rounds count' });
  await box.getByRole('button', { name: 'Best round only' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  await expect(box.getByRole('button', { name: 'Best round only' })).toHaveAttribute('aria-pressed', 'true');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/best-admin.png` });
  }

  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto(`/events/${ev!.id}/leaderboard?round=total`);
  await expect(p.getByText('only the best round counts')).toBeVisible();
  const rows = p.locator('tbody tr');
  await expect(rows.nth(0)).toContainText(ps[1]!.name.split(' ').pop()!);
  await expect(rows.nth(0)).toContainText('−2');
  await expect(rows.nth(1)).toContainText('E');
  await expect(rows.nth(2)).toContainText('+1');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/best-board.png` });
  }
});
