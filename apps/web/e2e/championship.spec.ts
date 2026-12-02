import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('Season Championship: top 8 sign up, others see why; a tie for 1st shows the playoff box', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').insert({ year: 2095 }).select('id').single();
  const { data: players } = await admin.from('players').select('id, name, email').like('email', 'player%@example.test').order('email');
  const ps = players!.slice(0, 11);
  const { data: reg } = await admin.from('events').insert({ season_id: season!.id, name: 'Spring Classic', event_type: 'regular', format: 'stroke', status: 'final', handicap_mode: 'net' }).select('id').single();
  // player04..player11 get the most points (top 8); player02 and player03 are 9th and 10th.
  const order = [...ps.slice(3, 11), ...ps.slice(1, 3)];
  await admin.from('points_awards').insert(order.map((p, i) => ({ event_id: reg!.id, player_id: p.id, points: 100 - i * 10 })));
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').limit(1).single();
  const { data: ch } = await admin.from('events').insert({ season_id: season!.id, name: 'Season Championship', event_type: 'championship', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: new Date(Date.now() + 5 * 86400_000).toISOString() }).select('id').single();
  await admin.from('rounds').insert([1, 2, 3].map((n) => ({ event_id: ch!.id, round_number: n, tee_id: tee!.id, kind: 'stroke', play_date: n < 3 ? '2095-10-10' : '2095-10-11' })));

  // A qualifier can register.
  const q = await (await phoneAs(browser, baseURL, order[0]!.email)).newPage();
  await q.goto(`/events/${ch!.id}`);
  await expect(q.getByText(/54 holes, net/)).toBeVisible();
  await q.getByRole('button', { name: 'Register' }).click();
  await expect(q.getByRole('button', { name: 'Withdraw' })).toBeVisible();

  // 9th in points: no button, and the reason.
  const out = await (await phoneAs(browser, baseURL, 'player02@example.test')).newPage();
  await out.goto(`/events/${ch!.id}`);
  await expect(out.getByText(/not in the top 8/)).toBeVisible();
  await expect(out.getByRole('button', { name: 'Register' })).toHaveCount(0);
  if (shots) {
    await out.addStyleTag({ content: flow });
    await out.screenshot({ path: `${shots}/championship-event.png`, fullPage: true });
  }

  // Play it: two players tie for 1st after the three rounds.
  await admin.from('events').update({ status: 'in_progress' }).eq('id', ch!.id);
  const pars = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: rounds } = await admin.from('rounds').select('id').eq('event_id', ch!.id);
  const three = order.slice(0, 3);
  for (const r of rounds!) {
    const { data: g } = await admin.from('groups').insert({ round_id: r.id }).select('id').single();
    await admin.from('group_players').insert(three.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
    await admin.from('scores').insert(three.flatMap((p, k) => pars.map((x) => ({ group_id: g!.id, player_id: p.id, hole: x.number, gross: x.par + (k === 2 && x.number === 1 ? 1 : 0) }))));
    await admin.from('groups').update({ locked: true, signed_at: new Date().toISOString() }).eq('id', g!.id);
  }
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/admin/events/${ch!.id}`);
  const box = c.getByRole('region', { name: 'Playoff for 1st' });
  await expect(box.getByRole('button')).toHaveCount(2);
  await box.getByRole('button', { name: three[1]!.name }).click();
  await expect(box.getByRole('button', { name: `🏆 ${three[1]!.name}` })).toBeVisible();
  if (shots) {
    await c.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await c.screenshot({ path: `${shots}/championship-playoff.png` });
  }
  await q.goto(`/events/${ch!.id}`);
  await expect(q.getByText(`🏆 ${three[1]!.name} won the playoff for 1st`)).toBeVisible();
});
