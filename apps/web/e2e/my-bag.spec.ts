import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { centralToday } from '../src/lib/home';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('my bag: set my clubs, tap the club off the tee (before the score), fairways by club in My stats', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const pars = new Map((tee!.holes as { number: number; par: number }[]).map((h) => [h.number, h.par]));
  const me = await freshPlayer('bag1', 'Terry Bag');
  const p = await (await phoneAs(browser, baseURL, me.email)).newPage();

  // My bag: a typical bag until set; swap the 3 wood for a 3 hybrid.
  await p.goto('/me');
  await p.getByRole('link', { name: 'My bag' }).click();
  await expect(p.getByText('Not set yet: this is a typical bag.')).toBeVisible();
  await expect(p.getByTestId('bag-count')).toHaveText('14 clubs');
  await p.getByRole('button', { name: '3 hybrid' }).click();
  await expect(p.getByTestId('bag-count')).toHaveText('15 clubs · the rules allow 14');
  await expect(p.getByRole('button', { name: 'Save my bag' })).toBeDisabled();
  await p.getByRole('button', { name: '3 wood' }).click();
  await p.getByRole('button', { name: 'Save my bag' }).click();
  await expect(p.getByRole('status')).toHaveText('Bag saved');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/my-bag.png`, fullPage: true });
  }
  const { data: saved } = await admin.from('players').select('bag').eq('id', me.id).single();
  expect(saved!.bag).toEqual(['D', '5W', '3H', '4H', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW', 'Pu']);

  const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: centralToday(), holes: 18, start_hole: 1 }).select('id').single();
  const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 0 }).select('id').single();
  await p.goto(`/rounds/${r!.id}`);
  const tees = p.getByRole('group', { name: 'Off the tee' });
  await expect(tees.getByRole('button')).toHaveText(['Driver', '5W', '3H', '4H', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW']);
  // Hole 1: the tee shot comes first, then the score.
  await tees.getByRole('button', { name: 'Off the tee: Driver' }).click();
  await p.getByRole('button', { name: 'Terry Bag plus one' }).click();
  if (pars.get(1)! >= 4) await p.getByRole('button', { name: 'Fairway hit' }).click();
  await expect(p.getByTestId('hole-stats').locator('summary')).toContainText('Driver');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/tee-club.png`, fullPage: true });
  }
  await expect.poll(async () => (await admin.from('casual_scores').select('tee_club, gross').eq('round_player_id', rp!.id).eq('hole', 1).maybeSingle()).data, { timeout: 30_000 })
    .toEqual({ tee_club: 'D', gross: pars.get(1) });

  // The rest of the round, then My stats shows the clubs off the tee.
  await admin.from('casual_scores').upsert(Array.from({ length: 17 }, (_, i) => ({ round_player_id: rp!.id, hole: i + 2, gross: pars.get(i + 2)!, tee_club: i % 2 ? 'D' : '3H', fairway: pars.get(i + 2)! >= 4 ? 'hit' : null })), { onConflict: 'round_player_id,hole' });
  await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', r!.id);
  await p.goto('/stats');
  const off = p.getByRole('table', { name: 'By club off the tee' });
  await expect(off.getByRole('row', { name: /^Driver/ })).toContainText('9');
  await expect(off.getByRole('row', { name: /^3 hybrid/ })).toContainText('9');

  await admin.from('casual_rounds').delete().eq('id', r!.id);
  await removePlayer(me);
});

test('my bag: mini driver, 4 wood, 7 hybrid and chipper (Stephen, 0092)', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('bag92', 'Stephen Bag');
  try {
    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await p.goto('/me/bag');
    // Typical 14: take out the 5 wood, 4 hybrid, gap wedge and lob wedge; put in the four new clubs.
    for (const out of ['5 wood', '4 hybrid', 'Gap wedge', 'Lob wedge']) await p.getByRole('button', { name: out, exact: true }).click();
    for (const add of ['Mini driver', '4 wood', '7 hybrid', 'Chipper']) await p.getByRole('button', { name: add, exact: true }).click();
    await expect(p.getByTestId('bag-count')).toHaveText('14 clubs');
    await p.getByRole('button', { name: 'Save my bag' }).click();
    await expect(p.getByRole('status')).toHaveText('Bag saved');
    if (shots) {
      await p.addStyleTag({ content: flow });
      await p.screenshot({ path: `${shots}/my-bag-new-clubs.png` });
    }
    const { data: saved } = await admin.from('players').select('bag').eq('id', me.id).single();
    expect(saved!.bag).toEqual(['D', 'MD', '3W', '4W', '7H', '5i', '6i', '7i', '8i', '9i', 'PW', 'SW', 'Ch', 'Pu']);

    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: centralToday(), holes: 18, start_hole: 1 }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 0 }).select('id').single();
    await p.goto(`/rounds/${r!.id}`);
    const tees = p.getByRole('group', { name: 'Off the tee' });
    await expect(tees.getByRole('button')).toHaveText(['Driver', 'Mini D', '3W', '4W', '7H', '5i', '6i', '7i', '8i', '9i', 'PW', 'SW', 'Chipper']);
    await tees.getByRole('button', { name: 'Off the tee: Mini driver' }).click();
    await p.getByRole('button', { name: 'Stephen Bag plus one' }).click();
    await expect.poll(async () => (await admin.from('casual_scores').select('tee_club').eq('round_player_id', rp!.id).eq('hole', 1).maybeSingle()).data?.tee_club, { timeout: 30_000 }).toBe('MD');
  } finally {
    await removePlayer(me);
  }
});
