// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ path: '/events', push: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path, useRouter: () => ({ push: h.push }) }));
vi.mock('@/components/RoundInPlayBar', () => ({ RoundInPlayBar: () => null }));

import { NativeTabSync } from '@/components/NativeTabSync';
import { TabBar } from '@/components/TabBar';
import { resetNativeTabs } from '@/lib/native';

/**
 * Reviewer (2026-12-15): keep the web tabs visible until the phone's own tab bar says it is showing. If the native
 * bar fails (old app, plugin missing, error), the player must never be left with no navigation.
 */
let setTabs: (o: unknown) => Promise<unknown>;
beforeEach(() => {
  resetNativeTabs();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  (window as unknown as { Capacitor: unknown }).Capacitor = {
    isNativePlatform: () => true,
    nativePromise: async (plugin: string, method: string, o: unknown) => (plugin === 'TabBar' && method === 'setTabs' ? setTabs(o) : {}),
    addListener: () => ({ remove: () => {} }),
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  delete document.documentElement.dataset.nativeTabs;
});

const app = () => (
  <>
    <NativeTabSync signedIn onTour />
    <TabBar onTour inApp />
  </>
);

describe('web tabs in the app', () => {
  it('stay until the native bar confirms it is showing, then step aside', async () => {
    let confirm!: (v: unknown) => void;
    setTabs = () => new Promise((r) => (confirm = r));
    render(app());
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeTruthy();
    await act(async () => confirm({ shown: true }));
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Primary' })).toBeNull());
    expect(document.documentElement.dataset.nativeTabs).toBe('ready');
  });

  it('stay when the native bar fails', async () => {
    setTabs = async () => { throw new Error('plugin not implemented'); };
    render(app());
    await act(async () => {});
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeTruthy();
    expect(document.documentElement.dataset.nativeTabs).toBeUndefined();
  });

  it('stay when an older app answers without confirming', async () => {
    setTabs = async () => ({});
    render(app());
    await act(async () => {});
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeTruthy();
  });
});
