import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { centralToday } from '../src/lib/home';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('settle up: money games added together; the payer gets Venmo and Cash App buttons to the right person', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const [me, terry] = [await freshPlayer('settle1', 'Steve Settle'), await freshPlayer('settle2', 'Terry Settle')];
  try {
    // Steve adds his handles on Me › Venmo / Cash App (typed with @ and $: cleaned).
    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await p.goto('/me');
    await p.getByRole('link', { name: 'Venmo / Cash App' }).click();
    await p.getByLabel('Venmo username').fill('@steve-settle');
    await p.getByLabel('Cash App $cashtag').fill('$x');
    await p.getByRole('button', { name: 'Save' }).click();
    await expect(p.getByRole('status')).toHaveText('Saved');
    await expect(p.getByLabel('Venmo username')).toHaveValue('steve-settle');
    await admin.from('players').update({ venmo: 'terry-golf', cashapp: 'TerryG' }).eq('id', terry.id);

    // Skins, $5 a skin: Terry birdies hole 1, everyone pars hole 2.
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: centralToday(), holes: 18 }).select('id').single();
    const { data: rps } = await admin.from('casual_round_players').insert([
      { round_id: r!.id, player_id: me.id, position: 0 }, { round_id: r!.id, player_id: terry.id, position: 1 }, { round_id: r!.id, guest_name: 'Ray', position: 2 },
    ]).select('id, player_id, guest_name');
    const row = (f: (x: { player_id: string | null; guest_name: string | null }) => boolean) => rps!.find(f)!.id;
    const [mine, his, ray] = [row((x) => x.player_id === me.id), row((x) => x.player_id === terry.id), row((x) => x.guest_name === 'Ray')];
    const [h1, h2] = [holes[0]!, holes[1]!];
    await admin.from('casual_scores').insert([
      { round_player_id: mine, hole: 1, gross: h1.par + 1 }, { round_player_id: his, hole: 1, gross: h1.par - 1 }, { round_player_id: ray, hole: 1, gross: h1.par + 1 },
      { round_player_id: mine, hole: 2, gross: h2.par }, { round_player_id: his, hole: 2, gross: h2.par }, { round_player_id: ray, hole: 2, gross: h2.par },
    ]);
    await admin.from('casual_round_games').insert({ round_id: r!.id, kind: 'skins', stake_cents: 500, settings: { counts: 'gross', carryover: true, money: 'per_skin', strokes: {} } });

    await p.goto(`/rounds/${r!.id}`);
    const box = p.getByTestId('settle-up');
    await expect(box).toContainText('Skins');
    await expect(box).toContainText('So far');
    const pays = box.getByTestId('settle-pay');
    await expect(pays).toHaveCount(2);
    const minePay = pays.filter({ hasText: 'You pay' });
    await expect(minePay).toContainText('You pay Terry Settle $5');
    const venmo = minePay.getByRole('link', { name: 'Pay with Venmo' });
    await expect(venmo).toHaveAttribute('href', /^https:\/\/venmo\.com\/terry-golf\?txn=pay&amount=5\.00&note=Golf%20at%20Cherokee%20Ridge%20Country%20Club%3A%20Skins$/);
    await expect(minePay.getByRole('link', { name: 'Pay with Cash App' })).toHaveAttribute('href', 'https://cash.app/$TerryG/5.00');
    // Ray (a guest) pays too, but only his own phone would get buttons: Steve just sees the line.
    await expect(pays.filter({ hasText: 'Ray pays' })).toContainText('Ray pays Terry Settle $5');
    await expect(pays.filter({ hasText: 'Ray pays' }).getByRole('link')).toHaveCount(0);
    if (shots) {
      await p.addStyleTag({ content: flow });
      await box.scrollIntoViewIfNeeded();
      await box.screenshot({ path: `${shots}/settle-up.png` });
    }

    // Terry's phone: he's owed, so no buttons; it says who pays him.
    const t = await (await phoneAs(browser, baseURL, terry.email)).newPage();
    await t.goto(`/rounds/${r!.id}`);
    await expect(t.getByTestId('settle-up')).toContainText('Steve Settle pays you $5');
    await expect(t.getByTestId('settle-up').getByRole('link')).toHaveCount(0);

    await admin.from('casual_rounds').delete().eq('id', r!.id);
  } finally {
    await removePlayer(me);
    await removePlayer(terry);
  }
});
