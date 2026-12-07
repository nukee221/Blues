import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { anonymousPhone, phoneAs } from './support/auth';
import { generateGroupCode } from '../src/lib/codes';
import { renderTeeSheetEmail } from '../src/emails/teeSheet';
import { chooseCourse } from './support/course';

// The web server runs with WEATHER_FAKE=1: forecasts are 20% rain, wind 9 mph SSW, Partly Sunny; a played round
// was 68°F, wind 9 mph W, gusts 18, Partly Cloudy.
const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;
const shots = process.env.SHOT_DIR;
const flow = 'nav[aria-label="Primary"] { position: static !important; }';
const day = (offset: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + offset * 864e5));

test('weather: event forecast, played-in weather saved, scorecard now, round start, tee-sheet email', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id, course_id').eq('name', 'Blue').eq('rating', 71.8).limit(1).single();
  const { data: ps } = await admin.from('players').select('id').in('email', ['player05@example.test', 'player06@example.test']);
  const event = async (name: string, rounds: { date: string; time: string }[]) => {
    const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name, event_type: 'regular', format: 'stroke', status: 'in_progress', handicap_mode: 'gross' }).select('id').single();
    const codes: string[] = [];
    for (const [i, r] of rounds.entries()) {
      const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: i + 1, tee_id: tee!.id, play_date: r.date, kind: 'stroke' }).select('id').single();
      const code = generateGroupCode();
      const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, code, tee_time: r.time }).select('id').single();
      await admin.from('group_players').insert(ps!.map((p) => ({ group_id: g!.id, player_id: p.id, playing_handicap: 0 })));
      codes.push(code);
    }
    return { id: ev!.id, codes };
  };

  // Two-day event: yesterday's round is saved as played; tomorrow's shows the forecast.
  const two = await event('Weather Classic', [{ date: day(-1), time: '08:00' }, { date: day(1), time: '09:00' }]);
  const p = await (await phoneAs(browser, baseURL, 'player05@example.test')).newPage();
  await p.goto(`/events/${two.id}`);
  const box = p.getByTestId('event-weather');
  await expect(box).toContainText('Round 1Played in68°F · Wind 9 mph W, gusts 18 · Partly Cloudy');
  await expect(box).toContainText('Round 2Forecast for the tee times');
  await expect(box).toContainText('20% rain · Wind 9 mph SSW · Partly Sunny');
  await expect(box).toContainText('for Huntsville where the course has no map location');
  const { data: saved } = await admin.from('rounds').select('weather').eq('event_id', two.id).eq('round_number', 1).single();
  expect(saved!.weather).toMatchObject({ tempF: 68, windDir: 'W', source: 'nws' });
  if (shots) {
    await p.addStyleTag({ content: flow });
    await box.scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${shots}/weather-event.png` });
  }

  // Too far ahead for a forecast.
  const later = await event('Weather Later', [{ date: day(12), time: '09:00' }]);
  await p.goto(`/events/${later.id}`);
  await expect(p.getByTestId('event-weather')).toContainText('Forecast closer to the day');

  // Scorecard on the day: weather now under the hole.
  const today = await event('Weather Today', [{ date: day(0), time: '07:00' }]);
  const card = await (await anonymousPhone(browser, baseURL)).newPage();
  await card.goto(`/c/${today.codes[0]}`);
  await expect(card.getByTestId('weather-now')).toContainText('Wind 9 mph SSW');
  await expect(card.getByTestId('weather-now')).toContainText('20% rain next 3 h');
  if (shots) await card.screenshot({ path: `${shots}/weather-card.png` });
  // Not on another day's card.
  await card.goto(`/c/${two.codes[1]}`);
  await expect(card.getByRole('heading', { name: /Hole 1/ })).toBeVisible();
  await expect(card.getByTestId('weather-now')).toHaveCount(0);

  // Starting an everyday round: forecast for the course and date.
  await p.goto('/rounds/new');
  await chooseCourse(p, 'Cherokee Ridge Country Club');
  await expect(p.getByTestId('round-forecast')).toContainText('Forecast, next few hours');
  await expect(p.getByTestId('round-forecast')).toContainText('Wind 9 mph SSW');
  if (shots) await p.screenshot({ path: `${shots}/weather-round-start.png` });
  await p.locator('input[type="date"]').fill(day(20));
  await expect(p.getByTestId('round-forecast')).toHaveCount(0);
  await p.locator('input[type="date"]').fill(day(0));
  await p.getByRole('button', { name: 'Tee off' }).click();
  await expect(p.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
  await expect(p.getByTestId('weather-now')).toContainText('Wind 9 mph SSW');
  // Finished: the weather it was played in.
  const roundId = p.url().split('/').pop()!;
  await admin.from('casual_rounds').update({ finished_at: new Date().toISOString() }).eq('id', roundId);
  await p.reload();
  await expect(p.getByTestId('played-weather')).toHaveText('Played in 68°F · Wind 9 mph W, gusts 18 · Partly Cloudy');
  await expect(p.getByTestId('weather-now')).toHaveCount(0);
  if (shots) await p.screenshot({ path: `${shots}/weather-round-played.png` });

  // Tee-sheet email with the forecast (rendered as sent).
  if (shots) {
    const mail = await (await anonymousPhone(browser, baseURL)).newPage();
    await mail.setContent(renderTeeSheetEmail({
      playerName: 'Evan Brooks', eventName: 'Weather Classic', roundNumber: 2, roundDate: 'Tuesday, December 8', teeTime: '9:00 AM',
      startHole: 1, groupMates: ['Finn Gallagher'], code: two.codes[1]!, link: `${baseURL}/c/${two.codes[1]}`, playingHandicap: '17', index: '15.3',
      mode: 'net', teeName: 'Blue', courseName: 'Cherokee Ridge Country Club', weather: '64–71°F · 20% rain · Wind 9 mph SSW · Partly Sunny', appUrl: baseURL,
    }));
    await mail.screenshot({ path: `${shots}/weather-email.png`, fullPage: true });
  }
});
