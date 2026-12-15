// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GroupView } from '@/actions/scorecard';

const h = vi.hoisted(() => ({ openGroup: vi.fn(), saveScores: vi.fn(), claimScorer: vi.fn(), takeOverScoring: vi.fn() }));
const s = vi.hoisted(() => ({ signCard: vi.fn() }));
vi.mock('@/actions/scorecard', () => h);
vi.mock('@/actions/signing', () => s);

import Scorecard from '@/app/c/[code]/Scorecard';

const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: i === 0 ? 5 : 4, strokeIndex: i + 1 }));
const empty = () => Array<number | null>(18).fill(null);
const at = (min: number) => new Date(Date.UTC(2026, 10, 1, 15, min)).toISOString();
const view = (over: Partial<GroupView> = {}): GroupView => ({
  asOf: at(0),
  groupId: 'g',
  locked: false,
  isScorerDevice: true,
  hasScorerDevice: true,
  scorerPlayerId: 'a',
  players: [
    { id: 'a', name: 'Alex Turner', playingHandicap: 0 },
    { id: 'b', name: 'Blake Morgan', playingHandicap: 2 },
  ],
  holes,
  scores: { a: empty(), b: empty() },
  kind: 'match',
  handicapMode: 'net',
  matchStrokes: 'full',
  startHole: 1,
  eventName: 'Spring Opener',
  roundNumber: 1,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});
afterEach(cleanup);

const live = (v: GroupView) => ({ ok: true as const, data: v });

/** Draws a zig-zag on the signature pad (jsdom has no layout, so the box gets a fixed size). */
function drawSignature(name: string) {
  const svg = screen.getByRole('img', { name: `Signature of ${name}: empty` }) as unknown as SVGSVGElement & { setPointerCapture: () => void };
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 200, right: 600, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
  svg.setPointerCapture = () => {};
  fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 1 });
  for (let i = 1; i <= 10; i++) fireEvent.pointerMove(svg, { clientX: 10 + i * 30, clientY: 10 + (i % 2) * 60, pointerId: 1 });
  fireEvent.pointerUp(svg, { pointerId: 1 });
}

