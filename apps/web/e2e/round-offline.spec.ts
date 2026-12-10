import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

/**
 * Terry (Android, Dec 2026): with no signal the everyday card showed Chrome's offline dinosaur and lost what he had
 * entered, and it kept going back a hole. The 30-second check must not reload the page, a reload with no signal must
 * still show the card, and it must open on the hole he was on.
 */
test('everyday card with no signal: no reload, opens offline, stays on the hole', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('offline', 'Terry Offline');
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    const { data: rps } = await admin.from('casual_round_players').insert([{ round_id: r!.id, player_id: me.id, position: 1 }, { round_id: r!.id, guest_name: 'Pal', position: 2 }]).select('id, player_id');
    const mine = rps!.find((x) => x.player_id)!.id;

    const context = await phoneAs(browser, baseURL, me.email);
    const p = await context.newPage();
    await p.goto(`/rounds/${r!.id}`);
    const box = p.getByLabel(`${me.name} score`);
    const holeTitle = p.getByRole('heading', { level: 2 });

    // One online visit is enough: the worker keeps this round page.
    await expect.poll(() => p.evaluate(async (path) => {
      for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) if (new URL(q.url).pathname === path) return true;
      return false;
    }, `/rounds/${r!.id}`), { timeout: 30_000, message: 'the round page was never kept for offline' }).toBe(true);

    // Hole 1 online.
    await box.click(); await p.keyboard.type('5');
    await p.getByLabel('Pal score').click(); await p.keyboard.type('4'); await p.keyboard.press('Enter');
    await expect.poll(async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', mine).eq('hole', 1).maybeSingle()).data?.gross).toBe(5);

    // Signal gone: holes 2 and 3.
    await context.setOffline(true);
    for (const hole of [2, 3]) {
      await p.getByRole('button', { name: 'Next →' }).click();
      await expect(holeTitle).toHaveText(`Hole ${hole}`);
      await p.getByRole('button', { name: `${me.name} plus one` }).click();
      await p.getByRole('button', { name: 'Pal plus one' }).click();
    }
    await p.getByRole('button', { name: 'Next →' }).click(); // looking at hole 4, nothing entered yet
    await expect(holeTitle).toHaveText('Hole 4');

    // The 30-second check runs with no signal: the page must not reload (that was the dinosaur).
    await p.evaluate(() => { (window as unknown as { stillHere: number }).stillHere = 1; });
    await p.waitForTimeout(35_000);
    expect(await p.evaluate(() => (window as unknown as { stillHere?: number }).stillHere)).toBe(1);
    await expect(holeTitle).toHaveText('Hole 4');
    await expect(p.getByText(/saved on this phone/)).toBeVisible();

    // Reload with no signal (Android reopening the tab): the card, not an error page, on hole 4, scores kept.
    await p.reload();
    await expect(holeTitle).toHaveText('Hole 4');
    await p.getByRole('button', { name: 'Hole 3, scored' }).click();
    const par = (await p.getByText(/^Par \d/).first().textContent())!.match(/Par (\d)/)![1]!; // + on an empty box gives par
    await expect(box).toHaveValue(par);
    await expect(p.getByLabel('Pal score')).toHaveValue(par);

    // Signal back: everything reaches the database.
    await context.setOffline(false);
    await expect.poll(async () => (await admin.from('casual_scores').select('hole').in('round_player_id', rps!.map((x) => x.id))).data?.length, { timeout: 60_000 }).toBe(6);
    await expect(p.getByText(/saved on this phone/)).toHaveCount(0, { timeout: 30_000 });

    // Back online the page reopens on the hole I was on (3 now), not the first hole without a score (4).
    await p.reload();
    await expect(holeTitle).toHaveText('Hole 3');

    if (process.env.SHOT_DIR) {
      await context.setOffline(true);
      await p.reload();
      await p.addStyleTag({ content: '.app-dock { position: static !important; }' });
      await expect(holeTitle).toHaveText('Hole 3');
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.screenshot({ path: `${process.env.SHOT_DIR}/round-offline.png` });
      await context.setOffline(false);
    }
    await context.close();
  } finally {
    await removePlayer(me);
  }
});
