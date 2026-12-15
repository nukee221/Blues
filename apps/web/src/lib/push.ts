import { createSign } from 'node:crypto';
import { isStaging } from './appEnv';

/**
 * Phone notifications (store apps, 2026-12-14): sent with Firebase Cloud Messaging HTTP v1 for both iPhone and Android.
 * The service-account key lives only in Vercel env (FCM_SERVICE_ACCOUNT). Like lib/mailer.ts there is a fake for tests,
 * but unlike email, push is optional: without the key nothing is sent and everything else works as before.
 */
export type PushMessage = { token: string; title: string; body: string; url: string };
export type PushResult = { token: string; ok: boolean; dead: boolean };
export interface Pusher {
  send(msgs: PushMessage[]): Promise<PushResult[]>;
}

type Account = { project_id: string; client_email: string; private_key: string };
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

function signedJwt(a: Account, nowSec: number): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: a.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${head}.${claims}`);
  return `${head}.${claims}.${b64url(signer.sign(a.private_key))}`;
}

/** A token the phone's notification service no longer knows: the app was removed or the token was replaced. */
function isDead(status: number, json: unknown): boolean {
  if (status === 404) return true;
  const err = (json as { error?: { status?: string; details?: { errorCode?: string }[] } } | null)?.error;
  return (err?.details ?? []).some((d) => d.errorCode === 'UNREGISTERED') || err?.status === 'UNREGISTERED';
}

export function createFcmPusher(serviceAccountJson: string, fetchFn: typeof fetch = fetch): Pusher {
  const account = JSON.parse(serviceAccountJson) as Account;
  let access: { token: string; until: number } | null = null;

  async function accessToken(): Promise<string> {
    const now = Date.now();
    if (access && now < access.until - 60_000) return access.token;
    const res = await fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedJwt(account, Math.floor(now / 1000)) }).toString(),
    });
    // Never include the reply or the key in the message: either could hold a secret.
    if (!res.ok) throw new Error(`Notification sign-in failed (${res.status})`);
    const json = (await res.json()) as { access_token: string; expires_in: number };
    access = { token: json.access_token, until: now + json.expires_in * 1000 };
    return access.token;
  }

  return {
    async send(msgs) {
      if (msgs.length === 0) return [];
      const bearer = await accessToken();
      const url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
      return Promise.all(msgs.map(async (m): Promise<PushResult> => {
        try {
          const res = await fetchFn(url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: {
                token: m.token,
                notification: { title: m.title, body: m.body },
                data: { url: m.url },
                apns: { payload: { aps: { sound: 'default' } } },
              },
            }),
          });
          if (res.ok) return { token: m.token, ok: true, dead: false };
          const json = await res.json().catch(() => null);
          return { token: m.token, ok: false, dead: isDead(res.status, json) };
        } catch {
          return { token: m.token, ok: false, dead: false };
        }
      }));
    },
  };
}

/** Records messages instead of sending them (tests and local dev). */
export function createFakePusher(): Pusher & { sent: PushMessage[] } {
  const sent: PushMessage[] = [];
  return {
    sent,
    async send(msgs) {
      sent.push(...msgs.map((m) => ({ ...m })));
      return msgs.map((m) => ({ token: m.token, ok: true, dead: false }));
    },
  };
}

/** One fake per server process, so e2e tests can see what was sent. */
const g = globalThis as { __gfcFakePusher?: ReturnType<typeof createFakePusher> };
export function fakePusherSent(): PushMessage[] {
  return g.__gfcFakePusher?.sent ?? [];
}
/** Tests: start again with an empty shared fake. */
export function resetFakePusher(): void {
  g.__gfcFakePusher = undefined;
}

/** PUSHER=fake gives the shared fake; no FCM_SERVICE_ACCOUNT gives null (nothing is sent, nothing else changes). */
export function getPusher(): Pusher | null {
  // The test site never sends to real phones, whatever keys it has.
  if (process.env.PUSHER === 'fake' || isStaging()) return (g.__gfcFakePusher ??= createFakePusher());
  const json = process.env.FCM_SERVICE_ACCOUNT;
  if (!json) return null;
  return createFcmPusher(json);
}
