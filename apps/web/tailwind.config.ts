import type { Config } from 'tailwindcss';

// Tour brand (docs/ROADMAP.md, Brand). Navy main, red accent, gold highlights, silver trim.
// Values taken from public/brand/flag-icon.png. Colours are CSS variables (globals.css) so each person's app style
// (Batch 7 step 3: retro, classic, dark, apple) changes them everywhere; the names stay those of the retro look.
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Text and lines drawn on the page background: white on the dark styles, black on Apple style by day (--ink).
        white: 'rgb(var(--ink) / <alpha-value>)',
        // A real white surface (light cards, the signature box, the logo tile) in every style.
        paper: '#ffffff',
        navy: { 950: 'rgb(var(--navy-950) / <alpha-value>)', 900: 'rgb(var(--navy-900) / <alpha-value>)', 800: 'rgb(var(--navy-800) / <alpha-value>)', 700: 'rgb(var(--navy-700) / <alpha-value>)', 600: 'rgb(var(--navy-600) / <alpha-value>)' },
        brandred: { 700: 'rgb(var(--brandred-700) / <alpha-value>)', 600: 'rgb(var(--brandred-600) / <alpha-value>)', 500: 'rgb(var(--brandred-500) / <alpha-value>)' },
        gold: { 500: 'rgb(var(--gold-500) / <alpha-value>)', 400: 'rgb(var(--gold-400) / <alpha-value>)', 300: 'rgb(var(--gold-300) / <alpha-value>)' },
        silver: { 300: 'rgb(var(--silver-300) / <alpha-value>)', 400: 'rgb(var(--silver-400) / <alpha-value>)' },
      },
      fontFamily: {
        // Fonts are bundled with the app (no call to Google at runtime), matching the season poster:
        // Inter for text, Anton for headlines, Oswald for spaced-out labels and buttons.
        sans: ['"Inter Variable"', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
        display: ['var(--font-display)'],
        label: ['var(--font-label)'],
      },
    },
  },
  plugins: [],
} satisfies Config;
