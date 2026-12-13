/**
 * Run `fn` every `ms` while the page is on screen, and once more when it comes back on screen. A phone in a pocket or
 * a hidden tab stops asking the server (launch check, 2026-12-13: keeps event-day load and costs down). Returns a stop function.
 */
export function everyOnScreen(fn: () => void, ms: number): () => void {
  const tick = () => {
    if (document.visibilityState === 'visible') fn();
  };
  const timer = window.setInterval(tick, ms);
  document.addEventListener('visibilitychange', tick);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
  };
}
