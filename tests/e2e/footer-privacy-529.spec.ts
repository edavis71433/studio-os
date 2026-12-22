import { test, expect, Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, STUDIO_NAV, ALL_FEATURES, pressButton } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 529: Business details has a Footer and privacy card. A line of the owner's own at the
// foot of every page (a licence number, a disclaimer), up to three links beside Privacy and
// Accessibility (one of the site's pages or a page on another website, https only), the privacy
// page's own words under the text Studio OS writes, or the owner's own privacy page in its place.
// Each saves as typed and goes live with the next publish; the card draws how the footer and the
// privacy page's end will look. The server's half (the checks, the drawing, the publish check) is
// tests/presence/footer_privacy_529_test.mjs. Every business and address here is made up.
const SITE = { id: 's1', edition: 'presence', status: 'live', template_slug: 'harbor', template_version: 1, custom_domain: 'copper.example', last_published_at: '2026-11-08T12:00:00Z' };
const IDENTITY = { business_name: 'Copper Line', tagline: 'Plumbing done right', description: 'Plumbers in Glendale.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' };
const HEALTH = { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Sun, Nov 8', detail: 'published by you' }, domain: { label: 'copper.example', state: 'ok', detail: '' } } } };
const ctx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, scope: null, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };
const PAGES = [{ slug: 'gallery', title: 'Gallery', blocks: [] }, { slug: 'our-privacy', title: 'Our privacy', blocks: [] }];
// what the database holds once APPLY-0645 is in: the four, empty
const AFTER_0645 = { footer_line: '', footer_links: null, privacy_words: '', privacy_url: '' };
type Saved = Record<string, unknown>;

async function mount(page: Page, settings: Saved) {
  let cur: Saved = { industry_key: 'plumber', pages: PAGES, ...settings };
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity: IDENTITY, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/health': HEALTH, '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } }, '/brand/profile': { data: null },
    '/portal/context': ctx,
  } });
  const saves: Saved[] = [], previews: string[] = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request(), url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (req.method() === 'GET' && path === '/settings') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: cur }) });
    if (req.method() === 'GET' && path === '/preview') {
      previews.push(url.searchParams.get('page') || '/');
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"><title>Privacy</title></head><body><main><h1>Privacy policy</h1></main></body></html>' });
    }
    if (req.method() === 'PUT' && path === '/settings') {
      const body = req.postDataJSON() as Saved;
      // the server refuses an own page "elsewhere" on this very website (tests/presence/footer_privacy_529_test.mjs B8b)
      if (String(body.privacy_url || '').includes('copper.example')) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'validation_failed', message: 'That address is on this website. To use one of your own pages, pick it from the list of your pages.' }) });
      saves.push(body);
      cur = { ...cur, ...body };   // the server keeps what it was sent (its own checks are the pure suite's)
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: cur }) });
    }
    return route.fallback();
  });
  await pinClock(page);   // the preview's year, and the fixtures' last publish
  await page.goto('/presence.html#business');
  await expect(page.locator('#f-business_name')).toHaveValue('Copper Line');
  return { saves, previews, now: () => cur };
}
const card = (page: Page) => page.locator('#footPrivacy');
const axeClean = async (page: Page, scope: string) => {
  // a colour read mid-fade is no colour at all: wait for the page's own transitions to end (spinners run forever)
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || (a.effect && a.effect.getTiming().iterations === Infinity)), null, { timeout: 8000 }).catch(() => {});
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).include(scope).analyze();
  const bad = r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(bad.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ') + ' ' + n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
};

