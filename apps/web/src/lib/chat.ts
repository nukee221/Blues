/** The league chat's reaction emojis (match the 0030 check constraint). */
export const EMOJIS = ['👏', '⛳', '🔥', '😂', '👍'] as const;
export type ChatEmoji = (typeof EMOJIS)[number];
