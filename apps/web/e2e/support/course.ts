import type { Page } from '@playwright/test';

/** Start a round: find a course by name in the course finder and choose it. */
export async function chooseCourse(p: Page, name: string) {
  await p.getByLabel('Find a course').fill(name);
  await p.getByRole('list', { name: 'Courses' }).getByRole('button', { name, exact: true }).click();
}
