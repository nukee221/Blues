/**
 * A random id for this phone (browser), kept in its storage. Sent with everyday-round scores so two phones signed in
 * to the same account count as two writers (reviewer 2026-12-16, finding 2). Not linked to the person or the
 * hardware; the server stores only a short hash of it. If the phone can't save it, it lasts for this page.
 */
const KEY = 'hgt_device_id';
let id: string | null = null;

const fresh = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

export function deviceId(): string {
  if (id) return id;
  try {
    const kept = localStorage.getItem(KEY);
    if (kept && /^[A-Za-z0-9-]{16,64}$/.test(kept)) return (id = kept);
  } catch {
    /* unreadable: a new id for this page */
  }
  id = fresh();
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* kept for this page only */
  }
  return id;
}
