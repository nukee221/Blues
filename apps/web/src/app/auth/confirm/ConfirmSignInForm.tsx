export function ConfirmSignInForm({ tokenHash, type }: { tokenHash: string; type: string }) {
  return (
    <form method="POST" action="/auth/confirm/complete" className="space-y-4">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <button type="submit" className="btn-red w-full">
        Sign in
      </button>
    </form>
  );
}
