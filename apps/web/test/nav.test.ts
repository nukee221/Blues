import { describe, expect, it } from 'vitest';
import { isMainPage, pageAbove, visit } from '@/lib/nav';

describe('back arrow', () => {
  it('main pages have none', () => {
    expect(isMainPage('/', true)).toBe(true);
    expect(isMainPage('/events', true)).toBe(true);
    expect(isMainPage('/events/abc', true)).toBe(false);
    expect(isMainPage('/stats', true)).toBe(false);
    expect(isMainPage('/stats', false)).toBe(true);
    expect(isMainPage('/admin', true)).toBe(false);
  });
  it('the page above', () => {
    expect(pageAbove('/events/abc')).toBe('/events');
    expect(pageAbove('/events/abc/tee-sheet')).toBe('/events/abc');
    expect(pageAbove('/admin/events/e1/rounds/r1/scores')).toBe('/admin/events/e1/rounds/r1');
    expect(pageAbove('/admin/events/e1/rounds/r1')).toBe('/admin/events/e1');
    expect(pageAbove('/admin/cards/g1')).toBe('/admin/events');
    expect(pageAbove('/players/p1/follows?tab=following')).toBe('/players/p1');
    expect(pageAbove('/players/p1')).toBe('/standings');
    expect(pageAbove('/rounds/new')).toBe('/');
    expect(pageAbove('/rounds/r1/card')).toBe('/rounds/r1');
    expect(pageAbove('/goals')).toBe('/');
    expect(pageAbove('/clubs/c1/players/p1')).toBe('/clubs/c1');
  });
  it('remembers the way back', () => {
    let s: string[] = [];
    s = visit(s, '/events');
    s = visit(s, '/events/a');
    expect(s).toEqual(['/events', '/events/a']);
    s = visit(s, '/events');
    expect(s).toEqual(['/events']);
    expect(visit(s, '/events')).toEqual(['/events']);
  });
});
