// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scoreVault, vaultFor } from '@/lib/native';
import { createScoreQueue } from '@/lib/scoreQueue';

/** A fake app bridge with a ScoreVault in memory, like the phone's app-private file. */
function fakeApp(files: Record<string, string> = {}) {
  const calls: string[] = [];
  (window as unknown as { Capacitor: unknown }).Capacitor = {
    isNativePlatform: () => true,
    nativePromise: async (plugin: string, method: string, o: { key?: string; value?: string }) => {
      calls.push(`${plugin}.${method}`);
      if (plugin !== 'ScoreVault') throw new Error('no plugin');
      if (method === 'set') files[o.key!] = o.value!;
      if (method === 'get') return { value: files[o.key!] ?? null };
      return {};
    },
  };
  return { files, calls };
}

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
});

describe('ScoreVault (the app keeps its own copy of unsent scores)', () => {
  it('on the website it does nothing', async () => {
    const v = vaultFor('hgt_queue_X');
    expect(v.mirror).toBeUndefined();
    expect(await scoreVault.get('k')).toBeNull();
  });

  it('in the app every queue change is copied into the vault', async () => {
    const app = fakeApp();
    const v = vaultFor('hgt_queue_ABC');
    const q = createScoreQueue(mem() as unknown as Storage, async () => { throw new Error('offline'); }, { code: 'ABC', mirror: v.mirror });
    q.enqueue({ playerId: 'p1', hole: 3, gross: 4, clientTs: '2026-12-15T10:00:00Z' });
    await tick();
    const copy = JSON.parse(app.files['hgt_queue_ABC']!);
    expect(copy).toHaveLength(1);
    expect(copy[0]).toMatchObject({ playerId: 'p1', hole: 3, gross: 4 });
  });

  it('scores the web storage lost come back from the vault and are sent', async () => {
    const sent: unknown[] = [];
    fakeApp({ hgt_queue_ABC: JSON.stringify([{ playerId: 'p1', hole: 5, gross: 6, clientTs: '2026-12-15T10:00:00Z' }]) });
    const v = vaultFor('hgt_queue_ABC');
    const q = createScoreQueue(mem() as unknown as Storage, async (entries) => {
      sent.push(...entries);
      return { accepted: entries.length };
    }, { code: 'ABC', mirror: v.mirror });
    v.restoreInto(q);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ playerId: 'p1', hole: 5, gross: 6 });
  });

  it('a damaged vault copy is ignored', async () => {
    fakeApp({ hgt_queue_ABC: '{not json' });
    const q = { restore: vi.fn() };
    vaultFor('hgt_queue_ABC').restoreInto(q);
    await tick();
    expect(q.restore).not.toHaveBeenCalled();
  });

  it('remembers an open round for the offline start page', async () => {
    const app = fakeApp();
    scoreVault.rememberRound('ABC', '/c/ABC', 'Week 3');
    await tick();
    expect(JSON.parse(app.files['hgt_round_ABC']!)).toMatchObject({ url: `${location.origin}/c/ABC`, path: '/c/ABC', title: 'Week 3' });
  });
});
