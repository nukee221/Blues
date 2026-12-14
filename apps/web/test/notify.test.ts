import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createFakeDb } from './fakeDb';
import { createFakePusher, type Pusher } from '@/lib/push';
import { emailStillWanted, notifyPlayers } from '@/lib/notify';

const on = { notify_tee: true, notify_results: true, notify_chat: true, notify_follows: true, email_tee: true, email_results: true };
function setup(players: Record<string, unknown>[], devices: Record<string, unknown>[]) {
  const db = createFakeDb({ players, push_devices: devices });
  return { db, admin: db as unknown as SupabaseClient };
}
const item = (playerId: string) => ({ playerId, title: 'Masters', body: 'Masters: you tee off 8:10', url: '/events/e1' });

describe('notifyPlayers', () => {
  it('sends to both phones of a player with two devices', async () => {
    const { admin } = setup([{ id: 'p1', ...on }], [{ id: 'd1', player_id: 'p1', token: 'phone' }, { id: 'd2', player_id: 'p1', token: 'ipad' }]);
    const pusher = createFakePusher();
    const pushed = await notifyPlayers(admin, pusher, 'tee', [item('p1')]);
    expect(pusher.sent.map((m) => m.token).sort()).toEqual(['ipad', 'phone']);
    expect(pusher.sent[0]).toMatchObject({ title: 'Masters', body: 'Masters: you tee off 8:10', url: '/events/e1' });
    expect([...pushed]).toEqual(['p1']);
  });

  it('skips a player who turned the kind off', async () => {
    const { admin } = setup([{ id: 'p1', ...on, notify_chat: false }, { id: 'p2', ...on }], [{ id: 'd1', player_id: 'p1', token: 't1' }, { id: 'd2', player_id: 'p2', token: 't2' }]);
    const pusher = createFakePusher();
    const pushed = await notifyPlayers(admin, pusher, 'chat', [item('p1'), item('p2')]);
    expect(pusher.sent.map((m) => m.token)).toEqual(['t2']);
    expect([...pushed]).toEqual(['p2']);
  });

  it('deletes a dead token and still returns the other phone as pushed', async () => {
    const { db, admin } = setup([{ id: 'p1', ...on }], [{ id: 'd1', player_id: 'p1', token: 'dead' }, { id: 'd2', player_id: 'p1', token: 'live' }]);
    const pusher: Pusher = { send: async (msgs) => msgs.map((m) => ({ token: m.token, ok: m.token === 'live', dead: m.token === 'dead' })) };
    const pushed = await notifyPlayers(admin, pusher, 'results', [item('p1')]);
    expect(db.tables.push_devices!.map((d) => d.token)).toEqual(['live']);
    expect([...pushed]).toEqual(['p1']);
  });

  it('returns an empty set and sends nothing when the pusher is null', async () => {
    const { admin } = setup([{ id: 'p1', ...on }], [{ id: 'd1', player_id: 'p1', token: 't1' }]);
    expect((await notifyPlayers(admin, null, 'tee', [item('p1')])).size).toBe(0);
  });

  it('never throws when sending fails; the player counts as not pushed', async () => {
    const { admin } = setup([{ id: 'p1', ...on }], [{ id: 'd1', player_id: 'p1', token: 't1' }]);
    const pusher: Pusher = { send: async () => { throw new Error('Notification sign-in failed (401)'); } };
    expect((await notifyPlayers(admin, pusher, 'tee', [item('p1')])).size).toBe(0);
  });
});

describe('emailStillWanted', () => {
  it('keeps the email for a player with email_tee off but no device', async () => {
    const { admin } = setup([{ id: 'p1', ...on, email_tee: false }], []);
    expect([...(await emailStillWanted(admin, 'tee', ['p1'], new Set()))]).toEqual(['p1']);
  });
  it('drops the email for a pushed player with email_tee off', async () => {
    const { admin } = setup([{ id: 'p1', ...on, email_tee: false }, { id: 'p2', ...on }], []);
    expect([...(await emailStillWanted(admin, 'tee', ['p1', 'p2'], new Set(['p1', 'p2'])))]).toEqual(['p2']);
  });
  it('uses email_results for results', async () => {
    const { admin } = setup([{ id: 'p1', ...on, email_results: false, email_tee: true }], []);
    expect([...(await emailStillWanted(admin, 'results', ['p1'], new Set(['p1'])))]).toEqual([]);
  });
});
