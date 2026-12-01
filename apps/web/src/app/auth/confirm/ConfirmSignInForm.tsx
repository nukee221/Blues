'use client';

import { useState } from 'react';

export function ConfirmSignInForm({ tokenHash, type }: { tokenHash: string; type: string }) {
  const [submitting, setSubmitting] = useState(false);

  return (
    <form
      method="POST"
      action="/auth/confirm/complete"
      className="space-y-4"
      onSubmit={(e) => {
        if (submitting) {
          e.preventDefault();
          return;
        }
        setSubmitting(true);
      }}
    >
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <button type="submit" className="btn-red w-full" disabled={submitting}>
        {submitting ? 'Signing in...' : 'Sign in'}
      </button>
    </form>
  );
}
