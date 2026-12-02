import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

const PAR = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SI = [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18];
const line = (a: (number | string)[]) => [...a.slice(0, 9), '', ...a.slice(9), '', ''].join(',');
const header = ',,Handicap,Hole 1,Hole 2,Hole 3,Hole 4,Hole 5,Hole 6,Hole 7,Hole 8,Hole 9,Out,Hole 10,Hole 11,Hole 12,Hole 13,Hole 14,Hole 15,Hole 16,Hole 17,Hole 18,In,Total';

test('import a past stroke-play event from a Squabbit export: preview, match names, import, then it is final with points', async ({ browser }) => {
  const { data: players } = await admin.from('players').select('id, name').order('email').range(3, 5);
  const names = [...players!.map((p) => p.name), 'Old Timer Sample'];
  const rows = ['', 'Spring Classic 2026,Apr 25  2026', '', 'Players', 'Name,Handicap,Role', ...names.map((n) => `${n},12.0,Player`), '', 'Strokeplay', 'Player,Round 1,Total', '', '',
    'Round 1', '', '', 'Sample Hills Golf Club,Apr 25  2026 9:00 AM', header, `S.I.,,,${line(SI)}`, `Par,,,${line(PAR)}`];
  names.forEach((n, k) => rows.push(`${n},White tee,12.0,${line(PAR.map((p, i) => p + (i < k ? 1 : 0)))}`, `,Stroke,0.0,${line(PAR.map(() => 'E'))}`));
  const file = join(tmpdir(), `squabbit-sample-${Date.now()}.csv`);
  writeFileSync(file, rows.join('\n'));

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto('/admin');
  await c.getByRole('link', { name: 'Import past events' }).click();
  // A past season can be added first.
  await c.getByLabel('Season year').fill('2091');
  await c.getByRole('button', { name: 'Add season' }).click();
  await expect(c.getByRole('status')).toHaveText('Added 2091');
  await expect(c.getByText(/In the app: .*2091/)).toBeVisible();
  await c.getByLabel('Squabbit export file').setInputFiles(file);
  const pv = c.getByRole('region', { name: 'Preview' });
  await expect(pv.getByRole('heading', { name: 'Spring Classic 2026' })).toBeVisible();
  await expect(pv).toContainText('Round 1: Sample Hills Golf Club');
  await expect(pv.getByLabel(`${players![0]!.name} is`)).toHaveValue(players![0]!.id);
  await expect(pv.getByLabel('Old Timer Sample is')).toHaveValue('new');
  await expect(pv.getByLabel('Event type')).toHaveValue('regular');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.screenshot({ path: `${shots}/import-preview.png`, fullPage: true });
  }
  await pv.getByRole('button', { name: 'Import Spring Classic 2026' }).click();
  const done = c.getByRole('region', { name: 'Imported', exact: true });
  await expect(done).toContainText('Imported: 4 players, 4 cards. Final, with season points.');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await done.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/import-done.png` });
  }
  const { data: ev } = await admin.from('events').select('id, status, source').eq('name', 'Spring Classic 2026').single();
  expect([ev!.status, ev!.source]).toEqual(['final', 'squabbit']);
  const { data: awards } = await admin.from('points_awards').select('player_id, points').eq('event_id', ev!.id);
  expect(awards!.length).toBe(4);
  // It is listed, and can be removed (to import again).
  await c.reload();
  const list = c.getByRole('region', { name: /Imported so far/ });
  await expect(list).toContainText('Spring Classic 2026');
  c.once('dialog', (d) => d.accept());
  await list.getByRole('button', { name: 'Remove Spring Classic 2026' }).click();
  await expect(list).not.toContainText('Spring Classic 2026');
  await admin.from('players').delete().eq('name', 'Old Timer Sample');
  await admin.from('seasons').delete().eq('year', 2091);
});
