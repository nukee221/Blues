import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertNotProductionData, isStaging } from '@/lib/appEnv';
import { getMailer } from '@/lib/mailer';
import { getPusher } from '@/lib/push';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('test site (APP_ENV=staging)', () => {
  it('is off unless APP_ENV is staging', () => {
    vi.stubEnv('APP_ENV', '');
    expect(isStaging()).toBe(false);
    vi.stubEnv('APP_ENV', 'staging');
    expect(isStaging()).toBe(true);
  });

  it('never sends real email, even with a Resend key set', async () => {
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('MAILER', '');
    vi.stubEnv('RESEND_API_KEY', 're_real_looking_key');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await getMailer().send({ to: 'a@x.test', subject: 'S', html: '<p>h</p>' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never sends real push notifications, even with an FCM account set', async () => {
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('PUSHER', '');
    vi.stubEnv('FCM_SERVICE_ACCOUNT', '{"client_email":"x@y","private_key":"k","project_id":"p"}');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const p = getPusher();
    expect(p).not.toBeNull();
    await p!.send([{ token: 't', title: 'T', body: 'B', url: '/' }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses the production database', () => {
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('PROD_SUPABASE_REF', 'prodref123');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://prodref123.supabase.co');
    expect(() => assertNotProductionData()).toThrow(/production database/);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://stagingref.supabase.co');
    expect(() => assertNotProductionData()).not.toThrow();
  });

  it('refuses to run as a test site without knowing the production ref', () => {
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('PROD_SUPABASE_REF', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://stagingref.supabase.co');
    expect(() => assertNotProductionData()).toThrow(/PROD_SUPABASE_REF/);
  });

  it('does nothing on the live site', () => {
    vi.stubEnv('APP_ENV', '');
    vi.stubEnv('PROD_SUPABASE_REF', 'prodref123');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://prodref123.supabase.co');
    expect(() => assertNotProductionData()).not.toThrow();
  });
});
