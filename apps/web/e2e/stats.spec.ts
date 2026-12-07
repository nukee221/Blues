import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('stats: tap putts and fairway on the everyday card, then My stats', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const me = await freshPlayer('stats', 'Riley Stats');
  const round = async (date: string, finished: boolean) => {
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: date, holes: 18, finished_at: finished ? new Date().toISOString() : null }).select('id').single();
    const { data: rps } = await admin.from('casual_round_players').insert([{ round_id: r!.id, player_id: me.id, position: 1, course_handicap: 25 }, { round_id: r!.id, guest_name: 'Uncle Ray', position: 2 }]).select('id, player_id');
    return { id: r!.id, mine: rps!.find((x) => x.player_id)!.id, guest: rps!.find((x) => !x.player_id)!.id };
  };

  // An older round without stats: 1 over on every hole (90).
  const old = await round('2026-11-01', true);
  await admin.from('casual_scores').insert(holes.map((h) => ({ round_player_id: old.mine, hole: h.number, gross: h.par + 1 })));

  // Today's round: hole 1 on the card.
  const r = await round(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()), false);
  const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
  await p.goto(`/rounds/${r.id}`);
  await expect(p.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
  const panel = p.getByTestId('hole-stats');
  await expect(panel).toHaveCount(1); // only on my own row
  await expect(panel).toContainText('enter a score first');
  await p.getByRole('button', { name: `${me.name} plus one` }).click();
  await p.getByRole('button', { name: 'Uncle Ray plus one' }).click();
  await panel.getByRole('button', { name: '2 putts' }).click();
  await panel.getByRole('button', { name: 'Fairway hit' }).click();
  await panel.getByRole('button', { name: '0 penalty strokes' }).click();
  await expect(panel.getByRole('button', { name: '2 putts' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel).toContainText('2 putts · green in regulation');
  await expect(panel.getByRole('group', { name: 'Up & down' })).toHaveCount(0); // hit the green
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.getByRole('heading', { name: 'Hole 1' }).scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/stats-card.png` });
  }
  await expect.poll(async () => (await admin.from('casual_scores').select('putts, fairway, penalties').eq('round_player_id', r.mine).eq('hole', 1).maybeSingle()).data, { timeout: 30000 })
    .toEqual({ putts: 2, fairway: 'hit', penalties: 0 });
  const { data: guestRow } = await admin.from('casual_scores').select('gross, putts').eq('round_player_id', r.guest).eq('hole', 1).single();
  expect(guestRow).toEqual({ gross: 4, putts: null });

  // The rest of the round: pars, 2 putts, fairway hit on even holes and missed left on odd ones; then finish.
  await admin.from('casual_scores').insert(holes.slice(1).map((h) => ({
    round_player_id: r.mine, hole: h.number, gross: h.par, putts: 2, penalties: 0, fairway: h.par === 3 ? null : h.number % 2 ? 'left' : 'hit',
  })));
  await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', r.id);

  await p.goto('/me');
  await p.getByRole('link', { name: 'My stats' }).click();
  await expect(p.getByRole('heading', { name: 'My stats' })).toBeVisible();
  await expect(p.getByText('2 finished rounds.')).toBeVisible();
  const tile = (name: string) => p.locator('.row-card', { hasText: name });
  await expect(tile('Average 18')).toContainText('81');
  await expect(tile('Putts per round')).toContainText('36');
  await expect(tile('Greens in regulation')).toContainText('100%');
  await expect(tile('Fairways hit')).toContainText('64%'); // 9 of 14
  await expect(tile('Fairways hit')).toContainText('Missed left 36%');
  await expect(p.getByRole('row').nth(1)).toContainText('72 E');
  await expect(p.getByRole('row').nth(2)).toContainText('90 +18');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/stats-page.png`, fullPage: true });
  }

  await removePlayer(me);
});
