import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('league handicap from a tour round and everyday rounds; GHIN players keep their index', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: me } = await admin.from('players').select('id').eq('email', 'player09@example.test').single();
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();

  // Tour round, 1 over on every hole: 90 → (90 − 71.8) × 113 / 140 = 14.7.
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Spring Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2026-11-01', kind: 'stroke' }).select('id').single();
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id }).select('id').single();
  await admin.from('group_players').insert({ group_id: g!.id, player_id: me!.id });
  expect((await admin.from('scores').insert(holes.map((h) => ({ group_id: g!.id, player_id: me!.id, hole: h.number, gross: h.par + 1 })))).error).toBeNull();
  await admin.from('groups').update({ locked: true }).eq('id', g!.id);

  // Everyday rounds: a 10 on hole 1 is capped at par + 5 (94 → 17.9); 80 → 6.6; one still in progress.
  const everyday = async (date: string, gross: (par: number, n: number) => number, finished = true) => {
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me!.id, tee_id: tee!.id, play_date: date, holes: 18, finished_at: finished ? new Date().toISOString() : null }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me!.id, position: 1, course_handicap: 25 }).select('id').single();
    await admin.from('casual_scores').insert(holes.map((h) => ({ round_player_id: rp!.id, hole: h.number, gross: gross(h.par, h.number) })));
  };
  await everyday('2026-11-08', (p, n) => (n === 1 ? 10 : p + 1));
  await everyday('2026-11-15', (p, n) => (n <= 8 ? p + 1 : p));

  const p = await (await phoneAs(browser, baseURL, 'player09@example.test')).newPage();
  await p.goto('/me');
  await expect(p.getByTestId('league-handicap')).toHaveText('League handicap 4.6'); // lowest 6.6 − 2 with 3 scores
  if (shots) await p.screenshot({ path: `${shots}/league-me.png` });

  await everyday('2026-11-20', (pp) => pp, false);
  await p.goto('/rounds');
  const card = p.getByTestId('league-handicap-card');
  await expect(card).toContainText('4.6');
  await expect(card).toContainText('best 1 of the last 3 scores');
  await p.getByText('Scores used').click();
  await expect(card.getByRole('listitem')).toHaveCount(3);
  await expect(card.getByRole('listitem').nth(0)).toContainText('6.6 ★');
  await expect(card.getByRole('listitem').nth(1)).toContainText('17.9');
  await expect(card.getByRole('listitem').nth(2)).toContainText('Spring Open');
  await expect(card.getByRole('listitem').nth(2)).toContainText('14.7');
  await expect(card.getByTestId('hcp-detail').first()).toContainText(/Score \d+.* · Blue 71\.8\/\d+/);
  if (shots) await card.screenshot({ path: `${shots}/league-card-detail.png` });
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/league-rounds.png`, fullPage: true });
  }

  // A GHIN player sees only their index.
  const ghin = await (await phoneAs(browser, baseURL, 'player06@example.test')).newPage();
  await ghin.goto('/me');
  await expect(ghin.getByText(/^Index/)).toBeVisible();
  await expect(ghin.getByTestId('league-handicap')).toHaveCount(0);

  // A new player with no rounds is told how many more they need.
  const fresh = await (await phoneAs(browser, baseURL, 'player12@example.test')).newPage();
  await fresh.goto('/me');
  await expect(fresh.getByTestId('league-handicap')).toHaveText('League handicap after 3 more rounds');
});

test('match play counts with a full card (Stephen, 2026-12-13); a match that ended early or a team format does not', async ({ browser }) => {
  const me = await freshPlayer('mpl', 'Mack Matchplay');
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const made: string[] = [];
  const match = async (name: string, played: number, teamMatch: string | null) => {
    const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name, event_type: 'regular', format: 'match_play', team_match: teamMatch, status: 'in_progress', handicap_mode: 'net' }).select('id').single();
    made.push(ev!.id);
    const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2026-11-02', kind: 'match' }).select('id').single();
    const { data: g } = await admin.from('groups').insert({ round_id: rd!.id }).select('id').single();
    await admin.from('group_players').insert({ group_id: g!.id, player_id: me.id });
    expect((await admin.from('scores').insert(holes.slice(0, played).map((h) => ({ group_id: g!.id, player_id: me.id, hole: h.number, gross: h.par + 1 })))).error).toBeNull();
    await admin.from('groups').update({ locked: true }).eq('id', g!.id);
  };
  await match('Fall Match Play', 18, null); // counts
  await match('Club Match 4&3', 15, null); // ended early: doesn't count, even with a full front nine
  await match('Alt Shot Cup', 18, 'alt_shot'); // team format: never counts

  const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
  await p.goto('/rounds');
  const card = p.getByTestId('league-handicap-card');
  await p.getByText('Scores used').click().catch(() => null);
  await expect(card).toContainText('Fall Match Play');
  await expect(card).not.toContainText('Alt Shot Cup');
  await expect(card).not.toContainText('Club Match 4&3');
  for (const id of made) await admin.from('events').delete().eq('id', id);
  await removePlayer(me);
});
