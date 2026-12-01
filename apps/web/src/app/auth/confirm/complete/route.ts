import { NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { linkPlayerByEmail } from '@/lib/auth';
import { publicOrigin } from '@/lib/publicOrigin';
import { isEmailOtpType } from '../otpType';

export async function POST(request: Request) {
  const origin = publicOrigin(request);
  const fail = (error: string) => NextResponse.redirect(new URL(`/login?error=${error}`, origin), { status: 303 });

  const form = await request.formData();
  const token_hash = String(form.get('token_hash') ?? '');
  const type = String(form.get('type') ?? '');
  if (!token_hash || !isEmailOtpType(type)) return fail('invalid-link');

  const supabase = await createServerClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash, type: type as EmailOtpType });
  if (error) return fail('invalid-link');

  const { data } = await supabase.auth.getUser();
  if (!data.user) return fail('invalid-link');

  const result = await linkPlayerByEmail(createAdminClient(), data.user);
  if (!result.ok) {
    await supabase.auth.signOut();
    return fail(result.reason);
  }
  return NextResponse.redirect(new URL('/', origin), { status: 303 });
}
