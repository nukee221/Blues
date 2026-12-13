// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { everyOnScreen } from '@/lib/poll';

const setVisible = (v: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });

describe('everyOnScreen', () => {
  afterEach(() => { vi.useRealTimers(); setVisible('visible'); });

  it('asks every interval while on screen, stops while hidden, catches up when shown, and stops for good', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    setVisible('visible');
    const stop = everyOnScreen(fn, 1000);
    vi.advanceTimersByTime(3000);
    expect(fn).toHaveBeenCalledTimes(3);
    setVisible('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(3);
    setVisible('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fn).toHaveBeenCalledTimes(4);
    stop();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(4);
  });
});
