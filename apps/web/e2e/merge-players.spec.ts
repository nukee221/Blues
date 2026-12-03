import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('merge players: "David Edwardson" from an import is the same person as Dave Edwardson; his points move over', async ({ browser }) => {
  const shots = process.env.SHOT_DIR;
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: dave } = await admin.from('players').insert({ name: 'Dave Edwardson', handicap_index: 18.1 }).select('id').single();
  const { data: david } = await admin.from('players').insert({ name: 'David Edwardson' }).select('id').single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Merge Classic', event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'gross', source: 'squabbit' }).select('id').single();
  try {
    await admin.from('registrations').insert({ event_id: ev!.id, player_id: david!.id });
    await admin.from('points_awards').insert({ event_id: ev!.id, player_id: david!.id, points: 135 });

    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto('/admin/players');
    await c.getByRole('button', { name: /^Dave Edwardson/ }).click();
    const box = c.getByRole('region', { name: 'Edit player' });
    await expect(box.getByLabel('Merge from').locator('option').nth(1)).toHaveText('★ David Edwardson');
    await box.getByLabel('Merge from').selectOption(david!.id);
    if (shots) {
      await c.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await box.scrollIntoViewIfNeeded();
      await c.screenshot({ path: `${shots}/merge-players.png` });
    }
    c.once('dialog', (d) => d.accept());
    await box.getByRole('button', { name: 'Merge into Dave Edwardson' }).click();
    await expect(c.getByRole('status').first()).toHaveText('Merged David Edwardson into Dave Edwardson');
    expect((await admin.from('players').select('id').eq('id', david!.id)).data).toEqual([]);
    const { data: aw } = await admin.from('points_awards').select('player_id, points').eq('event_id', ev!.id);
    expect(aw!.map((a) => [a.player_id, Number(a.points)])).toEqual([[dave!.id, 135]]);
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
    await admin.from('players').delete().in('id', [dave!.id, david!.id]);
  }
});
