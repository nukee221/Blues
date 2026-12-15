import { describe, expect, it } from 'vitest';
import { decideScore, deviceWriter, type StoredScore } from '@/lib/scoreRevision';

const ME = 'device:aaaa';
const OTHER = 'device:bbbb';
const BOSS = 'commissioner:p1';
const t = (min: number) => Date.UTC(2026, 11, 15, 15, min);
const iso = (min: number) => new Date(t(min)).toISOString();
const row = (over: Partial<StoredScore> = {}): StoredScore => ({ gross: 4, revision: 3, writer: ME, client_ts: iso(10), ...over });

describe('decideScore (server-controlled revisions)', () => {
  it('inserts when there is no score yet', () => {
    expect(decideScore(null, { gross: 5, t: t(0), base: 0 }, ME)).toBe('insert');
    expect(decideScore(null, { gross: 5, t: t(0) }, ME)).toBe('insert');
  });

  it('updates when the phone saw the current revision, whatever its clock says', () => {
    // phone clock an hour behind the stored score: still its edit wins, it saw revision 3
    expect(decideScore(row({ writer: OTHER }), { gross: 5, t: t(-60), base: 3 }, ME)).toBe('update');
  });

  it('keeps a commissioner correction the phone has not seen, even with a clock far ahead', () => {
    const corrected = row({ writer: BOSS, revision: 4, client_ts: iso(20) });
    expect(decideScore(corrected, { gross: 6, t: t(500), base: 3 }, ME)).toBe('superseded');
  });

  it('lets the scorer change a corrected hole once the phone has received the correction', () => {
    const corrected = row({ writer: BOSS, revision: 4, client_ts: iso(20) });
    expect(decideScore(corrected, { gross: 6, t: t(0), base: 4 }, ME)).toBe('update');
  });

  it('a delayed upload from another phone does not overwrite a newer score', () => {
    expect(decideScore(row({ writer: OTHER, revision: 2 }), { gross: 7, t: t(30), base: 1 }, ME)).toBe('superseded');
  });

  it('the same phone: its own later edit wins (one clock), an exact repeat changes nothing', () => {
    expect(decideScore(row({ revision: 3 }), { gross: 5, t: t(11), base: 2 }, ME)).toBe('update');
    expect(decideScore(row({ revision: 3 }), { gross: 4, t: t(10), base: 2 }, ME)).toBe('same');
    expect(decideScore(row({ revision: 3 }), { gross: 6, t: t(9), base: 2 }, ME)).toBe('same'); // older than what it already saved
  });

  it('old pages (no revision) keep the old newest-wins rule but never beat the commissioner', () => {
    expect(decideScore(row({ writer: OTHER }), { gross: 5, t: t(11) }, ME)).toBe('update');
    expect(decideScore(row({ writer: OTHER }), { gross: 5, t: t(9) }, ME)).toBe('same');
    expect(decideScore(row({ writer: BOSS }), { gross: 5, t: t(999) }, ME)).toBe('superseded');
  });

  it('device writer ids never contain the token', () => {
    const w = deviceWriter('secret-token-value');
    expect(w).toMatch(/^device:[0-9a-f]{16}$/);
    expect(w).not.toContain('secret');
    expect(deviceWriter('secret-token-value')).toBe(w);
    expect(deviceWriter('another')).not.toBe(w);
  });
});
