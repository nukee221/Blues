/**
 * The phone's storage for the score queue and cached views. It is looked up on every call and errors are passed on,
 * never hidden behind a throwaway in-memory copy: the score queue must know when the phone did not save a score so it
 * can warn the golfer and try again (reviewer, 2026-12-15). Every caller already catches storage errors.
 */
export function pageStorage(): Storage {
  const ls = () => window.localStorage;
  return {
    get length() {
      return ls().length;
    },
    clear: () => ls().clear(),
    getItem: (k) => ls().getItem(k),
    key: (i) => ls().key(i),
    removeItem: (k) => ls().removeItem(k),
    setItem: (k, v) => ls().setItem(k, v),
  };
}
