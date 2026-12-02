import { escapeHtml } from './teeSheet';

/** A change to an event (new date, course, tee times, cancelled…), emailed to the players it affects. */
export type EventChangeEmailInput = {
  playerName: string;
  eventName: string;
  /** One-line headline, e.g. "Round 2 moved to Sun, Nov 22". */
  headline: string;
  /** Extra lines (the reason, the player's own new tee time…). */
  lines: string[];
  eventUrl: string;
  appUrl?: string;
};

export const eventChangeSubject = (eventName: string, headline: string) => `${eventName}: ${headline}`;

export function renderEventChangeEmail(i: EventChangeEmailInput): string {
  const e = escapeHtml;
  const lines = i.lines.map((l) => `<p style="margin:8px 0;color:#ffffff;font-size:16px">${e(l)}</p>`).join('');
  return [
    `<!doctype html><html><body style="margin:0;padding:0;background:#0a1838;font-family:Arial,Helvetica,sans-serif;line-height:1.45;color:#ffffff">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a1838"><tr><td align="center" style="padding:16px 8px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#0b2154;border-radius:12px;overflow:hidden">`,
    `<tr><td style="padding:22px 20px 16px;text-align:center;border-bottom:3px solid #dbb847">`,
    i.appUrl ? `<img src="${e(i.appUrl)}/brand/shield-2027-transparent.png" width="80" height="78" alt="Huntsville Golf Tour" style="display:block;margin:0 auto 8px;border:0">` : '',
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#dbb847">Huntsville Golf Tour · Change</div>`,
    `<div style="font-family:Impact,'Arial Narrow Bold','Arial Black',sans-serif;font-style:italic;text-transform:uppercase;font-size:26px;color:#fff;margin-top:6px">${e(i.eventName)}</div>`,
    `</td></tr>`,
    `<tr><td style="padding:18px 20px">`,
    `<p style="margin:0 0 6px;color:#cbcfd7">Hi ${e(i.playerName)},</p>`,
    `<p style="margin:0 0 6px;font-size:20px;font-weight:700;color:#dbb847">${e(i.headline)}</p>`,
    lines,
    `<a href="${e(i.eventUrl)}" style="display:block;margin-top:16px;padding:14px 16px;background:#b5152b;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;text-align:center">Event page</a>`,
    `</td></tr></table></td></tr></table></body></html>`,
  ].join('');
}
