import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeDb } from './fakeDb';

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof import('./fakeDb').createFakeDb>,
  requireUser: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ requireUser: h.requireUser }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: (t: string) => h.db.from(t), auth: { admin: { deleteUser: async () => ({ error: null }) } } }),
}));
vi.mock('@/lib/supabase/server', () => ({ createServerClient: async () => ({ auth: { signOut: async () => ({}) } }) }));

import { registerDevice, setNotifySettings, unregisterDevice } from '@/actions/push';
import { deleteMyAccount } from '@/actions/account';

const ME = '55555555-5555-4555-8555-000000000001';
const OTHER = '55555555-5555-4555-8555-000000000002';
const as = (id: string) => h.requireUser.mockResolvedValue({ userId: `u-${id}`, player: { id, is_commissioner: false, photo_version: 0 } });
const tokens = (player: string) => h.db.tables.push_devices!.filter((r) => r.player_id === player).map((r) => r.token);

beforeEach(() => {
  h.db = createFakeDb({
    players: [{ id: ME, name: 'Me' }, { id: OTHER, name: 'Other' }],
    push_devices: [
      { id: 'd1', player_id: OTHER, token: 'tok-shared-phone', platform: 'ios', last_seen_at: '2026-12-01T00:00:00Z' },
      { id: 'd2', player_id: OTHER, token: 'tok-other-ipad', platform: 'ios', last_seen_at: '2026-12-01T00:00:00Z' },
    ],
  }, { push_devices: ['token'] });
  h.requireUser.mockReset();
  as(ME);
});

describe('registerDevice', () => {
  it('saves my phone', async () => {
    expect((await registerDevice('tok-mine', 'android')).ok).toBe(true);
    expect(tokens(ME)).toEqual(['tok-mine']);
    expect(h.db.tables.push_devices!.find((r) => r.token === 'tok-mine')?.platform).toBe('android');
  });
  it('moves an existing token to the new player (someone else signed in on that phone)', async () => {
    expect((await registerDevice('tok-shared-phone', 'ios')).ok).toBe(true);
    expect(tokens(ME)).toEqual(['tok-shared-phone']);
    expect(tokens(OTHER)).toEqual(['tok-other-ipad']);
  });
  it('a second phone for the same player keeps the first', async () => {
    await registerDevice('tok-iphone', 'ios');
    await registerDevice('tok-ipad', 'ios');
    expect(tokens(ME).sort()).toEqual(['tok-ipad', 'tok-iphone']);
  });
  it('refuses a junk token or platform', async () => {
    expect((await registerDevice('', 'ios')).ok).toBe(false);
    expect((await registerDevice('x'.repeat(5000), 'ios')).ok).toBe(false);
    expect((await registerDevice('tok', 'windows' as 'ios')).ok).toBe(false);
  });
});

describe('unregisterDevice', () => {
  it('removes my phone only', async () => {
    await registerDevice('tok-mine', 'ios');
    expect((await unregisterDevice('tok-mine')).ok).toBe(true);
    expect(tokens(ME)).toEqual([]);
  });
  it("cannot delete another player's token", async () => {
    await unregisterDevice('tok-other-ipad');
    expect(tokens(OTHER).sort()).toEqual(['tok-other-ipad', 'tok-shared-phone']);
  });
});

describe('setNotifySettings', () => {
  it('saves the switches on my row', async () => {
    const r = await setNotifySettings({ tee: true, results: false, chat: false, follows: true, emailTee: false, emailResults: true });
    expect(r.ok).toBe(true);
    expect(h.db.tables.players!.find((p) => p.id === ME)).toMatchObject({
      notify_tee: true, notify_results: false, notify_chat: false, notify_follows: true, email_tee: false, email_results: true,
    });
    expect(h.db.tables.players!.find((p) => p.id === OTHER)).not.toHaveProperty('notify_chat');
  });
  it('refuses anything but true or false', async () => {
    const r = await setNotifySettings({ tee: 'yes' } as unknown as Parameters<typeof setNotifySettings>[0]);
    expect(r.ok).toBe(false);
  });
});

describe('deleteMyAccount', () => {
  it('removes all my phones', async () => {
    await registerDevice('tok-iphone', 'ios');
    await registerDevice('tok-ipad', 'ios');
    expect((await deleteMyAccount('DELETE')).ok).toBe(true);
    expect(tokens(ME)).toEqual([]);
    expect(tokens(OTHER)).toHaveLength(2);
  });
});
