# GPS yardages plan: front, middle and back of the green (for Claude)

Builder, 2026-12-08. Design note only: no code or migration changed. Goal (Stephen): GPS like TheGrint or 18Birdies,
showing where you are on the hole and live yards to the front, middle and back of the green.

## TL;DR: the player side is mostly built; the data is missing

Batch 7 step 7 (migration 0078) already built the front/back math, the satellite hole map with big labelled
Front/Middle/Back numbers, and live GPS. But on live (checked read-only today) **`course_features` has 0 rows on
every course**, and only **Goose Pond – Lake** has tee/green points (18 + 18). **Cherokee** has a map centre but
0 points and 0 outlines, so no GPS shows there. The work left is (1) getting a green outline and tee point onto each
hole, Cherokee first, and (2) small phone polish.

## What exists today

| Piece | Files | Notes |
|---|---|---|
| Course map admin | `app/admin/courses/[id]/map/page.tsx`, `components/CourseMapEditor.tsx` (Leaflet, USGS imagery), `actions/courseMap.ts setCoursePoint` | Pick a hole and Tee / Green / Front / Back, tap to place; USGS elevation saved. Has "Bring in outlines from OpenStreetMap". |
| Points | `course_points` (0060, 0078) | PK (course_id, hole, kind); kind tee/green/front/back. |
| Outlines | `course_features` (0078) | kind green/bunker/water, `ring` jsonb ([lat, lon]…), `osm_way`, `source` osm/admin. **No hole column.** |
| OSM import | `actions/holeMap.ts importCourseFeatures`, `lib/holeMap.ts overpassQuery/parseOverpass` | Closed ways tagged golf=green/bunker/water within 1,800 m; replaces the course's `source='osm'` rows. **Ignores `golf=hole` lines.** |
| Hole matching | `lib/courseGeo.ts courseGeoForTee`, `lib/holeMap.ts holeFeatures` | At view time: the green outline holding the hole's green point, else the nearest within 35 m. |
| Front/back | `lib/holeMap.ts greenDepth`, `components/HoleMap.tsx greenYards` | greenDepth is exactly Stephen's approach (see Math). greenYards: outline first, else hand-placed front/back points, else Middle only. |
| Scorecard GPS | `components/HoleGps.tsx` (tour `Scorecard.tsx`, everyday `CasualCard.tsx`) | `watchPosition` high accuracy, on/off remembered (`hgt_gps`), big middle yards, "Front · Back" line, plays-like, "±N yds", blocked-location message, "Hole map" button. |
| Hole map | `components/HoleMap.tsx` | USGS NAIP satellite, tee at bottom, player dot, green outline, 50-yd rings, tap-to-measure, hazard reach/carry, big **Front / Middle / Back** tiles. |

## Cherokee: OSM already has the hole positions

Checked today via Overpass around Cherokee's centre (34.421973, -86.565594):

