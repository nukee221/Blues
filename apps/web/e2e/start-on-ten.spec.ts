import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { chooseCourse } from './support/course';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

test('18 holes off the 10th tee: the card, skins and the whole card follow the order played', async ({ browser }) => {
  const { data: lake } = await admin.from('courses').select('id').ilike('name', '%goose pond%lake%').single();
  const { data: tee } = await admin.from('tees').insert({ course_id: lake!.id, name: 'Tenth', rating: 70.1, slope: 125, par: 72 }).select('id').single();
  await admin.from('holes').insert(Array.from({ length: 18 }, (_, i) => ({ tee_id: tee!.id, number: i + 1, par: 4, stroke_index: i + 1 })));
  const ctx = await phoneAs(browser, baseURL, 'player09@example.test');
  const p = await ctx.newPage();
  await p.goto('/rounds/new');
  await chooseCourse(p, 'Goose Pond – Lake Course');
  await p.getByRole('button', { name: /^Tenth/ }).first().click();
  const first = p.getByRole('group', { name: 'First hole' });
  await expect(first.getByRole('button', { name: 'Hole 1', exact: false }).first()).toHaveAttribute('aria-pressed', 'true');
  // A nine has its own start.
  await p.getByRole('button', { name: /^Back 9/ }).click();
  await expect(first).toBeHidden();
  await p.getByRole('button', { name: /^18 holes/ }).click();
  await first.getByRole('button', { name: 'Hole 10' }).click();
  await expect(p.getByText('You’ll play 10 to 18, then 1 to 9.')).toBeVisible();
  if (shots) await first.screenshot({ path: `${shots}/first-hole-choice.png` });
  if (shots) await p.screenshot({ path: `${shots}/start-on-ten.png` });
  await p.getByLabel('Guest’s name').fill('Uncle Ray');
  await p.getByRole('button', { name: 'Add' }).last().click();
  await p.getByRole('button', { name: 'Tee off' }).click();
  await expect(p.getByRole('heading', { name: 'Hole 10' })).toBeVisible();

  // Tied 10 to 17 and one skin on 18; then hole 1 is next.
  const id = p.url().split('/').pop()!;
  const { data: rows } = await admin.from('casual_round_players').select('id, position').eq('round_id', id).order('position');
  const [me, ray] = rows!.map((r) => r.id as string);
  const at = new Date().toISOString();
  await admin.from('casual_scores').insert([10, 11, 12, 13, 14, 15, 16, 17, 18].flatMap((hole) => [{ round_player_id: me, hole, gross: hole === 18 ? 3 : 4, client_ts: at }, { round_player_id: ray, hole, gross: 4, client_ts: at }]));
  await admin.from('casual_round_games').insert({ round_id: id, kind: 'skins', settings: { percent: 100, offLow: false, counts: 'gross', carryover: true, money: 'per_skin', strokes: {} }, stake_cents: 100 });
  await p.evaluate(() => window.localStorage.clear());
  await p.reload();
  await expect(p.getByRole('heading', { name: 'Hole 1', exact: true })).toBeVisible();
  const skins = p.getByRole('region', { name: 'Skins' });
  await expect(skins).toContainText('9');
  if (shots) await p.screenshot({ path: `${shots}/ten-card.png`, fullPage: true });

  await p.goto(`/rounds/${id}/card`);
  const boxes = p.getByRole('table', { name: 'Whole card' }).getByRole('textbox');
  await expect(boxes.first()).toHaveValue('4');
  if (shots) await p.screenshot({ path: `${shots}/ten-whole-card.png` });
  await ctx.close();
});
