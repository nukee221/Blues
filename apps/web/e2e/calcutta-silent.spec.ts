import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('calcutta silent bids: players bid on their phones, the commissioner closes, high bids become the sales', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name, email').order('email').range(1, 4);
  const ps = players!;
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Silent Calcutta', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'gross', registration_deadline: deadline }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' });
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  // Commissioner: silent bids until tomorrow, $50 minimum, beat by $10.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Calcutta' });
  await box.getByRole('button', { name: 'Silent bids' }).click();
  const t = new Date(Date.now() + 864e5);
  await box.getByLabel('Bidding closes').fill(`${t.toISOString().slice(0, 10)}T20:00`);
  await box.getByLabel('Minimum bid in dollars').fill('50');
  await box.getByLabel('Raise in dollars').fill('10');
  await box.getByRole('button', { name: 'Save Calcutta' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');
  await expect(box).toContainText('Bidding open until');

  // Two players bid on player 0.
  const a = await (await phoneAs(browser, baseURL, ps[1]!.email as string)).newPage();
  const b = await (await phoneAs(browser, baseURL, ps[2]!.email as string)).newPage();
  await a.goto(`/events/${ev!.id}`);
  const bids = a.getByRole('region', { name: '🏆 Calcutta bids' });
  await expect(bids.getByLabel(`Your bid on ${ps[0]!.name}`)).toHaveValue('50');
  await bids.getByLabel(`Your bid on ${ps[0]!.name}`).fill('50');
  await bids.getByRole('listitem').filter({ hasText: ps[0]!.name }).getByRole('button', { name: 'Bid' }).click();
  await expect(bids.getByRole('listitem').filter({ hasText: ps[0]!.name })).toContainText('$50 · you’re high');

  await b.goto(`/events/${ev!.id}`);
  const bidsB = b.getByRole('region', { name: '🏆 Calcutta bids' });
  await expect(bidsB.getByLabel(`Your bid on ${ps[0]!.name}`)).toHaveValue('60');
  await bidsB.getByRole('listitem').filter({ hasText: ps[0]!.name }).getByRole('button', { name: 'Bid' }).click();
  await expect(bidsB.getByRole('listitem').filter({ hasText: ps[0]!.name })).toContainText('$60 · you’re high');

  // Player A is outbid; a bid under $70 is refused, $75 goes in. A also buys player 3 for the minimum.
  await a.reload();
  const rowA = bids.getByRole('listitem').filter({ hasText: ps[0]!.name });
  await expect(rowA).toContainText('$60 · 2 bids');
  await rowA.getByLabel(`Your bid on ${ps[0]!.name}`).fill('65');
  await rowA.getByRole('button', { name: 'Bid' }).click();
  await expect(rowA.getByRole('status')).toHaveText('Bid at least $70');
  await rowA.getByLabel(`Your bid on ${ps[0]!.name}`).fill('75');
  await rowA.getByRole('button', { name: 'Bid' }).click();
  await expect(rowA).toContainText('$75 · you’re high');
  await bids.getByRole('listitem').filter({ hasText: ps[3]!.name }).getByRole('button', { name: 'Bid' }).click();
  await expect(bids).toContainText('pot so far $125');
  if (shots) {
    await a.addStyleTag({ content: flow });
    await bids.scrollIntoViewIfNeeded();
    await a.screenshot({ path: `${shots}/calcutta-bids.png`, fullPage: true });
  }

  // The commissioner sees who is high, then closes bidding early.
  await c.reload();
  await expect(box).toContainText(`${ps[1]!.name} · $75 · 3 bids`);
  if (shots) await box.screenshot({ path: `${shots}/calcutta-silent-admin.png` });
  await box.getByRole('button', { name: 'Close bidding now' }).click();
  await box.getByRole('button', { name: 'Yes, close' }).click();
  await expect(box).toContainText('Auction results · pot $125 · 2 of 4 sold');
  await expect(box).toContainText(`${ps[1]!.name} · $75`);

  // The event page now shows the sales instead of the bid boxes.
  await a.reload();
  await expect(a.getByRole('region', { name: '🏆 Calcutta bids' })).toHaveCount(0);
  const board = a.getByRole('region', { name: '🏆 Calcutta' });
  await expect(board).toContainText('pot $125');

  // Reopened with a deadline that has passed: the next page view closes it again on its own.
  await admin.from('calcutta_lots').delete().eq('event_id', ev!.id);
  await admin.from('events').update({ calcutta_closed_at: null, calcutta_bid_deadline: new Date(Date.now() - 60000).toISOString() }).eq('id', ev!.id);
  await b.reload();
  await expect(b.getByRole('region', { name: '🏆 Calcutta' })).toContainText('pot $125');
  const { data: lots } = await admin.from('calcutta_lots').select('player_id, buyer_player_id, price_cents').eq('event_id', ev!.id);
  expect(lots).toHaveLength(2);
});
