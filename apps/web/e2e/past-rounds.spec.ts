import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('past seasons: pick the year on Events; on a past leaderboard tap a player for their scorecard and who they played with', async ({ browser }) => {
  const shots = process.env.SHOT_DIR;
  const { data: old } = await admin.from('seasons').select('id').eq('year', 2026).maybeSingle();
  const season = old ?? (await admin.from('seasons').insert({ year: 2026 }).select('id').single()).data!;
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: ps } = await admin.from('players').select('id, name').order('email').range(4, 6);
  const { data: ev } = await admin.from('events').insert({ season_id: season.id, name: 'Masters 2026 Replay', event_type: 'major', format: 'stroke', status: 'final', handicap_mode: 'gross', source: 'squabbit' }).select('id').single();
  try {
    const { data: r } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2026-04-25', kind: 'stroke' }).select('id').single();
    const { data: g } = await admin.from('groups').insert({ round_id: r!.id, code: 'PST234', tee_time: '09:00' }).select('id').single();
    await admin.from('group_players').insert(ps!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
    await admin.from('scores').insert(ps!.flatMap((p, i) => pars.map((h) => ({ group_id: g!.id, player_id: p.id, hole: h.number, gross: h.par + (h.number <= i + 1 ? 1 : 0) - (h.number === 18 && i === 0 ? 1 : 0) }))));
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', g!.id);

    const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
    await p.goto('/events');
    await p.getByRole('combobox', { name: 'Season' }).selectOption(season.id);
    await expect(p.getByRole('heading', { name: /The 2026 Events/ })).toBeVisible();
    await expect(p.getByText(/^Played (in 2026|this season)$/)).toBeVisible();
    if (shots) {
      await p.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await p.screenshot({ path: `${shots}/events-season.png` });
    }
    await p.getByRole('link', { name: /Masters 2026 Replay/ }).click();
    await p.getByRole('link', { name: 'Leaderboard' }).click();
    await p.getByRole('button', { name: `${ps![1]!.name}: show scorecard` }).click();
    const card = p.getByLabel(`${ps![1]!.name}: scorecard`);
    await expect(card.getByLabel(`Hole 1: ${pars[0]!.par + 1}, par ${pars[0]!.par}`)).toBeVisible();
    await expect(p.getByText(`Played with ${ps![0]!.name}, ${ps![2]!.name}`)).toBeVisible();
    if (shots) {
      await p.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await card.scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${shots}/past-scorecard.png` });
    }
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
    if (!old) await admin.from('seasons').delete().eq('id', season.id);
  }
});
