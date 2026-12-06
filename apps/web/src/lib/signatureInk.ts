/** Handwritten signatures (0051): strokes as "M x,y L x,y …" with whole-number points in a 600×200 box. */
export const INK_W = 600;
export const INK_H = 200;
export const INK_RE = /^([ML]\d{1,3},\d{1,3})+$/;

/** Strokes (each a list of points in the 600×200 box) → the stored text. Points are rounded and clamped. */
export function encodeInk(strokes: { x: number; y: number }[][]): string {
  const c = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
  return strokes
    .filter((s) => s.length > 0)
    .map((s) => s.map((p, i) => `${i === 0 ? 'M' : 'L'}${c(p.x, INK_W)},${c(p.y, INK_H)}`).join(''))
    .join('');
}

/** A real signature: valid text and enough of a mark (at least 8 points), at most 20,000 characters. */
export function validInk(ink: string | null | undefined): ink is string {
  return !!ink && ink.length <= 20000 && INK_RE.test(ink) && (ink.match(/[ML]/g)?.length ?? 0) >= 8;
}

/** The stored text as an SVG path (a dot for a single-point stroke still shows). */
export function inkPath(ink: string): string {
  return ink.replace(/([ML])(\d+),(\d+)/g, '$1$2 $3 ');
}
