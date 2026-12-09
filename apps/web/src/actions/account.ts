'use server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

const pwSchema = z.string().min(8, 'Use at least 8 characters').max(72, 'That password is too long');

/** Set or change my password (for "Sign in with a password"); the emailed link keeps working too. */
export async function setPassword(password: string, again: string): Promise<ActionResult<null>> {
  const { userId } = await requireUser();
  return toResult(async () => {
    const pw = pwSchema.parse(password);
    if (pw !== again) throw new ActionError(ACT.invalid, 'The two passwords don’t match');
    if (/^\s|\s$/.test(pw)) throw new ActionError(ACT.invalid, 'No spaces at the start or end');
    const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password: pw });
    if (error) throw new ActionError(ACT.invalid, /weak|short|characters/i.test(error.message) ? 'Pick a stronger password (letters and numbers, 8 or more)' : 'Could not save the password. Try again.');
    return null;
  });
}
