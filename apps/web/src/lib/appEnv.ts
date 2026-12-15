/**
 * The test site (mobile readiness step 2, 2026-12-15). APP_ENV=staging marks a copy of the site that runs on its own
 * free Supabase project with made-up players: it never sends real email or phone notifications, shows a banner, is
 * not indexed, and refuses to run if it is pointed at the production database (PROD_SUPABASE_REF, a public id).
 */
export function isStaging(): boolean {
  return process.env.APP_ENV === 'staging';
}

export function assertNotProductionData(): void {
  if (!isStaging()) return;
  const ref = (process.env.PROD_SUPABASE_REF ?? '').trim();
  if (!ref) throw new Error('Test site: set PROD_SUPABASE_REF so it can check it is not using the production database');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  if (url.includes(ref)) throw new Error('Test site is pointed at the production database: refusing to run');
}

/**
 * Reviewer finding 5 (2026-12-16): the test site must run revision-based scoring (migration 0097). Production keeps
 * the quiet fallback so scoring never stops if code ships before the migration; the test site stops loudly instead,
 * so a test can never pass on the old rule by mistake.
 */
export function requireRevisionsOnStaging(): void {
  if (isStaging()) throw new Error('Test site database is missing migration 0097 (score revisions). Apply it before testing scoring.');
}
