import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { generateGroupCode } from '../src/lib/codes';
import type { BrowserContext } from '@playwright/test';
import { freshPlayer, removePlayer } from './support/players';

/**
 * Mobile trial step 6 (reviewer 2026-12-15): in the phone app, unsent scores are also kept in the app's own files
 * (ScoreVault). If the phone clears the web page's storage while a score is still unsent, the app's copy brings it
 * back and it is sent. The native bridge is faked here exactly as the app shell provides it (window.Capacitor).
 */
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

/** The app shell's bridge, faked: ScoreVault keeps files in memory (seeded with one), other plugins are missing. */
async function fakeApp(context: BrowserContext, key: string, value: string) {
  await context.addInitScript(([k, v]) => {
    const files: Record<string, string> = { [k]: v };
    (window as unknown as { __vault: typeof files }).__vault = files;
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      isNativePlatform: () => true,
      nativePromise: async (plugin: string, method: string, o: { key?: string; value?: string }) => {
        if (plugin !== 'ScoreVault') throw new Error(`${plugin} is not in this test app`);
        if (method === 'set') files[o.key!] = o.value!;
        if (method === 'get') return { value: files[o.key!] ?? null };
        return {};
      },
    };
  }, [key, value] as const);
}

test('in the app: a score lost from web storage comes back from the app copy and reaches the database', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('scorevault', 'Val Vault');
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: me.id, position: 1 }).select('id').single();

    const context = await phoneAs(browser, baseURL, me.email);
    // The app's ScoreVault already holds an unsent 5 on hole 2; the web page's own storage is empty (cleared).
    const vaultKey = `hgt_queue_round_${r!.id}`;
    const unsent = JSON.stringify([{ playerId: rp!.id, hole: 2, gross: 5, clientTs: new Date(Date.now() - 60_000).toISOString() }]);
    await fakeApp(context, vaultKey, unsent);

    const p = await context.newPage();
    await p.goto(`/rounds/${r!.id}`);
    await expect(p.getByLabel(`${me.name} score`)).toBeVisible();

    await expect.poll(async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', rp!.id).eq('hole', 2).maybeSingle()).data?.gross, { timeout: 30_000 }).toBe(5);
    // Sent: the app copy is now empty, and the round is listed for the offline start page.
    await expect.poll(() => p.evaluate((k) => (window as unknown as { __vault: Record<string, string> }).__vault[k], vaultKey)).toBe('[]');
    const remembered = await p.evaluate((k) => (window as unknown as { __vault: Record<string, string> }).__vault[k], `hgt_round_round_${r!.id}`);
    expect(JSON.parse(remembered!)).toMatchObject({ url: `${baseURL}/rounds/${r!.id}` });
    // The other native parts are missing in this fake app, so the web tabs must still be there.
    await expect(p.getByRole('navigation', { name: 'Primary' })).toBeVisible();
    await context.close();
  } finally {
    await removePlayer(me);
  }
});

test('in the app: league scorecard score lost from web storage comes back from the app copy', async ({ browser }) => {
  const code = generateGroupCode();
  const { data: season } = await admin.from('seasons').select('id').limit(1).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ev } = await admin.from('events')
    .insert({ season_id: season!.id, name: `E2E vault ${Date.now()}`, event_type: 'regular', status: 'in_progress', handicap_mode: 'gross' })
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
    const unsent = JSON.stringify([{ playerId: p1.id, hole: 2, gross: 5, clientTs: new Date(Date.now() - 60_000).toISOString() }]);
    await fakeApp(context, `hgt_queue_${code}`, unsent);
    const page = await context.newPage();
    await page.goto(`/c/${code}`);
    await page.getByRole('combobox', { name: 'Scorer' }).selectOption(p1.id);
    await page.getByRole('button', { name: 'Keep score on this phone' }).click();
    await expect(page.getByRole('button', { name: `${p1.name} plus one` })).toBeVisible();

    await expect.poll(async () => (await admin.from('scores').select('gross').eq('group_id', groupId).eq('player_id', p1.id).eq('hole', 2).maybeSingle()).data?.gross, { timeout: 30_000 }).toBe(5);
    await context.close();
  } finally {
    if (groupId) await admin.from('audit_log').delete().eq('entity_id', groupId);
    if (groupId) await admin.from('audit_log').delete().eq('entity', 'score').eq('after->>group_id', groupId);
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
