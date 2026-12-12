import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const h = vi.hoisted(() => ({ path: '/events', getCurrentPlayer: vi.fn(), club: 'Huntsville Golf Tour' as string | null }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-hgt-path': h.path }), cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path, useRouter: () => ({ back() {}, push() {} }) }));
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: h.getCurrentPlayer }));
vi.mock('@/components/TabBar', () => ({ TabBar: () => <nav aria-label="Primary">tabs</nav> }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
vi.mock('@/lib/brandServer', () => ({ clubNameFor: async () => h.club, tourName: async () => 'Huntsville Golf Tour' }));
vi.mock('../src/app/globals.css', () => ({}));
vi.mock('@fontsource-variable/inter', () => ({}));
vi.mock('@fontsource/anton/400.css', () => ({}));
vi.mock('@fontsource/oswald/500.css', () => ({}));
vi.mock('@fontsource/oswald/600.css', () => ({}));
vi.mock('@fontsource/oswald/700.css', () => ({}));

import RootLayout from '@/app/layout';

beforeEach(() => {
  h.getCurrentPlayer.mockReset();
  h.getCurrentPlayer.mockResolvedValue({ userId: 'u', player: { is_commissioner: true } });
});

const html = async () => renderToStaticMarkup(await RootLayout({ children: <p>page</p> }));

describe('root layout tab bar', () => {
  it('signed-in pages get the tab bar', async () => {
    expect(await html()).toContain('Primary');
  });
  it('/c/<code> renders without the account-specific nav, and never looks the account up', async () => {
    h.path = '/c/ABC234';
    const out = await html();
    expect(out).not.toContain('Primary');
    expect(out).toContain('page');
    expect(h.getCurrentPlayer).not.toHaveBeenCalled();
    h.path = '/events';
  });
  it('/c (enter a code) is outside the cached scope and keeps the tab bar', async () => {
    h.path = '/c';
    expect(await html()).toContain('Primary');
    h.path = '/events';
  });
});

describe('root layout brand header', () => {
  it('shows the flag mark and the tour name, linking Home', async () => {
    const out = await html();
    expect(out).toContain('src="/brand/flag-icon.webp"');
    expect(out.replace(/<[^>]+>/g, '')).toContain('Huntsville Golf Tour');
    expect(out).toMatch(/<a[^>]*href="\/"/);
  });
  it('someone with no tour or club sees Golf Format Club at the top; everyone sees it at the bottom', async () => {
    h.club = null;
    const text = (await html()).replace(/<[^>]+>/g, ' ');
    expect(text).not.toContain('Huntsville');
    expect(text.match(/Golf\s*Format Club/g)?.length).toBe(2);
    h.club = 'Huntsville Golf Tour';
  });
  it('the scorecard keeps the brand header (it holds nothing about the account)', async () => {
    h.path = '/c/ABC234';
    expect(await html()).toContain('src="/brand/flag-icon.webp"');
    h.path = '/events';
  });
});

describe('root layout menu and back arrow', () => {
  it('signed-in pages get the side menu button; pages under a tab get a back arrow', async () => {
    h.path = '/events/abc';
    const page = await html();
    expect(page).toContain('aria-label="Menu"');
    expect(page).toContain('aria-label="Go back"');
    h.path = '/events';
    expect(await html()).not.toContain('aria-label="Go back"');
  });
  it('the scorecard has no menu (no account there)', async () => {
    h.path = '/c/ABC234';
    expect(await html()).not.toContain('aria-label="Menu"');
    h.path = '/events';
  });
});

describe('root layout page style', () => {
  it('restyled screens draw on the dark background; others keep the light card', async () => {
    h.path = '/';
    expect(await html()).not.toContain('class="card p-4"');
    h.path = '/admin';
    expect(await html()).toContain('class="card p-4"');
    h.path = '/events';
  });
});
