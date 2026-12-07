import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';
import { recommendTee, type FinderTee } from '../src/lib/courseFinder';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';
const PARS = [4, 5, 3, 4, 4, 4, 5, 3, 4, 5, 4, 4, 3, 4, 5, 3, 4, 4];
const TEES = [['Black', 394, 73.1, 131], ['Blue', 375, 71.6, 125], ['White', 351, 69.6, 122], ['Gold', 300, 66.1, 113]] as const;

async function course(name: string, lat: number, lon: number, tees: readonly (readonly [string, number, number, number])[]) {
  const { data: c } = await admin.from('courses').insert({ name, lat, lon, city: 'Huntsville', state: 'AL', location_checked_at: new Date().toISOString() }).select('id').single();
  const out: FinderTee[] = [];
  for (const [n, per, rating, slope] of tees) {
    const holes = PARS.map((par, i) => ({ number: i + 1, par, yards: per + (i % 2) }));
    const { data: t } = await admin.from('tees').insert({ course_id: c!.id, name: n, rating, slope, par: 72, yards: per * 18 + 9 }).select('id').single();
    await admin.from('holes').insert(holes.map((h, i) => ({ tee_id: t!.id, number: h.number, par: h.par, stroke_index: i + 1, yards: h.yards })));
    out.push({ id: t!.id, name: n, par: 72, rating, slope, yards: per * 18 + 9, holes });
  }
  return { id: c!.id as string, tees: out };
}

async function finishedRound(playerId: string, teeId: string, date: string, over: number[]) {
  const { data: r } = await admin.from('casual_rounds').insert({ created_by: playerId, tee_id: teeId, play_date: date, holes: 18, start_hole: 1, finished_at: `${date}T20:00:00Z` }).select('id').single();
  const { data: rp } = await admin.from('casual_round_players').insert({ round_id: r!.id, player_id: playerId, position: 0, course_handicap: 10 }).select('id').single();
  await admin.from('casual_scores').insert(PARS.map((par, i) => ({ round_player_id: rp!.id, hole: i + 1, gross: par + (over[i] ?? 0) })));
}

