/**
 * Places typed in from the commissioner's sheets (Batch 4 step 6d), one player a line: "1st Josh Uberroth",
 * "T3 Matt Bowen", "Zach Gruman 2nd", "3. Name", or "Name, T11". "NA" (or no place) gives no points and is skipped.
 * Ties are players on the same place. Pure.
 */
export type TypedPlace = { name: string; position: number };

const PLACE = /^(?:T\s*)?(\d{1,3})(?:st|nd|rd|th)?\.?$/i;

export function parsePlaces(text: string): { places: TypedPlace[]; skipped: string[]; bad: string[] } {
  const places: TypedPlace[] = [];
  const skipped: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line) continue;
    // First or last token is the place.
    const tokens = line.split(/[ ,\t]+/);
    const first = tokens[0]!, last = tokens[tokens.length - 1]!;
    const na = (t: string) => /^(na|n\/a|-|dnp|wd)$/i.test(t);
    if (na(first) || na(last)) { skipped.push(line.replace(/^(na|n\/a|-|dnp|wd)[ ,]*|[ ,]*(na|n\/a|-|dnp|wd)$/gi, '').trim()); continue; }
    let pos: number | null = null;
    let name = '';
    if (PLACE.test(first) && tokens.length > 1) { pos = Number(first.match(PLACE)![1]); name = tokens.slice(1).join(' '); }
    else if (PLACE.test(last) && tokens.length > 1) { pos = Number(last.match(PLACE)![1]); name = tokens.slice(0, -1).join(' '); }
    name = name.replace(/^[,.\s]+|[,.\s]+$/g, '');
    if (!pos || pos < 1 || !name) { bad.push(line); continue; }
    places.push({ name, position: pos });
  }
  return { places, skipped, bad };
}
