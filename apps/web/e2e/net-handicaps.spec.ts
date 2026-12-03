import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('net without a tee sheet: typing scores on the score sheet locks in handicaps; the round page button does it too', async ({ browser }) => {
  const shots = process.env.SHOT_DIR;
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: ps } = await admin.from('players').select('id, name, handicap_index').order('email').range(4, 7);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Net Test Championship', event_type: 'championship', format: 'stroke', status: 'in_progress', handicap_mode: 'net' }).select('id').single();
  try {
    const { data: r1 } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-10-10', kind: 'stroke' }).select('id').single();
    await admin.from('registrations').insert(ps!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
    // Groups made, tee sheet never sent: no handicaps locked in.
    const { data: g1 } = await admin.from('groups').insert({ round_id: r1!.id, tee_time: '08:00' }).select('id').single();
    const { data: g2 } = await admin.from('groups').insert({ round_id: r1!.id, tee_time: '08:10' }).select('id').single();
    await admin.from('group_players').insert([...ps!.slice(0, 2).map((p) => ({ group_id: g1!.id, player_id: p.id })), ...ps!.slice(2).map((p) => ({ group_id: g2!.id, player_id: p.id }))]);

    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto(`/admin/events/${ev!.id}/rounds/${r1!.id}`);
    const warn = c.getByRole('region', { name: 'Handicaps' });
    await expect(warn).toContainText('4 players without a handicap for this round');
    if (shots) {
      await c.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await c.screenshot({ path: `${shots}/lock-handicaps.png` });
    }
    // Typing group 1's card on the score sheet locks in that round's handicaps first.
    await c.getByRole('link', { name: 'Enter scores for every group' }).click();
    const first = c.getByRole('region', { name: /^Group 1/ });
    for (const p of ps!.slice(0, 2)) for (const h of pars) await first.getByLabel(`${p.name} hole ${h.number}`, { exact: true }).fill(String(h.par + 1));
    await first.getByRole('button', { name: /^Save 36 changes$/ }).click();
    await expect(first.getByRole('status')).toHaveText('Saved 36 scores');
    const { data: gp } = await admin.from('group_players').select('player_id, index_snapshot, playing_handicap').in('group_id', [g1!.id, g2!.id]);
    for (const m of gp!) {
      const idx = ps!.find((p) => p.id === m.player_id)!.handicap_index;
      expect(m.index_snapshot === null ? null : Number(m.index_snapshot)).toBe(idx === null ? null : Number(idx));
      if (idx !== null && Number(idx) > 2) expect(m.playing_handicap).toBeGreaterThan(0);
    }
    // The leaderboard shows net: lower than gross for a player with strokes.
    const p0 = ps!.find((p) => p.handicap_index !== null && Number(p.handicap_index) > 2 && ps!.slice(0, 2).includes(p));
    if (p0) {
      const pl = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
      await pl.goto(`/events/${ev!.id}/leaderboard?round=1`);
      const row = pl.getByRole('row').filter({ hasText: p0.name });
      await expect(row).not.toContainText('+18');
    }
    // The warning is gone once every handicap is in.
    await c.goto(`/admin/events/${ev!.id}/rounds/${r1!.id}`);
    await expect(c.getByRole('region', { name: 'Handicaps' })).toHaveCount(0);
    // Round 2 typed elsewhere: the button locks them in without entering a score.
    const { data: r2 } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 2, tee_id: tee!.id, play_date: '2027-10-11', kind: 'stroke' }).select('id').single();
    const { data: g3 } = await admin.from('groups').insert({ round_id: r2!.id, tee_time: '08:00' }).select('id').single();
    await admin.from('group_players').insert(ps!.map((p) => ({ group_id: g3!.id, player_id: p.id })));
    await c.goto(`/admin/events/${ev!.id}/rounds/${r2!.id}`);
    await c.getByRole('region', { name: 'Handicaps' }).getByRole('button', { name: 'Lock in handicaps' }).click();
    await expect(c.getByRole('region', { name: 'Handicaps' })).toHaveCount(0); // done: the warning goes away
    const { data: g3m } = await admin.from('group_players').select('index_snapshot').eq('group_id', g3!.id);
    expect(g3m!.filter((m) => m.index_snapshot !== null).length).toBe(ps!.filter((p) => p.handicap_index !== null).length);
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
