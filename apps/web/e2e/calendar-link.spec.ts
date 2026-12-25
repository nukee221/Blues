import { expect, request, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;

test('schedule in the phone’s calendar: a private link that opens signed out and follows date changes', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const add = async (name: string, status: string) => {
    const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name, event_type: 'regular', format: 'stroke', status, handicap_mode: 'net' }).select('id').single();
    const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-08-07', kind: 'stroke' }).select('id').single();
    return { ev: ev!.id as string, rd: rd!.id as string };
  };
  const shown = await add('Calendar Open', 'published');
  await add('Secret Draft Cup', 'draft');

  const page = await (await phoneAs(browser, baseURL, 'player03@example.test')).newPage();
  await page.goto('/events');
  const box = page.getByTestId('calendar');
  await box.getByText('Add the schedule to my calendar').click();
  const apple = (await box.getByRole('link', { name: 'iPhone, iPad or Mac' }).getAttribute('href'))!;
  expect(apple).toMatch(/^webcal:\/\//);
  await expect(box.getByRole('link', { name: 'Google Calendar' })).toHaveAttribute('href', `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(apple)}`);
  if (shots) {
    await page.addStyleTag({ content: '.app-dock { position: static !important; }' });
    await box.scrollIntoViewIfNeeded();
    await box.screenshot({ path: `${shots}/calendar-box.png` });
  }

  // A calendar app: no cookies, no sign-in.
  const cal = await request.newContext({ baseURL });
  const path = new URL(apple.replace('webcal:', 'http:')).pathname;
  const entryOf = async () => {
    const res = await cal.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/calendar');
    const body = (await res.text()).replace(/\r\n /g, '');
    expect(body).not.toContain('Secret Draft Cup');
    expect(body).not.toContain('@example.test');
    return body.split('BEGIN:VEVENT').find((x) => x.includes(shown.rd))!;
  };
  expect(await entryOf()).toContain('SUMMARY:Calendar Open\r\n');
  expect(await entryOf()).toContain('DTSTART;VALUE=DATE:20270807');
  await admin.from('rounds').update({ play_date: '2027-08-14' }).eq('id', shown.rd);
  expect(await entryOf()).toContain('DTSTART;VALUE=DATE:20270814');
  await admin.from('events').update({ cancelled_at: new Date().toISOString() }).eq('id', shown.ev);
  expect(await entryOf()).toContain('SUMMARY:Cancelled: Calendar Open');

  // A changed link, or someone who is no longer on the tour: nothing.
  expect((await cal.get(path.replace(/\.(.)/, (_, c) => `.${c === 'A' ? 'B' : 'A'}`), { maxRedirects: 0 })).status()).toBe(404);
  const { data: me } = await admin.from('players').select('id').eq('email', 'player03@example.test').single();
  await admin.from('players').update({ on_tour: false }).eq('id', me!.id);
  try {
    expect((await cal.get(path, { maxRedirects: 0 })).status()).toBe(404);
  } finally {
    await admin.from('players').update({ on_tour: true }).eq('id', me!.id);
  }
  await cal.dispose();
});
