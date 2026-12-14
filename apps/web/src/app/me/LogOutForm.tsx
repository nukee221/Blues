'use client';
import { forgetSavedPages } from '@/lib/savedPages';
import { useT } from '@/components/LangProvider';
import { unregisterDevice } from '@/actions/push';
import { savedPushToken, savePushToken } from '@/lib/native';

/**
 * Log out. Also drops this phone's saved copies of the player's home screen and everyday rounds (sw.js), so the next
 * person on this phone can't open them. In the store apps it first forgets this phone for notifications, so the next
 * person signed in here doesn't get mine (store apps step 6).
 */
export default function LogOutForm({ className }: { className: string }) {
  const t = useT();
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    void forgetSavedPages();
    const token = savedPushToken();
    if (!token) return;
    e.preventDefault();
    const form = e.currentTarget;
    savePushToken(null);
    void unregisterDevice(token).catch(() => null).finally(() => form.submit());
  };
  return (
    <form action="/auth/signout" method="post" onSubmit={onSubmit}>
      <button type="submit" className={className}>{t("Log out")}</button>
    </form>
  );
}
