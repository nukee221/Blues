import type { EmailOtpType } from '@supabase/supabase-js';

const EMAIL_OTP_TYPES = ['email', 'magiclink', 'recovery', 'signup', 'invite', 'email_change'] as const satisfies readonly EmailOtpType[];

export function isEmailOtpType(value: string | undefined): value is EmailOtpType {
  return !!value && (EMAIL_OTP_TYPES as readonly string[]).includes(value);
}