describe('Scorecard', () => {
  it('first tap sets par, then +/- adjusts; entries queue, save, and the queue drains', async () => {
    h.openGroup.mockResolvedValue(live(view()));
    let release!: (v: unknown) => void;
    h.saveScores.mockImplementation(() => new Promise((r) => (release = r)));
    render(<Scorecard code="ABC234" initial={view()} />);
    await waitFor(() => expect(h.openGroup).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    expect((screen.getByLabelText('Alex Turner gross') as HTMLInputElement).value).toBe('5'); // par 5
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner minus one' }));
    expect((screen.getByLabelText('Alex Turner gross') as HTMLInputElement).value).toBe('4');
    expect(screen.getByRole('status').textContent).toMatch(/Waiting for signal \(1\)/);
    expect(JSON.parse(localStorage.getItem('hgt_queue_ABC234')!)).toEqual([
      expect.objectContaining({ playerId: 'a', hole: 1, gross: 4 }),
    ]);
    await waitFor(() => expect(h.saveScores).toHaveBeenCalledWith('ABC234', expect.any(Array)));
    // resolve every send (first flight and the follow-up carrying the newest value)
    h.saveScores.mockResolvedValue({ ok: true, data: { accepted: 1, rejected: [] } });
    await act(async () => release({ ok: true, data: { accepted: 1, rejected: [] } }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    expect(localStorage.getItem('hgt_queue_ABC234')).toBeNull();
    const sent = h.saveScores.mock.calls.flatMap((c) => c[1] as { gross: number }[]);
    expect(sent.at(-1)).toMatchObject({ gross: 4 });
  });

  it('shows a plus handicap as +1, not -1', async () => {
    const v = view({ players: [{ id: 'a', name: 'Alex Turner', playingHandicap: -1 }, { id: 'b', name: 'Blake Morgan', playingHandicap: 12 }] });
    h.openGroup.mockResolvedValue(live(v));
    render(<Scorecard code="ABC234" initial={v} />);
    expect(screen.getByText(/HCP \+1 ·/)).toBeTruthy();
    expect(screen.getByText(/HCP 12 ·/)).toBeTruthy();
    expect(screen.queryByText(/HCP -1/)).toBeNull();
  });

  it('shows how many scores the server refused', async () => {
    h.openGroup.mockResolvedValue(live(view()));
    h.saveScores.mockResolvedValue({ ok: true, data: { accepted: 0, rejected: [{ playerId: 'a', hole: 1, reason: 'bad_hole' }] } });
    render(<Scorecard code="ABC234" initial={view()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/1 score was refused/);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
  });

  it('lists the refused score and keeps it until the scorer taps OK', async () => {
    h.openGroup.mockResolvedValue(live(view()));
    h.saveScores.mockResolvedValue({ ok: true, data: { accepted: 0, rejected: [{ playerId: 'a', hole: 1, reason: 'bad_hole' }] } });
    render(<Scorecard code="ABC234" initial={view()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    const box = await screen.findByTestId('refused-scores');
    expect(box.textContent).toMatch(/Hole 1 · Alex Turner: 5/);
    fireEvent.click(screen.getByRole('button', { name: 'OK, I checked' }));
    await waitFor(() => expect(screen.queryByTestId('refused-scores')).toBeNull());
  });

  it('warns when the phone cannot save scores, and still sends them', async () => {
    h.openGroup.mockResolvedValue(live(view()));
    h.saveScores.mockImplementation(() => new Promise(() => {})); // no signal
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    try {
      render(<Scorecard code="ABC234" initial={view()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
      expect((await screen.findByTestId('not-on-phone')).textContent).toMatch(/could not save 1 score/);
      await waitFor(() => expect(h.saveScores).toHaveBeenCalledWith('ABC234', [expect.objectContaining({ playerId: 'a', hole: 1, gross: 5 })]));
    } finally {
      spy.mockRestore();
    }
  });

  it('sends the revision this phone saw with each edit (0097)', async () => {
    const v = view({ scores: { a: [4, ...empty().slice(1)], b: empty() }, revisions: { a: [3, ...empty().slice(1)], b: empty() } });
    h.openGroup.mockResolvedValue(live(v));
    h.saveScores.mockResolvedValue({ ok: true, data: { accepted: 1, rejected: [], applied: [{ playerId: 'a', hole: 1, gross: 5, revision: 4 }], superseded: [] } });
    render(<Scorecard code="ABC234" initial={v} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    await waitFor(() => expect(h.saveScores).toHaveBeenCalledWith('ABC234', [expect.objectContaining({ playerId: 'a', hole: 1, gross: 5, baseRevision: 3 })]));
    fireEvent.click(screen.getByRole('button', { name: 'Blake Morgan plus one' }));
    await waitFor(() => expect(h.saveScores).toHaveBeenCalledWith('ABC234', [expect.objectContaining({ playerId: 'b', hole: 1, baseRevision: 0 })]));
    // The answer taught it revision 4 for Alex's hole 1.
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    await waitFor(() => expect(h.saveScores).toHaveBeenLastCalledWith('ABC234', [expect.objectContaining({ playerId: 'a', gross: 6, baseRevision: 4 })]));
  });

  it('shows the commissioner\'s correction on the card until OK', async () => {
    const v = view({ scores: { a: [6, ...empty().slice(1)], b: empty() }, corrections: [{ playerId: 'a', hole: 1, gross: 6, revision: 5 }] });
    h.openGroup.mockResolvedValue(live(v));
    render(<Scorecard code="ABC234" initial={v} />);
    expect((await screen.findByTestId('corrections')).textContent).toMatch(/Hole 1 for Alex Turner corrected to 6 by the commissioner/);
    fireEvent.click(screen.getByRole('button', { name: 'OK, got it' }));
    await waitFor(() => expect(screen.queryByTestId('corrections')).toBeNull());
    cleanup();
    render(<Scorecard code="ABC234" initial={v} />); // seen on this phone: not again
    await waitFor(() => expect(h.openGroup).toHaveBeenCalled());
    expect(screen.queryByTestId('corrections')).toBeNull();
  });

  it('a score the server kept instead of ours re-reads the card', async () => {
    const v = view({ revisions: { a: empty(), b: empty() } });
    h.openGroup.mockResolvedValue(live(v));
    h.saveScores.mockResolvedValue({ ok: true, data: { accepted: 0, rejected: [], applied: [], superseded: [{ playerId: 'a', hole: 1, gross: 3, revision: 2, by: 'commissioner' }] } });
    render(<Scorecard code="ABC234" initial={v} />);
    await waitFor(() => expect(h.openGroup).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    await waitFor(() => expect(h.openGroup).toHaveBeenCalledTimes(2));
  });

  it('a scorer whose card gets locked re-reads the group and turns read-only (by code, not text)', async () => {
    h.openGroup.mockResolvedValueOnce(live(view()));
    h.saveScores.mockResolvedValue({ ok: false, code: 'locked', error: 'anything' });
    render(<Scorecard code="ABC234" initial={view()} />);
    await waitFor(() => expect(h.openGroup).toHaveBeenCalledTimes(1));
    h.openGroup.mockResolvedValue(live(view({ locked: true })));
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /plus one/ })).toBeNull());
    expect(screen.getByRole('status').textContent).toBe('Card is signed');
  });

  it('offline reload: the NEWER cached view renders over the stale HTML render, and is not overwritten', async () => {
    const newer = { a: empty(), b: empty() };
    newer.a[0] = 4;
    newer.b[0] = 5; // hole 1 already synced before the reload
    localStorage.setItem(
      'hgt_view_ABC234',
      JSON.stringify({ view: view({ asOf: at(30), eventName: 'Cached Opener', scores: newer }) }),
    );
    h.openGroup.mockRejectedValue(new TypeError('Failed to fetch'));
    h.saveScores.mockRejectedValue(new TypeError('Failed to fetch'));
    // The page HTML (from the service worker cache) carries an older render with no scores.
    render(<Scorecard code="ABC234" initial={view({ asOf: at(10), eventName: 'Stale Opener' })} />);
    expect(await screen.findByRole('heading', { name: 'Cached Opener' })).toBeTruthy();
    expect(await screen.findByText(/No signal/)).toBeTruthy();
    expect(screen.queryByText('Stale Opener')).toBeNull();
    // Synced scores are shown, not blank, and the card resumes at the first open hole.
    expect(screen.getByRole('heading', { name: 'Hole 2' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '← Prev' }));
    expect((screen.getByLabelText('Alex Turner gross') as HTMLInputElement).value).toBe('4');
    expect((screen.getByLabelText('Blake Morgan gross') as HTMLInputElement).value).toBe('5');
    // The cache still holds the newer view.
    const cached = JSON.parse(localStorage.getItem('hgt_view_ABC234')!).view as GroupView;
    expect(cached).toMatchObject({ asOf: at(30), eventName: 'Cached Opener' });
    // Scoring continues into the queue (and into the cached view).
    fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    fireEvent.click(screen.getByRole('button', { name: 'Blake Morgan plus one' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Waiting for signal \(1\)/));
    expect(JSON.parse(localStorage.getItem('hgt_queue_ABC234')!)).toHaveLength(1);
    expect((JSON.parse(localStorage.getItem('hgt_view_ABC234')!).view as GroupView).scores.b![1]).toBe(4);
  });

  it('a score on screen is never blanked by an older view from a poll', async () => {
    const scores = { a: empty(), b: empty() };
    scores.a[0] = 4;
    h.openGroup.mockResolvedValue(live(view({ asOf: at(-5) }))); // older, empty
    render(<Scorecard code="ABC234" initial={view({ asOf: at(0), scores })} />);
    await waitFor(() => expect(h.openGroup).toHaveBeenCalled());
    await act(async () => {});
    expect((screen.getByLabelText('Alex Turner gross') as HTMLInputElement).value).toBe('4');
  });

  it('shows the live match label using match strokes', async () => {
    const scores = { a: empty(), b: empty() };
    scores.a[0] = 5;
    scores.b[0] = 5; // Blake gets a stroke on SI 1
    const v = view({ scores });
    h.openGroup.mockResolvedValue(live(v));
    render(<Scorecard code="ABC234" initial={v} />);
    expect(await screen.findByText('Blake Morgan 1 UP thru 1')).toBeTruthy();
  });

  it('offers "Extra hole 19" when all square after 18 and scores it as hole 19', async () => {
    const v = view({
      players: [
        { id: 'a', name: 'Alex Turner', playingHandicap: 0 },
        { id: 'b', name: 'Blake Morgan', playingHandicap: 0 },
      ],
      scores: { a: Array(18).fill(4), b: Array(18).fill(4) },
    });
    h.openGroup.mockResolvedValue(live(v));
    h.saveScores.mockResolvedValue({ ok: true, data: { accepted: 1, rejected: [] } });
    render(<Scorecard code="ABC234" initial={v} />);
    expect(await screen.findByText('AS thru 18')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Extra hole 19' }));
    expect(screen.getByRole('heading', { name: 'Hole 19' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' })); // par of hole 1 = 5
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner minus one' })); // 4
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner minus one' })); // 3
    fireEvent.click(screen.getByRole('button', { name: 'Blake Morgan plus one' })); // 5
    expect(screen.getByText('Alex Turner wins on 19th')).toBeTruthy();
    await waitFor(() =>
      expect(h.saveScores.mock.calls.flatMap((c) => c[1] as { hole: number }[]).some((e) => e.hole === 19)).toBe(true),
    );
  });

  it('read-only device has no +/- and offers to keep score when free', async () => {
    const v = view({ isScorerDevice: false, hasScorerDevice: false, scorerPlayerId: null });
    h.openGroup.mockResolvedValue(live(v));
    render(<Scorecard code="ABC234" initial={v} />);
    expect(screen.queryByRole('button', { name: /plus one/ })).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/View only/);
    fireEvent.change(screen.getByRole('combobox', { name: 'Scorer' }), { target: { value: 'b' } });
    h.claimScorer.mockResolvedValue({ ok: false, code: 'other_device', error: 'Shown as given' });
    fireEvent.click(screen.getByRole('button', { name: 'Keep score on this phone' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Shown as given');
    expect(h.claimScorer).toHaveBeenCalledWith('ABC234', 'b');
  });

  it('a non-scorer device can take over scoring: pick name, PIN, then it re-reads and becomes the scorer', async () => {
    const v = view({ isScorerDevice: false, hasScorerDevice: true, scorerPlayerId: 'a' });
    h.openGroup.mockResolvedValue(live(v));
    h.takeOverScoring.mockResolvedValue({ ok: true, data: { scorerName: 'Blake Morgan' } });
    render(<Scorecard code="ABC234" initial={v} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take over scoring' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Your name' }), { target: { value: 'b' } });
    const pin = screen.getByLabelText('PIN for Blake Morgan');
    fireEvent.change(pin, { target: { value: '5678' } });
    h.openGroup.mockResolvedValue(live(view({ isScorerDevice: true, scorerPlayerId: 'b' })));
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(h.takeOverScoring).toHaveBeenCalledWith('ABC234', 'b', '5678'));
    expect(await screen.findByRole('button', { name: 'Alex Turner plus one' })).toBeTruthy();
  });

  it('take over branches on codes: wrong_pin and no_pin keep the form with a message', async () => {
    const v = view({ isScorerDevice: false, hasScorerDevice: true });
    h.openGroup.mockResolvedValue(live(v));
    render(<Scorecard code="ABC234" initial={v} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take over scoring' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Your name' }), { target: { value: 'b' } });
    h.takeOverScoring.mockResolvedValueOnce({ ok: false, code: 'wrong_pin', error: 'x' });
    fireEvent.change(screen.getByLabelText('PIN for Blake Morgan'), { target: { value: '1111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong PIN. Try again.');
    h.takeOverScoring.mockResolvedValueOnce({ ok: false, code: 'no_pin', error: 'x' });
    fireEvent.change(screen.getByLabelText('PIN for Blake Morgan'), { target: { value: '2222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/has no PIN yet/));
  });

  it('the old scorer phone turns read-only on not_scorer and lists its unsent scores', async () => {
    h.openGroup.mockResolvedValueOnce(live(view()));
    h.saveScores.mockResolvedValue({ ok: false, code: 'not_scorer', error: 'anything' });
    render(<Scorecard code="ABC234" initial={view()} />);
    await waitFor(() => expect(h.openGroup).toHaveBeenCalledTimes(1));
    h.openGroup.mockResolvedValue(live(view({ isScorerDevice: false, hasScorerDevice: true, scorerPlayerId: 'b' })));
    fireEvent.click(screen.getByRole('button', { name: 'Alex Turner plus one' }));
    const box = await screen.findByRole('alert', { name: 'Not sent' });
    expect(box.textContent).toMatch(/Not sent \(1\) — scoring moved to Blake Morgan/);
    expect(box.textContent).toMatch(/Alex Turner · hole 1: 5/);
    expect(screen.queryByRole('button', { name: /plus one/ })).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Not sent \(1\) · scoring moved to Blake Morgan/);
    expect(JSON.parse(localStorage.getItem('hgt_queue_ABC234')!)).toHaveLength(1); // not dropped
    fireEvent.click(screen.getByRole('button', { name: 'I have re-entered these' }));
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Not sent' })).toBeNull());
  });

  it('Next/Prev move through holes in playing order', async () => {
    h.openGroup.mockResolvedValue(live(view({ startHole: 10 })));
    render(<Scorecard code="ABC234" initial={view({ startHole: 10 })} />);
    expect(screen.getByRole('heading', { name: 'Hole 10' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    expect(screen.getByRole('heading', { name: 'Hole 11' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '← Prev' }));
    fireEvent.click(screen.getByRole('button', { name: '← Prev' }));
    expect(screen.getByRole('heading', { name: 'Hole 9' })).toBeTruthy();
  });

  describe('signing', () => {
    const decided = (over: Partial<GroupView> = {}) =>
      view({
        isScorerDevice: false,
        players: [
          { id: 'a', name: 'Alex Turner', playingHandicap: 0 },
          { id: 'b', name: 'Blake Morgan', playingHandicap: 0 },
        ],
        scores: { a: [3, ...Array(17).fill(4)], b: Array(18).fill(4) }, // Alex 1 UP
        signatures: [],
        ...over,
      });

    it('no Sign panel until the card is complete', async () => {
      h.openGroup.mockResolvedValue(live(view()));
      render(<Scorecard code="ABC234" initial={view()} />);
      await waitFor(() => expect(h.openGroup).toHaveBeenCalled());
      expect(screen.queryByRole('region', { name: 'Sign card' })).toBeNull();
    });

    it('complete card: pick your name, enter the PIN, sign; then re-reads the card', async () => {
      const v = decided();
      h.openGroup.mockResolvedValue(live(v));
      s.signCard.mockResolvedValue({ ok: true, data: { locked: false } });
      render(<Scorecard code="ABC234" initial={v} />);
      const panel = await screen.findByRole('region', { name: 'Sign card' });
      expect(panel.textContent).toMatch(/Scorer: not signed yet/);
      fireEvent.click(screen.getByRole('button', { name: 'Alex Turner (scorer)' }));
      const input = screen.getByLabelText('PIN for Alex Turner') as HTMLInputElement;
      expect(input.inputMode).toBe('numeric');
      fireEvent.change(input, { target: { value: '12a34' } });
      expect(input.value).toBe('1234');
      const calls = h.openGroup.mock.calls.length;
      expect((screen.getByRole('button', { name: 'Sign' }) as HTMLButtonElement).disabled).toBe(true);
      drawSignature('Alex Turner');
      fireEvent.click(screen.getByRole('button', { name: 'Sign' }));
      await waitFor(() => expect(s.signCard).toHaveBeenCalledWith('ABC234', 'a', '1234', 'scorer', expect.stringMatching(/^M\d/)));
      await waitFor(() => expect(h.openGroup.mock.calls.length).toBeGreaterThan(calls));
    });

    it('match: only the opponent is offered for attest; signed roles are shown', async () => {
      const v = decided({ signatures: [{ role: 'scorer', playerId: 'a', name: 'Alex Turner', signedAt: at(1) }] });
      h.openGroup.mockResolvedValue(live(v));
      render(<Scorecard code="ABC234" initial={v} />);
      const panel = await screen.findByRole('region', { name: 'Sign card' });
      expect(panel.textContent).toMatch(/Scorer: Alex Turner ✓ signed/);
      expect(screen.queryByRole('button', { name: /Alex Turner \(/ })).toBeNull();
      expect(screen.getByRole('button', { name: 'Blake Morgan (attest)' })).toBeTruthy();
    });

    it('branches on codes: wrong_pin keeps the PIN form; no_pin points to Me → PIN', async () => {
      const v = decided();
      h.openGroup.mockResolvedValue(live(v));
      s.signCard.mockResolvedValueOnce({ ok: false, code: 'wrong_pin', error: 'x' });
      s.signCard.mockResolvedValueOnce({ ok: false, code: 'no_pin', error: 'x' });
      render(<Scorecard code="ABC234" initial={v} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Blake Morgan (attest)' }));
      fireEvent.change(screen.getByLabelText('PIN for Blake Morgan'), { target: { value: '9999' } });
      drawSignature('Blake Morgan');
      fireEvent.click(screen.getByRole('button', { name: 'Sign' }));
      expect((await screen.findByRole('alert')).textContent).toMatch(/Wrong PIN/);
      fireEvent.change(screen.getByLabelText('PIN for Blake Morgan'), { target: { value: '9999' } });
      fireEvent.click(screen.getByRole('button', { name: 'Sign' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Me → PIN/));
    });

    it('locked card shows "Card signed" with both names and no score inputs', async () => {
      const v = decided({
        isScorerDevice: true,
        locked: true,
        signatures: [
          { role: 'scorer', playerId: 'a', name: 'Alex Turner', signedAt: at(1) },
          { role: 'attest', playerId: 'b', name: 'Blake Morgan', signedAt: at(2) },
        ],
      });
      h.openGroup.mockResolvedValue(live(v));
      render(<Scorecard code="ABC234" initial={v} />);
      const banner = await screen.findByRole('region', { name: 'Card signed' });
      expect(banner.textContent).toMatch(/Scorer: Alex Turner/);
      expect(banner.textContent).toMatch(/Attested: Blake Morgan/);
      expect(screen.queryByRole('button', { name: /plus one|minus one/ })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Sign card' })).toBeNull();
      expect(screen.queryByRole('combobox')).toBeNull();
    });
  });
});
