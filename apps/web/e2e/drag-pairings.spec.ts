import { expect, test, type Locator, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

async function center(l: Locator, scroll = true) {
  if (scroll) await l.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** A finger: touch down, hold, slide to the target, lift (Chrome's touch input). */
async function fingerDrag(page: Page, from: Locator, to: Locator) {
  const a = await center(from, false);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
  await touch('touchStart', a);
  await page.waitForTimeout(450);
  const b = await center(to, false);
  for (let k = 1; k <= 8; k++) await touch('touchMove', { x: a.x + ((b.x - a.x) * k) / 8, y: a.y + ((b.y - a.y) * k) / 8 });
  await touch('touchEnd');
}

test('tee sheet: drag a player to another group, drop on a player to swap, undo, save', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').range(1, 6);
  const ps = players!;
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Pairings Shuffle', event_type: 'regular', format: 'stroke', status: 'registration_closed', handicap_mode: 'net' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-03-06', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g1 } = await admin.from('groups').insert({ round_id: rd!.id, tee_time: '08:00' }).select('id').single();
  const { data: g2 } = await admin.from('groups').insert({ round_id: rd!.id, tee_time: '08:10' }).select('id').single();
  await admin.from('group_players').insert(ps.slice(0, 3).map((p) => ({ group_id: g1!.id, player_id: p.id })));
  await admin.from('group_players').insert(ps.slice(3, 6).map((p) => ({ group_id: g2!.id, player_id: p.id })));

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}/rounds/${rd!.id}`);
  await c.addStyleTag({ content: flow });
  const group = (n: number) => c.locator('section[data-drop]').filter({ has: c.getByRole('heading', { name: `Group ${n}` }) });
  const chipOf = (i: number) => c.locator(`[data-swap="${ps[i]!.id}"]`);
  await expect(group(1)).toContainText(ps[0]!.name);

  // Mouse: drag player 0 into group 2.
  const a = await center(chipOf(0));
  await c.mouse.move(a.x, a.y);
  await c.mouse.down();
  // Group 2 is below the screen: hold near the bottom edge until it scrolls into reach, then drop on it.
  const h = c.viewportSize()!.height;
  await c.mouse.move(a.x, h - 40, { steps: 8 });
  await expect.poll(async () => (await group(2).getByRole('heading').boundingBox())?.y ?? h).toBeLessThan(h - 300);
  const b = await center(group(2).getByRole('heading'), false);
  await c.mouse.move(b.x, b.y, { steps: 4 });
  await c.mouse.up();
  await expect(c.getByRole('status')).toContainText(`Moved ${ps[0]!.name} to group 2`);
  await expect(group(2)).toContainText(ps[0]!.name);
  await expect(group(1)).not.toContainText(ps[0]!.name);

  // Undo puts them back.
  await c.getByRole('button', { name: 'Undo last change' }).click();
  await expect(group(1)).toContainText(ps[0]!.name);

  // Finger: press and hold player 1, drop on player 4 in group 2: they swap.
  // Both names on screen, away from the edges (where the page would scroll).
  const top = (await chipOf(1).evaluate((el) => el.getBoundingClientRect().top + window.scrollY));
  const bottom = (await chipOf(4).evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY));
  await c.evaluate((mid) => window.scrollTo(0, mid - window.innerHeight / 2 + 30), (top + bottom) / 2);
  await fingerDrag(c, chipOf(4), chipOf(1));
  await expect(c.getByRole('status')).toContainText(`Swapped ${ps[4]!.name} and ${ps[1]!.name}`);
  await expect(group(1)).toContainText(ps[4]!.name);
  await expect(group(2)).toContainText(ps[1]!.name);
  if (shots) await c.screenshot({ path: `${shots}/drag-swapped.png` });

  await c.getByRole('button', { name: 'Save groups' }).click();
  await expect(c.getByRole('status')).toHaveText('Groups saved');
  const { data: saved } = await admin.from('groups').select('tee_time, group_players(player_id)').eq('round_id', rd!.id).order('tee_time');
  const ids = (saved ?? []).map((g) => new Set((g.group_players as { player_id: string }[]).map((m) => m.player_id)));
  expect(ids[0]!.has(ps[4]!.id) && !ids[0]!.has(ps[1]!.id)).toBe(true);
  expect(ids[1]!.has(ps[1]!.id)).toBe(true);
});

test('tee sheet: while dragging, the target group lights up', async ({ browser }) => {
  test.skip(!shots, 'screenshot only');
  const { data: ev } = await admin.from('events').select('id, rounds(id)').eq('name', 'Pairings Shuffle').single();
  const rd = (ev!.rounds as { id: string }[])[0]!;
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}/rounds/${rd.id}`);
  await c.addStyleTag({ content: flow });
  const g2 = c.locator('section[data-drop]').filter({ has: c.getByRole('heading', { name: 'Group 2' }) });
  const chip = c.locator('section[data-drop]').filter({ has: c.getByRole('heading', { name: 'Group 1' }) }).locator('[data-swap]').first();
  const a = await center(chip);
  await c.mouse.move(a.x, a.y);
  await c.mouse.down();
  const h = c.viewportSize()!.height;
  await c.mouse.move(a.x, h - 40, { steps: 8 });
  await expect.poll(async () => (await g2.getByRole('heading').boundingBox())?.y ?? h).toBeLessThan(h - 300);
  const t = await center(g2.getByRole('heading'), false);
  await c.mouse.move(t.x, t.y + 40, { steps: 4 });
  await c.screenshot({ path: `${shots}/drag-moving.png` });
  await c.mouse.up();
});
