import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { centralToday } from '../src/lib/home';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('edit the group: add a tour player on other tees, change tees, add and remove a guest, remove a player with scores', async ({ browser }) => {
  const { data: blue } = await admin.from('tees').select('id, course_id, holes(number, par, stroke_index)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  // A White tee on the same course (par 72), for the test.
  const { data: white } = await admin.from('tees').insert({ course_id: blue!.course_id, name: 'White', rating: 69.0, slope: 120, par: 72 }).select('id').single();
  await admin.from('holes').insert((blue!.holes as { number: number; par: number; stroke_index: number }[]).map((h) => ({ tee_id: white!.id, number: h.number, par: h.par, stroke_index: h.stroke_index })));
  const [steve, terry] = [await freshPlayer('ge1', 'Steve Group'), await freshPlayer('ge2', 'Terry Group')];
  await admin.from('players').update({ handicap_index: 10 }).eq('id', steve.id);
  await admin.from('players').update({ handicap_index: 12 }).eq('id', terry.id);
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: steve.id, tee_id: blue!.id, play_date: centralToday(), holes: 18, start_hole: 1 }).select('id').single();
  await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: steve.id, position: 0, course_handicap: 13 });

  const p = await (await phoneAs(browser, baseURL, steve.email)).newPage();
  p.on('dialog', (d) => void d.accept());
  await p.goto(`/rounds/${r!.id}`);
  await p.getByRole('button', { name: 'Round menu' }).click();
  await p.getByRole('button', { name: 'Edit group' }).click();
  const ed = p.getByRole('region', { name: 'Edit group' });
  // Terry joins on the White tees.
  await ed.getByLabel('New player’s tees').selectOption({ label: 'White' });
  await ed.getByLabel('Tour player to add').selectOption({ label: 'Terry Group' });
  await ed.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect(p.getByTestId('group-msg')).toHaveText('Terry Group added');
  const { data: t1 } = await admin.from('casual_round_players').select('id, tee_id, course_handicap').eq('round_id', r!.id).eq('player_id', terry.id).single();
  expect(t1).toMatchObject({ tee_id: white!.id, course_handicap: 10 }); // 12 × 120/113 + (69 − 72) = 9.7 → 10
  await expect(p.getByRole('listitem').filter({ hasText: 'Terry Group' }).getByTestId('player-tee')).toHaveText('White tees');

  // Steve moves up to the White tees too: his handicap follows (10 × 120/113 − 3 = 7.6 → 8).
  await ed.getByLabel('Steve Group: tees').selectOption({ label: 'White · 69.0/120' });
  await expect(p.getByTestId('group-msg')).toHaveText('Steve Group now plays the White tees');
  const { data: s1 } = await admin.from('casual_round_players').select('tee_id, course_handicap').eq('round_id', r!.id).eq('player_id', steve.id).single();
  expect(s1).toEqual({ tee_id: white!.id, course_handicap: 8 });

  // A guest, then out again.
  await ed.getByLabel('New player’s tees').selectOption({ label: 'Blue' });
  await ed.getByLabel('Guest’s name').fill('Bob Guest');
  await ed.getByRole('button', { name: 'Add', exact: true }).last().click();
  await expect(p.getByTestId('group-msg')).toHaveText('Bob Guest added');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/edit-group.png`, fullPage: true });
  }
  await ed.getByRole('listitem', { name: 'Bob Guest' }).getByRole('button', { name: 'Remove' }).click();
  await expect(p.getByTestId('group-msg')).toHaveText('Bob Guest removed');

  // Terry has scores: the page asks first, and his scores go with him.
  await admin.from('casual_scores').insert({ round_player_id: t1!.id, hole: 1, gross: 5 });
  await p.reload();
  await p.getByRole('button', { name: 'Round menu' }).click();
  await p.getByRole('button', { name: 'Edit group' }).click();
  let asked = '';
  p.removeAllListeners('dialog');
  p.on('dialog', (d) => { asked = d.message(); void d.accept(); });
  await ed.getByRole('listitem', { name: 'Terry Group' }).getByRole('button', { name: 'Remove' }).click();
  await expect(p.getByTestId('group-msg')).toHaveText('Terry Group removed');
  expect(asked).toBe('Remove Terry Group and their 1 score?');
  const { count } = await admin.from('casual_round_players').select('id', { count: 'exact', head: true }).eq('round_id', r!.id);
  expect(count).toBe(1);
  await expect(ed.getByRole('button', { name: 'Leave' })).toHaveCount(0); // the last player can't leave

  await admin.from('casual_rounds').delete().eq('id', r!.id);
  await admin.from('tees').delete().eq('id', white!.id);
  await removePlayer(steve);
  await removePlayer(terry);
});
