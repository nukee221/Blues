import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('commissioner override: lock a card without signatures, then end the event anyway, deciding missing holes', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const ps: Awaited<ReturnType<typeof freshPlayer>>[] = [];
  for (const [i, n] of ['Ann Lock', 'Ben Lock', 'Cal Lock', 'Dee Lock', 'Eli Lock', 'Fay Lock'].entries()) ps.push(await freshPlayer(`fl${i}`, n));
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Override Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-15', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const stamp = Array.from({ length: 4 }, () => '23456789'[Math.floor(Math.random() * 8)]).join('');
  const { data: gs, error: gErr } = await admin.from('groups').insert([
    { round_id: rd!.id, code: `FA${stamp}`, tee_time: '08:00' },
    { round_id: rd!.id, code: `FB${stamp}`, tee_time: '08:10' },
    { round_id: rd!.id, code: `FC${stamp}`, tee_time: '08:20' },
  ]).select('id, code');
  if (gErr) throw new Error(gErr.message);
  const [g1, g2, g3] = [...gs!].sort((a, b) => a.code.localeCompare(b.code));
  await admin.from('group_players').insert([
    { group_id: g1!.id, player_id: ps[0]!.id, playing_handicap: 0 }, { group_id: g1!.id, player_id: ps[1]!.id, playing_handicap: 0 },
    { group_id: g2!.id, player_id: ps[2]!.id, playing_handicap: 0 }, { group_id: g2!.id, player_id: ps[3]!.id, playing_handicap: 0 },
    { group_id: g3!.id, player_id: ps[4]!.id, playing_handicap: 0 }, { group_id: g3!.id, player_id: ps[5]!.id, playing_handicap: 0 },
  ]);
  // Everyone pars every hole, except Dee left after 15 and Fay after 9.
  const rows = [];
  for (const [i, p] of ps.entries()) {
    const g = i < 2 ? g1! : i < 4 ? g2! : g3!;
    const last = i === 3 ? 15 : i === 5 ? 9 : 18;
    for (const h of holes) if (h.number <= last) rows.push({ group_id: g.id, player_id: p.id, hole: h.number, gross: h.par + (i === 0 ? -1 : 0) });
  }
  await admin.from('scores').insert(rows);

  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  c.on('dialog', (d) => d.accept());

  // One card: complete, nobody signed. Lock it with a reason.
  await c.goto(`/admin/cards/${g1!.id}`);
  const one = c.getByRole('region', { name: 'Lock without signatures' });
  await expect(one.getByTestId('missing-row')).toHaveCount(0);
  await expect(one.getByRole('button', { name: 'Lock without signatures' })).toBeDisabled();
  await one.getByLabel('Reason (saved in the history)').fill('Phone died on 18');
  await one.getByRole('button', { name: 'Lock without signatures' }).click();
  await expect(c.getByText(/^Locked by commissioner/)).toBeVisible();
  await expect(c.getByText('Locked without signatures: Phone died on 18')).toBeVisible();
  await expect(c.getByRole('region', { name: 'Lock without signatures' })).toHaveCount(0);
  if (shots) await c.screenshot({ path: `${shots}/force-lock-card.png`, fullPage: true });

  // The players' card says so.
  await c.goto(`/c/${g1!.code}`);
  await expect(c.getByRole('heading', { name: 'Locked by commissioner' })).toBeVisible();

  // End the event anyway: two cards left, each with a player missing holes. The commissioner decides each.
  await c.goto(`/admin/events/${ev!.id}`);
  // The details form starts folded on an existing event; the status buttons stay open (2026-12-14).
  await expect(c.getByLabel('Event name')).toBeHidden();
  await c.getByText('Edit event details').click();
  await expect(c.getByLabel('Event name')).toHaveValue('Override Open');
  const end = c.getByRole('region', { name: 'End event anyway' });
  await expect(end.getByTestId('missing-row')).toHaveCount(2);
  await expect(end.getByTestId('missing-row').first()).toContainText('Dee Lock · Round 1 · Group 2 · holes 16–18 missing');
  await expect(end.getByTestId('missing-row').first()).toContainText('holes 16–18 missing');
  await expect(end.getByTestId('missing-row').last()).toContainText('Fay Lock · Round 1 · Group 3 · holes 10–18 missing');
  await expect(end.getByTestId('missing-row').last()).toContainText('holes 10–18 missing');
  await end.getByLabel('Reason (saved in the history)').fill('Rain, players went home');
  await end.getByRole('group', { name: 'Dee Lock missing holes' }).getByRole('button', { name: 'Count as is' }).click();
  await expect(end.getByRole('button', { name: 'End event anyway' })).toBeDisabled();
  await end.getByRole('group', { name: 'Fay Lock missing holes' }).getByRole('button', { name: 'Mark WD' }).click();
  if (shots) {
    await c.addStyleTag({ content: flow });
    await end.screenshot({ path: `${shots}/force-lock-event.png` });
  }
  await end.getByRole('button', { name: 'End event anyway' }).click();

  await expect.poll(async () => (await admin.from('events').select('status').eq('id', ev!.id).single()).data!.status).toBe('final');
  const { data: locked } = await admin.from('groups').select('locked').eq('round_id', rd!.id);
  expect(locked!.every((g) => g.locked)).toBe(true);
  const { data: wd } = await admin.from('group_players').select('player_id, withdrawn').in('player_id', [ps[3]!.id, ps[5]!.id]);
  expect(Object.fromEntries(wd!.map((x) => [x.player_id, x.withdrawn]))).toEqual({ [ps[3]!.id]: false, [ps[5]!.id]: true });
  // Ann won; the players who finished got points; Dee and Fay did not.
  // The points are saved just after the event is marked final.
  const got = async () => new Set((await admin.from('points_awards').select('player_id, points').eq('event_id', ev!.id)).data!.filter((a) => Number(a.points) > 0).map((a) => a.player_id));
  await expect.poll(async () => (await got()).has(ps[0]!.id)).toBe(true);
  const paid = await got();
  expect(paid.has(ps[3]!.id) || paid.has(ps[5]!.id)).toBe(false);
  const { data: log } = await admin.from('audit_log').select('after').eq('entity_id', g3!.id).eq('after->>action', 'force_lock').single();
  expect(log!.after).toMatchObject({ reason: 'Rain, players went home', withdrawn: [ps[5]!.id] });

  await admin.from('events').delete().eq('id', ev!.id);
  for (const p of ps) await removePlayer(p);
});
