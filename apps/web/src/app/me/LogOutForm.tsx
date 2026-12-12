'use client';
import { forgetSavedPages } from '@/lib/savedPages';

/**
 * Log out. Also drops this phone's saved copies of the player's home screen and everyday rounds (sw.js), so the next
 * person on this phone can't open them.
 */
export default function LogOutForm({ className }: { className: string }) {
  const forget = () => void forgetSavedPages();
  return (
    <form action="/auth/signout" method="post" onSubmit={forget}>
      <button type="submit" className={className}>Log out</button>
    </form>
  );
}
