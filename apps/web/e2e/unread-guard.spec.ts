import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { generateGroupCode } from '../src/lib/codes';

/**
 * HQ #26: an earlier unsent hole is saved on the phone, the phone can't read it when the card opens, and the golfer
 * taps nothing new. The warning shows at once, and Finish (everyday) and Sign (league) wait. Once the phone can read
 * again, the card sends the hole by itself, the warning clears, and completion works. Also: before the card's queue
 * is ready (no script yet), score buttons are disabled, never a tap that does nothing.
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const HOLES = Array.from({ length: 18 }, (_, k) => k + 1);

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
/** The phone can read again; the 'online' event stands in for the card's 15 s retry. */
const readable = (p: Page) => p.evaluate(() => {
  (window as unknown as { __queueReadable?: boolean }).__queueReadable = true;
  window.dispatchEvent(new Event('online'));
});
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

test('everyday card: unread earlier hole, no new tap: warned, Finish waits, then sent and finished', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('unreadguard', 'Una Guard');
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 1 }).select('id').single();
    await admin.from('casual_scores').insert(HOLES.map((hole) => ({ round_player_id: rp!.id, hole, gross: 4, client_ts: ago(60) })));

    const context = await phoneAs(browser, baseURL, me.email);
    await unreadableQueue(context, `hgt_queue_round_${r!.id}`, [{ playerId: rp!.id, hole: 2, gross: 6, clientTs: ago(10) }]);
    const p = await context.newPage();
    await p.goto(`/rounds/${r!.id}`);
    await expect(p.getByTestId('unread-scores')).toBeVisible();
    const finish = p.getByRole('button', { name: 'Finish round' });
    await expect(finish).toBeDisabled();
    if (shots) await p.screenshot({ path: `${shots}/hq26-everyday-unread.png` });
    // The handler is guarded too: forcing the click finishes nothing.
    await finish.dispatchEvent('click');
    await p.waitForTimeout(1500);
    expect((await admin.from('casual_rounds').select('finished_at').eq('id', r!.id).single()).data?.finished_at ?? null).toBeNull();

    await readable(p);
    const gross = async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', rp!.id).eq('hole', 2).single()).data?.gross;
    await expect.poll(gross, { timeout: 30_000 }).toBe(6);
    await expect(p.getByTestId('unread-scores')).toHaveCount(0);
    await expect(finish).toBeEnabled();
    await finish.click();
    await expect.poll(async () => (await admin.from('casual_rounds').select('finished_at').eq('id', r!.id).single()).data?.finished_at ?? null, { timeout: 30_000 }).not.toBeNull();
    await context.close();
  } finally {
    await removePlayer(me);
  }
});

test('league card: unread earlier hole, no new tap: warned, Sign waits, then sent and signable', async ({ browser }) => {
  const stamp = Date.now();
  const code = generateGroupCode();
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events')
    .insert({ season_id: season!.id, name: `E2E unread guard ${stamp}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross' })
    .select('id').single();
  let groupId = '';
  try {
    const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, kind: 'stroke' }).select('id').single();
    const { data: ps } = await admin.from('players').select('id, name').in('email', ['player06@example.test', 'player07@example.test']).order('email');
    const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
    groupId = g!.id;
    await admin.from('group_players').insert(ps!.map((x) => ({ group_id: groupId, player_id: x.id, playing_handicap: 0 })));
    await admin.from('scores').insert(ps!.flatMap((x) => HOLES.map((hole) => ({ group_id: groupId, player_id: x.id, hole, gross: 4, client_ts: ago(60) }))));
    const p1 = ps![0]!;

    const context = await anonymousPhone(browser, baseURL);
    const page = await context.newPage();
    await page.goto(`/c/${code}`);
    await page.getByRole('combobox', { name: 'Scorer' }).selectOption(p1.id);
    await page.getByRole('button', { name: 'Keep score on this phone' }).click();
    await expect(page.getByRole('button', { name: `${p1.name} plus one` })).toBeVisible();
    await page.close();
    await unreadableQueue(context, `hgt_queue_${code}`, [{ playerId: p1.id, hole: 2, gross: 6, clientTs: ago(10) }]);
    const card = await context.newPage();
    await card.goto(`/c/${code}`);
    await expect(card.getByTestId('unread-scores')).toBeVisible();
    await expect(card.getByTestId('sign-blocked')).toBeVisible();
    await expect(card.getByRole('status').filter({ hasText: /^Saved$/ })).toHaveCount(0); // no false Saved
    if (shots) await card.screenshot({ path: `${shots}/hq26-league-unread.png` });

    await readable(card);
    const gross = async () => (await admin.from('scores').select('gross').eq('group_id', groupId).eq('player_id', p1.id).eq('hole', 2).single()).data?.gross;
    await expect.poll(gross, { timeout: 30_000 }).toBe(6);
    await expect(card.getByTestId('unread-scores')).toHaveCount(0);
    await expect(card.getByTestId('sign-blocked')).toHaveCount(0);
    await expect(card.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    await context.close();
  } finally {
    if (groupId) await admin.from('audit_log').delete().eq('entity_id', groupId);
    await admin.from('events').delete().eq('id', ev!.id);
  }
});

test('before the card is ready, score buttons are disabled on both cards (no silent tap)', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('notready', 'Nora Ready');
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 1 }).select('id').single();
    // The server's page with no script run yet: the moment before the card's queue exists.
    const ctx = await phoneAs(browser, baseURL, me.email);
    const raw = await (await ctx.request.get(`/rounds/${r!.id}`)).text();
    const plus = raw.match(/<button[^>]*aria-label="Nora Ready plus one"[^>]*>/)?.[0] ?? '';
    expect(plus).toContain('disabled');
    // Then the first usable tap, offline, is kept and sent exactly once.
    const p = await ctx.newPage();
    await p.goto(`/rounds/${r!.id}`);
    const btn = p.getByRole('button', { name: `${me.name} plus one` });
    await expect(btn).toBeEnabled();
    await ctx.setOffline(true);
    await btn.click();
    await ctx.setOffline(false);
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    const rows = async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', rp!.id)).data ?? [];
    await expect.poll(async () => (await rows()).length, { timeout: 30_000 }).toBe(1);
    expect((await rows())[0]!.gross).toBeGreaterThan(0);
    await ctx.close();
  } finally {
    await removePlayer(me);
  }

  const code = generateGroupCode();
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee2 } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events')
    .insert({ season_id: season!.id, name: `E2E not ready ${Date.now()}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross' })
    .select('id').single();
  let groupId = '';
  try {
    const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee2!.id, kind: 'stroke' }).select('id').single();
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
    const btn = page.getByRole('button', { name: `${p1.name} plus one` });
    await expect(btn).toBeEnabled();
    const raw = await (await context.request.get(`/c/${code}`)).text();
    // The server's page has no score buttons for the scorer yet (it learns the phone in the browser), or disabled ones.
    const plus = raw.match(new RegExp(`<button[^>]*aria-label="${p1.name} plus one"[^>]*>`))?.[0] ?? '';
    expect(plus === '' || plus.includes('disabled')).toBe(true);
    await context.setOffline(true);
    await btn.click();
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const rows = async () => (await admin.from('scores').select('gross').eq('group_id', groupId).eq('player_id', p1.id)).data ?? [];
    await expect.poll(async () => (await rows()).length, { timeout: 30_000 }).toBe(1);
    await context.close();
  } finally {
    if (groupId) await admin.from('audit_log').delete().eq('entity_id', groupId);
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
