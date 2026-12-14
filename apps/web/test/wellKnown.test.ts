import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as aasa } from '@/app/.well-known/apple-app-site-association/route';
import { GET as assetlinks } from '@/app/.well-known/assetlinks.json/route';
import { isPublicPath } from '@/lib/publicPaths';

afterEach(() => vi.unstubAllEnvs());

describe('Universal Links / App Links files', () => {
  it('apple-app-site-association names the iPhone app from APPLE_TEAM_ID', async () => {
    vi.stubEnv('APPLE_TEAM_ID', 'AB12CD34EF');
    const r = await aasa();
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(await r.json()).toEqual({
      applinks: { details: [{ appIDs: ['AB12CD34EF.com.golfformatclub.app'], components: [{ '/': '/*' }] }] },
    });
  });
  it('assetlinks.json names the Android app from ANDROID_SHA256', async () => {
    vi.stubEnv('ANDROID_SHA256', 'AA:BB:CC');
    const r = await assetlinks();
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(await r.json()).toEqual([{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'com.golfformatclub.app', sha256_cert_fingerprints: ['AA:BB:CC'] },
    }]);
  });
  it('either is a 404 until its setting is in Vercel', async () => {
    vi.stubEnv('APPLE_TEAM_ID', '');
    vi.stubEnv('ANDROID_SHA256', '');
    expect((await aasa()).status).toBe(404);
    expect((await assetlinks()).status).toBe(404);
  });
  it('both open without signing in', () => {
    expect(isPublicPath('/.well-known/apple-app-site-association')).toBe(true);
    expect(isPublicPath('/.well-known/assetlinks.json')).toBe(true);
  });
});
