import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { anonymousPhone } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';
import { generateGroupCode } from '../src/lib/codes';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = '.app-dock { position: static !important; }';

test('other groups out today: any game; see their lines, send a reaction, it pops up, lists and goes to the feed', async ({ browser }) => {
  const riley = await freshPlayer('wolfa', 'Riley Wolf');
  const morgan = await freshPlayer('wolfb', 'Morgan Wolf');
  const loner = await freshPlayer('wolfc', 'Casey Solo', false); // not on the tour, no club: not linked
  const quiet = await freshPlayer('wolfd', 'Jo NoGame'); // on the tour, but playing no game: not shown
  try {
    const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
    const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
    const group = async (by: string, guests: string[], kind: 'wolf' | 'skins' | null = 'wolf') => {
      const { data: r } = await admin.from('casual_rounds').insert({ created_by: by, tee_id: tee!.id, play_date: '2026-12-05', holes: 18 }).select('id').single();
      const { data: rps } = await admin.from('casual_round_players').insert([
        { round_id: r!.id, player_id: by, position: 1, course_handicap: 0 },
        ...guests.map((g, i) => ({ round_id: r!.id, guest_name: g, position: i + 2 })),
      ]).select('id, player_id, guest_name, position');
      const order = rps!.sort((a, b) => a.position - b.position).map((x) => x.id);
      if (kind === 'wolf') await admin.from('casual_round_games').insert({ round_id: r!.id, kind: 'wolf', stake_cents: 0, settings: { order, blind: true, lastPlaceWolf: false, counts: 'gross', strokes: {}, picks: { '1': 'lone' } } });
      if (kind === 'skins') await admin.from('casual_round_games').insert({ round_id: r!.id, kind: 'skins', stake_cents: 100, settings: { counts: 'gross', carryover: true, money: 'per_skin', strokes: {} } });
      return { id: r!.id as string, order };
    };
    const a = await group(riley.id, ['Pat', 'Dana'], 'skins'); // a different game: still together
    const b = await group(morgan.id, ['Sam', 'Lee']);
    await group(loner.id, ['Ava', 'Ben']);
    await group(quiet.id, ['Kim', 'Lou'], null);
    // Morgan goes lone wolf on 1 and birdies it: +4.
    await admin.from('casual_scores').insert(b.order.map((id, i) => ({ round_player_id: id, hole: 1, gross: holes[0]!.par - (i === 0 ? 1 : 0) })));

    // Morgan's phone is on the scorecard first (nothing new yet).
    const m = await (await phoneAs(browser, baseURL, morgan.email)).newPage();
    await m.goto(`/rounds/${b.id}`);
    await expect(m.getByTestId('other-groups')).toContainText('Riley Wolf, Pat and Dana');
    await expect(m.getByTestId('other-groups')).toContainText('Skins: no skins yet');
    await expect(m.getByTestId('reaction-toast')).toHaveCount(0);

    // Riley sees Morgan's group (not Casey's) and reacts three ways.
    const r = await (await phoneAs(browser, baseURL, riley.email)).newPage();
    await r.goto(`/rounds/${a.id}`);
    const others = r.getByTestId('other-groups');
    const mg = others.getByRole('listitem', { name: 'Group: Morgan Wolf, Sam and Lee' });
    await expect(mg).toContainText('Thru 1');
    await expect(mg.getByTestId('their-last-hole')).toHaveText(`Hole 1: Morgan Wolf birdie ${holes[0]!.par - 1}`);
    await expect(mg.getByRole('list', { name: 'Their games' })).toHaveText('Wolf: Morgan Wolf +4, Sam -2, Lee -2');
    await expect(others).not.toContainText('Casey Solo');
    await expect(others).not.toContainText('Jo NoGame');
    // Tucked away until React is tapped; it closes again after each send.
    await expect(mg.getByRole('button', { name: 'Send 🔥' })).toHaveCount(0);
    if (shots) await others.screenshot({ path: `${shots}/react-closed.png` });
    await mg.getByRole('button', { name: 'React' }).click();
    if (shots) await others.screenshot({ path: `${shots}/react-open.png` });
    await mg.getByRole('button', { name: 'Send 🔥' }).click();
    await expect(mg.getByRole('status')).toHaveText('Sent 🔥');
    await expect(mg.getByRole('button', { name: 'Pay up!' })).toHaveCount(0);
    await mg.getByRole('button', { name: 'React' }).click();
    await mg.getByRole('button', { name: 'Pay up!' }).click();
    await expect(mg.getByRole('status')).toHaveText('Sent “Pay up!”');
    await mg.getByRole('button', { name: 'React' }).click();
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
    for (const p of [riley, morgan, loner, quiet]) await removePlayer(p);
  }
});

test('tour event groups: see the other groups in the round and react from the scorecard', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Groups Day', event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross', registration_deadline: '2027-06-01T12:00:00Z' }).select('id').single();
  try {
    const { data: round } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-05', kind: 'stroke' }).select('id').single();
    const { data: ps } = await admin.from('players').select('id, name').in('email', ['player09@example.test', 'player10@example.test', 'player11@example.test', 'player12@example.test']).order('email');
    const make = async (two: { id: string }[]) => {
      const code = generateGroupCode();
      const { data: g } = await admin.from('groups').insert({ round_id: round!.id, code }).select('id').single();
      await admin.from('group_players').insert(two.map((x) => ({ group_id: g!.id, player_id: x.id, playing_handicap: 0 })));
      return { id: g!.id as string, code };
    };
    const g1 = await make(ps!.slice(0, 2));
    const g2 = await make(ps!.slice(2, 4));
    // Group 2 is through 2: an eagle on 1, then pars.
    await admin.from('scores').insert(ps!.slice(2, 4).flatMap((x, k) => holes.slice(0, 2).map((h, i) => ({ group_id: g2.id, player_id: x.id, hole: h.number, gross: h.par - (i === 0 && k === 0 ? 2 : 0) }))));

    const two = await (await anonymousPhone(browser, baseURL)).newPage();
    await two.goto(`/c/${g2.code}`);
    await expect(two.getByTestId('other-groups')).toContainText(`${ps![0]!.name} and ${ps![1]!.name}`);

    const one = await (await anonymousPhone(browser, baseURL)).newPage();
    await one.goto(`/c/${g1.code}`);
    const card = one.getByTestId('other-groups').getByRole('listitem', { name: `Group: ${ps![2]!.name} and ${ps![3]!.name}` });
    await expect(card).toContainText('Thru 2');
    await expect(card.getByRole('list', { name: 'Their games' })).toHaveText(`Groups Day: ${ps![2]!.name} -2, ${ps![3]!.name} E`);
    await expect(card.getByTestId('their-last-hole')).toHaveText(`Hole 2: ${ps![2]!.name} & ${ps![3]!.name} par ${holes[1]!.par}`);
    await card.getByRole('button', { name: 'React' }).click();
    await card.getByRole('button', { name: 'Send 👏' }).click();
    await expect(card.getByRole('status')).toHaveText('Sent 👏');
    if (shots) await one.getByTestId('other-groups').screenshot({ path: `${shots}/other-groups-tour.png` });

    await two.reload();
    await expect(two.getByTestId('reaction-toast')).toContainText(`${ps![0]!.name} and ${ps![1]!.name}: 👏 on hole 2`);
    await expect(two.getByTestId('got-reactions')).toContainText('👏');
  } finally {
    await admin.from('events').delete().eq('id', ev!.id);
  }
});
