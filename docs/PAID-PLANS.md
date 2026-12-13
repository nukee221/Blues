# Paid plans: draft (Stephen, 2026-12-13)

For the January 1, 2027 paid-plans talk. Nothing is built yet.

## Who pays
Both:
- **Clubs and leagues** pay to run a league: set up events, tee sheets, standings, the games and the admin tools.
- **Players** can pay for extra personal features.

## Always free, for everyone
- Scoring a round: group code scorecard and everyday rounds.
- Feed, chat and follows.
- League handicap.
- Signing up, and registering or unregistering for events.
- Playing in a league that someone else set up and pays for, with all of that league's games.

## Free for people Stephen picks
- A "Free" switch on a player or a club in admin. They never see a bill and keep everything paid.
- The Huntsville Golf Tour and its players would start with it on.

## Stephen's answers (2026-12-13)
1. **How people pay:** both. Website (Stripe) and in-app purchase in the Apple and Google apps.
2. **What players pay for:** setting up games, stats, club recommendations and the like. **Free:** GPS and hole maps, goals and exports.
3. **Prices:** not decided yet.
4. **When someone stops paying:** nothing is deleted; paid screens show "Subscribe to see this". Cancelling must be easy: one clear Cancel button on Me, no hoops, no "are you sure" chain.
5. **Free trial:** 1 or 2 weeks.

## Privacy rules for payments
- No card or bank details ever touch the app. Stripe, Apple and Google hold them.
- The app keeps only what it needs: plan, paid until, and Free switch on or off.
- Nothing is saved or sent to a payment service until the person taps Subscribe. Just looking at plans stores nothing.
- When someone cancels or deletes their account, their payment record link is removed from the app too (Stripe keeps its own tax records, as the law requires).
- The privacy page gets a Payments section before paid plans go live.

## Business setup
- Vercel Pro ($20/mo) is needed once the club charges, because the free Hobby plan is non-commercial. Supabase Pro ($25/mo) adds backups.
