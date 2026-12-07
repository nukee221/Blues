import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('wolf across groups: see the other groups, send a reaction, it pops up, lists and goes to the feed', async ({ browser }) => {
  const riley = await freshPlayer('wolfa', 'Riley Wolf');
  const morgan = await freshPlayer('wolfb', 'Morgan Wolf');
  const loner = await freshPlayer('wolfc', 'Casey Solo', false); // not on the tour, no club: not linked
  try {
    const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
    const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
    const group = async (by: string, guests: string[]) => {
      const { data: r } = await admin.from('casual_rounds').insert({ created_by: by, tee_id: tee!.id, play_date: '2026-12-05', holes: 18 }).select('id').single();
      const { data: rps } = await admin.from('casual_round_players').insert([
        { round_id: r!.id, player_id: by, position: 1, course_handicap: 0 },
        ...guests.map((g, i) => ({ round_id: r!.id, guest_name: g, position: i + 2 })),
      ]).select('id, player_id, guest_name, position');
      const order = rps!.sort((a, b) => a.position - b.position).map((x) => x.id);
      await admin.from('casual_round_games').insert({ round_id: r!.id, kind: 'wolf', stake_cents: 0, settings: { order, blind: true, lastPlaceWolf: false, counts: 'gross', strokes: {}, picks: { '1': 'lone' } } });
      return { id: r!.id as string, order };
    };
    const a = await group(riley.id, ['Pat', 'Dana']);
    const b = await group(morgan.id, ['Sam', 'Lee']);
    await group(loner.id, ['Ava', 'Ben']);
    // Morgan goes lone wolf on 1 and birdies it: +4.
    await admin.from('casual_scores').insert(b.order.map((id, i) => ({ round_player_id: id, hole: 1, gross: holes[0]!.par - (i === 0 ? 1 : 0) })));

    // Morgan's phone is on the scorecard first (nothing new yet).
    const m = await (await phoneAs(browser, baseURL, morgan.email)).newPage();
    await m.goto(`/rounds/${b.id}`);
    await expect(m.getByTestId('other-groups')).toContainText('Riley Wolf, Pat and Dana');
    await expect(m.getByTestId('reaction-toast')).toHaveCount(0);

    // Riley sees Morgan's group (not Casey's) and reacts three ways.
    const r = await (await phoneAs(browser, baseURL, riley.email)).newPage();
    await r.goto(`/rounds/${a.id}`);
    const others = r.getByTestId('other-groups');
    const mg = others.getByRole('listitem', { name: 'Group: Morgan Wolf, Sam and Lee' });
    await expect(mg).toContainText('Thru 1');
    await expect(mg.getByTestId('their-last-hole')).toHaveText('Hole 1: Morgan Wolf lone wolf, won (+4)');
    await expect(mg.getByRole('list', { name: 'Their wolf points' })).toContainText('Morgan Wolf +4');
    await expect(others).not.toContainText('Casey Solo');
    await mg.getByRole('button', { name: 'Send 🔥' }).click();
    await expect(mg.getByRole('status')).toHaveText('Sent 🔥');
    await mg.getByRole('button', { name: 'Pay up!' }).click();
    await expect(mg.getByRole('status')).toHaveText('Sent “Pay up!”');
    await mg.getByRole('button', { name: 'Write…' }).click();
    await mg.getByLabel('Message to Morgan Wolf, Sam and Lee').fill('Lone wolf birdie? Lucky.');
    await mg.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(mg.getByRole('status')).toHaveText('Sent “Lone wolf birdie? Lucky.”');
    if (shots) {
      await r.addStyleTag({ content: flow });
      await others.screenshot({ path: `${shots}/wolf-groups-others.png` });
    }

    // Morgan's group: a pop-up for the newest, and the list.
    await m.reload();
    const toast = m.getByTestId('reaction-toast');
    await expect(toast).toContainText('Riley Wolf: “Lone wolf birdie? Lucky.” on hole 1');
    const got = m.getByTestId('got-reactions');
    await expect(got.getByRole('listitem')).toHaveCount(3);
    await expect(got).toContainText('🔥');
    await expect(got).toContainText('“Pay up!”');
    if (shots) await m.screenshot({ path: `${shots}/wolf-groups-toast.png` });
    await m.reload();
    await expect(m.getByTestId('got-reactions')).toBeVisible();
    await expect(m.getByTestId('reaction-toast')).toHaveCount(0); // seen already

    // After the round: the reactions travel with it in the feed.
    await admin.from('casual_scores').insert(b.order.flatMap((id) => holes.slice(1).map((h) => ({ round_player_id: id, hole: h.number, gross: h.par }))));
    await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', b.id);
    await m.goto('/feed');
    const fr = m.getByTestId('feed-reactions').first();
    await expect(fr).toContainText('From the other groups');
    await expect(fr).toContainText('🔥');
    await expect(fr).toContainText('“Pay up!”');
    if (shots) await fr.locator('xpath=ancestor::article[1]').screenshot({ path: `${shots}/wolf-groups-feed.png` }).catch(() => m.screenshot({ path: `${shots}/wolf-groups-feed.png` }));
  } finally {
    for (const p of [riley, morgan, loner]) await removePlayer(p);
  }
});