test('course finder: nearest first, favorites, recommended tee, nines, my history, add a course', async ({ browser }) => {
  // Nothing gets looked up in the background during this test.
  await admin.from('courses').update({ location_checked_at: new Date().toISOString() }).is('location_checked_at', null);
  const near = await course('Finder Pines', 34.745, -86.6, TEES);
  const far = await course('Finder Dunes', 30.39, -86.5, [['Blue', 360, 70.4, 124]]);
  const { data: me } = await admin.from('players').select('id, handicap_index').eq('email', 'player11@example.test').single();
  const { data: pal } = await admin.from('players').select('id, name').eq('email', 'player12@example.test').single();
  const blue = near.tees[1]!.id;
  await finishedRound(me!.id, blue, '2026-10-04', Array(18).fill(1)); // 90
  await finishedRound(me!.id, blue, '2026-11-08', [0, 1, 0, 1, 1, 0, 2, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0]); // 81
  await finishedRound(pal!.id, blue, '2026-11-01', [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]); // 76
  await admin.from('follows').upsert({ follower_id: me!.id, followee_id: pal!.id });
  await admin.from('hole_notes').upsert({ player_id: me!.id, course_id: near.id, hole: 7, body: 'Lay up short of the creek.' });

  const ctx = await phoneAs(browser, baseURL, 'player11@example.test');
  await ctx.grantPermissions(['geolocation'], { origin: baseURL });
  await ctx.setGeolocation({ latitude: 34.7304, longitude: -86.5861, accuracy: 20 }); // Huntsville
  const p = await ctx.newPage();
  await p.goto('/rounds/new');
  await p.getByRole('button', { name: '📍 Nearest first' }).click();
  await p.getByLabel('Find a course').fill('Finder');
  const list = p.getByRole('list', { name: 'Courses' });
  await expect(list.getByRole('button', { name: 'Finder Pines', exact: true })).toContainText(/1\.\d mi · Huntsville, AL · Played 2 · best 81/);
  await expect(list.getByRole('listitem').first()).toContainText('Finder Pines');

  // Star the far one: it goes to the top, and stays there after a reload.
  await list.getByRole('button', { name: 'Star Finder Dunes' }).click();
  await expect(list.getByRole('listitem').first()).toContainText('Finder Dunes');
  await expect.poll(async () => (await admin.from('course_favorites').select('course_id').eq('player_id', me!.id)).data?.length).toBe(1);
  await p.reload();
  await p.getByLabel('Find a course').fill('Finder');
  await expect(list.getByRole('listitem').first()).toContainText('Finder Dunes');
  await expect(list.getByRole('button', { name: 'Unstar Finder Dunes' })).toHaveAttribute('aria-pressed', 'true');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/finder-list.png`, fullPage: true });
  }

  // Choose: the tee for my handicap is picked, with par and yards for 18, front and back.
  await list.getByRole('button', { name: 'Finder Pines', exact: true }).click();
  const rec = recommendTee(near.tees, Number(me!.handicap_index))!;
  const recName = near.tees.find((t) => t.id === rec.teeId)!.name;
  await expect(p.getByTestId('tee-why')).toHaveText(`★ Recommended: ${rec.why}`);
  const recBtn = p.getByRole('button', { name: new RegExp(`^${recName}Recommended`) });
  await expect(recBtn).toHaveAttribute('aria-pressed', 'true');
  const per = TEES.find((t) => t[0] === recName)![1];
  await expect(p.getByRole('button', { name: /^18 holes/ })).toContainText(`Par 72 · ${(per * 18 + 9).toLocaleString('en-US')}`);
  await expect(p.getByRole('button', { name: /^Front 9/ })).toContainText(`Par 36 · ${(per * 9 + 4).toLocaleString('en-US')}`);
  await expect(p.getByRole('button', { name: /^Back 9/ })).toContainText(`Par 36 · ${(per * 9 + 5).toLocaleString('en-US')}`);

  // My history here, my notes and the best of people I follow.
  const hist = p.getByTestId('course-history');
  await hist.getByText(/My history here · played 2/).click();
  await expect(hist).toContainText('Best 1881');
  await expect(hist).toContainText('Average 1885.5');
  await expect(hist.getByRole('list', { name: 'My average on each hole' }).getByRole('listitem')).toHaveCount(18);
  await expect(hist.getByRole('list', { name: 'My average on each hole' }).getByRole('listitem').nth(6)).toContainText('7 · P56.5');
  await expect(hist).toContainText('Hole 7: Lay up short of the creek.');
  await expect(hist.getByRole('list', { name: 'Friends’ best here' })).toContainText(`${pal!.name}76`);
  if (shots) await p.screenshot({ path: `${shots}/finder-chosen.png`, fullPage: true });

  // Pick another tee and the back nine, then start: the round is on that tee from hole 10.
  await p.getByRole('button', { name: /^White/ }).click();
  await p.getByRole('button', { name: /^Back 9/ }).click();
  await p.getByRole('button', { name: 'Tee off' }).click();
  await expect(p.getByRole('heading', { name: 'Hole 10' })).toBeVisible();
  const { data: started } = await admin.from('casual_rounds').select('tee_id, holes, start_hole').eq('created_by', me!.id).is('finished_at', null).single();
  expect(started).toEqual({ tee_id: near.tees[2]!.id, holes: 9, start_hole: 10 });

  // Not here yet: search every US course and add it for everyone.
  await p.goto('/rounds/new');
  await p.getByLabel('Find a course').fill('Goose Pond Colony');
  await expect(p.getByText('None of our courses match “Goose Pond Colony”.')).toBeVisible();
  await p.getByRole('button', { name: 'Search all US courses for “Goose Pond Colony”' }).click();
  const results = p.getByRole('list', { name: 'Search results' });
  await expect(results).toContainText('Goose Pond ColonyScottsboro, AL');
  if (shots) {
    await p.addStyleTag({ content: flow });
    await p.screenshot({ path: `${shots}/finder-search.png`, fullPage: true });
  }
  await results.getByRole('button', { name: 'Add' }).first().click();
  await expect(p.getByTestId('chosen-course')).toContainText('Goose Pond Colony');
  await expect(p.getByRole('button', { name: /^Blue/ })).toContainText('Par 72 · 6,756 yds · 71.6/125');
  await expect(p.getByRole('button', { name: /^Red \(W\)/ })).toBeVisible();
  const { data: added } = await admin.from('courses').select('id, gcapi_id, added_by, city, lat').eq('gcapi_id', 'vrv2g9ze').single();
  expect(added).toMatchObject({ added_by: me!.id, city: 'Scottsboro', lat: 34.5885942 });
  const { data: h1 } = await admin.from('holes').select('yards, tees!inner(name, course_id)').eq('tees.course_id', added!.id).eq('tees.name', 'Blue').eq('number', 1).single();
  expect(h1!.yards).toBe(395);
  if (shots) await p.screenshot({ path: `${shots}/finder-added.png`, fullPage: true });

  // Searching again finds it already here: Choose, not Add.
  await p.getByRole('button', { name: 'Change course' }).click();
  await p.getByLabel('Find a course').fill('Goose Pond Col');
  await expect(list.getByRole('button', { name: 'Goose Pond Colony', exact: true })).toBeVisible();

  // Leave nothing behind for the other tests (they count rounds and notes).
  await admin.from('casual_rounds').delete().in('created_by', [me!.id, pal!.id]);
  await admin.from('hole_notes').delete().eq('player_id', me!.id);
  await admin.from('follows').delete().eq('follower_id', me!.id).eq('followee_id', pal!.id);
  await admin.from('courses').delete().in('id', [near.id, far.id, added!.id]);
});

test('commissioner looks up locations and yards for courses that have none', async ({ browser }) => {
  const { data: cr } = await admin.from('courses').select('id').eq('name', 'Cherokee Ridge Country Club').single();
  await admin.from('courses').update({ lat: null, lon: null, gcapi_id: null, location_checked_at: null }).eq('id', cr!.id);
  await admin.from('courses').update({ location_checked_at: new Date().toISOString() }).neq('id', cr!.id);
  const p = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await p.goto('/admin/courses');
  await p.getByRole('button', { name: 'Look up locations and yards' }).click();
  await expect(p.getByRole('status')).toHaveText('Checked 1, matched 1');
  const { data } = await admin.from('courses').select('lat, lon, city, gcapi_id').eq('id', cr!.id).single();
  expect(data).toEqual({ lat: 34.4219733, lon: -86.5655938, city: 'Union Grove', gcapi_id: '25bbvpqb' });
  // Put it back: other tests expect Cherokee Ridge to have no map location.
  await admin.from('courses').update({ lat: null, lon: null, gcapi_id: null, city: null, state: null, address: null }).eq('id', cr!.id);
  await admin.from('tees').update({ yards: null }).eq('course_id', cr!.id);
});
