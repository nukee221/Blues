'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icons';
import { isMainPage, pageAbove, visit } from '@/lib/nav';

const KEY = 'hgt_visits';
const read = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};

/** The back arrow (top left) on every page but the main ones: to the page you came from, else the page above. */
export function BackButton({ onTour }: { onTour: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [stack, setStack] = useState<string[]>([]);
  useEffect(() => {
    const next = visit(read(), pathname);
    sessionStorage.setItem(KEY, JSON.stringify(next));
    setStack(next);
  }, [pathname]);
  if (isMainPage(pathname, onTour)) return null;
  const goBack = () => (stack.length > 1 ? router.back() : router.push(pageAbove(pathname)));
  return (
    <button type="button" aria-label="Go back" onClick={goBack} className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gold-400 hover:bg-white/5">
      <Icon name="back" className="h-7 w-7" />
    </button>
  );
}
