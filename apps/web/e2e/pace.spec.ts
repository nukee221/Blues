import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

/** Central date and HH:MM for an instant `min` minutes from now. */
function central(min: number) {
  const d = new Date(Date.now() + min * 60000);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return { date, time };
}
const short = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h! % 12 === 0 ? 12 : h! % 12}:${String(m).padStart(2, '0')}`; };

test('pace of play: groups on the course map, coloured by how far behind they are', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: players } = await admin.from('players').select('id, name').order('email').range(1, 8);
  const ps = players!;
  const today = central(0).date;
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Pace Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'net', registration_deadline: new Date().toISOString() }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: today, kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps.map((p) => ({ event_id: ev!.id, player_id: p.id })));

  // Target 4:15 = 14⅙ min a hole. [tee offset, holes done, minutes ago the last one came in]
  const plan: [number, number, number][] = [
    [-90, 6, 10], // hole 6 due 5 min ago, done 10 min ago: on pace
    [-120, 4, 30], // hole 4 due 63 min ago, done 30 min ago: 33 behind, slow
    [-70, 3, 25], // hole 4 due 13 min ago: 13 behind
    [60, 0, 0], // tees off in an hour
  ];
  const groups: { id: string; time: string }[] = [];
  for (const [i, [off, done, ago]] of plan.entries()) {
    const t = central(off);
    const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: `PC${'ABCD'[i]}234`, tee_time: t.time, play_date: t.date }).select('id').single();
    groups.push({ id: g!.id, time: t.time });
    const pair = ps.slice(i * 2, i * 2 + 2);
    await admin.from('group_players').insert(pair.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
    const rows = pair.flatMap((p) => Array.from({ length: done }, (_, h) => ({
      group_id: g!.id, player_id: p.id, hole: h + 1, gross: 4,
      client_ts: new Date(Date.now() - (ago + (done - 1 - h) * 14) * 60000).toISOString(),
    })));
    if (rows.length) expect((await admin.from('scores').insert(rows)).error).toBeNull();
  }

  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/events/${ev!.id}`);
  await p.getByRole('link', { name: 'Pace of play' }).click();
  await expect(p.getByText('Target 4:15 for 18')).toBeVisible();
  const list = p.getByRole('region', { name: 'Groups' });
  const row = (i: number) => list.getByRole('listitem').filter({ hasText: short(groups[i]!.time) });
  await expect(row(0)).toContainText('On 7 · thru 6 · on pace');
  await expect(row(1)).toContainText(/On 5 · thru 4 · (4[89]|5[01]) min behind/);
  await expect(row(2)).toContainText(/On 4 · thru 3 · 1[345] min behind/);
  await expect(row(3)).toContainText('Not started');
  const map = p.getByRole('region', { name: 'Course map' });
  await expect(map.getByLabel('Hole 7')).toContainText(short(groups[0]!.time));
  await expect(map.getByLabel('Hole 5')).toContainText(short(groups[1]!.time));
  await expect(p.getByText('1 on pace · 1 behind · 1 slow')).toBeVisible();
  await expect(p.getByLabel('Target hours')).toHaveCount(0);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/pace-map.png`, fullPage: true });
  }

  // Commissioner tightens the target to 3:30: the first group is now 10 minutes behind.
  const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await c.goto(`/events/${ev!.id}/pace`);
  await c.getByLabel('Target hours').fill('3');
  await c.getByLabel('Target minutes').fill('30');
  await c.getByRole('button', { name: 'Save' }).click();
  await expect(c.getByRole('status')).toHaveText('Saved');
  await expect(c.getByText('Target 3:30 for 18')).toBeVisible();
  await expect(c.getByRole('region', { name: 'Groups' }).getByRole('listitem').filter({ hasText: short(groups[0]!.time) })).toContainText(/1[012] min behind/);
  if (shots) {
    await c.addStyleTag({ content: flow });
    await c.screenshot({ path: `${shots}/pace-commissioner.png` });
  }
  const { data: audit } = await admin.from('audit_log').select('after').eq('entity_id', ev!.id).eq('entity', 'event');
  expect(audit?.length).toBe(1);
});
