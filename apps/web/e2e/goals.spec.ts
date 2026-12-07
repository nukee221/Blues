import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

/** A finished everyday round: `over` strokes over par spread from hole 1, 2 putts a hole (3 on the first `three`), fairways hit on the first `fir` par 4s and 5s. */
async function round(playerId: string, teeId: string, pars: number[], date: string, over: number, three = 0, fir = 7) {
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: playerId, tee_id: teeId, play_date: date, holes: 18, start_hole: 1, finished_at: `${date}T20:00:00Z` }).select('id').single();
  const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: playerId, position: 0, course_handicap: 14 }).select('id').single();
  let long = 0;
  await admin.from('casual_scores').insert(pars.map((par, i) => {
    const fw = par >= 4 ? (long++ < fir ? 'hit' : 'left') : null;
    return { round_player_id: rp!.id, hole: i + 1, gross: par + (i < over % 18 ? 1 : 0) + (over >= 18 ? 1 : 0), putts: i < three ? 3 : 2, fairway: fw, penalties: 0 };
  }));
  return r!.id as string;
}

test('goals: suggestions, every option, progress on Me and My stats, reached → trophy, ask before sharing; private', async ({ browser }) => {
  const { data: me } = await admin.from('players').select('id, name').eq('email', 'player07@example.test').single();
  const { data: cr } = await admin.from('courses').select('id, tees(id, holes(number, par))').eq('name', 'Cherokee Ridge Country Club').single();
  const t = (cr!.tees as { id: string; holes: { number: number; par: number }[] }[]).find((x) => x.holes.length === 18)!;
  const pars = [...t.holes].sort((a, b) => a.number - b.number).map((h) => h.par);
  const par = pars.reduce((a, b) => a + b, 0);
  await round(me!.id, t.id, pars, '2026-10-01', 18); // par + 18
  await round(me!.id, t.id, pars, '2026-10-15', 16);
  await round(me!.id, t.id, pars, '2026-11-01', 14); // best: par + 14 (2 putts a hole: 36 a round)

  const ctx = await phoneAs(browser, baseURL, 'player07@example.test');
  const p = await ctx.newPage();
  await p.goto('/goals');
  const best = par + 14;
  const breakAt = best % 5 === 0 ? best : Math.floor(best / 5) * 5;
  const sugg = p.getByRole('region', { name: 'Suggested goals' });
  await expect(sugg).toContainText(`Break ${breakAt}Your best 18 is ${best} · last 10 rounds`);
  await expect(sugg).toContainText(`Average ${Math.floor(par + 16) - 2} or better`);

  // One tap adds a suggestion.
  await sugg.getByRole('button', { name: `Add goal: Break ${breakAt}` }).click();
  const prog = p.getByRole('region', { name: 'Goals in progress' });
  await expect(prog.getByTestId('goal')).toContainText(`Break ${breakAt}`);
  await expect(prog.getByTestId('goal')).toContainText(`Started at ${best} · target ${breakAt} · any round since you set it`);

  // My own: every option.
  await p.getByRole('button', { name: '+ Set your own goal' }).click();
  const form = p.getByRole('region', { name: 'New goal' });
  await form.getByRole('button', { name: 'Putts per round', exact: true }).click();
  await expect(form).toContainText('you’re at 36');
  await form.getByLabel('Target').fill('34');
  await expect(form.getByTestId('goal-preview')).toHaveText('34 putts a round or fewer');
  await form.getByRole('button', { name: 'Last 5' }).click();
  await form.getByRole('button', { name: 'Count them' }).click();
  await form.getByLabel('Deadline').fill('2027-06-30');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/goals-form.png`, fullPage: true });
  }
  await form.getByRole('button', { name: 'Save goal' }).click();
  await expect(p.getByRole('status')).toHaveText('Goal set: 34 putts a round or fewer');
  const putts = prog.getByTestId('goal').filter({ hasText: '34 putts a round or fewer' });
  await expect(putts).toContainText('Started at 36 · target 34 · last 5 rounds, practice counts · by Jun 30');
  const { data: saved } = await admin.from('goals').select('kind, target, measure, practice, deadline, start_value').eq('player_id', me!.id).eq('kind', 'putts').single();
  expect(saved).toEqual({ kind: 'putts', target: 34, measure: '5', practice: true, deadline: '2027-06-30', start_value: 36 });
  if (shots) await p.screenshot({ path: `${shots}/goals-page.png`, fullPage: true });

  // On Me and My stats.
  await p.goto('/me');
  const card = p.getByRole('region', { name: 'My goals' });
  await expect(card.getByTestId('goal')).toHaveCount(2);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await card.screenshot({ path: `${shots}/goals-me.png` });
  }
  await p.goto('/stats');
  await expect(p.getByRole('region', { name: 'My goals' }).getByTestId('goal')).toHaveCount(2);

  // A great round today: the break goal is reached. It goes in the Trophy room and asks before going on the feed.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const great = await round(me!.id, t.id, pars, today, breakAt - par - 1, 0, 14);
  await p.goto('/goals');
  const done = p.getByRole('region', { name: 'Goals reached' });
  await expect(done.getByTestId('goal')).toContainText(`🏆 Break ${breakAt}`);
  await expect(done.getByTestId('goal')).toContainText(`${breakAt - 1}reached`);
  const ask = p.getByTestId('share-ask');
  await expect(ask).toContainText(`Goal reached: Break ${breakAt}Shot ${breakAt - 1}`);
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/goals-reached.png`, fullPage: true });
  }
  await ask.getByRole('button', { name: 'Share' }).click();
  await expect(ask).toHaveCount(0);
  const { data: share } = await admin.from('trophy_shares').select('round_key, title, shared').eq('player_id', me!.id).like('moment', 'g:%').single();
  expect(share).toEqual({ round_key: `everyday:${great}`, title: `Goal reached: Break ${breakAt}`, shared: true });

  await p.goto('/trophies');
  await expect(p.getByRole('region', { name: 'Goals reached' })).toContainText(`Goal reached${breakAt - 1}Break ${breakAt}`);
  await expect(p.getByTestId('share-ask').filter({ hasText: 'Goal reached' })).toHaveCount(0);

  // Private: someone else sees no goals on my pages.
  const q = await (await phoneAs(browser, baseURL, 'player08@example.test')).newPage();
  await q.goto(`/players/${me!.id}/trophies`);
  await expect(q.getByRole('heading', { name: /Trophy room/i })).toBeVisible();
  await expect(q.getByText('Goals reached')).toHaveCount(0);
  await q.goto(`/players/${me!.id}`);
  await expect(q.getByText(/My goals|34 putts/)).toHaveCount(0);

  // Remove a goal.
  await p.goto('/goals');
  await prog.getByRole('button', { name: 'Remove goal: 34 putts a round or fewer' }).click();
  await prog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(prog.getByTestId('goal')).toHaveCount(0);

  // Leave nothing behind for tests that count rounds.
  await admin.from('casual_rounds').delete().eq('created_by', me!.id);
  await admin.from('goals').delete().eq('player_id', me!.id);
  await admin.from('trophy_shares').delete().eq('player_id', me!.id);
});
