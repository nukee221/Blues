'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { deleteImportedEvent, importSquabbit, previewSquabbit, type ImportPreview, type ImportResult } from '@/actions/importSquabbit';
import type { CupSheet } from '@/lib/teamCup';

type Season = { id: string; year: number };
const TYPES: [string, string][] = [['regular', 'Regular'], ['major', 'Major'], ['championship', 'Season Championship'], ['match_play', 'Match play'], ['ryder_cup', 'Ryder Cup']];
const guessType = (title: string) => (/champion/i.test(title) ? 'championship' : /masters|open/i.test(title) ? 'major' : 'regular');
const guessSeason = (date: string | null, seasons: Season[]) => seasons.find((s) => date?.startsWith(String(s.year)))?.id ?? seasons[0]?.id ?? '';

/** Upload a Squabbit tournament CSV, check the preview (players matched to the roster), import. */
export default function ImportSquabbit({ seasons }: { seasons: Season[] }) {
  const router = useRouter();
  const [csv, setCsv] = useState('');
  const [pv, setPv] = useState<ImportPreview | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [seasonId, setSeasonId] = useState('');
  const [eventType, setEventType] = useState('regular');
  const [teamPoints, setTeamPoints] = useState<'full' | 'average' | 'winners_share'>('full');
  const [guests, setGuests] = useState<string[]>([]);
  const [order, setOrder] = useState<'app' | 'squabbit' | 'list'>('app');
  const [places, setPlaces] = useState('');
  const [double, setDouble] = useState(false);
  const [noPoints, setNoPoints] = useState(false);
  const [both, setBoth] = useState(false);
  const [indList, setIndList] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'file' | 'sheet'>('file');
  const [sheet, setSheet] = useState<CupSheet>({ title: 'Hackers Cup', date: null, teams: [{ name: 'Blue', score: null, players: '' }, { name: 'Red', score: null, players: '' }] });
  const [usedSheet, setUsedSheet] = useState<CupSheet | null>(null);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [cupWin, setCupWin] = useState('150');
  const [cupLose, setCupLose] = useState('50');
  const [done, setDone] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();

  const preview = (text: string, sh: CupSheet | null) => {
    setError(null); setPv(null); setDone(null);
    setCsv(text); setUsedSheet(sh);
    start(async () => {
        const r = await previewSquabbit(text, sh ?? undefined);
        if (!r.ok) return setError(r.error);
        setScores(Object.fromEntries((r.data.kind === 'cup' ? r.data.teams ?? [] : []).map((t) => [t.name, t.total])));
        setPv(r.data);
        setNames(Object.fromEntries(r.data.people.map((p) => [p.csvName, p.suggestion?.id ?? 'new'])));
        setGuests([]);
        setOrder('app');
        setSeasonId(guessSeason(r.data.date, seasons));
        setEventType(guessType(r.data.title));
        setNoPoints(guessType(r.data.title) === 'championship');
        setDouble(false); setBoth(false); setIndList(''); setPlaces('');
    });
  };
  const pick = (file: File | undefined) => {
    if (file) file.text().then((text) => preview(text, null));
  };
  const run = () => {
    setError(null);
    start(async () => {
      const cupScores = Object.fromEntries(Object.entries(scores).filter(([, v]) => v.trim() !== '' && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
      const r = await importSquabbit({ ...(usedSheet ? { sheet: usedSheet } : { csv }), seasonId, eventType: eventType as never, names, teamPoints, guests, order, places, multiplier: double ? 2 : 1, noPoints, individual: both ? indList : '', cupScores, cupPoints: { win: Number(cupWin) || 0, lose: Number(cupLose) || 0 } });
      if (!r.ok) return setError(r.error);
      setDone(r.data); setPv(null);
      router.refresh();
    });
  };
  const undo = (id: string) => {
    if (!window.confirm('Remove this imported event (its cards and points)?')) return;
    start(async () => {
      const r = await deleteImportedEvent(id);
      if (!r.ok) return setError(r.error);
      setDone(null); router.refresh();
    });
  };

  const field = 'min-h-[44px] w-full rounded border px-3';
  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="Import from">
        <button type="button" aria-pressed={mode === 'file'} onClick={() => setMode('file')} className={`min-h-[44px] flex-1 rounded border px-3 font-semibold ${mode === 'file' ? 'bg-gray-900 text-white' : ''}`}>Squabbit file</button>
        <button type="button" aria-pressed={mode === 'sheet'} onClick={() => setMode('sheet')} className={`min-h-[44px] flex-1 rounded border px-3 font-semibold ${mode === 'sheet' ? 'bg-gray-900 text-white' : ''}`}>My own sheet</button>
      </div>
      {mode === 'file' ? (
        <label className="block space-y-1">
          <span className="font-semibold">Squabbit tournament export (CSV)</span>
          <input type="file" accept=".csv,text/csv" aria-label="Squabbit export file" onChange={(e) => pick(e.target.files?.[0])} className="block w-full text-sm" />
        </label>
      ) : (
        <section aria-label="My own sheet" className="space-y-2 rounded border p-3">
          <div className="flex gap-4 text-sm" role="radiogroup" aria-label="Sheet kind">
            <label className="flex min-h-[40px] items-center gap-2"><input type="radio" name="sheet-kind" checked={sheet.kind !== 'places'} onChange={() => setSheet({ ...sheet, kind: 'cup' })} className="h-5 w-5" /> Team cup</label>
            <label className="flex min-h-[40px] items-center gap-2"><input type="radio" name="sheet-kind" checked={sheet.kind === 'places'} onChange={() => setSheet({ ...sheet, kind: 'places', title: sheet.title === 'Hackers Cup' ? '' : sheet.title })} className="h-5 w-5" /> Places only</label>
          </div>
          <p className="text-sm text-gray-600">{sheet.kind === 'places' ? 'An event with no Squabbit file (e.g. the 2023 Masters): one player a line, the place and the name, like "1st Josh Uberroth" or "T3 Matt Bowen". NA lines get no points.' : 'A past Hackers Cup from your score sheet: the two teams, their players and the final score. With no score, list the winning team first.'}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm">Event name
              <input value={sheet.title} onChange={(e) => setSheet({ ...sheet, title: e.target.value })} className={field} aria-label="Event name" />
            </label>
            <label className="block text-sm">Date
              <input type="date" value={sheet.date ?? ''} onChange={(e) => setSheet({ ...sheet, date: e.target.value || null })} className={field} aria-label="Date" />
            </label>
          </div>
          {sheet.kind === 'places' && (
            <textarea value={sheet.places ?? ''} rows={10} onChange={(e) => setSheet({ ...sheet, places: e.target.value })} placeholder={'1st Josh Uberroth\n2nd Zach Gruman\nT3 Matt Bowen\nT3 Shannon Hagarty'} className="w-full rounded border p-2 font-mono text-sm" aria-label="Places" />
          )}
          {sheet.kind !== 'places' && sheet.teams.map((t, k) => (
            <fieldset key={k} className="space-y-1">
              <legend className="text-sm font-semibold">Team {k + 1}</legend>
              <div className="grid grid-cols-2 gap-2">
                <input value={t.name} onChange={(e) => setSheet({ ...sheet, teams: sheet.teams.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)) })} className={field} aria-label={`Team ${k + 1} name`} />
                <input inputMode="decimal" value={t.score ?? ''} placeholder="Score" onChange={(e) => setSheet({ ...sheet, teams: sheet.teams.map((x, j) => (j === k ? { ...x, score: e.target.value.trim() === '' || !Number.isFinite(Number(e.target.value)) ? null : Number(e.target.value) } : x)) })} className={field} aria-label={`Team ${k + 1} score`} />
              </div>
              <textarea value={t.players} rows={3} placeholder="Players, separated by commas or one per line" onChange={(e) => setSheet({ ...sheet, teams: sheet.teams.map((x, j) => (j === k ? { ...x, players: e.target.value } : x)) })} className="w-full rounded border p-2" aria-label={`Team ${k + 1} players`} />
            </fieldset>
          ))}
          <button type="button" disabled={pending} onClick={() => preview('', sheet)} className="min-h-[44px] w-full rounded border font-semibold">Check the players</button>
        </section>
      )}
      {pending && <p role="status" className="text-sm text-gray-600">Working…</p>}
      {error && <p role="alert" className="rounded bg-red-50 p-3 font-semibold text-red-800">{error}</p>}

      {pv && (
        <section aria-label="Preview" className="space-y-3 rounded border p-3">
          <h2 className="text-lg font-bold">{pv.title}</h2>
          {pv.kind === 'stroke' && <p className="text-sm text-gray-700">{pv.date ?? 'No date'} · {pv.formats.join(', ') || 'no results table'} · {pv.mode === 'net' ? 'Net' : 'Gross'} · {pv.rounds.length} round{pv.rounds.length === 1 ? '' : 's'}</p>}
          {pv.kind !== 'stroke' && <p className="text-sm text-gray-700">{pv.date ?? 'No date'}</p>}
          <p className="text-sm font-semibold text-gray-900">{pv.plan}</p>
          <ul className={`text-sm text-gray-700 ${pv.kind === 'stroke' ? '' : 'hidden'}`}>
            {pv.rounds.map((r) => <li key={r.number}>Round {r.number}: {r.course}, {r.date ?? '–'} · {r.groups} group{r.groups === 1 ? '' : 's'}</li>)}
          </ul>
          {pv.alreadyImported && <p className="rounded bg-amber-50 p-2 text-sm font-semibold text-amber-900">An event with this name was already imported{pv.alreadyImported.season ? ` (${pv.alreadyImported.season})` : ''}. Remove it below first if you mean to import it again.</p>}
          {!pv.supported ? (
            <p className="rounded bg-amber-50 p-2 font-semibold text-amber-900">Not yet: {pv.why}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-sm">Season
                  <select value={seasonId} onChange={(e) => setSeasonId(e.target.value)} className={field} aria-label="Season">
                    {seasons.map((s) => <option key={s.id} value={s.id}>{s.year}</option>)}
                  </select>
                </label>
                <label className="block text-sm">Event type
                  <select value={eventType} onChange={(e) => setEventType(e.target.value)} className={field} aria-label="Event type">
                    {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              {pv.kind === 'cup' && pv.teams && (
                <fieldset className="space-y-2 rounded bg-gray-50 p-2">
                  <legend className="px-1 text-sm font-semibold">Final score and points</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {pv.teams.map((t) => (
                      <label key={t.name} className="block text-sm">{t.name}
                        <input inputMode="decimal" value={scores[t.name] ?? ''} onChange={(e) => setScores((x) => ({ ...x, [t.name]: e.target.value }))} className={field} aria-label={`${t.name} score`} />
                      </label>
                    ))}
                    <label className="block text-sm">Winning team&rsquo;s players get
                      <input inputMode="decimal" value={cupWin} onChange={(e) => setCupWin(e.target.value)} className={field} aria-label="Winning team points" />
                    </label>
                    <label className="block text-sm">Losing team&rsquo;s players get
                      <input inputMode="decimal" value={cupLose} onChange={(e) => setCupLose(e.target.value)} className={field} aria-label="Losing team points" />
                    </label>
                  </div>
                  <ul className="text-sm">{pv.teams.map((t) => <li key={t.name}><span className="font-semibold">{t.name}</span>: {t.members.join(', ')}</li>)}</ul>
                </fieldset>
              )}
              {!pv.teams && pv.kind === 'stroke' && (
                <fieldset className="space-y-1 text-sm">
                  <legend className="font-semibold">Finishing order</legend>
                  <label className="flex min-h-[40px] items-center gap-2"><input type="radio" name="order" checked={order === 'app'} onChange={() => setOrder('app')} className="h-5 w-5" /> The app&rsquo;s scoring of the cards</label>
                  <label className="flex min-h-[40px] items-center gap-2"><input type="radio" name="order" checked={order === 'squabbit'} onChange={() => setOrder('squabbit')} className="h-5 w-5" /> Squabbit&rsquo;s results as they were (rain-out, storm, penalty, head start)</label>
                  <label className="flex min-h-[40px] items-center gap-2"><input type="radio" name="order" checked={order === 'list'} onChange={() => setOrder('list')} className="h-5 w-5" /> Places I type in (from my own sheet)</label>
                  {order === 'list' && <textarea value={places} rows={8} onChange={(e) => setPlaces(e.target.value)} placeholder={'1st Josh Uberroth\nT2 Stephen Bonuchi\nT2 Matt Brittain'} className="w-full rounded border p-2 font-mono" aria-label="Places as typed" />}
                  {pv.oddities.length > 0 && (
                    <div className="rounded bg-amber-50 p-2 text-amber-900">
                      <p className="font-semibold">Squabbit&rsquo;s results have things the cards don&rsquo;t explain:</p>
                      <ul className="list-disc pl-5">{pv.oddities.slice(0, 8).map((o) => <li key={o}>{o}</li>)}{pv.oddities.length > 8 && <li>and {pv.oddities.length - 8} more</li>}</ul>
                      <p>Choose Squabbit&rsquo;s results if those players got points from where Squabbit put them.</p>
                    </div>
                  )}
                </fieldset>
              )}
              {pv.teams && pv.kind === 'stroke' && (
                <>
                  <label className="block text-sm">Team points
                    <select value={teamPoints} onChange={(e) => setTeamPoints(e.target.value as 'full' | 'average' | 'winners_share')} className={field} aria-label="Team points">
                      <option value="full">Each player gets the team&rsquo;s place points</option>
                      <option value="average">Players share the places the team covers</option>
                      <option value="winners_share">Winners share 1st and 2nd; other teams full points</option>
                    </select>
                  </label>
                  <h3 className="font-semibold">Teams ({pv.teams.length}), as Squabbit placed them</h3>
                  <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                    {pv.teams.map((t) => <li key={t.name}><span className="font-semibold">{t.name}</span> {t.total && <span className="text-gray-600">({t.total})</span>}: {t.members.join(' & ')}</li>)}
                  </ol>
                </>
              )}
              <fieldset className="space-y-1 rounded bg-gray-50 p-2 text-sm">
                <legend className="px-1 font-semibold">Points options</legend>
                <label className="flex min-h-[40px] items-center gap-2"><input type="checkbox" checked={double} disabled={noPoints} onChange={(e) => setDouble(e.target.checked)} className="h-5 w-5" /> Double points (the last event of the year)</label>
                {pv.teams && pv.kind === 'stroke' && (
                  <>
                    <label className="flex min-h-[40px] items-center gap-2"><input type="checkbox" checked={both} disabled={noPoints} onChange={(e) => setBoth(e.target.checked)} className="h-5 w-5" /> Individual points too, for each player&rsquo;s own score (LIV style)</label>
                    {both && <input value={indList} onChange={(e) => setIndList(e.target.value)} placeholder="Points by place: 330, 110, 90, …" className={field} aria-label="Individual points by place" />}
                  </>
                )}
                <label className="flex min-h-[40px] items-center gap-2"><input type="checkbox" checked={noPoints} onChange={(e) => setNoPoints(e.target.checked)} className="h-5 w-5" /> No season points (e.g. a Season Championship that only decided the champion)</label>
              </fieldset>
              <h3 className="font-semibold">Players ({pv.people.length})</h3>
              <p className="text-sm text-gray-600">Each Squabbit name is matched to a player on the roster. Check the ones without a match: pick the player, or keep &ldquo;Add new player (no email)&rdquo;.</p>
              <ul className="divide-y">
                {pv.people.map((p) => (
                  <li key={p.csvName} className="space-y-1 py-2">
                    <p className="flex justify-between gap-2 text-sm">
                      <span className="font-semibold">{p.csvName}</span>
                      {pv.kind === 'stroke' && <span className="text-gray-600">{p.complete}/{pv.rounds.length} rounds{p.rounds > p.complete ? ' · not finished' : ''}</span>}
                    </p>
                    <select value={names[p.csvName] ?? 'new'} onChange={(e) => setNames((n) => ({ ...n, [p.csvName]: e.target.value }))} aria-label={`${p.csvName} is`}
                      className={`${field} ${names[p.csvName] === 'new' ? 'border-amber-500' : ''}`}>
                      <option value="new">Add new player (no email)</option>
                      {pv.roster.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                    <label className="flex min-h-[36px] items-center gap-2 text-sm text-gray-700">
                      <input type="checkbox" checked={guests.includes(p.csvName)} onChange={(e) => setGuests((g) => (e.target.checked ? [...g, p.csvName] : g.filter((x) => x !== p.csvName)))} className="h-5 w-5" />
                      Guest: no season points
                    </label>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={pending || !seasonId} onClick={run} className="min-h-[48px] w-full rounded bg-green-700 font-semibold text-white disabled:opacity-50">Import {pv.title}</button>
            </>
          )}
        </section>
      )}

      {done && (
        <section aria-label="Imported" className="space-y-2 rounded border border-green-700 bg-green-50 p-3">
          <p className="font-semibold text-green-900">Imported: {done.players} players, {done.matches != null ? `${done.matches} matches` : `${done.cards} cards`}. {done.final ? 'Final, with season points.' : 'Left in progress.'}</p>
          {done.note && <p className="text-sm text-amber-900">Points not worked out yet: {done.note}</p>}
          {done.incomplete.length > 0 && <p className="text-sm text-gray-800">Cards not finished (no points for them until you set them on the points page): {done.incomplete.join('; ')}</p>}
          <div className="flex gap-3">
            <Link href={`/admin/events/${done.eventId}`} className="font-semibold text-green-800 underline">Open the event</Link>
            <button type="button" onClick={() => undo(done.eventId)} className="font-semibold text-red-700">Remove this import</button>
          </div>
        </section>
      )}
    </div>
  );
}
