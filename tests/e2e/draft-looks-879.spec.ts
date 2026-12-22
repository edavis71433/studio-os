import { test, expect, Frame, Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installApp, ALL_FEATURES } from './helpers/app';
import { mountCanvas, API as EDITOR } from './helpers/editor';
import { pinClock } from './helpers/clock';
import { render } from '../../supabase/functions/presence/templates/business-classic/1.0.0/render';
import { validateBlocks, resolveBlockMedia } from '../../supabase/functions/presence/lib/site_blocks';
import { injectCsp } from '../../supabase/functions/presence/lib/render';
import { injectPreviewBadge } from '../../supabase/functions/presence/lib/preview_env';
import { pageInOne, onlyItsOwnScripts, type PageUse } from '../../supabase/functions/presence/lib/page_in_one';

// ── Every look at a draft answers a press (builder item 879) ──
// The site's own script (the phone menu, the gallery's zoom view, the slideshow's arrows) never reached a
// draft, so Menu did nothing in the app's Preview, in Look, or on the link a client opens on their phone. In
// the Preview and on the Overview a press on a gallery photo went further: Chrome put an error page where the
// site was. And in the client portal, in Safari, the draft's own links to its other pages did nothing.
// Here a real page, drawn by the site's own renderer, is opened in each of those places with the app's real
// security header on, at a phone's width and a computer's, and pressed as a visitor would. Two of the suite's
// browsers run it whole: Chrome's engine (desktop-chromium) and Safari's (mobile). The server's half, every
// door a draft is opened by, is tests/presence/draft_scripts_879_test.mjs.

const HEADER = (readFileSync('_headers', 'utf8').match(/^\/\*\n(?:\s+.*\n)*?\s+Content-Security-Policy:\s*(.+)$/m) || [])[1] || '';
/** The app's pages, with the header the live app sends with them. */
async function withTheAppsHeader(page: Page, baseURL: string | undefined) {
  expect(HEADER).toContain('script-src');
  const origin = new URL(baseURL!).origin;
  await page.route((u) => u.origin === origin, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': HEADER, 'x-frame-options': 'DENY' } });
  });
}

// ── the draft: a menu with a list in it, a jump down the page, a gallery whose photos open, and a slideshow ──
const TPL = 'supabase/functions/presence/templates/business-classic/1.0.0/';
const P = (n: number) => `1111111${n}-1111-4111-8111-111111111111`;
const PIX = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#8c3b2e"/></svg>').toString('base64');
let FILES: Record<string, string> | null = null;
function files() {
  if (FILES) return FILES;
  const fx = JSON.parse(readFileSync(TPL + 'fixture.json', 'utf8')), man = JSON.parse(readFileSync(TPL + 'manifest.json', 'utf8'));
  const blocks = (list: unknown[]) => resolveBlockMedia(validateBlocks(list) as never, (() => ({ alt: 'A photo', variants: { w800: PIX }, width: 800, height: 600 })) as never);
  fx.content.settings = { ...(fx.content.settings || {}),
    blocks: blocks([
      { type: 'toc', title: 'On this page' },
      { type: 'gallery', title: 'Recent work', image_ids: [P(1), P(2), P(3)], zoom: true },
      { type: 'carousel', title: 'Slides', slides: [{ image_id: P(4), caption: 'One' }, { image_id: P(5) }, { image_id: P(6) }] },
    ]),
    pages: [{ slug: 'our-work', title: 'Our work', blocks: blocks([{ type: 'richtext', title: 'Our work', body: 'Gardens we planted.' }]) }],
    nav: [{ label: 'Home', href: '/' }, { label: 'Services', href: '/services/', children: [{ label: 'Our work', href: '/our-work/' }] }, { label: 'Contact', href: '/contact/' }],
  };
  FILES = injectCsp(render(fx, man, { baseUrl: 'https://preview.invalid' } as never) as never) as Record<string, string>;
  return FILES;
}
/** One page of the draft, as the server hands it over for that use (routes/preview.ts, routes/preview_env.ts). */
function drawn(use: PageUse, page = '/', links = (path: string) => path) {
  const html = pageInOne(files()[page === '/' ? 'index.html' : `${page.replace(/^\/|\/$/g, '')}/index.html`].replaceAll('https://preview.invalid', ''), files(), use)
    .replace(/href="\/(?!\/)([^"#?]*)"/g, (_m, p) => `href="${links('/' + p)}"`);
  return injectPreviewBadge(html, 'Marlow');
}
const asHtml = (r: Route, body: string) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'access-control-allow-origin': '*' }, body });
const asJson = (r: Route, data: unknown) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ data }) });

