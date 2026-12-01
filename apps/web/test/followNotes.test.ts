import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { bigHole, toParText } from '@/lib/followNotes';

describe('follow notes', () => {
  it('big holes on gross score', () => {
    expect([bigHole(3, 5), bigHole(2, 5), bigHole(1, 3), bigHole(3, 4), bigHole(2, 4)]).toEqual(['an eagle', 'an albatross', 'a hole-in-one', null, 'an eagle']);
  });
  it('to par', () => {
    expect([toParText(2), toParText(-1), toParText(0)]).toEqual(['+2', '−1', 'E']);
  });
});
