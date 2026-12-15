import { describe, expect, it } from 'vitest';
import { appBuild, hasUnsentScores, updateState } from '@/lib/appVersion';

const UA = 'Mozilla/5.0 (iPhone) Mobile/15E148';
describe('app build from the user agent', () => {
  it('reads the build the shell adds, and treats the first apps (no build) as build 1', () => {
    expect(appBuild(`${UA} GolfFormatClubApp/1 (ios) build/7`)).toBe(7);
    expect(appBuild(`${UA} GolfFormatClubApp/1 (android) build/12`)).toBe(12);
    expect(appBuild(`${UA} GolfFormatClubApp/1 (ios)`)).toBe(1);
    expect(appBuild(UA)).toBeNull(); // the website
  });
});

describe('update message (reviewer: never force an update during a round with unsent scores)', () => {
  const cfg = { minBuild: 5, latestBuild: 8 };
  it('nothing on the website or on the newest build', () => {
    expect(updateState({ build: null, config: cfg, unsent: false, onCard: false })).toBe('none');
    expect(updateState({ build: 8, config: cfg, unsent: false, onCard: false })).toBe('none');
  });
  it('a newer build: a gentle note', () => {
    expect(updateState({ build: 6, config: cfg, unsent: false, onCard: false })).toBe('available');
  });
  it('below the minimum: update required', () => {
    expect(updateState({ build: 4, config: cfg, unsent: false, onCard: false })).toBe('required');
  });
  it('below the minimum but scores are waiting or a card is open: only a note, never a block', () => {
    expect(updateState({ build: 4, config: cfg, unsent: true, onCard: false })).toBe('after-round');
    expect(updateState({ build: 4, config: cfg, unsent: false, onCard: true })).toBe('after-round');
  });
  it('a bad or missing config never blocks', () => {
    expect(updateState({ build: 4, config: null, unsent: false, onCard: false })).toBe('none');
  });
});

describe('unsent scores on this phone', () => {
  const store = (o: Record<string, string>) => ({ length: Object.keys(o).length, key: (i: number) => Object.keys(o)[i] ?? null, getItem: (k: string) => o[k] ?? null }) as unknown as Storage;
  it('finds any score queue with entries, league or everyday', () => {
    expect(hasUnsentScores(store({}))).toBe(false);
    expect(hasUnsentScores(store({ hgt_queue_ABC234: '[]', other: '[1]' }))).toBe(false);
    expect(hasUnsentScores(store({ hgt_queue_round_x: '[{"hole":1}]' }))).toBe(true);
  });
  it('storage it cannot read counts as unsent (never block when unsure)', () => {
    const broken = { get length(): number { throw new Error('blocked'); } } as unknown as Storage;
    expect(hasUnsentScores(broken)).toBe(true);
  });
});

describe('config from env', () => {
  it('defaults to every build working; bad values never block', async () => {
    const { appConfigFromEnv } = await import('@/lib/appVersion');
    expect(appConfigFromEnv({})).toEqual({ minBuild: 1, latestBuild: 1 });
    expect(appConfigFromEnv({ APP_MIN_BUILD: '3', APP_LATEST_BUILD: '5' })).toEqual({ minBuild: 3, latestBuild: 5 });
    expect(appConfigFromEnv({ APP_MIN_BUILD: 'lots', APP_LATEST_BUILD: '2' })).toEqual({ minBuild: 1, latestBuild: 2 });
    expect(appConfigFromEnv({ APP_MIN_BUILD: '4', APP_LATEST_BUILD: '2' })).toEqual({ minBuild: 4, latestBuild: 4 });
  });
});
