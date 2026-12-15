import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { generateGroupCode } from '../src/lib/codes';

/**
 * Reviewer (2026-12-15, CRITICAL) and Stephen's answers: a commissioner correction can't be undone by a scorer phone
 * that was offline (or has a wrong clock). The scorer's card says what was corrected; the scorer can change the hole
 * again once the phone has the correction; every change is in the card's history for the commissioner.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('commissioner correction beats a late offline upload, shows on the scorer card, and is in the history', async ({ browser }) => {
  const code = generateGroupCode();
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events')
    .insert({ season_id: season!.id, name: `E2E corrections ${Date.now()}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross' })
    .select('id').single();
  let groupId = '';
  try {
    const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, kind: 'stroke' }).select('id').single();
    const { data: ps } = await admin.from('players').select('id, name').in('email', ['player06@example.test', 'player07@example.test']).order('email');
    const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
    groupId = g!.id;
    await admin.from('group_players').insert(ps!.map((x) => ({ group_id: groupId, player_id: x.id, playing_handicap: 0 })));
    const p1 = ps![0]!;
    const { data: boss } = await admin.from('players').select('id').eq('email', 'player01@example.test').single();
    const gross = async () => (await admin.from('scores').select('gross').eq('group_id', groupId).eq('player_id', p1.id).eq('hole', 1).maybeSingle()).data?.gross;

    // The scorer enters par on hole 1.
    const context = await anonymousPhone(browser, baseURL);
    const page = await context.newPage();
    await page.goto(`/c/${code}`);
    await page.getByRole('combobox', { name: 'Scorer' }).selectOption(p1.id);
    await page.getByRole('button', { name: 'Keep score on this phone' }).click();
    const box = page.getByLabel(`${p1.name} gross`);
    await page.getByRole('button', { name: `${p1.name} plus one` }).click();
    await expect(box).not.toHaveValue('');
    const par = Number(await box.inputValue());
    await expect.poll(gross).toBe(par);

    // No signal: the scorer changes it to par + 2; meanwhile the commissioner corrects it to par + 1.
    await context.setOffline(true);
    await page.getByRole('button', { name: `${p1.name} plus one` }).click();
    await page.getByRole('button', { name: `${p1.name} plus one` }).click();
    await expect(box).toHaveValue(String(par + 2));
    const { error } = await admin.rpc('admin_edit_score', { p_group: groupId, p_player: p1.id, p_hole: 1, p_gross: par + 1, p_actor: boss!.id });
    expect(error).toBeNull();

    // Signal back (the phone's clock is later than the correction): the correction stands and the card says so.
    await context.setOffline(false);
    const notice = page.getByTestId('corrections');
    await expect(notice).toContainText(`Hole 1 for ${p1.name} corrected to ${par + 1} by the commissioner`, { timeout: 60_000 });
    await expect(box).toHaveValue(String(par + 1));
    expect(await gross()).toBe(par + 1);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/correction-notice.png` });

    // Seen: the scorer may change it again, and that counts.
    await page.getByRole('button', { name: 'OK, got it' }).click();
    await expect(notice).toHaveCount(0);
    await page.getByRole('button', { name: `${p1.name} minus one` }).click();
    await expect.poll(gross).toBe(par);

    // The commissioner sees every change in the card's history.
    const c = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
    await c.goto(`/admin/cards/${groupId}`);
    const history = c.getByTestId('score-history');
    await expect(history).toContainText(`(commissioner) · ${p1.name} hole 1: ${par} → ${par + 1}`);
    await expect(history).toContainText(`Scorer phone · ${p1.name} hole 1: ${par + 1} → ${par}`);
    if (process.env.SHOT_DIR) {
      await history.scrollIntoViewIfNeeded();
      await c.screenshot({ path: `${process.env.SHOT_DIR}/correction-history.png` });
    }
    await context.close();
  } finally {
    if (groupId) {
      await admin.from('audit_log').delete().eq('entity_id', groupId);
      await admin.from('audit_log').delete().eq('entity', 'score').eq('after->>group_id', groupId); // the correction's row
    }
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
