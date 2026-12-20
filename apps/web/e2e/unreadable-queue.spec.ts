import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { generateGroupCode } from '../src/lib/codes';

/**
 * HQ #24: unsent scores saved on the phone earlier (hole 1 and hole 2) cannot be read when the card opens (the phone
 * refuses the read). The golfer re-enters hole 1 offline. Nothing may be lost: once the phone can read again and the
 * signal returns, hole 1 has the new score and hole 2 the earlier one. The golfer is warned meanwhile.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

/** Earlier unsent scores in the queue, then the phone refuses to read the queue until `__queueReadable` is set. */
async function unreadableQueue(context: BrowserContext, key: string, entries: unknown[]) {
  const seed = await context.newPage();
  await seed.goto('/privacy');
  await seed.evaluate(([k, v]) => window.localStorage.setItem(k as string, v as string), [key, JSON.stringify(entries)]);
  await seed.close();
  await context.addInitScript(() => {
    const real = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k: string) {
      if (k.startsWith('hgt_queue_') && !(window as unknown as { __queueReadable?: boolean }).__queueReadable) {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      }
      return real.call(this, k);
    };
  });
}
const readable = (p: Page) => p.evaluate(() => { (window as unknown as { __queueReadable?: boolean }).__queueReadable = true; });
const earlier = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

test('everyday card: unreadable earlier scores are kept and sent with the new one', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('unreadable', 'Uma Unread');
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 1 }).select('id').single();

    const context = await phoneAs(browser, baseURL, me.email);
    await unreadableQueue(context, `hgt_queue_round_${r!.id}`, [
      { playerId: rp!.id, hole: 1, gross: 9, clientTs: earlier(20) },
      { playerId: rp!.id, hole: 2, gross: 5, clientTs: earlier(15) },
    ]);
    const p = await context.newPage();
    await p.goto(`/rounds/${r!.id}`);
    await expect(p.getByLabel(`${me.name} score`)).toBeVisible();
    await context.setOffline(true);
    await p.getByRole('button', { name: `${me.name} plus one` }).click();
    // HQ #26: while the earlier scores can't be read, that is the warning (it replaces "could not save").
    await expect(p.getByTestId('unread-scores')).toContainText('could not read scores it saved earlier');
    if (shots) await p.screenshot({ path: `${shots}/unreadable-everyday.png` });

    await readable(p);
    await context.setOffline(false);
    const gross = async (hole: number) => (await admin.from('casual_scores').select('gross').eq('round_player_id', rp!.id).eq('hole', hole).maybeSingle()).data?.gross;
    await expect.poll(() => gross(2), { timeout: 60_000 }).toBe(5);
    await expect.poll(() => gross(1), { timeout: 60_000 }).not.toBeUndefined();
    expect(await gross(1)).not.toBe(9); // the newer score, not the earlier one
    await expect(p.getByTestId('not-on-phone')).toHaveCount(0, { timeout: 30_000 });
    await expect(p.getByTestId('unread-scores')).toHaveCount(0);
    await context.close();
  } finally {
    await removePlayer(me);
  }
});

test('league scorecard: unreadable earlier scores are kept and sent with the new one', async ({ browser }) => {
  const stamp = Date.now();
  const code = generateGroupCode();
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events')
    .insert({ season_id: season!.id, name: `E2E unreadable ${stamp}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross' })
    .select('id').single();
  let groupId = '';
  try {
    const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, kind: 'stroke' }).select('id').single();
    const { data: ps } = await admin.from('players').select('id, name').in('email', ['player06@example.test', 'player07@example.test']).order('email');
    const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
    groupId = g!.id;
    await admin.from('group_players').insert(ps!.map((x) => ({ group_id: groupId, player_id: x.id, playing_handicap: 0 })));
    const p1 = ps![0]!;

    const context = await anonymousPhone(browser, baseURL);
    const page = await context.newPage();
    await page.goto(`/c/${code}`);
    await page.getByRole('combobox', { name: 'Scorer' }).selectOption(p1.id);
    await page.getByRole('button', { name: 'Keep score on this phone' }).click();
    await expect(page.getByRole('button', { name: `${p1.name} plus one` })).toBeVisible();
    await page.close();
    // Earlier unsent scores on this phone, which it now cannot read.
    await unreadableQueue(context, `hgt_queue_${code}`, [
      { playerId: p1.id, hole: 1, gross: 9, clientTs: earlier(20) },
      { playerId: p1.id, hole: 2, gross: 5, clientTs: earlier(15) },
    ]);
    const card = await context.newPage();
    await card.goto(`/c/${code}`);
    await expect(card.getByRole('button', { name: `${p1.name} plus one` })).toBeVisible();
    await context.setOffline(true);
    await card.getByRole('button', { name: `${p1.name} plus one` }).click();
    await expect(card.getByTestId('unread-scores')).toContainText('could not read scores it saved earlier');
    if (shots) await card.screenshot({ path: `${shots}/unreadable-league.png` });

    await readable(card);
    await context.setOffline(false);
    const gross = async (hole: number) => (await admin.from('scores').select('gross').eq('group_id', groupId).eq('player_id', p1.id).eq('hole', hole).maybeSingle()).data?.gross;
    await expect.poll(() => gross(2), { timeout: 60_000 }).toBe(5);
    await expect.poll(() => gross(1), { timeout: 60_000 }).not.toBeUndefined();
    expect(await gross(1)).not.toBe(9); // the newer score, not the earlier one
    await expect(card.getByTestId('not-on-phone')).toHaveCount(0, { timeout: 30_000 });
    await expect(card.getByTestId('unread-scores')).toHaveCount(0);
    await context.close();
  } finally {
    if (groupId) await admin.from('audit_log').delete().eq('entity_id', groupId);
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
