import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

describe('USGS elevations, a few at a time', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('keeps order, asks at most 4 at once, retries a failure once', async () => {
    let live = 0, most = 0, calls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls++; live++; most = Math.max(most, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      const x = Number(new URL(url).searchParams.get('x'));
      if (x === 2 && calls < 4) return new Response('busy', { status: 503 }); // first try for point 2 fails
      return Response.json({ value: x * 100 });
    }));
    const { usgsElevationsFt } = await import('@/lib/elevation');
    const pts = Array.from({ length: 10 }, (_, i) => ({ lat: 34, lon: i }));
    const ft = await usgsElevationsFt(pts, 4, 5000);
    expect(ft).toEqual(pts.map((p) => p.lon * 100));
    expect(most).toBeLessThanOrEqual(4);
  });
  it('gives up at the time budget with nulls', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    const { usgsElevationsFt } = await import('@/lib/elevation');
    expect(await usgsElevationsFt([{ lat: 1, lon: 1 }], 4, 500)).toEqual([null]);
  });
});
