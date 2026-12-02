import { z } from 'zod';

export const HANDICAP_SOURCES = ['GHIN', 'TheGrint', '18Birdies', 'Other'] as const;

export const playerSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Name required'),
  /** Optional (0039): blank = no email; they cannot sign in until one is added. */
  email: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().toLowerCase().email('Enter a valid email, or leave it blank').nullable()),
  /** Optional: blank (null) = no index yet. */
  handicapIndex: z.number().min(-10, 'Index must be -10.0 to 54.0').max(54, 'Index must be -10.0 to 54.0').nullable(),
  handicapSource: z.enum(HANDICAP_SOURCES),
  isCommissioner: z.boolean(),
}).refine((p) => !p.isCommissioner || p.email !== null, { message: 'A commissioner needs an email to sign in', path: ['email'] });
export type PlayerInput = z.infer<typeof playerSchema>;

export const handicapUpdatesSchema = z.array(
  z.object({
    playerId: z.string().uuid(),
    index: z.number().min(-10).max(54),
  }),
);
