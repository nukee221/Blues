import { expect, test, type BrowserContext } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { generateGroupCode } from '../src/lib/codes';

/**
 * Reviewer (2026-12-15, CRITICAL): when the phone refuses to save (storage full, private mode), a score must never be
 * lost silently. The card warns the golfer, keeps the score in memory and still sends it when the signal comes back.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

/** The phone refuses to save the score queue (as if storage were full); everything else works. */
async function queueCannotSave(context: BrowserContext) {
  await context.addInitScript(() => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith('hgt_queue_')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return real.call(this, k, v);
    };
  });
}

test('everyday card: phone cannot save, golfer is warned, score still reaches the database', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('storagefull', 'Sam Storage');
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 1 }).select('id').single();

    const context = await phoneAs(browser, baseURL, me.email);
    await queueCannotSave(context);
    const p = await context.newPage();
    await p.goto(`/rounds/${r!.id}`);
    await expect(p.getByLabel(`${me.name} score`)).toBeVisible();

    await context.setOffline(true);
    await p.getByRole('button', { name: `${me.name} plus one` }).click();
    const warning = p.getByTestId('not-on-phone');
    await expect(warning).toContainText('This phone could not save 1 score. Keep this page open until it sends.');
    if (process.env.SHOT_DIR) await p.screenshot({ path: `${process.env.SHOT_DIR}/storage-full-everyday.png` });

    await context.setOffline(false);
    await expect.poll(async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', rp!.id).eq('hole', 1).maybeSingle()).data?.gross, { timeout: 60_000 }).not.toBeUndefined();
    await expect(warning).toHaveCount(0, { timeout: 30_000 });
    await context.close();
  } finally {
    await removePlayer(me);
  }
});

test('league scorecard: phone cannot save, golfer is warned, score still reaches the database', async ({ browser }) => {
  const stamp = Date.now();
  const code = generateGroupCode();
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events')
    .insert({ season_id: season!.id, name: `E2E storage ${stamp}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross' })
    .select('id').single();
  let groupId = '';
  try {
    const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, kind: 'stroke' }).select('id').single();
    const { data: ps } = await admin.from('players').select('id, name').in('email', ['player04@example.test', 'player05@example.test']).order('email');
    const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
    groupId = g!.id;
    await admin.from('group_players').insert(ps!.map((x) => ({ group_id: groupId, player_id: x.id, playing_handicap: 0 })));
    const p1 = ps![0]!;

    const context = await anonymousPhone(browser, baseURL);
    await queueCannotSave(context);
    const page = await context.newPage();
    await page.goto(`/c/${code}`);
    await page.getByRole('combobox', { name: 'Scorer' }).selectOption(p1.id);
    await page.getByRole('button', { name: 'Keep score on this phone' }).click();
    await expect(page.getByRole('button', { name: `${p1.name} plus one` })).toBeVisible();

    await context.setOffline(true);
    await page.getByRole('button', { name: `${p1.name} plus one` }).click();
    const warning = page.getByTestId('not-on-phone');
    await expect(warning).toContainText('This phone could not save 1 score.');
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/storage-full-league.png` });

    await context.setOffline(false);
    await expect.poll(async () => (await admin.from('scores').select('gross').eq('group_id', groupId).eq('player_id', p1.id).eq('hole', 1).maybeSingle()).data?.gross, { timeout: 60_000 }).not.toBeUndefined();
    await expect(warning).toHaveCount(0, { timeout: 30_000 });
    await context.close();
  } finally {
    if (groupId) await admin.from('audit_log').delete().eq('entity_id', groupId);
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