// ── the presses ──
const PHONE = 390, COMPUTER = 1280, WIDTHS = [PHONE, COMPUTER];
const at = (page: Page, width: number) => page.setViewportSize({ width, height: 800 });
const frameOf = async (page: Page, sel: string): Promise<Frame> => {
  await expect(page.frameLocator(sel).locator('header.site')).toBeVisible();
  return (await (await page.locator(sel).elementHandle())!.contentFrame())!;
};
/** Menu opens and closes, and a list inside it opens where it is. On a computer the menu is a row, with no button. */
async function pressMenu(f: Frame, width: number) {
  const btn = f.locator('header.site .menu-btn'), contact = f.locator('.site-menu').getByRole('link', { name: 'Contact' });
  if (width === COMPUTER) { await expect(btn).toBeHidden(); return expect(contact).toBeVisible(); }
  await expect(contact).toBeHidden();
  await btn.click();
  await expect(contact).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await openList(f);
  await btn.click();
  await expect(contact).toBeHidden();
}
/** The first press on a list's name opens it; it stays open, and a second press would follow its link, as on the live site. */
async function openList(f: Frame) {
  const list = f.locator('.site-menu li.has-sub');
  if (!/\bopen\b/.test((await list.getAttribute('class')) || '')) await list.locator('> a').click();
  await expect(list).toHaveClass(/\bopen\b/);
  await expect(list.locator('.subnav a')).toBeVisible();
}
/** To the page the menu's list names, as a visitor goes: through Menu on a phone, and by pointing at the list on a computer. */
async function goToOurWork(f: Frame, width: number) {
  if (width === PHONE) { await f.locator('header.site .menu-btn').click(); await openList(f); }
  else await f.locator('.site-menu li.has-sub').hover();
  await f.locator('.site-menu .subnav a').click();
}
const open = (f: Frame) => f.locator('.lb:target');
/** A photo opens, the next one follows, and it closes; by press alone, so it holds where the page's script can't run. */
async function pressPhotos(f: Frame) {
  await f.locator('a.ga-zoom').first().click();
  await expect(open(f)).toHaveAttribute('id', /-1$/);
  await expect(open(f)).toBeVisible();
  await open(f).locator('.lb-next').click();
  await expect(open(f)).toHaveAttribute('id', /-2$/);
  await open(f).locator('.lb-close').click();
  await expect(open(f)).toHaveCount(0);
}
/** …and from the keyboard, with the slideshow's arrows: what the site's own script adds. */
async function pressScripted(page: Page, f: Frame) {
  const shown = async (n: number) => {
    await expect(open(f)).toHaveAttribute('id', new RegExp(`-${n}$`));
    await expect(open(f).locator('.lb-close')).toBeFocused();   // the script has seen it open: a key pressed before that is the page's
  };
  await f.locator('a.ga-zoom').nth(1).click();
  await shown(2);
  await page.keyboard.press('ArrowRight');
  await shown(3);
  await page.keyboard.press('Escape');
  await expect(open(f)).toHaveCount(0);
  await expect(f.locator('a.ga-zoom').nth(2)).toBeFocused();   // back on the photo that was open
  await expect(f.locator('.cr-dot')).toHaveCount(3);
  await f.locator('.cr-next').click();
  await expect(f.locator('.cr-dot').nth(1)).toHaveAttribute('aria-current', 'true');
}
/** A jump down the page moves the page, and does it again when it's pressed again. */
async function pressJump(f: Frame) {
  const top = () => f.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  for (let again = 0; again < 2; again++) {
    await top();
    await f.locator('#main').getByRole('link', { name: 'Slides' }).click();
    await expect(f.locator('#slides h2')).toBeInViewport();
  }
  await top();
}

const VERSIONS = {
  '/publishes': { data: [{ id: 'pub-now', kind: 'publish', status: 'live', summary: 'New photos', label: '', at: '2026-11-20T15:00:00Z', restorable: true }, { id: 'pub-old', kind: 'publish', status: 'live', summary: 'Spring prices', label: '', at: '2026-11-08T15:00:00Z', restorable: true }] },
  '/publishes/checkpoints': { data: [] },
  '/launches': { data: [{ id: 'launch-1', name: 'The new look', status: 'draft', status_label: 'Draft', created_at: '2026-11-18T15:00:00Z', scheduled_for: null }] },
  '/schedule': { data: { scheduled: [{ id: 'sched-1', kind: 'publish', scheduled_for: '2026-12-24T18:00:00Z', summary: 'Holiday hours', created_at: '2026-11-20T10:00:00Z' }] } },
};
/** The website editor on an address, answering each ask for a page with that page. Returns what was asked for. */
async function editor(page: Page, address: string, over: Record<string, unknown> = {}) {
  const asked: string[] = [];
  await installApp(page, { api: { ...EDITOR, '/settings': { data: { blocks: [], pages: [{ slug: 'our-work', title: 'Our work', blocks: [] }], section_meta: { blocks: [], pages: {} } } }, '/redirects': { data: [] }, ...over } as never });
  await page.route('**/functions/v1/presence/preview**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    asked.push([...q].filter(([k]) => k !== 'page').map(([k, v]) => `${k}=${v}`).join('&') + ' ' + q.get('page'));
    return asHtml(r, drawn('frame', q.get('page') === '/our-work/' ? '/our-work/' : '/'));
  });
  await page.goto(address);
  return asked;
}

