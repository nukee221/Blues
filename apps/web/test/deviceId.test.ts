// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('deviceId (one random id per phone, for score writer identity)', () => {
  it('is a random id kept on the phone, the same every time', async () => {
    const { deviceId } = await import('@/lib/deviceId');
    const a = deviceId();
    expect(a).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    vi.resetModules();
    const again = (await import('@/lib/deviceId')).deviceId();
    expect(again).toBe(a);
  });

  it('two phones get different ids', async () => {
    const a = (await import('@/lib/deviceId')).deviceId();
    localStorage.clear();
    vi.resetModules();
    const b = (await import('@/lib/deviceId')).deviceId();
    expect(b).not.toBe(a);
  });

  it('when the phone cannot save, the id still holds for this page', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { deviceId } = await import('@/lib/deviceId');
    expect(deviceId()).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    expect(deviceId()).toBe(deviceId());
  });
});
