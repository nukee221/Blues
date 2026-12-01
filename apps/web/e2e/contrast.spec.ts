import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('readable text: every page, reached by tapping in from a dark page, has no low-contrast text or fields', async ({ browser }) => {
  test.setTimeout(300_000);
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

  const urls = ['/', '/events', `/events/${ev!.id}`, `/events/${ev!.id}/leaderboard`, `/events/${ev!.id}/tee-sheet`, `/events/${mp!.id}/bracket`,
    '/standings', `/standings/${players![0]!.id}`, '/me', '/me/pin', '/enter-code', '/c', '/c/SWP234', '/forbidden',
    '/admin', '/admin/events', '/admin/events/new', `/admin/events/${ev!.id}`, `/admin/events/${mp!.id}/bracket`, `/admin/events/${ev!.id}/rounds/${rd!.id}`, `/admin/events/${ev!.id}/teams`,
    `/admin/cards/${g!.id}`, '/admin/players', '/admin/courses', `/admin/courses/${tee!.course_id}`, `/admin/seasons/${season!.id}/points`];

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
  for (const u of urls) {
    // in-app navigation from a dark page, like a person tapping around
    await page.goto('/events');
    await page.evaluate((x) => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(x), u);
    await page.waitForURL((url) => url.pathname === u.split('?')[0] || url.pathname === '/login', { timeout: 15000 }).catch(() => {});
    await page.waitForLoadState('networkidle');
    const bad = await check();
    for (const b of bad) problems.push(`${u.replace(/[0-9a-f-]{36}/g, ':id')}: ${b}`);
  }
  expect(problems).toEqual([]);
});
