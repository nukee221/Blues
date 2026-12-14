/** Phone notification wording (store apps, 2026-12-14). Stephen chose useful details: names, times, places. Pure (tested). */
export type NotifyText = { title: string; body: string };

const list = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const ordinal = (n: number) => {
  const tens = n % 100;
  const end = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${end}`;
};

export const teeSheetText = (eventName: string, teeTime: string, partners: string[]): NotifyText => ({
  title: eventName,
  body: `${eventName}: you tee off ${teeTime}${partners.length ? ` with ${list(partners)}` : ''}`,
});

/** when: 'tomorrow' (the evening-before run), 'today' or 'soon' (a commissioner's Send now on another day). */
export const reminderText = (eventName: string, teeTime: string | null, courseName: string | null, when = 'tomorrow'): NotifyText => ({
  title: `${eventName} ${when}`,
  body: `${teeTime ? `You tee off ${teeTime}` : 'You play'}${courseName ? ` at ${courseName}` : ''}`,
});

export const matchReminderText = (eventName: string, matchLabel: string, opponent: string | null, when = 'tomorrow'): NotifyText => ({
  title: `${eventName} ${when}`,
  body: opponent ? `${matchLabel} vs ${opponent}` : matchLabel,
});

export const resultText = (eventName: string, place: number, points: number): NotifyText => ({
  title: `${eventName} is final`,
  body: `${eventName} is final: you finished ${ordinal(place)}, ${points} point${points === 1 ? '' : 's'}`,
});

const CHAT_MAX = 120;
export const chatText = (author: string, body: string): NotifyText => ({
  title: `${author} in Chat`,
  body: body.length > CHAT_MAX ? `${body.slice(0, CHAT_MAX - 1)}…` : body,
});

export const followRoundText = (name: string, courseName: string, gross: number): NotifyText => ({
  title: `${name} posted a round`,
  body: `${name} shot ${gross} at ${courseName}`,
});

export const followWinText = (name: string, eventName: string): NotifyText => ({
  title: `${name} won`,
  body: `${name} won the ${eventName}`,
});
