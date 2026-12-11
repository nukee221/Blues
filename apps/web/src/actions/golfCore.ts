'use server';
import { z } from 'zod';
import { requireCommissioner } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ActionError, toResult, type ActionResult } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';
import { golfCoreCourse } from '@/lib/golfCore';
import { canAdd, diffTee, gcTeeName, oldImportName, sameTeeName } from '@/lib/golfCoreParse';
import { storedTees } from '@/lib/golfCoreServer';
import { coursesChanged } from '@/lib/remember';

/**
 * Commissioner: apply what was ticked on the GolfCore review screen. Rechecked here against a fresh read of GolfCore
 * and of the tees: a protected tee only gets missing yards; par and stroke index change only when ticked on a tee no
 * round depends on; a new tee needs a full GolfCore card. One audit row.
 */
const uuid = z.string().uuid();
const inputSchema = z.object({
  courseId: uuid,
  slug: z.string().regex(/^[a-z0-9-]{2,120}$/),
  link: z.boolean(),
  updates: z.array(z.object({
    teeId: uuid, gcKey: z.string().max(300),
    rating: z.boolean(), slope: z.boolean(), yards: z.boolean(), fillYards: z.boolean(), changeYards: z.boolean(), parSi: z.boolean(),
  })).max(40),
  adds: z.array(z.object({ gcKey: z.string().max(300) })).max(40),
});

const okYards = (y: number | null, lo: number, hi: number) => y !== null && Number.isInteger(y) && y >= lo && y <= hi;

export async function applyGolfCore(input: unknown): Promise<ActionResult<{ changed: number }>> {
  const { player } = await requireCommissioner();
  return toResult(async () => {
    const s = inputSchema.parse(input);
    const admin = createAdminClient();
    const { data: course } = await admin.from('courses').select('id, name').eq('id', s.courseId).maybeSingle();
    if (!course) throw new ActionError(ACT.notFound, 'Course not found');
    const gc = await golfCoreCourse(s.slug);
    const tees = await storedTees(admin, s.courseId);
    const gcOf = (k: string) => { const t = gc.tees.find((x) => x.key === k); if (!t) throw new ActionError(ACT.invalid, 'GolfCore changed; open the review again'); return t; };
    const log: unknown[] = [];
    let changed = 0;

    for (const u of s.updates) {
      const st = tees.find((t) => t.id === u.teeId);
      if (!st) throw new ActionError(ACT.invalid, 'That tee is not on this course');
      const d = diffTee(st, gcOf(u.gcKey));
      if (st.protectedBy && (u.rating || u.slope || u.parSi || u.changeYards)) throw new ActionError(ACT.invalid, `${st.name} is protected (${st.protectedBy}): only missing yards can be filled`);
      const teeRow: Record<string, number> = {};
      if (u.rating && d.rating) teeRow.rating = d.gc.rating!;
      if (u.slope && d.slope) teeRow.slope = d.gc.slope!;
      if ((u.yards || u.fillYards) && d.yards && okYards(d.gc.yards, 500, 9000) && (st.yards === null || !st.protectedBy)) teeRow.yards = d.gc.yards!;
      if (u.parSi && d.parSi.length) {
        const par = d.gc.holes.reduce((a, h) => a + (h.par ?? 0), 0);
        if (d.gc.holes.length === st.holes.length && par > 0) teeRow.par = par;
      }
      if (Object.keys(teeRow).length) {
        const { error } = await admin.from('tees').update(teeRow).eq('id', st.id);
        if (error) throw new Error(error.message);
      }
      const holeChanges: { number: number; par?: number; stroke_index?: number; yards?: number }[] = [];
      for (const h of d.holes) {
        const row: { par?: number; stroke_index?: number; yards?: number } = {};
        if (u.fillYards && d.fillYards.includes(h.number) && okYards(h.yards[1], 30, 800)) row.yards = h.yards[1]!;
        if (u.changeYards && d.changeYards.includes(h.number) && okYards(h.yards[1], 30, 800)) row.yards = h.yards[1]!;
        if (u.parSi && d.parSi.includes(h.number) && h.par[1] !== null && h.si[1] !== null) { row.par = h.par[1]; row.stroke_index = h.si[1]; }
        if (Object.keys(row).length) holeChanges.push({ number: h.number, ...row });
      }
      for (const h of holeChanges) {
        const { number, ...row } = h;
        const { error } = await admin.from('holes').update(row).eq('tee_id', st.id).eq('number', number);
        if (error) throw new Error(error.message);
      }
      if (Object.keys(teeRow).length || holeChanges.length) {
        changed++;
        log.push({ tee: st.id, name: st.name, before: { rating: st.rating, slope: st.slope, par: st.par, yards: st.yards }, tee_row: teeRow, holes: holeChanges });
      }
    }

    for (const a of s.adds) {
      const t = gcOf(a.gcKey);
      const why = canAdd(t);
      if (why) throw new ActionError(ACT.invalid, `${gcTeeName(t)}: ${why}`);
      const name = gcTeeName(t);
      const clash = tees.find((x) => sameTeeName(x.name, name));
      if (clash) {
        // The old tee keeps every past round; only its name changes, so players pick the new one from now on.
        const renamed = oldImportName(clash.name, tees.map((x) => x.name));
        const { error } = await admin.from('tees').update({ name: renamed }).eq('id', clash.id);
        if (error) throw new Error(error.message);
        clash.name = renamed;
      }
      const par = t.holes.reduce((x, h) => x + h.par!, 0);
      const { data: tee, error } = await admin.from('tees').insert({
        course_id: s.courseId, name, rating: t.rating!, slope: t.slope!, par, yards: okYards(t.yards, 500, 9000) ? t.yards : null,
      }).select('id').single();
      if (error || !tee) throw new Error(error?.message ?? 'Could not add the tee');
      const { error: he } = await admin.from('holes').insert(t.holes.map((h) => ({ tee_id: tee.id, number: h.number, par: h.par!, stroke_index: h.si!, yards: okYards(h.yards, 30, 800) ? h.yards : null })));
      if (he) { await admin.from('tees').delete().eq('id', tee.id); throw new Error(he.message); }
      changed++;
      log.push({ added: tee.id, name, renamed_old: clash?.id ?? null });
    }

    if (s.link) {
      // Before 0087 the columns are missing: the data is still saved, only the credit link waits.
      await admin.from('courses').update({ golfcore_slug: gc.slug, golfcore_url: gc.url }).eq('id', s.courseId);
    }
    const { error: ae } = await admin.from('audit_log').insert({
      actor_player_id: player.id, entity: 'course', entity_id: s.courseId, before: null,
      after: { action: 'golfcore_import', slug: gc.slug, url: gc.url, changes: log },
    });
    if (ae) throw new Error(ae.message);
    coursesChanged();
    return { changed };
  });
}
