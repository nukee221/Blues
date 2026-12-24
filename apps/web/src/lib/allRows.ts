/** Ids in lists short enough that every score of each one fits in a single read (50 cards × 18 holes = 900 of 1000 rows). */
export const chunks = <T,>(xs: T[], n = 50) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Supabase returns at most 1000 rows per request: read `page(from, to)` until a short page. */
export async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  size = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < size) return out;
  }
}
