import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('download records: the commissioner gets the season points and scorecards as spreadsheets; a player cannot', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ps } = await admin.from('players').select('id, name').order('email').range(4, 5);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Export Classic', event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'gross' }).select('id').single();
  try {
    const { data: r } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-03-06', kind: 'stroke' }).select('id').single();
    const { data: g } = await admin.from('groups').insert({ round_id: r!.id, tee_time: '08:10' }).select('id').single();
    await admin.from('group_players').insert(ps!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 7 })));
    await admin.from('scores').insert(ps!.map((p, i) => ({ group_id: g!.id, player_id: p.id, hole: 1, gross: 4 + i })));
    await admin.from('points_awards').insert([{ event_id: ev!.id, player_id: ps![0]!.id, points: 500 }, { event_id: ev!.id, player_id: ps![1]!.id, points: 300 }]);

    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto('/admin');
    await c.getByRole('link', { name: 'Download records' }).click();
    await expect(c.getByRole('heading', { name: 'Download records' })).toBeVisible();
    const pts = await c.request.get('/admin/export/points');
    expect(pts.headers()['content-disposition']).toMatch(/attachment; filename="hgt-points-\d{4}-\d{2}-\d{2}\.csv"/);
    const ptsText = await pts.text();
    expect(ptsText).toContain(`2027,Export Classic,2027-03-06,regular,stroke,final,app,${ps![0]!.name},500,`);
    const sc = await (await c.request.get('/admin/export/scores')).text();
    expect(sc).toContain(`Export Classic,2027-03-06,regular,stroke,final,app,1,2027-03-06,`);
    expect(sc).toMatch(new RegExp(`08:10,${ps![1]!.name},7,,5,`));
    expect((await c.request.get('/admin/export/nothing')).status()).toBe(404);

    const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
    const denied = await p.request.get('/admin/export/players', { maxRedirects: 0 });
    expect([303, 307, 302]).toContain(denied.status());
    expect(denied.headers()['location']).toMatch(/forbidden/);
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
