'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const isTyping = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement;
/** iPhone keyboards take about this long to close; the page must not move under a finger while they do. */
const KEYBOARD_MS = 400;
/** After the page moves, a quick second tap meant for Next could land on a score button: the card rests this long. */
const REST_MS = 400;

/**
 * Changing hole on the everyday card brings the hole bar to the top of the screen, ready to score. It goes to an unread
 * warning or nudge above it instead, if there is one, and stays put while a score is typed or the keyboard is closing.
 * No animation: a tap during one could land on the wrong button.
 */
export function useHoleScroll(idx: number, setIdx: (i: number) => void, /** A warning is pinned over the top, or the scores are elsewhere (a scramble). */ stay: boolean) {
  const bar = useRef<HTMLDivElement>(null);
  const alerts = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const typedAt = useRef(0);
  const [resting, setResting] = useState(false);
  useEffect(() => {
    const out = (e: FocusEvent) => { if (e.target instanceof HTMLInputElement) typedAt.current = Date.now(); };
    document.addEventListener('focusout', out);
    return () => document.removeEventListener('focusout', out);
  }, []);
  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    if (stay || isTyping() || Date.now() - typedAt.current < KEYBOARD_MS) return;
    const before = window.scrollY;
    const alert = [...(alerts.current?.children ?? [])].find((c) => c.getBoundingClientRect().height > 0);
    (alert ?? bar.current)?.scrollIntoView({ block: 'start', behavior: 'instant' });
    if (Math.abs(window.scrollY - before) < 8) return;
    setResting(true);
    const t = window.setTimeout(() => setResting(false), REST_MS);
    return () => { window.clearTimeout(t); setResting(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the hole changes
  }, [idx]);
  const go = useCallback((i: number) => { moved.current = true; setIdx(i); }, [setIdx]);
  return { bar, alerts, go, resting };
}
