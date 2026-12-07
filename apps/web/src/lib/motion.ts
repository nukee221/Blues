/**
 * Motion for the hole map (Stephen, 2026-12-07; plan in docs/ROADMAP.md). No library: a cubic-bezier easing, a
 * spring, and two small runners on requestAnimationFrame. Springs for what a finger moves, easing for what the app
 * does; nothing the player waits on runs past 400ms; a phone set to Reduce motion gets none of it.
 */

/** CSS cubic-bezier(x1, y1, x2, y2) as a function of 0..1 progress. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const x = (u: number) => ((ax * u + bx) * u + cx) * u;
  const y = (u: number) => ((ay * u + by) * u + cy) * u;
  const dx = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 8; i++) {
      const e = x(u) - t;
      if (Math.abs(e) < 1e-6) break;
      const d = dx(u);
      if (Math.abs(d) < 1e-6) break;
      u -= e / d;
    }
    // Newton can wander on flat curves: finish by halving.
    let lo = 0, hi = 1;
    for (let i = 0; i < 30 && Math.abs(x(u) - t) > 1e-5; i++) {
      u = (lo + hi) / 2;
      if (x(u) < t) lo = u;
      else hi = u;
    }
    return y(u);
  };
}

export const EASE = {
  /** Something arriving (the map opening, a photo, the blue dot). */
  out: cubicBezier(0.2, 0.8, 0.2, 1),
  /** Something leaving (the map closing). */
  in: cubicBezier(0.4, 0, 1, 1),
  /** Moving between two places on screen (Hole ↔ Green). */
  inOut: cubicBezier(0.45, 0, 0.2, 1),
};

export type Spring = { stiffness: number; damping: number };
export const SPRING = {
  /** The map following a swipe down, and springing back or away. */
  sheet: { stiffness: 400, damping: 38 } as Spring,
  /** The target gliding to a tapped spot (settles in about 250ms). */
  target: { stiffness: 500, damping: 32 } as Spring,
};

/** One step of a spring (mass 1) toward `to`: position and speed (per second) after `dt` seconds. */
export function springStep(x: number, v: number, to: number, s: Spring, dt: number): [number, number] {
  const a = -s.stiffness * (x - to) - s.damping * v;
  const v2 = v + a * dt;
  return [x + v2 * dt, v2];
}

/** How long a spring takes to settle within `eps` of its target (for tests and planning). */
export function springSettles(from: number, to: number, v0: number, s: Spring, eps = 0.005): number {
  let x = from, v = v0, t = 0;
  const range = Math.max(Math.abs(to - from), 1e-9);
  while (t < 5) {
    [x, v] = springStep(x, v, to, s, 1 / 240);
    t += 1 / 240;
    if (Math.abs(x - to) < eps * range && Math.abs(v) < eps * range * 10) return t;
  }
  return t;
}

export const reduceMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const frame = (cb: (now: number) => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : (setTimeout(() => cb(Date.now()), 16) as unknown as number));
const cancelFrame = (id: number) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id));

/** Run a spring from `from` to `to`, starting at speed `v0` (per second). Returns a cancel function. */
export function runSpring(from: number, to: number, v0: number, s: Spring, onFrame: (x: number, v: number) => void, onDone?: () => void, eps = 0.002): () => void {
  if (reduceMotion()) {
    onFrame(to, 0);
    onDone?.();
    return () => {};
  }
  let x = from, v = v0, last: number | null = null, id = 0, live = true;
  const range = Math.max(Math.abs(to - from), Math.abs(v0) / 20, 1e-9);
  const tick = (now: number) => {
    if (!live) return;
    const dt = Math.min(0.064, last === null ? 1 / 60 : (now - last) / 1000);
    last = now;
    for (let left = dt; left > 0; left -= 1 / 240) [x, v] = springStep(x, v, to, s, Math.min(1 / 240, left));
    if (Math.abs(x - to) < eps * range && Math.abs(v) < eps * range * 10) {
      onFrame(to, 0);
      onDone?.();
      return;
    }
    onFrame(x, v);
    id = frame(tick);
  };
  id = frame(tick);
  return () => { live = false; cancelFrame(id); };
}

/** Run an eased change over `ms`: `onFrame` gets eased progress 0..1. Returns a cancel function. */
export function runTween(ms: number, ease: (t: number) => number, onFrame: (p: number) => void, onDone?: () => void): () => void {
  if (reduceMotion() || ms <= 0) {
    onFrame(1);
    onDone?.();
    return () => {};
  }
  let start: number | null = null, id = 0, live = true;
  const tick = (now: number) => {
    if (!live) return;
    start ??= now;
    const t = Math.min(1, (now - start) / ms);
    onFrame(ease(t));
    if (t < 1) id = frame(tick);
    else onDone?.();
  };
  id = frame(tick);
  return () => { live = false; cancelFrame(id); };
}

export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
