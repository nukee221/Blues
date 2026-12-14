import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakePusher, createFcmPusher, getPusher, type PushMessage } from '@/lib/push';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const ACCOUNT = JSON.stringify({ project_id: 'gfc-test', client_email: 'push@gfc-test.iam.gserviceaccount.com', private_key: PEM });

const msg = (token: string): PushMessage => ({ token, title: 'Masters', body: 'Masters: you tee off 8:10', url: '/events/1' });

type Call = { url: string; init: RequestInit };
function fakeFetch(answer: (url: string, body: string, n: number) => { status: number; json: unknown }) {
  const calls: Call[] = [];
  const fn = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const a = answer(String(url), String(init.body ?? ''), calls.length);
    return new Response(JSON.stringify(a.json), { status: a.status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { fn, calls };
}
const tokenAnswer = { status: 200, json: { access_token: 'ya29.test-access', expires_in: 3600 } };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('createFcmPusher', () => {
  it('sends one request per message with the bearer token and data.url', async () => {
    const f = fakeFetch((url) => (url.includes('oauth2') ? tokenAnswer : { status: 200, json: { name: 'projects/gfc-test/messages/1' } }));
    const results = await createFcmPusher(ACCOUNT, f.fn).send([msg('tok-1'), msg('tok-2')]);
    const sends = f.calls.filter((c) => c.url.includes('fcm.googleapis.com'));
    expect(sends.map((c) => c.url)).toEqual([
      'https://fcm.googleapis.com/v1/projects/gfc-test/messages:send',
      'https://fcm.googleapis.com/v1/projects/gfc-test/messages:send',
    ]);
    expect((sends[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer ya29.test-access');
    const body = JSON.parse(String(sends[0]!.init.body));
    expect(body.message.token).toBe('tok-1');
    expect(body.message.notification).toEqual({ title: 'Masters', body: 'Masters: you tee off 8:10' });
    expect(body.message.data.url).toBe('/events/1');
    expect(results).toEqual([{ token: 'tok-1', ok: true, dead: false }, { token: 'tok-2', ok: true, dead: false }]);
  });

  it('reuses the access token across sends until it expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const f = fakeFetch((url) => (url.includes('oauth2') ? tokenAnswer : { status: 200, json: {} }));
    const pusher = createFcmPusher(ACCOUNT, f.fn);
    await pusher.send([msg('a')]);
    await pusher.send([msg('b')]);
    expect(f.calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1);
    vi.setSystemTime(Date.now() + 3600_000);
    await pusher.send([msg('c')]);
    expect(f.calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(2);
  });

  it('marks 404 and UNREGISTERED as dead, 500 as not ok but not dead', async () => {
    const f = fakeFetch((url, body) => {
      if (url.includes('oauth2')) return tokenAnswer;
      const token = JSON.parse(body).message.token as string;
      if (token === 'gone') return { status: 404, json: { error: { status: 'NOT_FOUND' } } };
      if (token === 'unreg') return { status: 400, json: { error: { status: 'INVALID_ARGUMENT', details: [{ errorCode: 'UNREGISTERED' }] } } };
      return { status: 500, json: { error: { status: 'INTERNAL' } } };
    });
    const results = await createFcmPusher(ACCOUNT, f.fn).send([msg('gone'), msg('unreg'), msg('busy')]);
    expect(results).toEqual([
      { token: 'gone', ok: false, dead: true },
      { token: 'unreg', ok: false, dead: true },
      { token: 'busy', ok: false, dead: false },
    ]);
  });

  it('never puts the private key or token in thrown errors', async () => {
    const f = fakeFetch(() => ({ status: 401, json: { error: 'invalid_grant', token: 'ya29.leak' } }));
    const err = await createFcmPusher(ACCOUNT, f.fn).send([msg('tok-secret')]).then(() => null, (e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err!.message).not.toContain('PRIVATE KEY');
    expect(err!.message).not.toContain('tok-secret');
    expect(err!.message).not.toContain('ya29.leak');
  });
});

describe('getPusher', () => {
  it('returns null without FCM_SERVICE_ACCOUNT and the fake with PUSHER=fake', () => {
    vi.stubEnv('FCM_SERVICE_ACCOUNT', '');
    vi.stubEnv('PUSHER', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(getPusher()).toBeNull();
    vi.stubEnv('PUSHER', 'fake');
    const p = getPusher();
    expect(p).not.toBeNull();
    expect('sent' in p!).toBe(true);
  });

  it('the fake records messages and says each one went', async () => {
    const p = createFakePusher();
    expect(await p.send([msg('x')])).toEqual([{ token: 'x', ok: true, dead: false }]);
    expect(p.sent.map((m) => m.token)).toEqual(['x']);
  });
});
