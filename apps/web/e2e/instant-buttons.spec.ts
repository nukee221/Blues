import { expect, test, type Page } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

/** A slow signal: every save (server action) takes 2 seconds to answer. */
async function slowSaves(p: Page) {
  await p.route('**/*', async (r) => {
    if (r.request().method() === 'POST' && r.request().headers()['next-action']) await new Promise((res) => setTimeout(res, 2000));
    await r.continue();
  });
}
/** The screen must change well before the save answers. */
const AT_ONCE = { timeout: 700 };

/**
 * Stephen (Dec 2026): buttons felt laggy because the screen waited for the server. These change at once and save in
 * the background: like, comment, delete a comment, follow, start the hole timer, nudge, Practice round, start and stop
 * a game, register, join the skins.
 */
test('buttons change the screen at once, before the save answers', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const me = await freshPlayer('instant', 'Quinn Instant');
  const pal = await freshPlayer('instantpal', 'Pat Instant');
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Quick Tap Open', event_type: 'regular', format: 'stroke', status: 'published', handicap_mode: 'gross', registration_deadline: '2027-02-04T20:00:00-06:00', skins_mode: 'gross' }).select('id').single();
  try {
    // My finished round (for the feed) and one in play (for the hole timer).
    const { data: done } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: '2026-12-05', holes: 18, finished_at: new Date().toISOString() }).select('id').single();
    const { data: rp } = await admin.from('casual_round_players').insert({ round_id: done!.id, player_id: me.id, position: 1 }).select('id').single();
    await admin.from('casual_scores').insert(holes.map((h) => ({ round_player_id: rp!.id, hole: h.number, gross: h.par })));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: live } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    await admin.from('casual_round_players').insert([{ round_id: live!.id, player_id: me.id, position: 1 }, { round_id: live!.id, player_id: pal.id, position: 2 }]);

    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await slowSaves(p);

    // Feed: like, comment, delete the comment.
    await p.goto('/feed');
    const card = p.getByTestId('feed-item').first();
    await card.getByRole('button', { name: 'Like' }).click();
    await expect(card.getByRole('button', { name: 'Unlike' })).toHaveAttribute('aria-pressed', 'true', AT_ONCE);
    await card.getByLabel(/Comment on/).fill('Nice round');
    await card.getByRole('button', { name: 'Post' }).click();
    await expect(card.getByTestId('comment-sending')).toContainText('Nice round', AT_ONCE);
    if (shots) await p.screenshot({ path: `${shots}/instant-comment.png` });
    await expect(card.getByRole('listitem').filter({ hasText: 'Nice round' })).toHaveCount(1);
    await expect(card.getByTestId('comment-sending')).toHaveCount(0, { timeout: 15_000 });
    await expect.poll(async () => (await admin.from('feed_likes').select('player_id').eq('player_id', me.id)).data?.length).toBe(1);
    await card.getByRole('button', { name: `Delete comment by ${me.name}` }).click();
    await expect(card.getByText('Nice round')).toHaveCount(0, AT_ONCE);
    await expect.poll(async () => (await admin.from('feed_comments').select('id').eq('player_id', me.id)).data?.length).toBe(0);

    // Follow.
    await p.goto(`/players/${pal.id}`);
    await p.getByRole('button', { name: `Follow ${pal.name}` }).click();
    await expect(p.getByRole('button', { name: `Unfollow ${pal.name}` })).toBeVisible(AT_ONCE);
    await expect.poll(async () => (await admin.from('follows').select('followee_id').eq('follower_id', me.id)).data?.length).toBe(1);

    // Hole timer and Nudge.
    await p.goto(`/rounds/${live!.id}`);
    await p.getByRole('button', { name: 'Tee off: start the clock' }).click();
    await expect(p.getByTestId('hole-timer')).toBeVisible(AT_ONCE);
    await p.getByRole('button', { name: /Nudge the group/ }).click();
    await expect(p.getByText(/^(Sending…|Nudge saved)/)).toBeVisible(AT_ONCE);
    await expect.poll(async () => (await admin.from('casual_rounds').select('clock_started_at, nudged_by').eq('id', live!.id).single()).data?.nudged_by).toBe(me.id);

    // Practice round flips at once; starting and stopping a game closes the setup at once with words.
    await p.getByRole('button', { name: 'Round menu' }).click();
    await p.getByRole('button', { name: 'Practice round' }).click();
    await expect(p.getByRole('button', { name: 'Practice round ✓' })).toHaveAttribute('aria-pressed', 'true', AT_ONCE);
    await expect.poll(async () => (await admin.from('casual_rounds').select('practice').eq('id', live!.id).single()).data?.practice).toBe(true);
    await p.getByRole('button', { name: 'Play Stableford' }).click();
    await p.getByRole('button', { name: 'Start Stableford' }).click();
    await expect(p.getByTestId('game-saving')).toHaveText('Starting Stableford…', AT_ONCE);
    if (shots) await p.screenshot({ path: `${shots}/instant-game.png` });
    await expect(p.getByTestId('stableford')).toBeVisible({ timeout: 15_000 });
    await expect(p.getByTestId('game-saving')).toHaveCount(0);
    await p.getByTestId('stableford').getByRole('button', { name: 'Change' }).click();
    p.once('dialog', (d) => void d.accept());
    await p.getByRole('button', { name: 'Stop playing Stableford' }).click();
    await expect(p.getByTestId('game-saving')).toHaveText('Stopping Stableford…', AT_ONCE);
    await expect(p.getByRole('button', { name: 'Play Stableford' })).toBeVisible({ timeout: 15_000 });

    // Register, then join the skins.
    await p.goto(`/events/${ev!.id}`);
    await p.getByRole('button', { name: 'Register' }).click();
    await expect(p.getByRole('button', { name: 'Withdraw' })).toBeVisible(AT_ONCE);
    await expect.poll(async () => (await admin.from('registrations').select('status').eq('event_id', ev!.id).eq('player_id', me.id).maybeSingle()).data?.status).toBe('registered');
    await p.getByRole('button', { name: 'Join the skins' }).click();
    await expect(p.getByRole('button', { name: /You’re in · Leave the skins/ })).toBeVisible(AT_ONCE);
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
    await removePlayer(me);
    await removePlayer(pal);
  }
});
