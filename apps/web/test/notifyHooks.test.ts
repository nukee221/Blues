import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createFakeDb } from './fakeDb';
import { createFakePusher } from '@/lib/push';
import { notifyChatPost, notifyRoundFinished } from '@/lib/notifyMoments';

const players = [
  { id: 'dave', name: 'Dave Smith', on_tour: true },
  { id: 'terry', name: 'Terry Jones', on_tour: true },
  { id: 'solo', name: 'Sam Solo', on_tour: false },
];
const devices = [
  { id: 'd1', player_id: 'dave', token: 'tok-dave' },
  { id: 'd2', player_id: 'terry', token: 'tok-terry' },
  { id: 'd3', player_id: 'solo', token: 'tok-solo' },
];

describe('chat notifications', () => {
  it('everyone on the tour but the author gets the post', async () => {
    const db = createFakeDb({ players, push_devices: devices });
    const pusher = createFakePusher();
    await notifyChatPost(db as unknown as SupabaseClient, pusher, { id: 'dave', name: 'Dave Smith' }, 'Who has a 4th for Saturday?');
    expect(pusher.sent).toEqual([{ token: 'tok-terry', title: 'Dave Smith in Chat', body: 'Who has a 4th for Saturday?', url: '/chat' }]);
  });
});

describe('finished round notifications', () => {
  const holes = (n: number, gross: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, round_player_id: 'rp-dave', hole: i + 1, gross }));
  function seed(over: { practice?: boolean; scored?: number } = {}) {
    return createFakeDb({
      players,
      push_devices: devices,
      follows: [{ follower_id: 'terry', followee_id: 'dave' }, { follower_id: 'solo', followee_id: 'dave' }],
      casual_rounds: [{ id: 'r1', tee_id: 't1', practice: over.practice ?? false, finished_at: '2027-05-01T18:00:00Z' }],
      tees: [{ id: 't1', course_id: 'c1' }],
      courses: [{ id: 'c1', name: 'Hampton Cove' }],
      casual_round_players: [{ id: 'rp-dave', round_id: 'r1', player_id: 'dave' }, { id: 'rp-guest', round_id: 'r1', player_id: null, guest_name: 'Guest' }],
      casual_scores: holes(over.scored ?? 18, 4).concat([{ id: 'g1', round_player_id: 'rp-guest', hole: 1, gross: 9 }]),
    });
  }
  it('followers of each player on the card hear the score and course', async () => {
    const db = seed();
    const pusher = createFakePusher();
    await notifyRoundFinished(db as unknown as SupabaseClient, pusher, 'r1');
    expect(pusher.sent.map((m) => m.token).sort()).toEqual(['tok-solo', 'tok-terry']);
    expect(pusher.sent[0]).toMatchObject({ title: 'Dave Smith posted a round', body: 'Dave Smith shot 72 at Hampton Cove', url: '/rounds/r1' });
  });
  it('a follower who played in the same round is not told about it', async () => {
    const db = seed();
    db.tables.casual_round_players!.push({ id: 'rp-terry', round_id: 'r1', player_id: 'terry' });
    const pusher = createFakePusher();
    await notifyRoundFinished(db as unknown as SupabaseClient, pusher, 'r1');
    expect(pusher.sent.map((m) => m.token)).toEqual(['tok-solo']);
  });
  it('a practice round sends nothing', async () => {
    const pusher = createFakePusher();
    await notifyRoundFinished(seed({ practice: true }) as unknown as SupabaseClient, pusher, 'r1');
    expect(pusher.sent).toEqual([]);
  });
  it('fewer than 9 holes scored sends nothing', async () => {
    const pusher = createFakePusher();
    await notifyRoundFinished(seed({ scored: 6 }) as unknown as SupabaseClient, pusher, 'r1');
    expect(pusher.sent).toEqual([]);
  });
});