test.beforeEach(async ({ page, baseURL }) => { await pinClock(page); await withTheAppsHeader(page, baseURL); });

for (const width of WIDTHS) test.describe(width === PHONE ? 'at a phone’s width' : 'at a computer’s width', () => {
  test('Preview: Menu, the photos, the slideshow and a jump all work, and a page’s link still turns the page', async ({ page }) => {
    await at(page, width);
    const asked = await editor(page, '/presence.html#preview');
    let f = await frameOf(page, '#previewFrame');
    asked.length = 0;
    await pressMenu(f, width);
    await pressPhotos(f);
    await pressScripted(page, f);
    await pressJump(f);
    expect(asked).toEqual([]);   // nothing above left the page: a list's name in the menu isn't a link to follow there
    await goToOurWork(f, width);
    await expect(page.frameLocator('#previewFrame').getByText('Gardens we planted.')).toBeVisible();
    expect(asked).toEqual(['version=draft /our-work/']);
    f = await frameOf(page, '#previewFrame');
    await pressMenu(f, width);   // the next page answers too
  });

  test('Look: a publish that waits, a redesign put by and an earlier version', async ({ page }) => {
    await at(page, width);
    const asked = await editor(page, '/presence.html#history', VERSIONS);
    for (const [row, door] of [['Holiday hours', 'scheduled_id=sched-1'], ['The new look', 'launch_id=launch-1'], ['Spring prices', 'publish_id=pub-old']]) {
      await page.locator('#pubList .ver-moment', { hasText: row }).click();
      asked.length = 0;
      await page.locator('#verLook').click();
      await expect(page.locator('#stage')).toBeVisible();
      const f = await frameOf(page, '#previewFrame');
      expect(asked).toContain(`${door} /`);
      await pressMenu(f, width);
      await pressPhotos(f);
      await pressScripted(page, f);
      await page.locator('#btnStageClose').click();
      await expect(page.locator('#stage')).toBeHidden();
      if (width === PHONE) await page.locator('#verPicBack').click();   // from the version's own sheet to the list
    }
  });

  test('the private links: the timed one behind Share and On my phone, and the lasting one', async ({ page }) => {
    await at(page, width);
    await installApp(page, { api: {} });
    await page.route('**/functions/v1/presence/p/**', (r) => (r.request().method() === 'POST' ? asJson(r, { html: drawn('page') }) : asHtml(r, drawn('page'))));
    for (const door of ['s=timed-token', 't=0123456789abcdef0123']) {
      await page.goto('/draft.html?' + door);
      await expect(page.locator('header.site')).toBeVisible();
      const f = page.mainFrame();
      await pressMenu(f, width);
      await pressPhotos(f);
      await pressScripted(page, f);
      await pressJump(f);
      expect(page.url()).toContain('/draft.html?' + door);
    }
  });

  test('the client portal’s draft, full screen: the same presses, its links turn the page, and nothing else on the page can run', async ({ page }) => {
    await at(page, width);
    const PID = '11111111-1111-4111-8111-111111111111', AW = 'a0a0a0a0-0000-4000-8000-000000000001', asked: string[] = [];
    await installApp(page, { api: {
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false }, client_first_name: 'Maria' } },
      '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
      '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
      [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], deliverables: [], surveys: [], progress: { total: 10, done: 2, pct: 20 },
        approvals: [{ id: AW, subject_type: 'website', subject_id: 'e0e0e0e0-0000-4000-8000-000000000000', title: 'Your website draft', summary: 'Does this feel right?', content_hash: 'hw1', status: 'pending' }] } },
      [`/client/projects/${PID}/report`]: { data: { summary: null } }, [`/client/projects/${PID}/messages`]: { data: [] }, '/client/support': { data: [] }, '/client/billing': { data: { invoices: [] } },
    } });
    // what a page could be made to carry, and mustn't run in the portal: a script and an image's error
    const SLIPPED = '<script>window.__ran=1</script><img alt="" src="data:," onerror="window.__ran=2"><a id="away" href="https://elsewhere.example/">Elsewhere</a>';
    await page.route(`**/functions/v1/presence/client/approvals/${AW}/draft*`, async (r) => {
      const slug = new URL(r.request().url()).searchParams.get('page') || ''; asked.push(slug);
      const html = drawn('sealed', slug ? `/${slug}/` : '/', (p) => `#dds-draft-page=${encodeURIComponent(p)}`).replace(/<main[^>]*>/, (m) => m + SLIPPED);
      return asJson(r, { approval: { id: AW, status: 'pending' }, page: slug, pages: [{ slug: '', title: 'Home' }, { slug: 'our-work', title: 'Our work' }], sections: [], notes: [], html: await onlyItsOwnScripts(html, files()) });
    });
    await page.goto('/client.html');
    await page.getByRole('button', { name: 'Open — Your website draft' }).click();
    await page.getByRole('button', { name: 'Full screen ↗' }).click();
    let f = await frameOf(page, '#dfull iframe');
    await pressMenu(f, width);
    await pressPhotos(f);
    await pressScripted(page, f);
    await pressJump(f);
    // a link that leaves the draft does nothing: the page is still there, and still answers
    await f.locator('#away').click();
    await pressMenu(f, width);
    // it can't run anything else, or reach the portal it's shown in
    expect(await f.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
    expect(await f.evaluate(() => { try { return parent.document.title; } catch { return 'refused'; } })).toBe('refused');
    // and a link to another of the draft's pages turns to it, in Safari too
    await goToOurWork(f, width);
    await expect(page.frameLocator('#dfull iframe').getByText('Gardens we planted.')).toBeVisible();
    await expect(page.locator('#dfull').getByRole('button', { name: 'Our work' })).toHaveAttribute('aria-pressed', 'true');
    expect(asked).toEqual(['', 'our-work']);
    f = await frameOf(page, '#dfull iframe');
    await pressMenu(f, width);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('#dfull')).toBeHidden();
  });

  // None of the page's scripts run in these two (builder item 190), so the editor answers the presses itself, and
  // a slideshow is swiped or scrolled there, as it is anywhere scripts are off.
  test('the Overview’s picture of the site: Menu, the photos and a jump', async ({ page }) => {
    await at(page, width);
    const asked = await editor(page, '/presence.html');
    const f = await frameOf(page, '#siteFrame');
    asked.length = 0;
    const folded = await f.locator('header.site .menu-btn').isVisible();   // the picture is narrower than the screen
    if (width === PHONE) expect(folded).toBe(true);
    await pressMenu(f, folded ? PHONE : COMPUTER);
    await pressPhotos(f);
    await pressJump(f);
    if (width === PHONE) {   // the app's own page has room to move here, and a jump inside the picture must leave it be
      const jump = f.locator('#main').getByRole('link', { name: 'Slides' });
      await jump.evaluate((a) => a.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await jump.click();
      await expect(f.locator('#slides h2')).toBeInViewport();
      await page.evaluate(() => new Promise<void>((done) => { let n = 6; const next = () => (n-- ? requestAnimationFrame(next) : done()); next(); }));
      expect(await page.evaluate(() => [document.documentElement.scrollHeight > innerHeight + 40, scrollY])).toEqual([true, 0]);
    }
    expect(asked).toEqual([]);
    if (folded) await f.locator('header.site .menu-btn').click();
    await f.locator('.site-menu').getByRole('link', { name: 'Contact' }).click();   // and links still walk the site
    await expect.poll(() => asked.map((a) => a.split(' ')[1])).toEqual(['/contact/']);
  });
});

