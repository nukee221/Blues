import { notFound } from 'next/navigation';
import { requireCommissioner } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import Link from 'next/link';
import CourseForm, { type CourseFormValue } from '@/components/CourseForm';

export const dynamic = 'force-dynamic';

export default async function EditCoursePage({ params }: { params: Promise<{ id: string }> }) {
  await requireCommissioner();
  const { id } = await params;
  if (id === 'new') return <CourseForm initial={{ name: '', tees: [] }} />;

  const supabase = await createServerClient();
  const { data: course } = await supabase
    .from('courses')
    .select('id, name, tees(id, name, rating, slope, par, holes(number, par, stroke_index))')
    .eq('id', id)
    .maybeSingle();
  if (!course) notFound();

  const initial: CourseFormValue = {
    id: course.id,
    name: course.name,
    tees: course.tees.map((t) => ({
      id: t.id,
      name: t.name,
      rating: Number(t.rating),
      slope: t.slope,
      par: t.par,
      holes: [...t.holes]
        .sort((a, b) => a.number - b.number)
        .map((h) => ({ number: h.number, par: h.par, strokeIndex: h.stroke_index })),
    })),
  };
  return (
    <div className="space-y-4">
      <Link href={`/admin/courses/${id}/map`} className="flex min-h-[44px] items-center rounded border-2 border-green-800 px-3 font-semibold text-green-800">
        Course map: tees, greens and elevation
      </Link>
      <CourseForm initial={initial} />
    </div>
  );
}
