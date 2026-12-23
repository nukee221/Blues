/** Club weekly money games (0086): pure helpers (tested). One pot across every group that day. */
import type { HoleInfo } from '@hgt/scoring';
import { rankIn, strokesOn } from '@/lib/casualRound';
import { playStrokes } from '@/lib/handicapAllowance';

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export type WeeklySettings = {
  buyInCents: number;
  payout: 'skins' | 'places' | 'both';
  skinsShare: number;
  places: number[];
  counts: 'net' | 'gross';
  percent: number;
  offLow: boolean;
};

/** Everyone signed up is in the pot; one with no round yet has no holes. */
export type WeeklyEntry = { id: string; name: string; handicap: number | null; holes: HoleInfo[]; scores: (number | null)[]; /** Left early (0120): skins on the holes they played, no place money. */ left?: boolean };

const DAY = 86400000;
const toDate = (d: string) => new Date(`${d}T12:00:00Z`);
const fmt = (t: Date) => t.toISOString().slice(0, 10);
export const weekdayOf = (d: string) => toDate(d).getUTCDay();
export const addDays = (d: string, n: number) => fmt(new Date(toDate(d).getTime() + n * DAY));

/** This week's game day: today if it's the day, else the next one. */
export function gameDay(weekday: number, today: string): string {
  return addDays(today, (weekday - weekdayOf(today) + 7) % 7);
}

/** "Saturday Dec 12". */
export const dayText = (d: string) => toDate(d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Skins and top 3 (50/30/20)". */
export function payoutText(s: Pick<WeeklySettings, 'payout' | 'skinsShare' | 'places'>): string {
  const places = `top ${s.places.length} (${s.places.join('/')})`;
  if (s.payout === 'skins') return 'Skins across all groups';
  if (s.payout === 'places') return `Low ${places}`;
  return `${s.skinsShare}% skins, ${100 - s.skinsShare}% low ${places}`;
}

/** Split cents by weight, whole cents, every cent paid: leftovers go one each to the biggest shares first. */
export function splitCents(total: number, weights: [string, number][]): Record<string, number> {
  const sum = weights.reduce((a, [, w]) => a + w, 0);
  const out: Record<string, number> = Object.fromEntries(weights.map(([id]) => [id, 0]));
  if (!sum || total <= 0) return out;
  let left = total;
  for (const [id, w] of weights) { out[id] = Math.floor((total * w) / sum); left -= out[id]!; }
  const order = weights.filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]);
  for (let i = 0; left > 0 && order.length; i = (i + 1) % order.length, left--) out[order[i]![0]]! += 1;
  return out;
}

export type WeeklyLine = { id: string; name: string; thru: number; total: number; toPar: number; position: number | null; tied: boolean; skins: number; cents: number };
export type WeeklyResult = {
  pot: number; skinsPot: number; placesPot: number; skinValue: number; totalSkins: number;
  skins: { hole: number; winner: string | null; score: number | null }[];
  lines: WeeklyLine[];
  winnings: Record<string, number>;
  done: boolean;
};

