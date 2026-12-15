import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trialServerUrl } from './trial-url.mjs';

test('needs an address', () => assert.throws(() => trialServerUrl(undefined), /Set GFC_TRIAL_URL/));
test('refuses the live site and its club subdomains', () => {
  assert.throws(() => trialServerUrl('https://golfformatclub.com'), /live site/);
  assert.throws(() => trialServerUrl('https://huntsville.golfformatclub.com/'), /live site/);
  assert.throws(() => trialServerUrl('https://HUNTSVILLE.GolfFormatClub.com'), /live site/);
});
test('refuses plain http', () => assert.throws(() => trialServerUrl('http://gfc-staging.vercel.app'), /https/));
test('a test address with the live name only in its path is allowed', () =>
  assert.equal(trialServerUrl('https://gfc-staging.vercel.app/golfformatclub.com'), 'https://gfc-staging.vercel.app/'));
test('keeps only the site origin', () =>
  assert.equal(trialServerUrl('https://gfc-staging.vercel.app/some/page?x=1'), 'https://gfc-staging.vercel.app/'));
