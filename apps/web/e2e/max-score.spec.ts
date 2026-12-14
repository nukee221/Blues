import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { generateGroupCode } from '../src/lib/codes';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('max score: the commissioner sets it on the event; the phone scorecard stops at double bogey', async ({ browser }) => {
  const shots = process.env.SHOT_DIR;
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: holes } = await admin.from('holes').select('number, par').eq('tee_id', tee!.id).order('number');
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Max Score Open', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', registration_deadline: '2027-06-01T12:00:00Z' }).select('id').single();
  const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-05', kind: 'stroke' }).select('id').single();
  const { data: ps } = await admin.from('players').select('id, name').in('email', ['player05@example.test', 'player06@example.test']).order('email');
  const code = generateGroupCode();
  const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
  await admin.from('group_players').insert(ps!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
  try {
    // The commissioner picks "double bogey" on the event form.
    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto(`/admin/events/${ev!.id}`);
    await c.getByText('Edit event details').click(); // folded since 2026-12-14
    await c.getByLabel('Max score per hole').selectOption('gross');
    await expect(c.getByLabel('Over par')).toHaveValue('2');
    if (shots) {
      await c.addStyleTag({ content: '.app-dock { position: static !important; }' });
      await c.getByLabel('Max score per hole').scrollIntoViewIfNeeded();
      await c.screenshot({ path: `${shots}/max-score-form.png` });
    }
    await c.getByRole('button', { name: 'Save event' }).click();
    // In progress: a results-affecting change asks to confirm.
    await c.getByRole('alertdialog', { name: 'Confirm results change' }).getByRole('button', { name: 'Continue' }).click();
    await expect.poll(async () => (await admin.from('events').select('max_score_kind, max_score_value').eq('id', ev!.id).single()).data).toEqual({ max_score_kind: 'gross', max_score_value: 2 });

    // The scorer presses + past double bogey: it stops there.
    const page = await (await anonymousPhone(browser, baseURL)).newPage();
    await page.goto(`/c/${code}`);
    await page.getByRole('combobox', { name: 'Scorer' }).selectOption(ps![0]!.id);
    await page.getByRole('button', { name: 'Keep score on this phone' }).click();
    await expect(page.getByText(/Max double bogey/)).toBeVisible();
    const plus = page.getByRole('button', { name: `${ps![0]!.name} plus one` });
    for (let i = 0; i < 6; i++) await plus.click();
    const par = holes![0]!.par;
    await expect(page.getByLabel(`${ps![0]!.name} gross`)).toHaveValue(String(par + 2));
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    if (shots) {
      await page.screenshot({ path: `${shots}/max-score-card.png` });
    }
    await expect.poll(async () => (await admin.from('scores').select('gross').eq('group_id', g!.id).eq('player_id', ps![0]!.id).eq('hole', 1).maybeSingle()).data?.gross).toBe(par + 2);
  } finally {
    await admin.from('audit_log').delete().eq('entity_id', g!.id);
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
