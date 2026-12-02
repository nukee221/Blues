import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('a past Hackers Cup from the score sheet, and an imported match play event: results on the event page', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').insert({ year: 2092 }).select('id').single();
  const { data: ps } = await admin.from('players').select('id, name').order('email').range(4, 7);
  try {
    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto('/admin/import');
    await c.getByRole('button', { name: 'Team cup sheet' }).click();
    const sh = c.getByRole('region', { name: 'Team cup sheet' });
    await sh.getByLabel('Event name').fill('Hackers Cup 2092');
    await sh.getByLabel('Date').fill('2092-09-20');
    await sh.getByLabel('Team 1 score').fill('10.5');
    await sh.getByLabel('Team 1 players').fill(`${ps![0]!.name}, ${ps![1]!.name}`);
    await sh.getByLabel('Team 2 score').fill('9.5');
    await sh.getByLabel('Team 2 players').fill(`${ps![2]!.name}\n${ps![3]!.name}`);
    await sh.getByRole('button', { name: 'Check the players' }).click();
    const pv = c.getByRole('region', { name: 'Preview' });
    await expect(pv).toContainText('Team cup: Blue 10.5 – Red 9.5');
    await expect(pv.getByLabel('Winning team points')).toHaveValue('150');
    await pv.getByLabel('Season', { exact: true }).selectOption(season!.id);
    if (shots) {
      await c.addStyleTag({ content: flow });
      await c.screenshot({ path: `${shots}/cup-preview.png`, fullPage: true });
    }
    await pv.getByRole('button', { name: 'Import Hackers Cup 2092' }).click();
    await expect(c.getByRole('region', { name: 'Imported', exact: true })).toContainText('Final, with season points.');
    const { data: cup } = await admin.from('events').select('id').eq('name', 'Hackers Cup 2092').single();
    const { data: aw } = await admin.from('points_awards').select('player_id, points').eq('event_id', cup!.id);
    expect(Object.fromEntries(aw!.map((a) => [a.player_id, Number(a.points)]))).toEqual({ [ps![0]!.id]: 150, [ps![1]!.id]: 150, [ps![2]!.id]: 50, [ps![3]!.id]: 50 });

    const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
    await p.goto(`/events/${cup!.id}`);
    const res = p.getByRole('region', { name: 'Result' });
    await expect(res).toContainText('Blue 10½ – Red 9½');
    await expect(res).toContainText('Blue · 150 points each');
    if (shots) {
      await p.addStyleTag({ content: flow });
      await res.scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${shots}/cup-event.png` });
    }

    // A match play event imported earlier (as the Squabbit import saves it): places, then the matches.
    const { data: mp } = await admin.from('events').insert({ season_id: season!.id, name: 'Fall Match Play 2092', event_type: 'regular', format: 'match_play', status: 'final', source: 'squabbit', played_on: '2092-08-15' }).select('id').single();
    const [a, b, cc, d] = ps!.map((x) => x.id) as [string, string, string, string];
    const ins = await admin.from('match_results').insert([
      { event_id: mp!.id, round_number: 1, stage: 'pod', pod: 1, player_a: a, player_b: b, winner: a, halved: false, forfeit: false, played_on: '2092-08-15', course: 'Colonial' },
      { event_id: mp!.id, round_number: 1, stage: 'pod', pod: 2, player_a: cc, player_b: d, winner: null, halved: true, forfeit: false, played_on: '2092-08-17', course: null },
      { event_id: mp!.id, round_number: 2, stage: 'playoff', pod: null, player_a: a, player_b: cc, winner: cc, halved: false, forfeit: true, played_on: null, course: null },
    ]);
    expect(ins.error).toBeNull();
    await admin.from('points_awards').insert([[cc, 500], [a, 300], [b, 162.5], [d, 162.5]].map(([pid, pts]) => ({ event_id: mp!.id, player_id: pid, points: pts })));
    await p.goto(`/events/${mp!.id}`);
    const mr = p.getByRole('region', { name: 'Results' });
    await expect(mr.getByRole('list', { name: 'Final places' })).toContainText(`1${ps![2]!.name}500 pts`);
    await expect(mr.getByLabel('Matches')).toContainText(`${ps![0]!.name} beat ${ps![1]!.name} · Pod A`);
    await expect(mr.getByLabel('Matches')).toContainText('Round 2 · Playoffs');
    await expect(mr.getByLabel('Matches')).toContainText(`${ps![2]!.name} beat ${ps![0]!.name} · forfeit`);
    if (shots) {
      await p.addStyleTag({ content: flow });
      await p.screenshot({ path: `${shots}/matchplay-event.png`, fullPage: true });
    }
  } finally {
    await admin.from('events').delete().eq('season_id', season!.id);
    await admin.from('seasons').delete().eq('id', season!.id);
  }
});
