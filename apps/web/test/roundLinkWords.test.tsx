import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LangProvider } from '@/components/LangProvider';
import { tFor, type Lang } from '@/lib/i18n';

const lang = vi.hoisted(() => ({ now: 'en' as 'en' | 'es' }));
vi.mock('@/actions/roundLink', () => ({ setRoundLink: async () => ({ ok: true, data: { token: null } }) }));
vi.mock('@/lib/i18nServer', async () => ({ getT: async () => tFor(lang.now), getLang: async () => lang.now }));

import RoundLink from '@/components/RoundLink';
import PrivacyPage from '@/app/privacy/page';

/** The page a link opens shows the course, the hole, names and scores, so people can tell where the group is. */
const SAYS: Record<Lang, RegExp[]> = {
  en: [/the course/, /the hole/, /names and scores/, /tell where/],
  es: [/el campo/, /el hoyo/, /nombres y puntajes/, /saber dónde/],
};
const NEVER = /never your location|nunca (tu|su) ubicación/i;
const menu = (l: Lang, link: { token: string | null; canTurnOn: boolean }) =>
  renderToStaticMarkup(createElement(LangProvider, { lang: l, children: createElement(RoundLink, { roundId: 'r', link, onChange: () => {} }) }));

describe.each(['en', 'es'] as const)('what a follow link shows (%s)', (l) => {
  it.each([['before it is turned on', { token: null, canTurnOn: true }], ['while it is on', { token: 'x', canTurnOn: true }]] as const)('round menu, %s', (_, link) => {
    const html = menu(l, link);
    for (const r of SAYS[l]) expect(html).toMatch(r);
    expect(html).not.toMatch(NEVER);
  });
  it('privacy page', async () => {
    lang.now = l;
    const html = renderToStaticMarkup(await PrivacyPage());
    for (const r of SAYS[l]) expect(html).toMatch(r);
    expect(html).not.toMatch(NEVER);
  });
  it('the privacy page’s location part says a link gives the group’s place away', async () => {
    lang.now = l;
    const html = renderToStaticMarkup(await PrivacyPage());
    const part = html.split(l === 'en' ? 'Your location</h2>' : 'Tu ubicación</h2>')[1]!.split('<h2')[0]!;
    expect(part).toMatch(l === 'en' ? /link.*tells people where you are/ : /enlace.*dice dónde estás/);
  });
});
