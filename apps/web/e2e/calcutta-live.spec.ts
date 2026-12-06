import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('calcutta live in the app: commissioner puts players up, phones bid and update live, Sold and Pass', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').range(1, 4);
  const ps = players!;
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Live Calcutta', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'gross', registration_deadline: deadline }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' });
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  // Commissioner: live in the app, $20 minimum, beat by $5.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Calcutta' });
  await box.getByRole('button', { name: 'Live in the app' }).click();
  await box.getByLabel('Minimum bid in dollars').fill('20');
  await box.getByLabel('Raise in dollars').fill('5');
  await box.getByRole('button', { name: 'Save Calcutta' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  const auct = box.getByLabel('Auctioneer');
  await auct.getByRole('listitem').filter({ hasText: ps[0]!.name }).getByRole('button', { name: 'Put up' }).click();
  await expect(auct).toContainText(`Up now${ps[0]!.name}No bids yet`);

  // Two players bid; each phone updates without a reload.
  const a = await (await phoneAs(browser, baseURL, ps[1]!.email as string)).newPage();
  const b = await (await phoneAs(browser, baseURL, ps[2]!.email as string)).newPage();
  await a.goto(`/events/${ev!.id}`);
  await b.goto(`/events/${ev!.id}`);
  const liveA = a.getByRole('region', { name: '🔴 Calcutta auction · live' });
  const liveB = b.getByRole('region', { name: '🔴 Calcutta auction · live' });
  await liveA.getByRole('button', { name: 'Bid $20' }).click();
  await expect(liveA).toContainText('$20 · you’re high');
  await expect(liveB).toContainText(`$20 · ${ps[1]!.name}`);
  await liveB.getByRole('button', { name: 'Bid $25' }).click();
  await expect(liveA).toContainText(`$25 · ${ps[2]!.name}`);
  await liveA.getByLabel(`Your own bid on ${ps[0]!.name}`).fill('30');
  await liveA.getByRole('button', { name: 'Bid', exact: true }).click();
  await expect(liveA.getByRole('status')).toHaveText('Bid in');
  await expect(liveB).toContainText(`$30 · ${ps[1]!.name}`);
  if (shots) {
    await b.addStyleTag({ content: flow });
    await liveB.scrollIntoViewIfNeeded();
    await b.screenshot({ path: `${shots}/calcutta-live.png` });
  }

  // The commissioner sees it and sells.
  await expect(auct).toContainText(`$30 · ${ps[1]!.name} · 3 bids`);
  if (shots) await auct.screenshot({ path: `${shots}/calcutta-auctioneer.png` });
  await auct.getByRole('button', { name: 'Sold' }).click();
  await expect(auct).toContainText('pot $30 · 1 sold, 3 to go');
  await expect(liveA).toContainText('Waiting for the commissioner to put up the next player');
  await expect(liveA).toContainText(`${ps[0]!.name} · ${ps[1]!.name}$30`);

  // Nobody bids on the next player: Sold is off, Pass puts them back in the list.
  await auct.getByRole('listitem').filter({ hasText: ps[3]!.name }).getByRole('button', { name: 'Put up' }).click();
  await expect(liveB).toContainText(`Up now${ps[3]!.name}`);
  await expect(auct.getByRole('button', { name: 'Sold' })).toBeDisabled();
  await auct.getByRole('button', { name: 'Pass' }).click();
  await expect(auct.getByRole('listitem').filter({ hasText: ps[3]!.name })).toBeVisible();
  const { data: lots } = await admin.from('calcutta_lots').select('player_id, buyer_player_id, price_cents').eq('event_id', ev!.id);
  expect(lots).toEqual([{ player_id: ps[0]!.id, buyer_player_id: ps[1]!.id, price_cents: 3000 }]);
});
