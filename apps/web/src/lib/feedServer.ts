import 'server-only';
import type { createAdminClient } from '@/lib/supabase/admin';
import { handicapRounds } from '@/lib/leagueHandicapServer';
import { feedItemKey, roundHighlights, type Highlights } from '@/lib/feed';
import { playedText, type PlayedWeather } from '@/lib/weather';
import { reactionsFor } from '@/lib/otherGroupsServer';

/** The feed (Batch 7 step 2): finished rounds of a set of players, newest first, with likes and comments. */
type Admin = ReturnType<typeof createAdminClient>;

export type FeedComment = { id: string; playerId: string; name: string; body: string; createdAt: string; mine: boolean };
export type FeedItem = {
  key: string; playerId: string; name: string; photoVersion: number; date: string; kind: 'tour' | 'everyday'; label: string;
  holeCount: number; h: Highlights; weather: string | null; trophies: { title: string; detail: string }[]; reactions: { from: string; text: string }[]; likes: number; iLiked: boolean; comments: FeedComment[];
};

const MAX_PEOPLE = 40;

export async function loadFeed(admin: Admin, viewerId: string, playerIds: string[], limit = 30): Promise<FeedItem[]> {
  const ids = [...new Set(playerIds)].slice(0, MAX_PEOPLE);
  if (!ids.length) return [];
  const [{ data: people }, perPlayer] = await Promise.all([
    admin.from('players').select('id, name, photo_version').in('id', ids),
    Promise.all(ids.map(async (id) => (await handicapRounds(admin, id)).map((r) => ({ playerId: id, r })))),
  ]);
  const who = new Map(((people ?? []) as { id: string; name: string; photo_version: number }[]).map((p) => [p.id, p]));
  const all = perPlayer
    .flat()
    .sort((a, b) => b.r.date.localeCompare(a.r.date) || b.r.order - a.r.order)
    .slice(0, limit);
  if (!all.length) return [];

  // Weather each round was played in.
  const everyday = all.filter((x) => x.r.key.startsWith('everyday:')).map((x) => x.r.key.slice(9));
  const tour = all.filter((x) => x.r.key.startsWith('tour:')).map((x) => x.r.key.slice(5));
  const keys = all.map((x) => feedItemKey(x.playerId, x.r.key));
  // Weather, likes, comments, shared records and reactions all at once (speed, Dec 2026).
  const [cw, gw, { data: likes }, { data: comments }, { data: tr }, rx, rxTour] = await Promise.all([
    everyday.length ? admin.from('casual_rounds').select('id, weather').in('id', everyday).then((x) => x.data) : Promise.resolve([]),
    tour.length ? admin.from('groups').select('id, rounds(weather)').in('id', tour).then((x) => x.data) : Promise.resolve([]),
    admin.from('feed_likes').select('item, player_id').in('item', keys),
    admin.from('feed_comments').select('id, item, player_id, body, created_at, players(name)').in('item', keys).order('created_at'),
    // Records and holes-in-one the player chose to share (0076).
    admin.from('trophy_shares').select('player_id, round_key, title, detail').eq('shared', true).in('player_id', [...new Set(all.map((x) => x.playerId))]).in('round_key', [...new Set(all.map((x) => x.r.key))]),
    // Reactions other groups sent the round (0084, 0085).
    reactionsFor(admin, everyday),
    reactionsFor(admin, tour, 'group_id'),
  ]);
  // Weather each round was played in.
  const wx = new Map<string, string>();
  for (const c of (cw ?? []) as { id: string; weather: PlayedWeather | null }[]) if (c.weather) wx.set(`everyday:${c.id}`, playedText(c.weather));
  for (const g of (gw ?? []) as unknown as { id: string; rounds: { weather: PlayedWeather | null } | null }[]) if (g.rounds?.weather) wx.set(`tour:${g.id}`, playedText(g.rounds.weather));
  const likeRows = (likes ?? []) as { item: string; player_id: string }[];
  const commentRows = (comments ?? []) as unknown as { id: string; item: string; player_id: string; body: string; created_at: string; players: { name: string } | null }[];
  const trophyRows = (tr ?? []) as { player_id: string; round_key: string; title: string; detail: string }[];

  return all.map(({ playerId, r }, i) => {
    const key = keys[i]!;
    const p = who.get(playerId);
    return {
      key, playerId, name: p?.name ?? 'Player', photoVersion: p?.photo_version ?? 0, date: r.date,
      kind: r.key.startsWith('tour:') ? 'tour' : 'everyday', label: r.label, holeCount: r.holes.length,
      h: roundHighlights(r.holes, r.gross), weather: wx.get(r.key) ?? null,
      trophies: trophyRows.filter((t) => t.player_id === playerId && t.round_key === r.key).map((t) => ({ title: t.title, detail: t.detail })),
      reactions: (r.key.startsWith('everyday:') ? rx.get(r.key.slice(9)) : rxTour.get(r.key.slice(5)))?.slice(0, 12).map((x) => ({ from: x.from, text: x.emoji ?? `“${x.body}”` })) ?? [],
      likes: likeRows.filter((l) => l.item === key).length,
      iLiked: likeRows.some((l) => l.item === key && l.player_id === viewerId),
      comments: commentRows.filter((c) => c.item === key).map((c) => ({ id: c.id, playerId: c.player_id, name: c.players?.name ?? 'Player', body: c.body, createdAt: c.created_at, mine: c.player_id === viewerId })),
    };
  });
}

/** The people whose rounds are in my feed: me and everyone I follow. */
export async function feedPeople(admin: Admin, viewerId: string): Promise<string[]> {
  const { data } = await admin.from('follows').select('followee_id').eq('follower_id', viewerId).order('created_at', { ascending: false });
  return [viewerId, ...((data ?? []) as { followee_id: string }[]).map((f) => f.followee_id)];
}
