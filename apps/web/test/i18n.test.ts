import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ES } from '@/i18n/es';
import { pickLang, translate } from '@/lib/i18n';

/** Every English line inside t(…) in src (comparisons like mode === 'pw' left out). */
function linesInT(src: string): string[] {
  const out: string[] = [];
  const re = /(?<![\w.])t\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let k = m.index + m[0].length;
    let depth = 1;
    while (k < src.length && depth) {
      const c = src[k]!;
      if (c === "'" || c === '"') {
        const start = k + 1;
        k = start;
        while (k < src.length && src[k] !== c) k += src[k] === '\\' ? 2 : 1;
        const before = src.slice(Math.max(0, start - 6), start - 1);
        if (depth === 1 && !/[=!]==\s*$/.test(before) && /[A-Za-z]/.test(src.slice(start, k))) out.push(src.slice(start, k).replace(/\\(['"])/g, '$1'));
      } else if (c === '`') {
        k++;
        while (k < src.length && src[k] !== '`') k++;
      } else if (c === '(') depth++;
      else if (c === ')') depth--;
      k++;
    }
  }
  return out;
}

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
});

describe('Spanish', () => {
  it('picks the chosen language, else the phone’s', () => {
    expect(pickLang('es', 'en-US')).toBe('es');
    expect(pickLang('en', 'es-PA,es;q=0.9')).toBe('en');
    expect(pickLang(undefined, 'es-PA,es;q=0.9,en;q=0.8')).toBe('es');
    expect(pickLang(undefined, 'en-US,es;q=0.5')).toBe('en');
    expect(pickLang(null, null)).toBe('en');
  });

  it('fills in {n} and falls back to English', () => {
    expect(translate('es', '{n} followers', { n: 3 })).toBe('3 seguidores');
    expect(translate('en', '{n} followers', { n: 3 })).toBe('3 followers');
    expect(translate('es', 'Not translated yet')).toBe('Not translated yet');
  });

  it('every line the screens put in t() has its Spanish, with the same {parts}', () => {
    const missing: string[] = [];
    let seen = 0;
    for (const f of files(join(__dirname, '..', 'src'))) {
      for (const line of linesInT(readFileSync(f, 'utf8'))) {
        seen++;
        if (!(line in ES)) missing.push(`${f.split('/src/')[1]}: ${line}`);
      }
    }
    expect(seen).toBeGreaterThan(50);
    expect([...new Set(missing)]).toEqual([]);
    for (const [en, es] of Object.entries(ES)) expect((es.match(/\{\w+\}/g) ?? []).sort(), en).toEqual((en.match(/\{\w+\}/g) ?? []).sort());
  });
});
