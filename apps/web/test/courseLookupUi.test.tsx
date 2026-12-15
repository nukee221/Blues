// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { saveCourse, searchCourseLookup, loadCourseLookup } = vi.hoisted(() => ({
  saveCourse: vi.fn(), searchCourseLookup: vi.fn(), loadCourseLookup: vi.fn(),
}));
vi.mock('@/actions/courses', () => ({ saveCourse }));
vi.mock('@/actions/courseLookup', () => ({ searchCourseLookup, loadCourseLookup }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});

import CourseForm from '@/components/CourseForm';

const pars = [4, 4, 5, 4, 3, 5, 4, 3, 4, 5, 3, 4, 4, 5, 3, 4, 4, 4];
const sis = [18, 4, 10, 8, 16, 12, 6, 14, 2, 3, 15, 11, 7, 1, 17, 5, 13, 9];
const holes = pars.map((par, i) => ({ number: i + 1, par, strokeIndex: sis[i]! }));
const lt = (over = {}) => ({ key: 'male:Blue', name: 'Blue', rating: 71.8, slope: 140, par: 72, yards: 6410, holes, issues: [] as string[], ...over });
const found = {
  id: 'c1', clubName: 'Cherokee Ridge Country Club', courseName: 'Cherokee Ridge Country Club', city: 'Union Grove', state: 'AL',
  tees: [lt(), lt({ key: 'female:Blue', name: 'Blue (W)', rating: 77.4, slope: 139, par: 73, holes: holes.map((h, i) => (i === 0 ? { ...h, par: 5 } : h)) }),
    lt({ key: 'male:Bad', name: 'Bad', rating: 0, issues: ['Missing course rating'] })],
};
const empty = { name: '', tees: [] };
const existing = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Cherokee',
  tees: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Blue', rating: 71, slope: 138, par: 72, holes }],
};

beforeEach(() => {
  saveCourse.mockReset();
  searchCourseLookup.mockResolvedValue({ ok: true, data: [{ id: 'c1', clubName: 'Cherokee Ridge Country Club', courseName: 'Cherokee Ridge Country Club', city: 'Union Grove', state: 'AL' }] });
  loadCourseLookup.mockResolvedValue({ ok: true, data: found });
});
afterEach(cleanup);

async function searchAndPick() {
  fireEvent.change(screen.getByLabelText('Course search'), { target: { value: 'cherokee' } });
  fireEvent.click(screen.getByText('Search'));
  fireEvent.click(await screen.findByText('Cherokee Ridge Country Club', {}, { timeout: 8000 }));
  await screen.findByText('Tap a tee to add it. It is saved with the course right away.', {}, { timeout: 8000 });
  // The tee buttons stay disabled until the pick finishes (disabled={pending}); a click before then does nothing.
  await waitFor(() => expect((screen.getByText('Search') as HTMLButtonElement).disabled).toBe(false), { timeout: 8000 });
}

