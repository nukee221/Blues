import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('member/guest: flights by team handicap, round-robin schedule, four-ball matches from the cards, shoot-out winner', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.id).order('number');
  const par = new Map(((holes ?? []) as { number: number; par: number }[]).map((h) => [h.number, h.par]));
  const { data: members } = await admin.from('players').select('id, name').order('email').range(1, 7);
  // A guest: added by name and handicap only (no email, no account).
  const { data: guest } = await admin.from('players').insert({ name: 'Gus Guest', handicap_index: 10 }).select('id, name').single();
  const ps = [...members!, guest!];
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Member Guest', event_type: 'regular', format: 'stroke', scoring: 'best_ball', team_size: 2, status: 'published', handicap_mode: 'gross', registration_deadline: deadline }).select('id').single();
  const { data: r1 } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();
  await admin.from('rounds').insert({ event_id: ev!.id, round_number: 2, tee_id: tee!.id, play_date: '2027-05-16', kind: 'stroke' });
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const teamIds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const { data: t } = await admin.from('teams').insert({ event_id: ev!.id, name: `Team ${i + 1}`, sort_order: i }).select('id').single();
    teamIds.push(t!.id);
    await admin.from('team_members').insert([ps[2 * i]!, ps[2 * i + 1]!].map((p) => ({ team_id: t!.id, event_id: ev!.id, player_id: p.id })));
  }

  // Commissioner: 9-hole matches, one flight, make the schedule (4 teams: 3 slots of 2 matches over 2 rounds).
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}`);
  await c.getByRole('link', { name: 'Member/guest: flights, matches and winner' }).click();
  await c.getByRole('group', { name: 'Match length' }).getByRole('button', { name: '9 holes' }).click();
  await c.getByRole('button', { name: 'Save matches' }).click();
  await expect(c.getByRole('region', { name: 'Matches' }).getByRole('status')).toHaveText('Saved');
  await c.getByLabel('Number of flights').selectOption('1');
  await c.getByRole('button', { name: 'Set flights' }).click();
  await expect(c.getByLabel('Flight for Team 1')).toHaveValue('A');
  await c.getByRole('button', { name: 'Make the schedule' }).click();
  await expect(c.getByRole('region', { name: 'Schedule' }).getByRole('status')).toHaveText('6 matches made');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.screenshot({ path: `${shots}/mg-admin.png`, fullPage: true });
  }

  // Round 1 played and signed: player 0 (Team 1) birdies 1 and 10; everything else par.
  await admin.from('events').update({ status: 'in_progress' }).eq('id', ev!.id);
  const groupIds: string[] = [];
  for (let g = 0; g < 2; g++) {
    const { data: grp } = await admin.from('groups').insert({ round_id: r1!.id, code: `MG${'AB'[g]}234`, tee_time: g ? '08:10' : '08:00' }).select('id').single();
    groupIds.push(grp!.id);
    await admin.from('group_players').insert(ps.slice(g * 4, g * 4 + 4).map((x) => ({ group_id: grp!.id, player_id: x.id, playing_handicap: 0 })));
  }
  const rows = ps.flatMap((x, i) => Array.from({ length: 18 }, (_, h) => ({ group_id: groupIds[i < 4 ? 0 : 1]!, player_id: x.id, hole: h + 1, gross: par.get(h + 1)! - (i === 0 && (h === 0 || h === 9) ? 1 : 0) })));
  const { error } = await admin.from('scores').insert(rows);
  expect(error).toBeNull();
  await admin.from('groups').update({ locked: true }).in('id', groupIds);

  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto(`/events/${ev!.id}`);
  const board = p.getByRole('region', { name: '🤝 Member/guest' });
  await expect(board).toContainText('9-hole four-ball');
  // Team 1 beat Team 4 (front) and Team 3 (back); Team 2's matches were halved.
  const rowOf = (name: string) => board.getByRole('row').filter({ hasText: name });
  await expect(rowOf('Team 1')).toContainText('2-0-0+22');
  await expect(rowOf('Team 2')).toContainText('0-2-001');
  await expect(rowOf('Team 4')).toContainText('½');
  await expect(rowOf('Team 4')).toContainText(guest!.name);
  await board.getByText('Round 1 matches').click();
  await expect(board).toContainText('FrontTeam 1 vs Team 4Team 1 won 1 up'.replace('FrontTeam', 'Front · Flight ATeam'));
  await expect(board).toContainText('Back · Flight ATeam 1 vs Team 3Team 1 won 1 up');

  // The commissioner records the shoot-out winner.
  await c.reload();
  await expect(c.getByRole('region', { name: 'Shoot-out winner' })).toContainText('Flight leaders now: A: Team 1');
  await c.getByLabel('Overall winner').selectOption({ label: 'Team 1' });
  await c.getByRole('button', { name: 'Save winner' }).click();
  await expect(c.getByRole('region', { name: 'Shoot-out winner' }).getByRole('status')).toHaveText('Saved');
  await p.reload();
  await expect(board).toContainText(`Shoot-out winnerTeam 1${ps[0]!.name} & ${ps[1]!.name}`);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await board.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/mg-board.png`, fullPage: true });
  }
});

