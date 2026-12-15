/**
 * The phone apps' native parts, from the page (store apps step 6). The app shell puts `window.Capacitor` (its native
 * bridge) into the page; on the website it is absent and every call here does nothing. No Capacitor or Firebase code
 * is bundled into the site: calls go straight through the bridge by plugin and method name.
 */
type Bridge = {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options?: object) => Promise<unknown>;
  addListener?: (plugin: string, event: string, cb: (data: unknown) => void) => { remove?: () => unknown } | undefined;
};

const bridge = (): Bridge | null => {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: Bridge }).Capacitor;
  return cap?.isNativePlatform?.() && typeof cap.nativePromise === 'function' ? cap : null;
};

export const isNative = (): boolean => bridge() !== null;

const call = <T>(plugin: string, method: string, options: object = {}): Promise<T> => {
  const b = bridge();
  return b ? (b.nativePromise!(plugin, method, options) as Promise<T>) : Promise.reject(new Error('not in the app'));
};

/** A small tap on the phone (score entered, button pressed); a fuller one for success. Never throws. */
export async function haptic(kind: 'light' | 'success'): Promise<void> {
  if (!isNative()) return;
  try {
    if (kind === 'success') await call('Haptics', 'notification', { type: 'SUCCESS' });
    else await call('Haptics', 'impact', { style: 'LIGHT' });
  } catch {
    /* a phone without haptics */
  }
}

/** The phone's share sheet (in the app), else the browser's; false when neither is there or it failed to open. */
export async function shareSheet({ title, text, url }: { title: string; text?: string; url?: string }): Promise<boolean> {
  if (isNative()) {
    try {
      await call('Share', 'share', { title, text, url, dialogTitle: title });
    } catch {
      /* closed without sharing */
    }
    return true;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    await navigator.share({ title, text, url }).catch(() => undefined);
    return true;
  }
  return false;
}

/** Ask the phone for notifications (its own question the first time) and return this phone's token, or null. */
export async function pushToken(): Promise<string | null> {
  if (!isNative()) return null;
  try {
    const perm = await call<{ receive?: string }>('FirebaseMessaging', 'requestPermissions');
    if (perm?.receive !== 'granted') return null;
    const r = await call<{ token?: string | null }>('FirebaseMessaging', 'getToken');
    return typeof r?.token === 'string' && r.token ? r.token : null;
  } catch {
    return null;
  }
}

/** A tapped notification opens its page. Only paths on this site are followed. Returns a stop function. */
export function onPushTap(cb: (url: string) => void): () => void {
  const b = bridge();
  if (!b?.addListener) return () => {};
  const handle = b.addListener('FirebaseMessaging', 'notificationActionPerformed', (e) => {
    const url = (e as { notification?: { data?: { url?: unknown } } } | null)?.notification?.data?.url;
    if (typeof url === 'string' && /^\/(?!\/)/.test(url)) cb(url);
  });
  return () => void handle?.remove?.();
}

/** This phone's saved token and the player's answer to the "Get notified" card, kept on the phone only. */
const TOKEN_KEY = 'gfc-push-token';
const ASKED_KEY = 'gfc-push-asked';
const store = () => (typeof window === 'undefined' ? null : window.localStorage);
export const savedPushToken = (): string | null => store()?.getItem(TOKEN_KEY) ?? null;
export const savePushToken = (t: string | null) => (t ? store()?.setItem(TOKEN_KEY, t) : store()?.removeItem(TOKEN_KEY));
export const pushAsked = (): boolean => store()?.getItem(ASKED_KEY) === '1';
export const setPushAsked = () => store()?.setItem(ASKED_KEY, '1');

/** The app's native tab bar (store apps step 7). The shell's TabBar plugin draws it; these tell it what to show. */
export type NativeTab = { href: string; label: string; icon: string };
/**
 * Whether the phone's own tab bar has said it is showing (reviewer, 2026-12-15). Until it does, or if it fails, the
 * web tabs stay, so a player is never left with no navigation. Marked on <html data-native-tabs="ready">.
 */
let nativeTabsShown = false;
const tabListeners = new Set<() => void>();
function markNativeTabs(shown: boolean) {
  nativeTabsShown = shown;
  if (typeof document !== 'undefined') {
    if (shown) document.documentElement.dataset.nativeTabs = 'ready';
    else delete document.documentElement.dataset.nativeTabs;
  }
  tabListeners.forEach((f) => f());
}
export const nativeTabsReady = () => nativeTabsShown;
export const onNativeTabsChange = (f: () => void) => {
  tabListeners.add(f);
  return () => void tabListeners.delete(f);
};
/** Tests: start again. */
export const resetNativeTabs = () => markNativeTabs(false);

export const nativeTabBar = {
  /** The shell answers `{ shown: true }` once its bar is on screen (an empty list hides it: `shown: false`). */
  setTabs: (tabs: NativeTab[], play: string | null) =>
    void call<{ shown?: boolean } | null>('TabBar', 'setTabs', { tabs, play: play ? { href: play } : null })
      .then((r) => markNativeTabs(tabs.length > 0 && r?.shown === true), () => markNativeTabs(false)),
  setCurrent: (href: string | null) => void call('TabBar', 'setCurrent', { href }).catch(() => null),
  setBadge: (href: string, count: number) => void call('TabBar', 'setBadge', { href, count }).catch(() => null),
  /** A tapped native tab; only paths on this site are followed. Returns a stop function. */
  onTap: (cb: (href: string) => void): (() => void) => {
    const b = bridge();
    if (!b?.addListener) return () => {};
    const handle = b.addListener('TabBar', 'tabTap', (e) => {
      const href = (e as { href?: unknown } | null)?.href;
      if (typeof href === 'string' && /^\/(?!\/)/.test(href)) cb(href);
    });
    return () => void handle?.remove?.();
  },
};

/**
 * ScoreVault (mobile trial, reviewer 2026-12-15): the app's own storage for active rounds, in files the phone does
 * not clear the way it can clear a web page's storage. A second copy of unsent scores, and the list of rounds the
 * offline start page can reopen. On the website every call does nothing.
 */
export const scoreVault = {
  set: (key: string, value: string) => void call('ScoreVault', 'set', { key, value }).catch(() => null),
  get: async (key: string): Promise<string | null> => {
    try {
      const r = await call<{ value?: string | null }>('ScoreVault', 'get', { key });
      return typeof r?.value === 'string' ? r.value : null;
    } catch {
      return null;
    }
  },
  /** This round can be reopened from the offline start page: its address and a title. */
  rememberRound: (id: string, path: string, title: string) =>
    void call('ScoreVault', 'set', { key: `hgt_round_${id}`, value: JSON.stringify({ url: `${location.origin}${path}`, path, title, at: new Date().toISOString() }) }).catch(() => null),
};

/** Wire a score queue to ScoreVault in the app: mirror every change, and bring back what the web storage lost. */
export function vaultFor(key: string): { mirror?: (k: string, json: string) => void; restoreInto: (q: { restore: (e: unknown[]) => void }) => void } {
  if (!isNative()) return { restoreInto: () => {} };
  return {
    mirror: (k, json) => scoreVault.set(k, json),
    restoreInto: (q) => {
      void scoreVault.get(key).then((json) => {
        if (!json) return;
        try {
          const list: unknown = JSON.parse(json);
          if (Array.isArray(list)) q.restore(list);
        } catch {
          /* a damaged copy is ignored; the web copy stands */
        }
      });
    },
  };
}