test.describe('Footer and privacy words in Business details (builder item 529)', () => {
  test('before APPLY-0645 the card isn’t offered', async ({ page }) => {
    await mount(page, {});
    await expect(page.locator('#view-business')).toBeVisible();
    await expect(page.locator('#privacyWrap')).toBeVisible();
    await expect(card(page)).toBeHidden();
  });

  test('after it, the card is there, with the footer drawn as it will look', async ({ page }) => {
    await mount(page, AFTER_0645);
    await expect(card(page)).toBeVisible();
    await expect(page.locator('#fpPrevFoot')).toContainText('© 2026 Copper Line');
    await expect(page.locator('#fpPrevFoot .fp-foot-links')).toHaveText('Privacy · Accessibility');
  });

  test('a line of your own saves as typed and shows in the footer’s picture', async ({ page }) => {
    const { saves } = await mount(page, AFTER_0645);
    await page.locator('#f-footer_line').fill('Licensed and insured. CSLB #1012345');
    await expect(page.locator('#fpPrevFoot .fp-foot-line')).toHaveText('Licensed and insured. CSLB #1012345');
    await expect.poll(() => saves.find((b) => 'footer_line' in b)?.footer_line, { timeout: 8000 }).toBe('Licensed and insured. CSLB #1012345');
    await expect(page.locator('#save-footpriv')).toHaveText('Saved just now');
  });

  test('footer links: one of your pages, a page on another website; a bad address is refused in plain words and never sent', async ({ page }) => {
    const { saves } = await mount(page, AFTER_0645);
    await pressButton(page.locator('#fpAddLink'));
    const row = (n: number) => page.locator('#fpLinks .fp-link').nth(n);
    await row(0).locator('.fp-words').fill('Gallery');
    await row(0).locator('.fp-to').selectOption('/gallery/');
    await expect.poll(() => JSON.stringify(saves.filter((b) => 'footer_links' in b).at(-1)?.footer_links), { timeout: 8000 }).toBe(JSON.stringify([{ label: 'Gallery', href: '/gallery/' }]));
    await pressButton(page.locator('#fpAddLink'));
    await row(1).locator('.fp-words').fill('Warranty');
    await row(1).locator('.fp-to').selectOption('');
    await expect(row(1).locator('.fp-url')).toBeFocused();
    await row(1).locator('.fp-url').fill('javascript:alert(1)');
    await row(1).locator('.fp-url').press('Tab');
    await expect(page.locator('#fpLinksErr')).toHaveText('“Warranty” can’t go to that address. Pick one of your pages, or use an address that starts with https://.');
    await row(1).locator('.fp-url').fill('warranty.example/terms');
    await row(1).locator('.fp-url').press('Tab');   // an address typed without https:// is taken as one
    await expect(row(1).locator('.fp-url')).toHaveValue('https://warranty.example/terms');
    await expect.poll(() => JSON.stringify(saves.filter((b) => 'footer_links' in b).at(-1)?.footer_links), { timeout: 8000 })
      .toBe(JSON.stringify([{ label: 'Gallery', href: '/gallery/' }, { label: 'Warranty', href: 'https://warranty.example/terms' }]));
    await expect(page.locator('#fpLinksErr')).toBeHidden();
    expect(saves.some((b) => JSON.stringify(b).includes('javascript:'))).toBe(false);
    await expect(page.locator('#fpPrevFoot .fp-foot-links')).toHaveText('Privacy · Accessibility · Gallery · Warranty');
    await pressButton(page.locator('#fpAddLink'));
    await expect(page.locator('#fpAddLink')).toBeHidden();   // three at most
    await pressButton(row(2).locator('.fp-rm'));
    await expect(page.locator('#fpAddLink')).toBeVisible();
    await pressButton(row(0).locator('.fp-rm'));
    await expect.poll(() => JSON.stringify(saves.filter((b) => 'footer_links' in b).at(-1)?.footer_links), { timeout: 8000 }).toBe(JSON.stringify([{ label: 'Warranty', href: 'https://warranty.example/terms' }]));
  });

  test('your own words save under ours, and See the whole page opens the draft at /privacy/', async ({ page }) => {
    const { saves, previews } = await mount(page, AFTER_0645);
    await expect(page.locator('#fpPrevPriv')).toContainText('Your own words show here, under ours, once you add them.');
    await page.locator('#f-privacy_words').fill('We follow California law.\n\nAsk us anything.');
    await expect(page.locator('#fpPrevPriv')).toContainText('Our own words');
    await expect(page.locator('#fpPrevPriv')).toContainText('Ask us anything.');
    await expect.poll(() => saves.find((b) => 'privacy_words' in b)?.privacy_words, { timeout: 8000 }).toBe('We follow California law.\n\nAsk us anything.');
    await pressButton(page.locator('#fpSeePriv'));
    await expect.poll(() => previews.at(-1)).toBe('/privacy/');
  });

  test('a save landing leaves the button under a finger as it is (Safari drops a tap on words that are replaced)', async ({ page }) => {
    const { saves } = await mount(page, AFTER_0645);
    const words = await page.locator('#fpSeePriv').evaluateHandle((b) => b.firstChild);
    await page.locator('#f-privacy_words').fill('We follow California law.');
    await expect.poll(() => saves.some((b) => 'privacy_words' in b), { timeout: 8000 }).toBe(true);
    await expect(page.locator('#save-footpriv')).toHaveText('Saved just now');
    expect(await words.evaluate((n) => n === document.getElementById('fpSeePriv')!.firstChild)).toBe(true);
  });

  test('a card says Saving, Saved and Not saved without moving, on its own card and clear of what is there', async ({ page }) => {
    await mount(page, AFTER_0645);
    for (const width of [320, 390, 600, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const wrong = await page.evaluate(() => ['save-identity', 'save-location', 'save-hours', 'save-footpriv', 'save-privacy'].flatMap((id) => {
        const say = (window as unknown as { whisper: (id: string, state: string) => void }).whisper, out: string[] = [];
        const line = document.getElementById(id)!, head = line.closest('h5')!, card = line.closest('.biz-card')!;
        const words = (n: Node) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
        const meet = (a: DOMRect, b: DOMRect) => a.width > 0 && b.width > 0 && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const still = head.getBoundingClientRect().height;
        for (const state of ['unsaved', 'saving', 'saved', 'failed', 'notsent']) {
          say(id, state);
          const said = words(line), tap = line.getBoundingClientRect(), c = card.getBoundingClientRect();
          if (Math.abs(head.getBoundingClientRect().height - still) > 0.5) out.push(`${id} ${state}: the card moved`);
          if (said.left < c.left || said.right > c.right || said.top < c.top || said.bottom > c.bottom) out.push(`${id} ${state}: off its card`);
          if ([...head.childNodes].some((n) => n !== line && meet(said, words(n)))) out.push(`${id} ${state}: over the heading`);
          if ([...card.querySelectorAll('button,input,textarea,select,a')].some((el) => meet(tap, el.getBoundingClientRect()))) out.push(`${id} ${state}: over a control`);
        }
        say(id, ''); return out;
      }));
      expect(wrong, `${width} wide`).toEqual([]);
    }
  });

  test('My own page: one of your pages, or one on another website (https only); then back to ours', async ({ page }) => {
    const { saves, now } = await mount(page, AFTER_0645);
    await page.locator('#footPrivacy input[name="fpPriv"][value="own"]').check();
    await expect(page.locator('#fpOwn')).toBeVisible();
    await expect(page.locator('#fpOurs')).toBeHidden();
    await page.locator('#fpOwnPick').selectOption('page:our-privacy');
    await expect.poll(() => (now().pages as Array<{ slug: string; serves?: string }>).find((p) => p.slug === 'our-privacy')?.serves, { timeout: 8000 }).toBe('privacy');
    expect(saves.at(-1)?.privacy_url).toBe('');
    await expect(page.locator('#fpPrevPriv')).toContainText('Your page “Our privacy” shows at /privacy/');
    await page.locator('#fpOwnPick').selectOption('url');
    await page.locator('#fpOwnUrl').fill('http://law.example/privacy');
    await page.locator('#fpOwnUrl').press('Enter');
    await expect(page.locator('#fpOwnErr')).toHaveText('Your page’s address has to start with https://, like https://example.com/privacy.');
    expect(saves.some((b) => String(b.privacy_url || '').startsWith('http:'))).toBe(false);
    await page.locator('#fpOwnUrl').fill('https://law.example/privacy');
    await page.locator('#fpOwnUrl').press('Enter');
    await expect.poll(() => now().privacy_url, { timeout: 8000 }).toBe('https://law.example/privacy');
    expect((now().pages as Array<{ serves?: string }>).some((p) => p.serves === 'privacy')).toBe(false);   // one own page, never two
    await expect(page.locator('#fpPrevPriv')).toContainText('Your footer’s Privacy link opens your page at https://law.example/privacy. We don’t publish ours.');
    await page.locator('#footPrivacy input[name="fpPriv"][value="ours"]').check();
    await expect.poll(() => now().privacy_url, { timeout: 8000 }).toBe('');
    await expect(page.locator('#fpOurs')).toBeVisible();
  });

  test('an own page “elsewhere” on this very website is refused under its box, and nothing changes', async ({ page }) => {
    const { now } = await mount(page, AFTER_0645);
    await page.locator('#footPrivacy input[name="fpPriv"][value="own"]').check();
    await page.locator('#fpOwnPick').selectOption('url');
    await page.locator('#fpOwnUrl').fill('https://copper.example/privacy/');
    await page.locator('#fpOwnUrl').press('Enter');
    await expect(page.locator('#fpOwnErr')).toHaveText('That address is on this website. To use one of your own pages, pick it from the list of your pages.');
    expect(now().privacy_url).toBe('');
    await expect(page.locator('#save-footpriv')).toHaveText('Not saved');   // a refusal has nothing to send again
  });

  test('saved words, links and an own page elsewhere come back after a reload', async ({ page }) => {
    await mount(page, { ...AFTER_0645, footer_line: 'CSLB #1012345', footer_links: [{ label: 'Terms', href: 'https://law.example/terms' }], privacy_url: 'https://law.example/privacy' });
    await expect(page.locator('#f-footer_line')).toHaveValue('CSLB #1012345');
    await expect(page.locator('#fpLinks .fp-link .fp-url')).toHaveValue('https://law.example/terms');
    await expect(page.locator('#footPrivacy input[name="fpPriv"][value="own"]')).toBeChecked();
    await expect(page.locator('#fpOwnUrl')).toHaveValue('https://law.example/privacy');
    await expect(page.locator('#fpPrevFoot .fp-foot-links')).toHaveText('Privacy · Accessibility · Terms');
  });

  test('the Pages card’s Privacy and accessibility says when the privacy page is elsewhere; picking one of your pages there takes that off, in one save', async ({ page }) => {
    let settings: Saved = { ...AFTER_0645, privacy_url: 'https://law.example/privacy', blocks: [{ type: 'title', title: 'Your heading' }], section_meta: { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} }, pages: PAGES };
    await installApp(page, { api: {
      '/site': { data: { site: { ...SITE, netlify_site_id: 'abc' }, identity: IDENTITY, location: { city: 'Glendale' } } },
      '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': HEALTH, '/notes': { data: [] }, '/moments': { data: [] },
      '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
      '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
      '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/page-locks': { data: { ids: [], ready: true } },
      '/portal/context': ctx,
    } });
    const writes: Saved[] = [];
    await page.route('**/functions/v1/presence/**', (route: Route) => {
      const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      if (req.method() === 'GET' && path === '/settings') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
      if (req.method() === 'GET' && path === '/preview') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"></head><body><header class="site"><b>Copper Line</b></header><main id="main"><section class="hero" data-dds-core="hero"><h1>Copper Line</h1></section><section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section></main></body></html>' });
      if (req.method() === 'PUT' && path === '/settings') { const body = req.postDataJSON() as Saved; writes.push(body); settings = { ...settings, ...body }; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) }); }
      return route.fallback();
    });
    await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
    await pinClock(page);
    await page.goto('/presence.html#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
    await pressButton(page.locator('#dcPageSwitch'));
    await expect(page.locator('#pagesCard')).toHaveClass(/\bon\b/);
    await pressButton(page.locator('#pcLegal'));
    await expect(page.locator('#pcLegalPane')).toBeVisible();
    await expect(page.locator('#pcLegalPane')).toContainText('Your footer’s Privacy link opens your own page on another website, https://law.example/privacy, and we don’t publish ours. Change it in Business details, under Footer and privacy.');
    const priv = page.locator('#pcLegalSeg-privacy');
    await expect(priv.getByRole('button', { name: 'Written for you' })).toHaveAttribute('aria-pressed', 'false');
    await expect(priv.getByRole('button', { name: 'One of my pages' })).toHaveAttribute('aria-pressed', 'false');
    await pressButton(priv.getByRole('button', { name: 'One of my pages' }));
    await expect.poll(() => writes.length, { timeout: 8000 }).toBeGreaterThan(0);
    const w = writes.at(-1)!;
    expect(w.privacy_url).toBe('');   // one save: the page stands in, and the address elsewhere comes off
    expect((w.pages as Array<{ slug: string; serves?: string }>).filter((x) => x.serves === 'privacy').map((x) => x.slug)).toEqual(['gallery']);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe finds nothing serious in the card, ${scheme}, with links and an own page open`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await mount(page, { ...AFTER_0645, footer_line: 'CSLB #1012345', footer_links: [{ label: 'Gallery', href: '/gallery/' }, { label: 'Terms', href: 'https://law.example/terms' }], privacy_words: 'We follow California law.' });
      await card(page).scrollIntoViewIfNeeded();
      await axeClean(page, '#footPrivacy');
      await page.locator('#footPrivacy input[name="fpPriv"][value="own"]').check();
      await page.locator('#fpOwnPick').selectOption('url');
      await expect(page.locator('#fpOwnUrl')).toBeVisible();
      await axeClean(page, '#footPrivacy');
    });
  }
});
