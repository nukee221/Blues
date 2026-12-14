import { describe, expect, it } from 'vitest';
import { appPlatform, styleInUse } from '@/lib/inApp';

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';

describe('appPlatform', () => {
  it('finds the iPhone app marker', () => expect(appPlatform(`${SAFARI} GolfFormatClubApp/1 (ios)`)).toBe('ios'));
  it('finds the Android app marker', () => expect(appPlatform('Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile GolfFormatClubApp/1 (android)')).toBe('android'));
  it('plain Safari is not the app', () => expect(appPlatform(SAFARI)).toBeNull());
  it('no user agent is not the app', () => {
    expect(appPlatform('')).toBeNull();
    expect(appPlatform(null)).toBeNull();
  });
  it('a marker without a known phone is not the app', () => expect(appPlatform('GolfFormatClubApp/1 (windows)')).toBeNull());
});

describe('styleInUse', () => {
  it('the website keeps the saved or default style', () => {
    expect(styleInUse({ platform: null, saved: 'retro', chosen: false })).toBe('retro');
    expect(styleInUse({ platform: null, saved: undefined, chosen: false })).toBe('retro');
  });
  it('the iPhone app shows Apple style until the player picks one', () => {
    expect(styleInUse({ platform: 'ios', saved: 'retro', chosen: false })).toBe('apple');
    expect(styleInUse({ platform: 'ios', saved: 'dark', chosen: true })).toBe('dark');
    expect(styleInUse({ platform: 'ios', saved: 'retro', chosen: true })).toBe('retro');
  });
  it('the Android app keeps the saved or default style', () => {
    expect(styleInUse({ platform: 'android', saved: 'retro', chosen: false })).toBe('retro');
  });
});