export function weeklyResults(entries: WeeklyEntry[], s: WeeklySettings): WeeklyResult {
  const net = s.counts === 'net';
  const strokes = net ? playStrokes(Object.fromEntries(entries.filter((e) => e.holes.length).map((e) => [e.id, e.handicap ?? 0])), s.percent, s.offLow) : {};
  const scoreAt = (e: WeeklyEntry, num: number): number | null => {
    const i = e.holes.findIndex((h) => h.number === num);
    const g = i < 0 ? null : e.scores[i];
    if (g == null) return null;
    return net ? g - strokesOn(strokes[e.id] ?? 0, rankIn(e.holes, e.holes[i]!.strokeIndex), e.holes.length) : g;
  };

  // Skins across the field: the lowest score on a hole, alone, wins it. No carry-overs.
  const won: Record<string, number> = Object.fromEntries(entries.map((e) => [e.id, 0]));
  const skins = Array.from({ length: 18 }, (_, k) => {
    const hole = k + 1;
    const vals = entries.map((e) => ({ id: e.id, v: scoreAt(e, hole) })).filter((x): x is { id: string; v: number } => x.v !== null);
    if (vals.length < 2) return { hole, winner: null, score: null };
    const low = Math.min(...vals.map((x) => x.v));
    const at = vals.filter((x) => x.v === low);
    if (at.length === 1) won[at[0]!.id]! += 1;
    return { hole, winner: at.length === 1 ? at[0]!.id : null, score: low };
  });
  const totalSkins = Object.values(won).reduce((a, b) => a + b, 0);

  const pot = s.buyInCents * entries.length;
  let skinsPot = s.payout === 'skins' ? pot : s.payout === 'places' ? 0 : Math.round((pot * s.skinsShare) / 100);
  let placesPot = pot - skinsPot;
  const winnings: Record<string, number> = Object.fromEntries(entries.map((e) => [e.id, 0]));
  let refund = 0;
  if (totalSkins === 0 && skinsPot > 0) {
    if (s.payout === 'both') placesPot += skinsPot; else refund = Math.floor(skinsPot / Math.max(1, entries.length));
    skinsPot = 0;
  }
  const skinValue = totalSkins ? Math.floor(skinsPot / totalSkins) : 0;
  const skinMoney = splitCents(skinsPot, entries.map((e) => [e.id, won[e.id]!]));
  for (const e of entries) winnings[e.id]! += skinMoney[e.id]! + refund;

  const totals = entries.map((e) => {
    let total = 0, par = 0, thru = 0;
    e.holes.forEach((h) => { const v = scoreAt(e, h.number); if (v !== null) { total += v; par += h.par; thru++; } });
    return { e, total, toPar: total - par, thru, done: thru === e.holes.length && thru > 0 && !e.left };
  });
  const finishers = totals.filter((t) => t.done).sort((a, b) => a.total - b.total);
  const pos = new Map<string, { position: number; tied: boolean }>();
  const pcts = s.payout === 'skins' ? [] : s.places.slice(0, finishers.length);
  const weights: [string, number][] = [];
  for (let i = 0; i < finishers.length;) {
    let j = i;
    while (j + 1 < finishers.length && finishers[j + 1]!.total === finishers[i]!.total) j++;
    const k = j - i + 1;
    const share = pcts.slice(i, j + 1).reduce((a, b) => a + b, 0) / k;
    for (let m = i; m <= j; m++) {
      pos.set(finishers[m]!.e.id, { position: i + 1, tied: k > 1 });
      weights.push([finishers[m]!.e.id, share]);
    }
    i = j + 1;
  }
  const placeMoney = splitCents(placesPot, weights);
  for (const [id] of weights) winnings[id]! += placeMoney[id]!;

  const lines: WeeklyLine[] = totals.map((t) => ({
    id: t.e.id, name: t.e.name, thru: t.thru, total: t.total, toPar: t.toPar,
    position: pos.get(t.e.id)?.position ?? null, tied: pos.get(t.e.id)?.tied ?? false,
    skins: won[t.e.id]!, cents: winnings[t.e.id]!,
  })).sort((a, b) => (a.position ?? 999) - (b.position ?? 999) || b.thru - a.thru || a.toPar - b.toPar || a.name.localeCompare(b.name));

  return { pot, skinsPot, placesPot, skinValue, totalSkins, skins, lines, winnings, done: entries.length > 0 && totals.every((t) => t.done || t.e.left) };
}

export type MoneyRow = { id: string; name: string; played: number; won: number; net: number };

/** The season money list: what each player won, and won less buy-ins, across the weeks. */
export function moneyList(weeks: { buyInCents: number; lines: { id: string; name: string; cents: number }[] }[]): MoneyRow[] {
  const rows = new Map<string, MoneyRow>();
  for (const w of weeks) for (const l of w.lines) {
    const r = rows.get(l.id) ?? { id: l.id, name: l.name, played: 0, won: 0, net: 0 };
    r.played++; r.won += l.cents; r.net += l.cents - w.buyInCents;
    rows.set(l.id, r);
  }
  return [...rows.values()].sort((a, b) => b.net - a.net || b.won - a.won || a.name.localeCompare(b.name));
}
