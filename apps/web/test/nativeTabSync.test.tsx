// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

const h = vi.hoisted(() => ({ path: '/events', push: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path, useRouter: () => ({ push: h.push }) }));

import { NativeTabSync } from '@/components/NativeTabSync';
import { OWN_TABS, TOUR_TABS } from '@/lib/nav';

let calls: [string, string, unknown][];
let tapped: ((e: unknown) => void) | null;
beforeEach(() => {
  calls = [];
  tapped = null;
  h.path = '/events';
  h.push.mockReset();
  (window as unknown as { Capacitor: unknown }).Capacitor = {
    isNativePlatform: () => true,
    nativePromise: async (plugin: string, method: string, options: unknown) => { calls.push([plugin, method, options]); return {}; },
    addListener: (plugin: string, event: string, cb: (e: unknown) => void) => { if (plugin === 'TabBar' && event === 'tabTap') tapped = cb; return { remove: () => {} }; },
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
});

const tabsSent = () => calls.filter(([p, m]) => p === 'TabBar' && m === 'setTabs').map(([, , o]) => o);
const current = () => calls.filter(([p, m]) => p === 'TabBar' && m === 'setCurrent').map(([, , o]) => o);

describe('NativeTabSync', () => {
  it('a tour player gets the tour tabs and Play', () => {
    render(<NativeTabSync signedIn onTour />);
    expect(tabsSent()).toEqual([{ tabs: TOUR_TABS.map(({ href, label, icon }) => ({ href, label, icon })), play: { href: '/rounds/new' } }]);
  });
  it('a player who signed up on their own gets their own tabs', () => {
    render(<NativeTabSync signedIn onTour={false} />);
    expect(tabsSent()).toEqual([{ tabs: OWN_TABS.map(({ href, label, icon }) => ({ href, label, icon })), play: { href: '/rounds/new' } }]);
  });
  it('signed out: no tabs (the bar hides)', () => {
    render(<NativeTabSync signedIn={false} onTour />);
    expect(tabsSent()).toEqual([{ tabs: [], play: null }]);
  });
  it('tells the bar which tab is current after each page change', () => {
    h.path = '/events/abc';
    const r = render(<NativeTabSync signedIn onTour />);
    h.path = '/chat';
    r.rerender(<NativeTabSync signedIn onTour />);
    h.path = '/players/xyz';
    r.rerender(<NativeTabSync signedIn onTour />);
    expect(current()).toEqual([{ href: '/events' }, { href: '/chat' }, { href: null }]);
  });
  it('a tapped native tab opens its page; anything off the site is ignored', () => {
    render(<NativeTabSync signedIn onTour />);
    act(() => tapped!({ href: '/standings' }));
    act(() => tapped!({ href: 'https://evil.example/x' }));
    act(() => tapped!({ href: '//evil.example' }));
    expect(h.push.mock.calls).toEqual([['/standings']]);
  });
  it('on the website it does nothing', () => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    render(<NativeTabSync signedIn onTour />);
    expect(calls).toEqual([]);
  });
});
