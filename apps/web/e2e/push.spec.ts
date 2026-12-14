import { expect, test } from '@playwright/test';
import { adminClient } from './support/env';
import { phoneAs } from './support/auth';

const admin = adminClient();
const baseURL = `http://127.0.0.1:${process.env.E2E_PORT ?? 3000}`;

test('notifications: sending the tee sheet notifies a player with a phone, with their time and group', async ({ browser }) => {
  const { data: season } = await admin.from('seasons').select('id').eq('year', 2027).single();
  const { data: tee } = await admin.from('tees').select('id').limit(1).single();
  const { data: ps } = await admin.from('players').select('id, name').order('email').range(4, 6);
  const { data: ev } = await admin.from('events').insert({ season_id: season!.id, name: 'Push Open', event_type: 'regular', format: 'stroke', status: 'registration_closed', handicap_mode: 'net' }).select('id').single();
  const { data: rd } = await admin.from('rounds').insert({ event_id: ev!.id, round_number: 1, tee_id: tee!.id, play_date: '2027-06-12', kind: 'stroke' }).select('id').single();
  await admin.from('registrations').insert(ps!.map((p) => ({ event_id: ev!.id, player_id: p.id })));
  const { data: g } = await admin.from('groups').insert({ round_id: rd!.id, tee_time: '09:30', start_hole: 1 }).select('id').single();
  await admin.from('group_players').insert(ps!.map((p) => ({ group_id: g!.id, player_id: p.id })));
  const token = `e2e-push-${Date.now()}`;
  await admin.from('push_devices').insert({ player_id: ps![0]!.id, token, platform: 'ios' });

  const boss = await (await phoneAs(browser, baseURL, 'player01@example.test')).newPage();
  await boss.goto(`/admin/events/${ev!.id}/rounds/${rd!.id}`);
  await boss.getByRole('button', { name: 'Send tee sheet' }).click();
  await expect(boss.getByRole('status')).toHaveText('Tee sheet sent to 3 players');

  const sent = (await (await boss.request.get('/api/test/pushes')).json()) as { token: string; title: string; body: string; url: string }[];
  const mine = sent.filter((m) => m.token === token);
  expect(mine).toEqual([{
    token, title: 'Push Open',
    body: `Push Open: you tee off 9:30 AM CDT with ${ps![1]!.name} and ${ps![2]!.name}`,
    url: `/events/${ev!.id}/tee-sheet`,
  }]);
  await admin.from('push_devices').delete().eq('token', token);
});
