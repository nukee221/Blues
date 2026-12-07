import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { freshPlayer, removePlayer } from './support/players';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';

test('trophy room: records, ace, counts, streaks, ask before sharing to the feed, records board', async ({ browser }) => {
  const { data: tee } = await admin.from('tees').select('id, holes(number, par)').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const holes = (tee!.holes as { number: number; par: number }[]).sort((a, b) => a.number - b.number);
  const me = await freshPlayer('trophy', 'Toby Trophy');
  const par3 = holes.find((h) => h.par === 3)!;
  // Two finished everyday rounds: all bogeys first, then all pars with an ace and a game of skins won.
  const make = async (date: string, score: (h: { number: number; par: number }) => number) => {
    const { data: r } = await admin.from('casual_rounds').insert({ created_by: me.id, tee_id: tee!.id, play_date: date, holes: 18, finished_at: `${date}T20:00:00Z` }).select('id').single();
    const { data: rps } = await admin.from('casual_round_players').insert([
      { round_id: r!.id, player_id: me.id, position: 1, course_handicap: 10 },
      { round_id: r!.id, guest_name: 'Pat', position: 2 },
    ]).select('id, player_id');
    const mine = rps!.find((x) => x.player_id)!.id;
    const pat = rps!.find((x) => !x.player_id)!.id;
    await admin.from('casual_scores').insert(holes.flatMap((h) => [{ round_player_id: mine, hole: h.number, gross: score(h) }, { round_player_id: pat, hole: h.number, gross: h.par + 1 }]));
    return r!.id;
  };
  await make('2026-11-20', (h) => h.par + 1);
  const best = await make('2026-12-05', (h) => (h.number === par3.number ? 1 : h.par));
  await admin.from('casual_round_games').insert({ round_id: best, kind: 'skins', settings: { counts: 'gross', carryover: true, money: 'per_skin', strokes: {} }, stake_cents: 0, created_by: me.id });
  const parTotal = holes.reduce((t, h) => t + h.par, 0);

  const p = await (await phoneAs(browser, baseURL, me.email)).newPage();
  await p.goto('/me');
  await p.getByRole('link', { name: 'Trophy room' }).click();
  await expect(p.getByRole('heading', { name: 'Trophy room' })).toBeVisible();
  const ask = p.getByRole('region', { name: 'Share to your feed?' });
  await expect(ask.getByTestId('share-ask')).toHaveCount(4);
  await expect(ask).toContainText('New personal best');
  await expect(ask).toContainText(`Hole-in-one!Hole ${par3.number} (par 3)`);
  const records = p.getByRole('region', { name: 'Records' });
  await expect(records.getByTestId('trophy-card').first()).toContainText(`Lowest round${parTotal - 2}`);
  await expect(p.getByRole('region', { name: 'Holes-in-one and eagles' })).toContainText(`Hole ${par3.number}`);
  await expect(p.getByTestId('game-wins')).toContainText('Skins 1');
  await expect(p.getByRole('region', { name: 'Streaks' })).toContainText('Pars or better in a row');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/trophies-room.png`, fullPage: true });
  }

  // Share the ace, not now on the rest: only the ace goes on the feed.
  await ask.getByTestId('share-ask').filter({ hasText: 'Hole-in-one!' }).getByRole('button', { name: 'Share' }).click();
  await expect(ask.getByTestId('share-ask')).toHaveCount(3);
  for (const left of [2, 1, 0]) {
    await ask.getByRole('button', { name: 'Not now' }).first().click();
    await expect(p.getByTestId('share-ask')).toHaveCount(left);
  }
  await expect(p.getByRole('region', { name: 'Share to your feed?' })).toHaveCount(0);
  await p.goto('/feed');
  const trophy = p.getByTestId('feed-trophy');
  await expect(trophy).toHaveCount(1);
  await expect(trophy).toContainText(`Hole-in-one!: Hole ${par3.number}`);
  if (shots) await p.getByTestId('feed-item').first().screenshot({ path: `${shots}/trophies-feed.png` });

  // Tour only: no everyday rounds there.
  await p.goto('/trophies?only=everyday&under=73');
  await expect(p.getByRole('link', { name: 'Everyday' })).toHaveAttribute('aria-current', 'page');
  await expect(p.getByRole('region', { name: 'Streaks' })).toContainText('18-hole rounds under 73 in a row');

  await p.goto('/trophies/board');
  await expect(p.getByRole('heading', { name: 'Records board' })).toBeVisible();
  await expect(p.getByRole('region', { name: 'Holes-in-one' })).toContainText(me.name);
  if (shots) await p.screenshot({ path: `${shots}/trophies-board.png`, fullPage: true });

  await removePlayer(me);
});
