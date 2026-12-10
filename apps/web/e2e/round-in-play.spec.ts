import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { centralToday } from '../src/lib/home';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('round in play: on the front page for everyone in it (not just who started it); penalties marked on the card', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const [steve, terry] = [await freshPlayer('ip1', 'Steve InPlay'), await freshPlayer('ip2', 'Terry InPlay')];
  // Steve starts the round and adds Terry; Steve had an OB and a water ball on hole 2.
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: steve.id, tee_id: tee!.id, play_date: centralToday(), holes: 18, start_hole: 1 }).select('id').single();
  const { data: rps } = await admin.from('casual_round_players').insert([
    { round_id: r!.id, player_id: steve.id, position: 0 }, { round_id: r!.id, player_id: terry.id, position: 1 },
  ]).select('id, player_id');
  const steveRow = rps!.find((x) => x.player_id === steve.id)!.id;
  await admin.from('casual_scores').insert([
    { round_player_id: steveRow, hole: 1, gross: 4, penalties: 0 },
    { round_player_id: steveRow, hole: 2, gross: 7, penalties: 2, penalty_types: ['ob', 'water'] },
  ]);

  // Terry didn't start it: it's on his front page anyway.
  const t = await (await phoneAs(browser, baseURL, terry.email)).newPage();
  await t.goto('/');
  const card = t.getByRole('region', { name: 'Round in play' });
  await expect(card).toContainText('Steve added you to a round');
  await expect(card.getByRole('link')).toContainText('Join');
  if (shots) {
    await t.addStyleTag({ content: flow });
    await t.screenshot({ path: `${shots}/round-in-play-home.png` });
  }
  await card.getByRole('link').click();
  await expect(t).toHaveURL(new RegExp(`/rounds/${r!.id}$`));
  await t.goto('/rounds');
  await expect(t.getByRole('region', { name: 'Round in play' })).toBeVisible();

  // Steve's card: hole 2 is marked in the hole list, and the penalty shows under his score.
  const s = await (await phoneAs(browser, baseURL, steve.email)).newPage();
  // Steve started it: his own front page says "Back to it".
  await s.goto('/');
  await expect(s.getByRole('region', { name: 'Round in play' })).toContainText('Back to it');
  await expect(s.getByRole('region', { name: 'Round in play' })).not.toContainText('added you');
  await s.goto(`/rounds/${r!.id}`);
  await expect(s.getByRole('button', { name: 'Hole 1', exact: true })).toBeVisible();
  const h2 = s.getByRole('button', { name: /^Hole 2, .*2 penalties: OB, Water$/ });
  await expect(h2).toBeVisible();
  await expect(s.getByTestId('hole-penalty')).toHaveCount(0);
  await h2.click();
  await expect(s.getByTestId('hole-penalty')).toHaveText('⚠ 2 penalties: OB, Water');
  if (shots) {
    await s.addStyleTag({ content: flow });
    await s.screenshot({ path: `${shots}/round-penalty.png`, fullPage: true });
  }

  // Finished: no longer "in play".
  await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', r!.id);
  await t.goto('/');
  await expect(t.getByRole('region', { name: 'Round in play' })).toHaveCount(0);

  await admin.from('casual_rounds').delete().eq('id', r!.id);
  await removePlayer(steve);
  await removePlayer(terry);
});
