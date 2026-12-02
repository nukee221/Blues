import { z } from 'zod';
import { EVENT_TYPES } from '@/lib/eventStatus';

export const roundSchema = z.object({
  roundNumber: z.number().int().min(1, 'Round number must be at least 1'),
  teeId: z.string().uuid('Choose a tee for every round'),
  playDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Play date must be YYYY-MM-DD').nullable(),
  kind: z.enum(['stroke', 'match']),
});

export const eventSchema = z
  .object({
    id: z.string().uuid().optional(),
    seasonId: z.string().uuid('Choose a season'),
    name: z.string().trim().min(1, 'Event name required'),
    eventType: z.enum(EVENT_TYPES),
    format: z.enum(['stroke', 'match_play', 'ryder_cup']),
    handicapMode: z.enum(['gross', 'net']),
    allowancePct: z.number().int().min(0, 'Allowance must be 0-100').max(100, 'Allowance must be 0-100'),
    handicapBasis: z.enum(['index', 'course']).default('index'),
    matchStrokes: z.enum(['full', 'offLow']),
    /** Stroke-format events only: count strokes, or Stableford points (most wins). */
    scoring: z.enum(['strokes', 'stableford', 'quota', 'best_ball', 'shamble']).default('strokes'),
    /** Best ball: scores that count on each hole. */
    scoresPerHole: z.union([z.literal(1), z.literal(2)]).default(1),
    /** Team events: each player gets the average of the places the team covers, or the team place's full points. */
    teamPoints: z.enum(['average', 'full', 'winners_share']).default('average'),
    /** Stableford points table; null = the tour default (8/6/4/2/1/0/0). */
    stablefordPoints: z
      .object({
        albatross: z.number().int().min(-10).max(20), eagle: z.number().int().min(-10).max(20), birdie: z.number().int().min(-10).max(20),
        par: z.number().int().min(-10).max(20), bogey: z.number().int().min(-10).max(20), double: z.number().int().min(-10).max(20),
        worse: z.number().int().min(-10).max(20),
      }, { error: 'Points must be whole numbers' })
      .nullable()
      .default(null),
    /** Match play between the saved teams (no play-in): how a hole is played. Null = individual. */
    teamMatch: z.enum(['best_ball', 'scramble', 'alt_shot']).nullable().default(null),
    /** Individual match play: a stroke play-in then a bracket ('single'), or round-robin pods then a knockout ('pods'). */
    bracketType: z.enum(['single', 'pods']).default('single'),
    /** Pods: how many players go on to the knockout (top seeds get the byes). */
    podAdvance: z.number({ error: 'Players advancing must be a number' }).int('Players advancing must be a whole number').min(2, 'At least 2 must advance').max(64).nullable().default(null),
    /** Scramble / alternate-shot team handicap (null = the format's default rule). */
    teamHcp: z
      .object({
        method: z.enum(['low_high', 'average', 'combined', 'gross']),
        pct1: z.number({ error: 'Percent must be a number' }).int('Percent must be a whole number').min(0, 'Percent must be 0-100').max(100, 'Percent must be 0-100'),
        pct2: z.number({ error: 'Percent must be a number' }).int('Percent must be a whole number').min(0, 'Percent must be 0-100').max(100, 'Percent must be 0-100'),
      })
      .nullable()
      .default(null),
    /** Team event: players per team (2-4); null = individual. Making the teams happens after sign-up. */
    teamSize: z.union([z.literal(2), z.literal(3), z.literal(4)]).nullable().default(null),
    /** Team event: registered players may pick a partner. */
    partnerChoice: z.boolean().default(false),
    /** Ryder Cup 6-6-6 (format 'ryder_cup'): captains, first pick, season points. */
    ryderCup: z
      .object({
        redCaptain: z.string().uuid().nullable(),
        blueCaptain: z.string().uuid().nullable(),
        firstPick: z.enum(['red', 'blue']),
        pointsPerPoint: z.number({ error: 'Points per match point must be a number' }).min(0, 'Points cannot be negative').max(9999),
        winnerBonus: z.number({ error: 'Winner bonus must be a number' }).min(0, 'Points cannot be negative').max(9999),
      })
      .nullable()
      .default(null),
    /** Most players in the field; more sign-ups join the waitlist (null = no limit). */
    fieldLimit: z.number({ error: 'Field limit must be a number' }).int('Field limit must be a whole number').min(1, 'Field limit must be at least 1').max(500).nullable().default(null),
    /** Honor rule shown to players: carry at most this many clubs (null = no limit). */
    clubLimit: z.number().int().min(1).max(13).nullable().default(null),
    /** 0046: the maximum score per hole: a number (max 10), or par + N counted gross or net (null = none). */
    maxScore: z.object({ kind: z.enum(['fixed', 'gross', 'net']), value: z.number().int().min(1).max(20) })
      .refine((m) => m.kind !== 'fixed' || m.value >= 3, { message: 'A max score of at least 3' })
      .refine((m) => m.kind === 'fixed' || m.value <= 10, { message: 'Up to 10 over par' })
      .nullable().default(null),
    registrationDeadline: z.string().min(1, 'Registration deadline required'),
    /** Required (true) to save a results-affecting change on an in_progress or final event. */
    confirmResultsChange: z.boolean().optional(),
    rounds: z.array(roundSchema).min(1, 'An event needs at least one round'),
  })
  .superRefine((e, ctx) => {
    const nums = e.rounds.map((r) => r.roundNumber);
    if (new Set(nums).size !== nums.length) {
      ctx.addIssue({ code: 'custom', path: ['rounds'], message: 'Round numbers must be unique' });
    }
    if (e.format === 'ryder_cup') {
      if (!e.ryderCup) ctx.addIssue({ code: 'custom', path: ['ryderCup'], message: 'Set up the Ryder Cup (captains, first pick, points)' });
      else if (e.ryderCup.redCaptain && e.ryderCup.redCaptain === e.ryderCup.blueCaptain) {
        ctx.addIssue({ code: 'custom', path: ['ryderCup'], message: 'The two captains must be different players' });
      }
    }
    const teamFormat = (e.format === 'stroke' && (e.scoring === 'best_ball' || e.scoring === 'shamble')) || (e.format === 'match_play' && e.teamMatch);
    if (teamFormat && e.teamSize == null) {
      ctx.addIssue({ code: 'custom', path: ['teamSize'], message: 'Choose Teams and a team size for a team format' });
    }
    if (Number.isNaN(Date.parse(e.registrationDeadline))) {
      ctx.addIssue({ code: 'custom', path: ['registrationDeadline'], message: 'Invalid registration deadline' });
    }
  });

export type EventInput = z.input<typeof eventSchema>;
export type EventParsed = z.output<typeof eventSchema>;
