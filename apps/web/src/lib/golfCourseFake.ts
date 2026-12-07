import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

/** GOLFCOURSE_FAKE=1 (e2e): answers from the saved responses in test/fixtures instead of the real API. */
const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', f), 'utf8'));

export function fakeCall(path: string): unknown {
  const goose = read('golfcourseapi-goose.json').course;
  const cherokee = read('golfcourseapi-course.json').course;
  // A made-up course (the course library test): Cherokee's scorecard under another name.
  const hidden = read('golfcourseapi-hidden-creek.json').course;
  const summary = (c: { tees: { male: unknown[]; female: unknown[] } }) => ({ ...c, tees: { male: c.tees.male.length, female: c.tees.female.length } });
  const summaries = [...read('golfcourseapi-search.json').courses, summary(goose), summary(hidden)];
  const q = /search_query=([^&]*)/.exec(path);
  if (q) {
    const words = decodeURIComponent(q[1]!).toLowerCase().split(/\s+/).filter(Boolean);
    return { courses: summaries.filter((c: { club_name: string; course_name: string }) => words.every((w) => `${c.club_name} ${c.course_name}`.toLowerCase().includes(w))) };
  }
  const id = decodeURIComponent(path.split('/').pop() ?? '');
  if (id === goose.id) return { course: goose };
  if (id === cherokee.id) return { course: cherokee };
  if (id === hidden.id) return { course: hidden };
  throw new ActionError(ACT.lookupNotFound, 'That course was not found.');
}
