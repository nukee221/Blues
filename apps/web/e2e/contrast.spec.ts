import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('readable text: every page, reached by tapping in from a dark page, has no low-contrast text or fields', async ({ browser }) => {
  test.setTimeout(900_000);
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, course_id').limit(1).single();
  const { data: players } = await admin.from('players').select('id').order('email').limit(4);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Sweep Open', event_type: 'major', format: 'stroke', status: 'in_progress', handicap_mode: 'net' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-12', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code: 'SWP234', tee_time: '08:00' }).select('id').single();
  await admin.from('group_players').insert(players!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 5 })));
  const { data: mp } = await admin.from('events').insert({ season_id: season!.id, name: 'Sweep Match', event_type: 'match_play', format: 'match_play', status: 'published', handicap_mode: 'net' }).select('id').single();
  await admin.from('rounds').insert({ event_id: mp!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-05-01', kind: 'stroke' });

  // Batch 2 pages: pods (players and commissioner), the round score sheet and the print sheets.
  const { data: pd } = await admin.from('events').insert({ season_id: season!.id, name: 'Sweep Pods', event_type: 'match_play', format: 'match_play', status: 'in_progress', handicap_mode: 'net', bracket_type: 'pods', pod_advance: 2 }).select('id').single();
  await admin.from('rounds').insert({ event_id: pd!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-07-01', kind: 'stroke' });
  const { data: pod } = await admin.from('pods').insert({ event_id: pd!.id, name: 'Pod A', sort_order: 0 }).select('id').single();
  await admin.from('pod_members').insert(players!.slice(0, 2).map((p) => ({ pod_id: pod!.id, event_id: pd!.id, player_id: p.id })));
  await admin.from('pod_matches').insert({ pod_id: pod!.id, event_id: pd!.id, player_a: players![0]!.id, player_b: players![1]!.id });
  const { data: rc } = await admin.from('events').insert({ season_id: season!.id, name: 'Sweep Ryder', event_type: 'ryder_cup', format: 'ryder_cup', status: 'registration_closed', handicap_mode: 'gross', rc_red_captain: players![0]!.id, rc_blue_captain: players![1]!.id, rc_first_pick: 'red', rc_points_per_point: 25, rc_winner_bonus: 50 }).select('id').single();
  await admin.from('registrations').insert(players!.map((p) => ({ event_id: rc!.id, player_id: p.id })));
  await admin.from('ryder_picks').insert([{ event_id: rc!.id, player_id: players![0]!.id, team: 'red', pick_no: 0 }, { event_id: rc!.id, player_id: players![1]!.id, team: 'blue', pick_no: 0 }]);
  const { data: champ } = await admin.from('events').insert({ season_id: season!.id, name: 'Sweep Championship', event_type: 'championship', format: 'stroke', status: 'published', handicap_mode: 'net', registration_deadline: new Date(Date.now() + 86400_000).toISOString() }).select('id').single();
  await admin.from('registrations').update({ flight: 'A' }).eq('event_id', ev!.id).eq('player_id', players![0]!.id);
  await admin.from('rounds').update({ ctp_holes: [1] }).eq('id', rd!.id);
  await admin.from('ctp_marks').insert({ group_id: g!.id, hole: 1, player_id: players![0]!.id, inches: 100 });
  await admin.from('site_settings').update({ public_watch: true }).eq('id', 1);
  await admin.from('tv_links').insert({ event_id: ev!.id, token: 'sweepTvToken_abcdefghij' });
  const urls = ['/', '/chat', '/events', `/events/${ev!.id}`, `/events/${ev!.id}/leaderboard`, `/events/${ev!.id}/tee-sheet`, `/events/${mp!.id}/bracket`,
    '/standings', `/standings/${players![0]!.id}`, '/me', '/me/pin', '/enter-code', '/c', '/c/SWP234', '/forbidden',
    '/admin', '/admin/events', '/admin/events/new', `/admin/events/${ev!.id}`, `/admin/events/${mp!.id}/bracket`, `/admin/events/${ev!.id}/rounds/${rd!.id}`, `/admin/events/${ev!.id}/teams`,
    `/admin/cards/${g!.id}`, '/admin/players', '/admin/courses', `/admin/courses/${tee!.course_id}`, `/admin/seasons/${season!.id}/points`,
    `/events/${pd!.id}/pods`, `/admin/events/${pd!.id}/pods`, `/admin/events/${ev!.id}/rounds/${rd!.id}/scores`, `/admin/events/${ev!.id}/rounds/${rd!.id}/print`, `/events/${rc!.id}/draft`, `/events/${rc!.id}/lineups`, `/events/${rc!.id}/ryder`, '/tv/sweepTvToken_abcdefghij', `/events/${champ!.id}`, `/admin/events/${champ!.id}`, '/watch', `/watch/${ev!.id}`, `/watch/${ev!.id}/tee-sheet`, '/watch/standings', '/watch/join', '/admin/import'];

  const page = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  const check = () => page.evaluate(() => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!); };
    const bgOf = (el: Element | null): number[] => { while (el) { const c = parse(getComputedStyle(el).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.5) return c; el = el.parentElement; } return [10, 24, 56]; };
    const bad: string[] = [];
    for (const el of Array.from(document.querySelectorAll('main *'))) {
      const s = getComputedStyle(el); const r = (el as HTMLElement).getBoundingClientRect();
      if (s.visibility === 'hidden' || s.display === 'none' || r.width === 0 || r.height === 0 || Number(s.opacity) < 0.6) continue;
      const isField = ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(el.tagName);
      const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!isField && !ownText) continue;
      if ((el as HTMLInputElement).type === 'hidden' || (el as HTMLInputElement).type === 'file' || (el as HTMLInputElement).type === 'checkbox') continue;
      if (el.closest('.text-gold-grad')) continue; // gradient-clipped text
      const a = lum(parse(s.color)), b = lum(bgOf(el)); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 3) bad.push(`${ratio.toFixed(1)} ${el.tagName} "${((el as HTMLInputElement).value || el.textContent || (el as HTMLInputElement).placeholder || '').trim().slice(0, 40)}"`);
    }
    return [...new Set(bad)];
  });
  const problems: string[] = [];
  // The poster look, then Apple style by day and at night (it follows the phone).
  const me = (await admin.from('players').select('id').eq('email', 'player01@example.test').single()).data!;
  for (const [style, scheme] of [['retro', 'dark'], ['apple', 'light'], ['apple', 'dark']] as const) {
    await admin.from('players').update({ app_style: style }).eq('id', me.id);
    await page.emulateMedia({ colorScheme: scheme });
    for (const u of urls) {
      // in-app navigation from a dark page, like a person tapping around
      await page.goto('/events');
      await page.evaluate((x) => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(x), u);
      await page.waitForURL((url) => url.pathname === u.split('?')[0] || url.pathname === '/login', { timeout: 15000 }).catch(() => {});
      await page.waitForLoadState('networkidle');
      const bad = await check();
      for (const b of bad) problems.push(`${style}/${scheme} ${u.replace(/[0-9a-f-]{36}/g, ':id')}: ${b}`);
    }
  }
  await admin.from('players').update({ app_style: 'retro' }).eq('id', me.id);
  expect(problems).toEqual([]);
});
