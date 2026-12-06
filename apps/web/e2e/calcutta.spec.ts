import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('calcutta: commissioner sets payouts and a club cut, types the sales, the event page pays the places', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.id).order('number');
  const par = new Map(((holes ?? []) as { number: number; par: number }[]).map((h) => [h.number, h.par]));
  const { data: players } = await admin.from('players').select('id, name').order('email').range(1, 4);
  const ps = players!;
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Calcutta Classic', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'gross', registration_deadline: deadline }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  // Commissioner: live auction, 50/30/20 (the default), Club takes 10%.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  const box = c.getByRole('region', { name: 'Calcutta' });
  await box.getByRole('button', { name: 'Live auction' }).click();
  await expect(box).toContainText('Total 100%');
  await box.getByRole('button', { name: 'Add a cut' }).click();
  await box.getByLabel('Cut 1 name').fill('Club');
  await box.getByRole('button', { name: 'Save Calcutta' }).click();
  await expect(box.getByRole('status')).toHaveText('Saved');

  // The sales: player 1's buyer is not on the tour, and player 1 buys back half.
  const sell = async (i: number, buyer: string | null, other: string | null, price: string, half = false) => {
    await box.getByRole('button', { name: new RegExp(`^${ps[i]!.name}`) }).click();
    if (buyer) await box.getByLabel(`Buyer of ${ps[i]!.name}`).selectOption({ label: buyer });
    else {
      await box.getByLabel(`Buyer of ${ps[i]!.name}`).selectOption('other');
      await box.getByLabel(`Buyer name for ${ps[i]!.name}`).fill(other!);
    }
    await box.getByLabel(`Price for ${ps[i]!.name}`).fill(price);
    if (half) await box.getByRole('checkbox', { name: new RegExp(`${ps[i]!.name} bought back half`) }).check();
    if (shots && half) {
      await c.addStyleTag({ content: flow });
      await box.getByLabel(`Price for ${ps[i]!.name}`).scrollIntoViewIfNeeded();
      await c.screenshot({ path: `${shots}/calcutta-sale.png` });
    }
    await box.getByRole('button', { name: 'Save sale' }).click();
    await expect(box.getByRole('button', { name: 'Save sale' })).toHaveCount(0);
  };
  await sell(0, ps[1]!.name, null, '200');
  await sell(1, null, 'Uncle Bob', '150', true);
  await sell(2, ps[3]!.name, null, '100');
  await sell(3, ps[0]!.name, null, '50');
  await expect(box).toContainText('Auction results · pot $500 · 4 of 4 sold');
  await expect(box).toContainText('Uncle Bob · $150 · ½ back');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await box.screenshot({ path: `${shots}/calcutta-admin.png` });
  }

  // The round: player 2 wins (−1), player 0 second (even), player 1 third (+1), player 3 fourth (+2). Cards signed.
  await admin.from('events').update({ status: 'in_progress' }).eq('id', ev!.id);
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: 'CAA234', tee_time: '08:00' }).select('id').single();
  await admin.from('group_players').insert(ps.map((x) => ({ group_id: g!.id, player_id: x.id, playing_handicap: 0 })));
  const toPar = [0, 1, -1, 2];
  const rows = ps.flatMap((x, i) => Array.from({ length: 18 }, (_, h) => ({ group_id: g!.id, player_id: x.id, hole: h + 1, gross: par.get(h + 1)! + (h === 0 ? toPar[i]! : 0) })));
  const { error } = await admin.from('scores').insert(rows);
  expect(error).toBeNull();

  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto(`/events/${ev!.id}`);
  const board = p.getByRole('region', { name: '🏆 Calcutta' });
  await expect(board).toContainText('Club 10% $50 · purse $450');
  await expect(board).toContainText('Payouts show once every card is signed.');
  await admin.from('groups').update({ locked: true }).eq('id', g!.id);
  await p.reload();
  await expect(board).toContainText(`1st ${ps[2]!.name}to ${ps[3]!.name}$225`);
  await expect(board).toContainText(`2nd ${ps[0]!.name}to ${ps[1]!.name}$135`);
  await expect(board).toContainText(`3rd ${ps[1]!.name}Uncle Bob $45 · ${ps[1]!.name} $45$90`);
  await board.getByText('Who bought whom (4)').click();
  if (shots) {
    await p.addStyleTag({ content: flow });
    await board.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/calcutta-board.png`, fullPage: true });
  }
});
