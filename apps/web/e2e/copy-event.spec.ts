import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('copy an event: a new draft with the same settings and courses, no dates or players', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tees } = await admin.from('tees').select('id').limit(2);
  const { data: players } = await admin.from('players').select('id').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({
    season_id: season!.id, name: 'Hackers Cup', event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'net', allowance_pct: 75,
    scoring: 'shamble', scores_per_hole: 1, team_points: 'average', club_limit: 4, registration_deadline: '2027-05-01T17:00:00Z',
  }).select('id').single();
  await admin.from('rounds').insert([
    { event_id: ev!.id, round_number: 1, tee_id: tees![0]!.id, play_date: '2027-05-15', kind: 'stroke' },
    { event_id: ev!.id, round_number: 2, tee_id: tees![1]?.id ?? tees![0]!.id, play_date: '2027-05-16', kind: 'stroke' },
  ]);
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}`);
  await boss.getByRole('button', { name: 'Copy event' }).click();
  await boss.waitForURL((u) => /\/admin\/events\/[0-9a-f-]{36}$/.test(u.pathname) && !u.pathname.endsWith(ev!.id));
  const newId = boss.url().split('/').pop()!;
  await expect(boss.getByLabel('Event name')).toHaveValue('Hackers Cup (copy)');
  await expect(boss.getByLabel('Club limit')).toHaveValue('4');

  const { data: copy } = await admin.from('events').select('status, scoring, allowance_pct, club_limit, registration_deadline').eq('id', newId).single();
  expect(copy).toEqual({ status: 'draft', scoring: 'shamble', allowance_pct: 75, club_limit: 4, registration_deadline: null });
  const { data: rounds } = await admin.from('rounds').select('round_number, tee_id, play_date').eq('event_id', newId).order('round_number');
  expect(rounds!.map((r) => [r.round_number, r.play_date])).toEqual([[1, null], [2, null]]);
  expect(rounds![0]!.tee_id).toBe(tees![0]!.id);
  const { data: regs } = await admin.from('registrations').select('id').eq('event_id', newId);
  expect(regs).toHaveLength(0);
  if (process.env.SHOT_DIR) {
    await boss.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
    await boss.screenshot({ path: `${process.env.SHOT_DIR}/copy-event.png` });
  }
});
