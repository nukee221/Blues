import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('everyday card: type a score (Dave), +/− still work, quick taps all count, no banner jumping', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const me = await freshPlayer('typing', 'Dave Typing');
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: today, holes: 18 }).select('id').single();
    const { data: rps } = await admin.from('casual_round_players').insert([{ round_id: r!.id, player_id: me.id, position: 1 }, { round_id: r!.id, guest_name: 'Pal', position: 2 }]).select('id, player_id');
    const mine = rps!.find((x) => x.player_id)!.id;
    const pal = rps!.find((x) => !x.player_id)!.id;

    const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
    await p.goto(`/rounds/${r!.id}`);
    const box = p.getByLabel(`${me.name} score`);
    await expect(box).toHaveValue('');
    await expect(box).toHaveAttribute('inputmode', 'numeric');

    // Type 7, then move to Pal's box and type 4: both save.
    await box.click();
    await p.keyboard.type('7');
    await p.getByLabel('Pal score').click();
    await p.keyboard.type('4');
    await p.keyboard.press('Enter');
    await expect(box).toHaveValue('7');
    await expect.poll(async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', mine).eq('hole', 1).maybeSingle()).data?.gross).toBe(7);
    await expect.poll(async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', pal).eq('hole', 1).maybeSingle()).data?.gross).toBe(4);

    // Retyping replaces it; a silly number puts the old one back.
    await box.click();
    await p.keyboard.type('5');
    await p.keyboard.press('Enter');
    await expect(box).toHaveValue('5');
    await box.click();
    await p.keyboard.type('0');
    await p.keyboard.press('Enter');
    await expect(box).toHaveValue('5');

    // Three quick taps on − all count.
    const minus = p.getByRole('button', { name: `${me.name} minus one` });
    await expect(minus).toHaveCSS('touch-action', 'manipulation');
    await minus.click(); await minus.click(); await minus.click();
    await expect(box).toHaveValue('2');
    await expect.poll(async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', mine).eq('hole', 1).maybeSingle()).data?.gross).toBe(2);
    await p.getByRole('button', { name: `${me.name} plus one` }).click();
    await expect(box).toHaveValue('3');
    // A normal save shows no "saved on this phone" banner (it came and went on every tap and moved the page).
    await expect(p.getByText(/saved on this phone/)).toHaveCount(0);
    await expect.poll(async () => (await admin.from('casual_scores').select('gross').eq('round_player_id', mine).eq('hole', 1).maybeSingle()).data?.gross).toBe(3);

    if (shots) {
      await p.goto(`/rounds/${r!.id}`);
      await p.addStyleTag({ content: flow });
      await p.getByLabel(`${me.name} score`).scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${shots}/score-typing.png` });
    }
  } finally {
    await removePlayer(me);
  }
});
