import { beforeEach, describe, expect, it, vi } from 'vitest';

const { serverClient, adminClient, applyCookies } = vi.hoisted(() => ({
  serverClient: { auth: { getUser: vi.fn(), verifyOtp: vi.fn(), signOut: vi.fn() }, from: vi.fn() },
  adminClient: { from: vi.fn() },
  applyCookies: vi.fn((res: Response) => res),
}));
vi.mock('@/lib/supabase/server', () => ({
  createRouteClient: () => ({ supabase: serverClient, applyCookies }),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => adminClient }));

import { POST } from '@/app/auth/confirm/complete/route';
import { isEmailOtpType } from '@/app/auth/confirm/otpType';

function builder(result: { data: unknown; error?: unknown }) {
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is', 'update']) b[m] = vi.fn(() => b);
  b.maybeSingle = vi.fn(async () => ({ error: null, ...result }));
  b.then = (res: (v: unknown) => unknown) => res({ error: null, ...result });
  return b;
}

const player = (over = {}) => ({
  id: 'p1', user_id: 'u1', name: 'Pat', email: 'pat@x.com', is_commissioner: false, ...over,
});

function post(body: Record<string, string>, headers?: HeadersInit) {
  const form = new FormData();
  for (const [k, v] of Object.entries(body)) form.set(k, v);
  return POST(new Request('http://localhost:3000/auth/confirm/complete', { method: 'POST', body: form, headers }));
}

beforeEach(() => {
  vi.clearAllMocks();
  adminClient.from.mockReset();
  applyCookies.mockImplementation((res: Response) => res);
});

describe('isEmailOtpType', () => {
  it('accepts email and magiclink', () => {
    expect(isEmailOtpType('email')).toBe(true);
    expect(isEmailOtpType('magiclink')).toBe(true);
    expect(isEmailOtpType('token')).toBe(false);
    expect(isEmailOtpType(undefined)).toBe(false);
  });
});

describe('confirm complete route', () => {
  it('links and redirects home with 303 after a valid token_hash', async () => {
    serverClient.auth.verifyOtp.mockResolvedValue({ error: null });
    serverClient.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'pat@x.com' } } });
    adminClient.from
      .mockReturnValueOnce(builder({ data: player({ user_id: null }) }))
      .mockReturnValueOnce(builder({ data: null }));
    const res = await post({ token_hash: 'abc', type: 'email' });
    expect(serverClient.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc', type: 'email' });
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/');
    expect(applyCookies).toHaveBeenCalled();
  });

  it('does not call verifyOtp when type is missing or invalid', async () => {
    const missing = await post({ token_hash: 'abc' });
    expect(missing.status).toBe(303);
    expect(new URL(missing.headers.get('location')!).searchParams.get('error')).toBe('invalid-link');
    const bad = await post({ token_hash: 'abc', type: 'not-a-type' });
    expect(new URL(bad.headers.get('location')!).searchParams.get('error')).toBe('invalid-link');
    expect(serverClient.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('redirects with invalid-link when verifyOtp fails and there is no session', async () => {
    serverClient.auth.verifyOtp.mockResolvedValue({ error: { message: 'expired' } });
    serverClient.auth.getUser.mockResolvedValue({ data: { user: null } });
    const res = await post({ token_hash: 'abc', type: 'email' });
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get('location')!).searchParams.get('error')).toBe('invalid-link');
  });

  it('redirects home when verifyOtp fails but a session cookie is already present', async () => {
    serverClient.auth.verifyOtp.mockResolvedValue({ error: { message: 'Token has expired or is invalid' } });
    serverClient.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'pat@x.com' } } });
    adminClient.from
      .mockReturnValueOnce(builder({ data: player({ user_id: 'u1' }) }))
      .mockReturnValueOnce(builder({ data: null }));
    const res = await post({ token_hash: 'abc', type: 'email' });
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/');
  });

  it('signs out and redirects for an unknown email', async () => {
    serverClient.auth.verifyOtp.mockResolvedValue({ error: null });
    serverClient.auth.getUser.mockResolvedValue({ data: { user: { id: 'u2', email: 'nobody@x.com' } } });
    adminClient.from.mockReturnValueOnce(builder({ data: null })).mockReturnValueOnce(builder({ data: null }));
    const res = await post({ token_hash: 'abc', type: 'email' });
    const loc = new URL(res.headers.get('location')!);
    expect(res.status).toBe(303);
    expect(loc.pathname).toBe('/login');
    expect(loc.searchParams.get('error')).toBe('not-on-roster');
    expect(serverClient.auth.signOut).toHaveBeenCalled();
  });

  it('redirects to the host the browser used, not the host in request.url', async () => {
    serverClient.auth.verifyOtp.mockResolvedValue({ error: null });
    serverClient.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'pat@x.com' } } });
    adminClient.from.mockImplementation(() => builder({ data: player({ user_id: 'u1' }) }));
    const res = await post(
      { token_hash: 'abc', type: 'email' },
      { 'x-forwarded-host': '127.0.0.1:3000', 'x-forwarded-proto': 'https' },
    );
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://127.0.0.1:3000/');
  });
});
