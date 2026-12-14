import { headers } from 'next/headers';
import { asAppStyle, type AppStyle } from '@/lib/appStyle';

/** Which phone app the page is in: the store apps add `GolfFormatClubApp/1 (ios)` or `(android)` to the user agent. */
export type AppPlatform = 'ios' | 'android';

export function appPlatform(userAgent: string | null | undefined): AppPlatform | null {
  const m = /GolfFormatClubApp\/1 \((ios|android)\)/.exec(userAgent ?? '');
  return m ? (m[1] as AppPlatform) : null;
}

export async function inAppPlatform(): Promise<AppPlatform | null> {
  return appPlatform((await headers()).get('user-agent'));
}

/**
 * The style to draw: the saved one, except the iPhone app starts in Apple style until the player picks one themselves
 * (`chosen`; signed out it is whether the style cookie is set). The website keeps Retro as its default.
 */
export function styleInUse({ platform, saved, chosen }: { platform: AppPlatform | null; saved: unknown; chosen: boolean }): AppStyle {
  if (platform === 'ios' && !chosen) return 'apple';
  return asAppStyle(saved);
}