- **19 `golf=green` polygons**: 18 hole greens plus one extra (way 1180088173, ~64 m from hole 9's green, likely practice).
- **18 `golf=hole` lines with `ref` 1–18 and `par`.** Each line's **end** lies inside a different green; each line's
  **start** lies inside a `golf=tee` polygon.

So Cherokee needs **no manual 36-tap placement** if the import learns to read hole lines. (Earlier research in HANDOFF,
"Batch 7 findings": Hampton Cove Highlands/River and The Ledges also have numbered hole lines; Goose Pond – Plantation
and Huntsville CC have no greens in OSM.)

## 1. Green outlines per hole

Keep one tee and one green (middle) point per hole in `course_points`; keep outlines in `course_features`. Sources, best first:

1. **OSM hole lines (Cherokee).** Add `way["golf"="hole"]` to `overpassQuery`. Per hole: tee = line start, green
   middle = line end (or the centre of the green it ends in), outline = that green. Show a preview ("18 tees, 18 greens,
   18 outlines") for the commissioner to confirm; **only fill empty holes** so hand-placed points stay. Elevations via
   existing `fillElevations`.
2. **Existing view-time match** once tee/green points exist (Goose Pond – Lake just needs the OSM import run).
3. **Assign by hand:** tap an imported green on the Course map and choose its hole (fixes extras like practice greens,
   The Ledges' 23 greens).
4. **Trace green (new tool)** where OSM has nothing: choose a hole, "Trace green", tap around the green's edge on the
   USGS satellite image (~1 minute a hole), drag vertices to edit, delete a vertex, Save/Cancel. Save as
   `source='admin'`; an admin outline beats an OSM one for the same hole. OSM re-import only deletes `source='osm'`, so
   traces survive. Use USGS imagery only (no Google/Mapbox tracing).

Later: two greens on one hole (a `label` plus labelled "Left green / Right green" buttons).

## 2. Live distances on the phone

Already: watchPosition (high accuracy), accuracy in yards, permission-denied message. Add:

- **Wake Lock:** `navigator.wakeLock.request('screen')` while GPS or the hole map is on; re-request on
  `visibilitychange` (visible); release when GPS is off. Supported in iOS Safari 16.4+. Fail quietly.
- **Smoothing/throttle:** drop poor fixes (e.g. accuracy > 30 m) when a better recent one exists; refresh numbers at
  most ~1/s; `maximumAge` 0–1000.
- **Weak signal:** no fix for ~15 s → show "GPS signal weak" in words.
- **Middle:** stored green point; if only an outline exists, its centre (`centroid`).
- Distances: existing haversine `yardsBetween` (`lib/geo.ts`) or the flat frame (`lib/holeMap.ts frame`).

## 3. Display

The hole map already has the target layout. Polish: put the same three big labelled Front / Middle / Back tiles in the
scorecard GPS box. **Stephen is colorblind:** never rely on colour alone. Use words (Front / Middle / Back, "You") and
shapes (tee = square, green point = circle, as in the admin map); draw the outline with a thick white dashed stroke
and a "Green" label; give the player dot its white ring plus a "You" label or accuracy circle.

## Math: front and back (already in `greenDepth`, reuse it)

```
P = player, M = green middle, ring = closed green outline
if P inside ring: on the green → hide front/back
flat metre frame centred on P;  u = (M − P) / |M − P|       # direction from player through the middle
hits = []
for each edge (A, B) of ring:
    solve t·u = A + s·(B − A)                               # ray vs segment
    if t > 0 and 0 ≤ s ≤ 1: hits.add(t)                     # metres along the ray
if hits < 2: null                                            # line misses the green → Middle only
front = min(hits) / 0.9144;  back = max(hits) / 0.9144;  middle = |M − P| / 0.9144   (round to yards)
```

The line starts where the player stands, so front and back change with the approach angle, like TheGrint/18Birdies.

## 4. Limits

- Phone GPS ≈ 3–5 yd; keep showing "±N yds".
- A web app gets location only while the screen is on and the page is open; no background or watch tracking. That
  needs a native app later. Wake Lock only stops the screen dimming.
- Licensed data (iGolf etc.): broad coverage, costly, licensed. Earlier decision in HANDOFF: don't buy, use OSM; trace
  the gaps. Keep the "© OpenStreetMap contributors" credit (ODbL).

## 5. Build steps (small PRs) and roll-out

1. **No code:** commissioner presses "Bring in outlines from OpenStreetMap" for **Goose Pond – Lake** (points exist) and
   checks F/M/B on the hole map.
2. DONE: **OSM import reads `golf=hole` lines** with preview/confirm → **Cherokee** gets all 18 tees, greens and outlines.
   Until then, placing tee + green by hand plus the OSM import also gives Cherokee F/M/B via the view-time match.
3. DONE (2026-12-13, 0093): **Assign outline ↔ hole by hand** in the Course map (plus "not a hole's green"): Pick outline mode.
4. DONE (2026-12-13): **Trace outline tool** (greens, bunkers and water) for courses with nothing in OSM (Goose Pond – Plantation, Huntsville CC): hand-placed Front/Back
   points are a rough fallback (fixed, so they don't follow the approach angle).
5. DONE: **Phone polish:** Wake Lock, smoothing, weak-signal text, F/M/B tiles on the scorecard. `lib/gpsFix.ts`
   (keepFix drops poor fixes while a better one under 10 s old shows, and sub-second jitter under 3 m; weakSignal = last
   fix over 30 m or none for 30 s). HoleGps: watchPosition maximumAge 1000, screen Wake Lock while GPS or the map is on
   (re-asked when the page comes back; skipped quietly where unsupported), tiles labelled Front / Middle / Back
   (Middle big: testid gps-yards; gps-front, gps-back) or one "Middle of the green" tile with no outline.
   Course map editor (2026-12-09): the USGS tile cache stops at zoom 16, so zoomed in it was a blur. From zoom 16 the
   editor now asks NAIP for one photo of the whole view on each moveend (a request takes 5–20 s, so not per tile),
   with "Sharpening the picture…" while it loads.
6. Later: double greens, native app/watch.

Next courses with OSM greens: Hampton Cove Highlands/River, The Ledges. Tests: `test/holeMap.test.ts`,
`e2e/hole-map.spec.ts`, `e2e/gps.spec.ts`.

## Proposed migration (proposal only, NOT applied)

Only needed if we store the outline ↔ hole link (steps 2–4):

```sql
alter table public.course_features
  add column hole  int check (hole between 1 and 18),  -- null = unassigned; view-time match still applies
  add column label text;                                -- later: 'left' / 'right' greens
create index course_features_course_hole on public.course_features (course_id, hole) where hole is not null;
```

Per hole, read: admin outline for the hole → OSM outline for the hole → view-time match → hand front/back points →
Middle only. Without a migration, matching can stay at view time (an admin trace containing the green point wins).
