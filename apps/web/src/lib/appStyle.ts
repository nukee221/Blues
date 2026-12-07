/** App styles (Batch 7 step 3): the choices, their names, and the phone's top-bar colour for each. */
export const APP_STYLES = ['retro', 'classic', 'dark', 'apple'] as const;
export type AppStyle = (typeof APP_STYLES)[number];
export const STYLE_COOKIE = 'hgt_style';

export const STYLE_INFO: Record<AppStyle, { name: string; about: string; bar: string; barDark?: string; swatch: [string, string, string] }> = {
  retro: { name: 'Retro sports game', about: 'Navy, gold and red, poster headlines', bar: '#0a1838', swatch: ['#0a1838', '#dbb847', '#b5152b'] },
  classic: { name: 'Classic country club', about: 'Deep green and cream, serif type', bar: '#0e261b', swatch: ['#0e261b', '#e2d2a8', '#80202e'] },
  dark: { name: 'Dark mode', about: 'Plain black and white, easy on the eyes', bar: '#000000', swatch: ['#000000', '#f0f0f0', '#be3434'] },
  // Like an iPhone app: light by day, dark when the phone is (Stephen, 2026-12-07; the "Tour App, Apple Style" mockup).
  apple: { name: 'Apple style', about: 'Like an iPhone app, in iPhone blue; goes dark when your phone does', bar: '#f2f2f7', barDark: '#000000', swatch: ['#f2f2f7', '#007aff', '#ffffff'] },
};

export const asAppStyle = (v: unknown): AppStyle => (APP_STYLES as readonly string[]).includes(v as string) ? (v as AppStyle) : 'retro';
