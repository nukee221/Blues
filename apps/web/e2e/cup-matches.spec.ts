import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('a past Hackers Cup: the commissioner pastes its matches; players see every tee time and match', async ({ browser }) => {
  const shots = process.env.SHOT_DIR;
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: ps } = await admin.from('players').select('id, name').order('email').range(4, 7);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Hackers Cup 2027 Test', event_type: 'regular', format: 'ryder_cup', status: 'final', handicap_mode: 'net', source: 'sheet', played_on: '2027-09-12' }).select('id').single();
  try {
    const { data: blue } = await admin.from('teams').insert({ event_id: ev!.id, name: 'Blue', sort_order: 0, score: 2.5 }).select('id').single();
    const { data: red } = await admin.from('teams').insert({ event_id: ev!.id, name: 'Red', sort_order: 1, score: 1.5 }).select('id').single();
    await admin.from('team_members').insert([[blue, 0], [blue, 1], [red, 2], [red, 3]].map(([t, i]) => ({ team_id: (t as { id: string }).id, event_id: ev!.id, player_id: ps![i as number]!.id })));
    const [a, b, c, d] = ps!.map((p) => p.name) as [string, string, string, string];

    const cm = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await cm.goto(`/admin/events/${ev!.id}`);
    // A past event has no setup guide (its "Courses and dates" link went nowhere).
    await expect(cm.getByRole('region', { name: 'Imported past event' })).toContainText('Paste its matches in Cup matches just below');
    await expect(cm.getByRole('link', { name: /Courses and dates/ })).toHaveCount(0);
    if (shots) {
      await cm.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await cm.screenshot({ path: `${shots}/cup-admin.png` });
    }
    const box = cm.getByRole('region', { name: 'Cup matches' });
    await box.getByLabel('Cup matches').fill([
      `9:20 | Best ball | ${a} & ${b} | ${c} & ${d} | 1-0 | 3&1`,
      `9:20 | Alt shot | ${a} & ${b} | ${c} & ${d} | ½-½`,
      `9:20 | Singles | ${a} | ${c} | 0-1`,
      `9:20 | Singles | ${b} | ${d} | 1-0 | 2 up`,
    ].join('\n'));
    await box.getByRole('button', { name: 'Save matches' }).click();
    await expect(box.getByRole('status')).toHaveText('Saved 4 matches');

    const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
    await p.goto(`/events/${ev!.id}`);
    const list = p.getByLabel('Cup matches');
    await expect(list).toContainText('Tee time 9:20');
    await expect(list).toContainText('Blue 2½ – 1½ Red');
    await expect(list).toContainText(`Best ball: ${a} & ${b} (Blue) beat ${c} & ${d} · 3&1`);
    await expect(list).toContainText(`Alt shot: ${a} & ${b} halved with ${c} & ${d}`);
    await expect(list).toContainText(`Singles: ${c} (Red) beat ${a}`);
    if (shots) {
      await p.addStyleTag({ content: 'nav[aria-label="Primary"] { position: static !important; }' });
      await list.scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${shots}/cup-matches.png` });
    }
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
