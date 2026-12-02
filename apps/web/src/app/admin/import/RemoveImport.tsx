'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteImportedEvent } from '@/actions/importSquabbit';

export default function RemoveImport({ eventId, name }: { eventId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} aria-label={`Remove ${name}`} className="min-h-[44px] shrink-0 px-2 font-semibold text-red-700"
      onClick={() => { if (window.confirm(`Remove ${name} (its cards and points)?`)) start(async () => { await deleteImportedEvent(eventId); router.refresh(); }); }}>
      Remove
    </button>
  );
}
