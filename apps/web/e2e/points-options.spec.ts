import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('points options: double points and LIV-style individual points on a team event; places-only import from a sheet', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Year-End Shamble', event_type: 'regular', format: 'stroke', scoring: 'best_ball', team_size: 2, status: 'published', handicap_mode: 'net' }).select('id').single();
  const { data: past } = await admin.from('seasons').insert({ year: 2094 }).select('id').single();
  try {
    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto(`/admin/events/${ev!.id}`);
    const box = c.getByRole('region', { name: 'Points options' });
    await box.getByLabel('Double points (e.g. the last event of the year)').check();
    await box.getByLabel('Individual points too, for each player’s own score (LIV style)').check();
    await box.getByLabel('Individual points by place').fill('330, 110, 90, 70');
    if (shots) {
      await c.addStyleTag({ content: flow });
      await box.scrollIntoViewIfNeeded();
      await c.screenshot({ path: `${shots}/points-options.png` });
    }
    await box.getByRole('button', { name: 'Save points options' }).click();
    await expect(box.getByRole('status')).toHaveText('Points options saved');
    const { data: row } = await admin.from('events').select('points_multiplier, individual_points, no_points').eq('id', ev!.id).single();
    expect([Number(row!.points_multiplier), row!.individual_points!.map(Number), row!.no_points]).toEqual([2, [330, 110, 90, 70], false]);

    // A past event with no Squabbit file: places typed from the sheet.
    const { data: ps } = await admin.from('players').select('id, name').order('email').range(4, 6);
    await c.goto('/admin/import');
    await c.getByRole('button', { name: 'My own sheet' }).click();
    const sh = c.getByRole('region', { name: 'My own sheet' });
    await sh.getByLabel('Places only').check();
    await sh.getByLabel('Event name').fill('Masters 2094');
    await sh.getByLabel('Date').fill('2094-04-08');
    await sh.getByLabel('Places', { exact: true }).fill(`1st ${ps![0]!.name}\nT2 ${ps![1]!.name}\nT2 ${ps![2]!.name}`);
    await sh.getByRole('button', { name: 'Check the players' }).click();
    const pv = c.getByRole('region', { name: 'Preview' });
    await expect(pv).toContainText('Places only: 3 players');
    await pv.getByLabel('Season', { exact: true }).selectOption(past!.id);
    await expect(pv.getByLabel('Event type')).toHaveValue('major');
    await pv.getByRole('button', { name: 'Import Masters 2094' }).click();
    await expect(c.getByRole('region', { name: 'Imported', exact: true })).toContainText('Final, with season points.');
    const { data: m } = await admin.from('events').select('id').eq('name', 'Masters 2094').single();
    const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
    await p.goto(`/events/${m!.id}`);
    const places = p.getByRole('list', { name: 'Final places' });
    await expect(places).toContainText(`1${ps![0]!.name}500 pts`);
    await expect(places).toContainText(`T2${ps![1]!.name}245 pts`);
    if (shots) {
      await p.addStyleTag({ content: flow });
      await p.screenshot({ path: `${shots}/places-event.png`, fullPage: true });
    }
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
    await admin.from('events').delete().eq('season_id', past!.id);
    await admin.from('seasons').delete().eq('id', past!.id);
  }
});
