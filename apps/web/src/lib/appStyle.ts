/** App styles (Batch 7 step 3): the choices, their names, and the phone's top-bar colour for each. */
export const APP_STYLES = ['retro', 'classic', 'dark'] as const;
export type AppStyle = (typeof APP_STYLES)[number];
export const STYLE_COOKIE = 'hgt_style';

export const STYLE_INFO: Record<AppStyle, { name: string; about: string; bar: string; swatch: [string, string, string] }> = {
  retro: { name: 'Retro sports game', about: 'Navy, gold and red, poster headlines', bar: '#0a1838', swatch: ['#0a1838', '#dbb847', '#b5152b'] },
  classic: { name: 'Classic country club', about: 'Deep green and cream, serif type', bar: '#0e261b', swatch: ['#0e261b', '#e2d2a8', '#80202e'] },
  dark: { name: 'Dark mode', about: 'Plain black and white, easy on the eyes', bar: '#000000', swatch: ['#000000', '#f0f0f0', '#be3434'] },
};

export const asAppStyle = (v: unknown): AppStyle => (APP_STYLES as readonly string[]).includes(v as string) ? (v as AppStyle) : 'retro';
