import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('export a round (text for AI or a coach, or a spreadsheet; just me or the group) and all my rounds', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const me = await freshPlayer('export', 'Riley Export');
  try {
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: '2026-12-08', holes: 18, finished_at: new Date().toISOString() }).select('id').single();
    const { data: rps } = await admin.from('casual_round_players').insert([{ round_id: r!.id, player_id: me.id, position: 1, course_handicap: 14 }, { round_id: r!.id, guest_name: 'Uncle Ray', position: 2 }]).select('id, player_id');
    const mine = rps!.find((x) => x.player_id)!.id;
    const guest = rps!.find((x) => !x.player_id)!.id;
    await admin.from('casual_scores').insert(holes.map((h) => ({ round_player_id: mine, hole: h.number, gross: h.par + 1, putts: 2, fairway: h.number === 1 ? 'left' : null, tee_club: h.number === 1 ? 'D' : null })));
    await admin.from('casual_scores').insert(holes.map((h) => ({ round_player_id: guest, hole: h.number, gross: h.par, putts: 1 })));

    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await p.goto(`/rounds/${r!.id}`);
    // The card's totals: Out (front 9), In (back 9), Total and Net.
    const parOut = holes.filter((h) => h.number <= 9).reduce((a, h) => a + h.par, 0);
    const parIn = holes.filter((h) => h.number >= 10).reduce((a, h) => a + h.par, 0);
    const totals = p.getByRole('region', { name: 'Totals' });
    await expect(totals.getByRole('columnheader')).toHaveText(['Player', 'Out', 'In', 'Total', 'Net']);
    await expect(totals.getByTestId('totals-row').filter({ hasText: 'Riley Export' }).getByRole('cell')).toHaveText([String(parOut + 9), String(parIn + 9), '90 +18', '76']);
    await expect(totals.getByTestId('totals-row').filter({ hasText: 'Uncle Ray' }).getByRole('cell')).toHaveText([String(parOut), String(parIn), '72 E', '—']);
    if (shots) { await p.addStyleTag({ content: flow }); await totals.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${shots}/round-totals.png` }); }
    const ex = p.getByTestId('export');
    await ex.getByText('Export this round').click();
    const pre = ex.getByTestId('export-preview');
    await expect(pre).toContainText('Golf round: Cherokee Ridge Country Club, Blue tees');
    await expect(pre).toContainText('course rating 71.8 · slope 140');
    await expect(pre).toContainText(`Hole 1 · par ${holes[0]!.par}`);
    await expect(pre).toContainText(`${holes[0]!.par + 1} (+1) · tee: Driver, fairway missed left, 2 putts`);
    await expect(pre).toContainText('Total 90 (+18) over 18 holes · 36 putts');
    await expect(pre).not.toContainText('Uncle Ray');
    if (shots) { await p.addStyleTag({ content: flow }); await ex.screenshot({ path: `${shots}/export-round.png` }); }

    // Whole group: Uncle Ray's scores, never his putts.
    await ex.getByRole('radio', { name: /Whole group/ }).click();
    await expect(pre).toContainText('\nUncle Ray\nHole 1');
    await expect(pre).toContainText('Total 72 (E) over 18 holes\n');
    await expect(pre).not.toContainText('18 putts');

    // Spreadsheet: one row per player per hole.
    await ex.getByRole('radio', { name: /Spreadsheet/ }).click();
    await expect(ex.getByTestId('export-preview')).toHaveCount(0);
    const dl = p.waitForEvent('download');
    await ex.getByRole('link', { name: 'Download' }).click();
    const file = await dl;
    expect(file.suggestedFilename()).toBe('round-2026-12-08-cherokee-ridge-country-club.csv');
    const csv = await p.request.get(`/rounds/${r!.id}/export?format=csv&who=group`).then((x) => x.text());
    expect(csv.trim().split('\r\n')).toHaveLength(1 + 36);
    expect(csv).toContain(`Riley Export,14,1,${holes[0]!.par},`);

    // Someone else's round: not found.
    const other = await freshPlayer('export2', 'Not In It');
    try {
      const q = await (await phoneAs(browser, baseURL, other.email)).newPage();
      expect((await q.request.get(`/rounds/${r!.id}/export`)).status()).toBe(404);
    } finally { await removePlayer(other); }

    // All my rounds from My stats.
    await p.goto('/stats');
    const all = p.getByTestId('export-all');
    await all.getByText('Export all my rounds').click();
    await expect(all.getByTestId('export-all-preview')).toContainText('My golf rounds: 1');
    await expect(all.getByTestId('export-all-preview')).toContainText('2026-12-08 · Cherokee Ridge Country Club (Blue) · Everyday round · 90 (+18) over 18 · 36 putts');
    await expect(all.getByRole('radio', { name: /Whole group/ })).toHaveCount(0);
    if (shots) await all.screenshot({ path: `${shots}/export-all.png` });
  } finally {
    await removePlayer(me);
  }
});