test('Versions on the canvas: a photo opens in an earlier version, as for a visitor, and never while editing', async ({ page }) => {
  await at(page, COMPUTER);
  await mountCanvas(page, { html: drawn('frame'), beforeGoto: async (p) => {
    // past versions on the canvas are the studio's
    await p.route('**/functions/v1/presence/portal/context', (r) => asJson(r, { ...(EDITOR['/portal/context'] as { data: Record<string, unknown> }).data, edition_features: ALL_FEATURES, is_agency: true }));
    await p.route('**/functions/v1/presence/publishes/checkpoints', (r) => asJson(r, []));
    await p.route('**/functions/v1/presence/publishes', (r) => asJson(r, VERSIONS['/publishes'].data));
  } });
  let f = await frameOf(page, '#designPreview');
  await f.locator('a.ga-zoom').first().click();
  await expect(f.locator('header.site')).toBeVisible();
  await expect(open(f)).toHaveCount(0);   // Edit: a press picks the section
  await page.locator('#dcModeSeg [data-dcmode="timewarp"]').click();
  await page.locator('#dcTwList .dc-tw-v').nth(1).click();
  await expect(page.locator('#dcTwMsg')).toContainText('November 8');
  f = await frameOf(page, '#designPreview');
  await pressPhotos(f);
});