test('member/guest scramble: one row per team on the card, signable with team scores only; the match uses team balls', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.id).order('number');
  const par = new Map(((holes ?? []) as { number: number; par: number }[]).map((h) => [h.number, h.par]));
  // player02..05 by email: Blake Morgan & Casey Reynolds (Team 1), Drew Patterson & Evan Brooks (Team 2).
  const { data: ps } = await admin.from('players').select('id, name').order('email').range(1, 4);
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Scramble Guest', event_type: 'regular', format: 'stroke', scoring: 'best_ball', team_size: 2, status: 'published', handicap_mode: 'gross', registration_deadline: deadline }).select('id').single();
  const { data: r1 } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  for (let i = 0; i < 2; i++) {
    const { data: t } = await admin.from('teams').insert({ event_id: ev!.id, name: `Team ${i + 1}`, sort_order: i }).select('id').single();
    await admin.from('team_members').insert([ps![2 * i]!, ps![2 * i + 1]!].map((p) => ({ team_id: t!.id, event_id: ev!.id, player_id: p.id })));
  }

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ev!.id}/member-guest`);
  await c.getByRole('group', { name: 'Match length' }).getByRole('button', { name: '9 holes' }).click();
  await c.getByRole('group', { name: 'How a hole is won' }).getByRole('button', { name: 'Scramble' }).click();
  await expect(c.getByRole('region', { name: 'Matches' })).toContainText('One score per team on the card');
  await c.getByRole('button', { name: 'Save matches' }).click();
  await expect(c.getByRole('region', { name: 'Matches' }).getByRole('status')).toHaveText('Saved');
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.getByRole('region', { name: 'Matches' }).screenshot({ path: `${shots}/mg-formats.png` });
  }
  await c.getByRole('button', { name: 'Make the schedule' }).click();
  await expect(c.getByRole('region', { name: 'Schedule' }).getByRole('status')).toHaveText('1 matches made');

  // The round: both teams in one group. The card shows one row per team.
  await admin.from('events').update({ status: 'in_progress' }).eq('id', ev!.id);
  const { data: g } = await admin.from('groups').insert({ round_id: r1!.id, code: 'MSA234', tee_time: '08:00' }).select('id').single();
  await admin.from('group_players').insert(ps!.map((x, i) => ({ group_id: g!.id, player_id: x.id, playing_handicap: [10, 20, 4, 8][i] })));
  const p = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await p.goto('/c/MSA234');
  const rows = p.getByRole('listitem').filter({ hasText: '· team score' });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(`Team 1${ps![0]!.name} & ${ps![1]!.name} · team score`);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/mg-scramble-card.png` });
  }

  // Team scores on each team's first row only (Blake for Team 1, Drew for Team 2): Team 1 birdies 2.
  const scorer = [ps![0]!.id, ps![2]!.id];
  const sc = scorer.flatMap((pid, t) => Array.from({ length: 18 }, (_, h) => ({ group_id: g!.id, player_id: pid, hole: h + 1, gross: par.get(h + 1)! - (t === 0 && h === 1 ? 1 : 0) })));
  const { error } = await admin.from('scores').insert(sc);
  expect(error).toBeNull();
  await p.reload();
  await expect(p.getByRole('region', { name: 'Sign card' })).toBeVisible();

  await admin.from('groups').update({ locked: true }).eq('id', g!.id);
  await p.goto(`/events/${ev!.id}`);
  const board = p.getByRole('region', { name: '🤝 Member/guest' });
  await expect(board).toContainText('9-hole scramble');
  await expect(board.getByRole('row').filter({ hasText: 'Team 1' })).toContainText('1-0-0+11');
  await expect(board).toContainText('Team 1 won 1 up');
});
