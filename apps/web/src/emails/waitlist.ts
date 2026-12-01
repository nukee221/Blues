/** "You're in": a waitlisted player moved up into the field. Escaped HTML string, email-safe styles. */
import { escapeHtml } from '@/emails/teeSheet';

const NAVY = '#0b2154';
const NAVY_DARK = '#0a1838';
const GOLD = '#dbb847';
const SILVER = '#cbcfd7';

export const waitlistSubject = (eventName: string) => `You're in: ${eventName}`;

export function renderWaitlistEmail(i: { playerName: string; eventName: string; eventUrl: string }): string {
  const e = escapeHtml;
  return [
    `<!doctype html><html><body style="margin:0;padding:0;background:${NAVY_DARK};font-family:Arial,Helvetica,sans-serif;color:#fff">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px 8px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${NAVY};border-radius:12px">`,
    `<tr><td style="padding:22px 20px;border-bottom:3px solid ${GOLD};text-align:center">`,
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${GOLD}">Huntsville Golf Tour · Off the waitlist</div>`,
    `<div style="font-family:Impact,'Arial Black',sans-serif;font-style:italic;text-transform:uppercase;font-size:28px;margin-top:6px">${e(i.eventName)}</div></td></tr>`,
    `<tr><td style="padding:18px 20px">Hi ${e(i.playerName)}, a spot opened up and you're now in the field. If you can't play, withdraw on the event page so the next player gets the spot.</td></tr>`,
    `<tr><td style="padding:6px 20px 22px"><a href="${e(i.eventUrl)}" style="display:block;padding:14px 16px;background:${GOLD};color:${NAVY_DARK};text-decoration:none;border-radius:8px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;text-align:center">Event page</a>`,
    `<p style="font-size:12px;color:${SILVER};margin:12px 0 0;text-align:center">Or go to ${e(i.eventUrl)}</p></td></tr>`,
    `</table></td></tr></table></body></html>`,
  ].join('');
}