describe('course lookup', () => {
  it('does not call the API on render and shows the scorecard reminder', () => {
    render(<CourseForm initial={empty} />);
    expect(searchCourseLookup).not.toHaveBeenCalled();
    expect(screen.getByText(/Check against the club's scorecard before saving/)).toBeTruthy();
  });

  it('search, pick, tap a tee: it is added and the course saved at once; a second tap adds and saves the next', { timeout: 20_000 }, async () => {
    saveCourse.mockResolvedValueOnce({ ok: true, data: { id: '33333333-3333-4333-8333-333333333333', teeIds: ['44444444-4444-4444-8444-444444444444'] } }).mockResolvedValueOnce({ ok: true, data: { id: '33333333-3333-4333-8333-333333333333', teeIds: ['44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555'] } });
    render(<CourseForm initial={empty} />);
    await searchAndPick();
    expect(screen.getByText(/Needs attention: Missing course rating/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Add Blue tees'));
    await waitFor(() => expect(saveCourse).toHaveBeenCalledTimes(1));
    const first = saveCourse.mock.calls[0]![0];
    expect(first.name).toBe('Cherokee Ridge Country Club');
    expect(first.tees[0]).toMatchObject({ name: 'Blue', rating: 71.8, slope: 140, par: 72 });
    expect(first.tees[0].holes.map((h: { par: number }) => h.par)).toEqual(pars);
    expect((await screen.findByRole('status', {}, { timeout: 8000 })).textContent).toBe('Saved Cherokee Ridge Country Club (Blue)');
    // The lookup keeps its results: the next tee is one tap too, and saves onto the same course.
    expect(screen.getByLabelText('Update Blue tees')).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Add Blue (W) tees') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByLabelText('Add Blue (W) tees'));
    await waitFor(() => expect(saveCourse).toHaveBeenCalledTimes(2));
    const second = saveCourse.mock.calls[1]![0];
    expect(second.id).toBe('33333333-3333-4333-8333-333333333333');
    expect(second.tees.map((t: { name: string; id?: string }) => [t.name, t.id])).toEqual([['Blue', '44444444-4444-4444-8444-444444444444'], ['Blue (W)', undefined]]);
    expect(second.tees[1]).toMatchObject({ par: 73 });
  });

  it('a tee with issues is added but flagged', async () => {
    render(<CourseForm initial={empty} />);
    await searchAndPick();
    fireEvent.click(screen.getByLabelText('Add Bad tees'));
    expect(screen.getByText(/needs fixing before you save: Missing course rating/)).toBeTruthy();
    expect(saveCourse).not.toHaveBeenCalled(); // not saved until it is fixed
  });

  it('never overwrites a same-named tee silently; Replace numbers does, keeping the id', async () => {
    saveCourse.mockResolvedValue({ ok: true, data: { id: existing.id, teeIds: [existing.tees[0]!.id] } });
    render(<CourseForm initial={existing} />);
    await searchAndPick();
    fireEvent.click(screen.getByLabelText('Update Blue tees'));
    expect(screen.getAllByLabelText('Tee name')).toHaveLength(1);
    expect((screen.getByLabelText('Rating') as HTMLInputElement).value).toBe('71'); // untouched
    expect((screen.getByLabelText('Course name') as HTMLInputElement).value).toBe('Cherokee'); // not replaced
    fireEvent.click(screen.getByText('Replace numbers'));
    expect((screen.getByLabelText('Rating') as HTMLInputElement).value).toBe('71.8');
    fireEvent.click(screen.getByText('Save course'));
    await waitFor(() => expect(saveCourse).toHaveBeenCalledOnce());
    expect(saveCourse.mock.calls[0]![0].tees[0]).toMatchObject({ id: existing.tees[0]!.id, rating: 71.8, slope: 140 });
  });

  it('replacing numbers then hitting needs_confirm uses the existing confirm flow', async () => {
    saveCourse.mockResolvedValueOnce({ ok: false, code: 'needs_confirm', error: 'x', fields: ['Blue'] });
    render(<CourseForm initial={existing} />);
    await searchAndPick();
    fireEvent.click(screen.getByLabelText('Update Blue tees'));
    fireEvent.click(screen.getByText('Replace numbers'));
    fireEvent.click(screen.getByText('Save course'));
    await screen.findByRole('alertdialog', {}, { timeout: 8000 });
  });

  it('shows a lookup error (not set up) without breaking the form', async () => {
    searchCourseLookup.mockResolvedValue({ ok: false, code: 'lookup_not_configured', error: 'Course lookup is not set up.' });
    render(<CourseForm initial={empty} />);
    fireEvent.change(screen.getByLabelText('Course search'), { target: { value: 'cher' } });
    fireEvent.click(screen.getByText('Search'));
    await screen.findByText('Course lookup is not set up.', {}, { timeout: 8000 });
    expect(screen.getByText('Save course')).toBeTruthy();
  });
});
