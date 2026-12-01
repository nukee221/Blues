'use client';
import { usePathname } from 'next/navigation';
import { isDarkPage } from '@/lib/darkPages';

/**
 * Restyled screens draw on the dark background; the rest sit on a light card. Decided from the
 * current path on every navigation: the root layout is not re-rendered when moving between pages
 * in the app, so a choice made there would stick to whichever page was loaded first.
 */
export function PageFrame({ initialPath, children }: { initialPath: string; children: React.ReactNode }) {
  const path = usePathname() ?? initialPath;
  return isDarkPage(path) ? <div className="text-white">{children}</div> : <div className="card p-4">{children}</div>;
}
