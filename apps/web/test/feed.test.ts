import { describe, expect, it } from 'vitest';
import { feedItemKey, parseFeedItemKey, roundHighlights } from '@/lib/feed';

const holes = [4, 4, 3, 5, 4, 4, 3, 5, 4].map((par, i) => ({ number: i + 1, par, strokeIndex: i + 1 }));

describe('feed', () => {
  it('highlights a round: score, to par, counts and the best hole', () => {
    const h = roundHighlights(holes, [4, 3, 3, 6, 4, 6, 2, 5, 5]);
    expect(h).toMatchObject({ gross: 38, toPar: 2, eagles: 0, birdies: 2, pars: 4, bogeys: 2, doubles: 1 });
    expect(h.best).toBe('Birdie on 2 and 7');
  });
  it('an eagle beats birdies', () => {
    expect(roundHighlights(holes, [4, 3, 3, 3, 4, 4, 3, 5, 4]).best).toBe('Eagle on 4');
  });
  it('no birdies: bogey-free or nothing', () => {
    expect(roundHighlights(holes, holes.map((h) => h.par)).best).toBe('Bogey-free');
    expect(roundHighlights(holes, holes.map((h) => h.par + 1)).best).toBeNull();
  });
  it('item keys round-trip and reject junk', () => {
    const k = feedItemKey('11111111-1111-4111-8111-111111111111', 'everyday:22222222-2222-4222-8222-222222222222');
    expect(parseFeedItemKey(k)).toEqual({ playerId: '11111111-1111-4111-8111-111111111111', kind: 'everyday', id: '22222222-2222-4222-8222-222222222222' });
    expect(parseFeedItemKey('x|tour:nope')).toBeNull();
    expect(parseFeedItemKey('11111111-1111-4111-8111-111111111111|chat:22222222-2222-4222-8222-222222222222')).toBeNull();
  });
});
