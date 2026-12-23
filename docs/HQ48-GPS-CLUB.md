# GPS club advice on the everyday card (HQ #48 plan, built December 23, 2026)

**The problem:** at Colonial hole 3 the card showed 160 yards but advised a 200-yard club. A hole has one mapped tee for all
tees, and within 40 yards of it the advice used the mapped length, not the live distance.

**Now, on the everyday card only** (`lib/clubDistance.ts` picks the distance, `HoleGps` shows it):

| Where the phone is | What the card says |
|---|---|
| Sure to 15 m (about 16 yards) or better | A club for the live distance, or its "plays like" when heights are known. "Off the tee" within 40 yards of the mapped tee |
| Rougher than that | "GPS is within 25 yds: too rough for a club yet". The distance stays on screen |
| Weak signal, or no fix for 30 seconds | The weak-signal line as before, and no club |
| No accuracy from the phone | "Your phone didn't say how exact GPS is: no club yet" |
| Not found yet, or more than 700 yards away | "From the mapped tee (200 yds): …" |
| Location blocked | The same message as before, no club |

- The hole map gives no club "to target" while GPS is too rough, since it measures from the same spot. Not in the plan; added
  so the 15 m rule holds on both.
- League cards are unchanged: the new advice is behind the `liveClub` prop, which only `CasualCard` passes.
- Location stays on the phone as before, so the privacy page does not change. No course points changed.
- **Known limit:** more than 40 yards in front of the mapped tee, the app can't tell a tee shot from a fairway shot. A par 3 is
  still right; a par 4 or 5 won't suggest the driver there.
- **Still to do on a course:** stand still at the same marker with the app and a Garmin ("plays like" off) at three greens.

**Tests:** `test/clubDistance.test.ts`, `e2e/club-live.spec.ts` (G1 to G7, G9). **Rollback:** app only, no migration.
