import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPROVED_TRIAL_ORIGINS, trialServerUrl } from './trial-url.mjs';

const OK = ['https://gfc-staging.example.app'];

test('needs an address', () => assert.throws(() => trialServerUrl(undefined, OK), /Set GFC_TRIAL_URL/));
test('accepts only an approved test origin, and keeps only the origin', () => {
  assert.equal(trialServerUrl('https://gfc-staging.example.app', OK), 'https://gfc-staging.example.app/');
  assert.equal(trialServerUrl('https://GFC-Staging.example.app/some/page?x=1', OK), 'https://gfc-staging.example.app/');
});
test('refuses anything not approved, including the production Vercel address (reviewer finding 3)', () => {
  assert.throws(() => trialServerUrl('https://blues-web.vercel.app', OK), /live site/);
  assert.throws(() => trialServerUrl('https://some-other-app.vercel.app', OK), /not an approved test site/);
  assert.throws(() => trialServerUrl('https://gfc-staging.example.app.evil.test', OK), /not an approved/);
  assert.throws(() => trialServerUrl('https://x.gfc-staging.example.app', OK), /not an approved/);
});
test('refuses the live site even if someone approved it by mistake', () => {
  for (const live of ['https://golfformatclub.com', 'https://huntsville.golfformatclub.com', 'https://blues-web.vercel.app']) {
    assert.throws(() => trialServerUrl(live, [live]), /live site/);
  }
});
test('refuses plain http and other ports', () => {
  assert.throws(() => trialServerUrl('http://gfc-staging.example.app', OK), /https/);
  assert.throws(() => trialServerUrl('https://gfc-staging.example.app:8443', OK), /not an approved/);
});
test('the approved list contains no live address', () => {
  for (const o of APPROVED_TRIAL_ORIGINS) assert.doesNotThrow(() => trialServerUrl(o, APPROVED_TRIAL_ORIGINS));
});
