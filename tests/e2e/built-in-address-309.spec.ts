import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { waitForDomain } from '../../supabase/functions/presence/lib/built_in_address';
import { capabilitiesOf } from '../../supabase/functions/presence/lib/site_roles';

// Builder item 309: a site with no domain of its own waits for Google. Until a domain is connected it answers at its
// built-in address, and its pages there ask search engines to leave them out. A site on its own domain is never told
// so, whenever its files went up. First half: the site's real script in a real browser, the very same files read at
// each address (tests/presence/built_in_address_309_test.mjs drives the publish itself). Second half: what the
// editor's Google view says, with no domain and with one.

const ID = 'a1b2c3d4-e5f6-4000-8000-000000000001';
const BUILT_IN = 'presence-a1b2c3d4e5f6.netlify.app', DOMAIN = 'samplecafe.example';

test.describe('one site’s published files, read at each address', () => {
  const drawn = (path: string, extra = '') => `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Sample Cafe</title>\n${extra}<link rel="canonical" href="https://${BUILT_IN}${path}">\n</head>\n<body><h1>Sample Cafe</h1></body>\n</html>`;
  // as they go up while the site has no domain; one page the owner keeps off Google by itself
  const FILES = waitForDomain({
    'index.html': drawn('/'), 'menu/index.html': drawn('/menu/'),
    'about/index.html': drawn('/about/', '<meta name="robots" content="noindex">\n'),
    'robots.txt': `User-agent: *\nAllow: /\n\nSitemap: https://${BUILT_IN}/sitemap.xml\n`,
  }, `https://${BUILT_IN}`) as Record<string, string>;

  /** The host: the same files at every address, under the content rule a published site has (only its own scripts run). */
  async function host(page: Page) {
    const refused: string[] = [];
    page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); });
    await page.route((u) => u.hostname.endsWith(BUILT_IN) || u.hostname.endsWith(DOMAIN), (r) => {
      const path = new URL(r.request().url()).pathname.replace(/^\//, '').replace(/(^|\/)$/, '$1index.html');
      const body = FILES[path];
      if (body === undefined) return r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
      return r.fulfill({ status: 200, contentType: path.endsWith('.js') ? 'text/javascript; charset=utf-8' : path.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'" }, body });
    });
    return refused;
  }
  const read = async (page: Page, at: string) => {
    await page.goto(at);   // a deferred script has run by the time the page has loaded
    return page.evaluate(() => ({
      robots: [...document.querySelectorAll('meta[name="robots"]')].map((m) => (m as HTMLMetaElement).content),
      real: (document.querySelector('link[rel="canonical"]') as HTMLLinkElement).href,
      ran: [...document.scripts].filter((s) => s.src).length,
    }));
  };

  test('at the built-in address the pages say noindex, once', async ({ page }) => {
    const refused = await host(page);
    for (const path of ['/', '/menu/', '/about/']) {
      expect(await read(page, `https://${BUILT_IN}${path}`), path).toEqual({ robots: ['noindex'], real: `https://${BUILT_IN}${path}`, ran: 1 });
    }
    expect(refused, 'the site’s content rule lets its own script run').toEqual([]);
    const robots = await page.goto(`https://${BUILT_IN}/robots.txt`);
    expect(await robots!.text(), 'open to be read, no sitemap offered').toBe('User-agent: *\nAllow: /\n');
  });

  test('the same files on a domain connected after they went up: never noindex, and each page is its own original', async ({ page }) => {
    await host(page);
    for (const at of [`https://${DOMAIN}`, `https://www.${DOMAIN}`]) {
      for (const path of ['/', '/menu/']) {
        expect(await read(page, at + path), at + path).toEqual({ robots: [], real: at + path, ran: 1 });
      }
      // the one page the owner hid stays hidden there: that is their own choice
      expect((await read(page, at + '/about/')).robots).toEqual(['noindex']);
    }
  });

  test('a preview address of the same site is left as it is (the host keeps those out by itself)', async ({ page }) => {
    await host(page);
    expect((await read(page, `https://6a4b1c--${BUILT_IN}/`)).robots).toEqual([]);
  });

  test('a site drawn with its own domain carries none of it', () => {
    const own = { 'index.html': drawn('/').replace(BUILT_IN, DOMAIN), 'robots.txt': `User-agent: *\nAllow: /\n\nSitemap: https://${DOMAIN}/sitemap.xml\n` };
    expect(waitForDomain(own, `https://${DOMAIN}`)).toBe(own);
  });
});

// ── the editor's Google view ──
const TASKS = [
  { key: 'domain', priority: 'high', done: false, title: 'Put the site on your own domain', sub: 'Google starts once your own domain is connected.', go: 'domain' },
  { key: 'publish', priority: 'critical', done: true, title: 'Your site is published', sub: '', go: null },
];
function world(domain: string | null, over: Record<string, unknown> = {}) {
  const host = domain || BUILT_IN;
  return {
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/health': { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Tue, Jul 1', detail: 'published by you' }, domain: domain ? { label: domain, state: 'ok', detail: '' } : { label: 'No custom domain', state: 'none', detail: '' } } } },
    '/settings': { data: { blocks: [], section_meta: {}, pages: [], search_hidden: false, llms_txt: null } },
    '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/redirects': { data: [] },
    '/site': { data: { site: { id: ID, status: 'live', edition: 'presence', custom_domain: domain, template_slug: 'bistro', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' }, live: { key: 'live', words: 'Live', is_live: true, published: true }, identity: { business_name: 'Sample Cafe', seo_title: 'Sample Cafe, Burbank', seo_description: 'Breakfast and lunch.' }, location: {}, voice: {}, offerings: [], faqs: [], testimonials: [], posts: [] } },
    '/foundations/domain': { data: domain ? { custom_domain: domain, health: 'ok', all_ok: true, checklist: [] } : { custom_domain: null, health: 'no_domain' } },
    '/search/health': { data: { waits_for_domain: !domain, verification: { google: false, bing: false }, seo_fields: { title: true, description: true }, schema: { type: 'Restaurant', industry: 'restaurant' }, sitemap: true, robots: true, internal_links: 'correct_by_construction', hidden_pages: [], links: [] } },
    '/visibility': { data: { state: 'ready', waits_for_domain: !domain, address: { url: `https://${host}/`, domain: host, hosted: true }, score: null, ai: null, ai_check_url: 'https://tools.example.com/ai-visibility',
      console: { status: 'disconnected', health: 'unknown', reason: '', readiness: 'connect', has_data: false, connect_href: '/connections.html' }, listing: { status: 'disconnected', health: 'unknown', reason: '', property: null, data: null, connect_href: '/connections.html' },
      tools: { ready: true, redirects: 0, verification: { google: false, bing: false }, sitemap: `https://${host}/sitemap.xml`, llms: { set: false, chars: 0, url: `https://${host}/llms.txt`, max: 4000 }, hidden: false },
      tasks: domain ? TASKS.map((t) => ({ ...t, done: true, sub: '', go: null })) : TASKS, movers: null, follow: { count: 0, max: 10 } } },
    ...over,
  };
}
async function openGoogle(page: Page, api: Record<string, unknown>) {
  await pinClock(page);
  await installApp(page, { api: api as never });
  await page.goto('/presence.html#search');
  await expect(page.locator('#svTools')).toBeVisible();
  await expect(page.locator('#searchCard')).toContainText('To change how one page shows on Google');   // both reads are in
}
const tile = (page: Page, key: string) => page.locator(`#svTools [data-tool="${key}"] small`);
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

test.describe('the Google view says when Google starts', () => {
  test('with no domain: said first and plainly, with the way to connect one', async ({ page }) => {
    await openGoogle(page, world(null));
    const card = page.locator('#svWaitCard');
    await expect(card.getByRole('heading', { name: 'Google starts once your own domain is connected' })).toBeVisible();
    await expect(card).toContainText('This site is on its built-in address for now, so search engines are asked to leave it out. Anyone with the link can still open it.');
    expect(await page.evaluate(() => document.querySelector('#view-search > section:not([hidden]), #view-search > div:not([hidden])')?.id), 'before anything else on the view').toBe('svWaitCard');
    await noSideScroll(page);
    await card.getByRole('button', { name: 'Connect your domain' }).click();
    await expect(page.locator('#deskTitle')).toHaveText('Domain & email');   // the sheet a domain is connected on
    await expect(page.locator('#deskTitle')).toBeVisible();
  });

  test('with no domain: nothing else on the view says Google can list it already', async ({ page }) => {
    await openGoogle(page, world(null));
    await expect(tile(page, 'hide')).toHaveText('Off: no domain yet');
    await expect(page.locator('#srpUrl')).toHaveText('yourdomain.com');
    await expect(page.locator('#srpUrl')).toHaveClass(/muted/);
    await expect(page.locator('#srpHint')).toHaveText('What Google will show for your home page once your own domain is connected. It changes as you type below.');
    await expect(page.locator('#searchCard')).toContainText('Google starts once your own domain is connected. Until then, search engines are asked to leave this site out.');
    for (const words of ['Google can read your site', 'Google can list it', 'What Google shows for your home page']) await expect(page.locator('#view-search')).not.toContainText(words);
    await page.locator('#svTools [data-tool="sitemap"]').click();
    await expect(page.locator('dialog.sv-dlg')).toContainText('Google is told about it once your own domain is connected.');
    await expect(page.locator('dialog.sv-dlg')).not.toContainText('Google finds it on its own');
  });

  test('with their own domain: no such card, and the view reads as it did', async ({ page }) => {
    await openGoogle(page, world(DOMAIN));
    await expect(page.locator('#svWaitCard')).toBeHidden();
    await expect(tile(page, 'hide')).toHaveText('Off: Google can list it');
    await expect(page.locator('#srpUrl')).toHaveText(DOMAIN);
    await expect(page.locator('#srpUrl')).not.toHaveClass(/muted/);
    await expect(page.locator('#srpHint')).toHaveText('What Google shows for your home page. It changes as you type below; the wording reaches Google when you publish.');
    await expect(page.locator('#searchCard')).toContainText('Google can read your site: the sitemap, each page’s details and your business listing are built in.');
    await expect(page.locator('#seoTasks')).toContainText('Everything here is done. Google has what it needs.');
    await expect(page.locator('#view-search')).not.toContainText('Google starts once your own domain is connected', { useInnerText: true });
    await noSideScroll(page);
  });

  test('a domain connected since the page loaded: the server’s word wins, and the card goes', async ({ page }) => {
    const fresh = world(DOMAIN);
    await openGoogle(page, { ...world(null), '/visibility': fresh['/visibility'], '/search/health': fresh['/search/health'] });
    await expect(page.locator('#svWaitCard')).toBeHidden();
    await expect(tile(page, 'hide')).toHaveText('Off: Google can list it');
  });

  test('connecting one from the card: the view under the sheet stops asking for it', async ({ page }) => {
    const none = world(null), own = world(DOMAIN);
    await openGoogle(page, { ...none, '/foundations': { data: { domain: { name: null, sentence: '' }, dns: { record_count: 0, records: [], sentence: '' }, ssl: { state: 'n/a', sentence: '' }, email: { has_mail: false, spf: false, dmarc: false, sentence: '' }, hosting: { managed: true, sentence: '' } } }, '/foundations/plans': { data: [] }, '/launch': { data: { launched: false, sentence: '', items: [] } } });
    await expect(page.locator('#domainCard')).toContainText('Your site is on its built-in address');
    // from here the server knows the domain, once it is sent
    const sent: unknown[] = [];
    const answer = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    await page.route(/\/functions\/v1\/presence\/foundations\/domain$/, (r) => {
      if (r.request().method() === 'POST') sent.push(r.request().postDataJSON());
      return r.fulfill(answer(sent.length ? own['/foundations/domain'] : none['/foundations/domain']));
    });
    await page.route(/\/functions\/v1\/presence\/visibility$/, (r) => r.fulfill(answer((sent.length ? own : none)['/visibility'])));
    await page.locator('#svWaitCard').getByRole('button', { name: 'Connect your domain' }).click();
    await page.getByPlaceholder('yourbusiness.com').fill(DOMAIN);
    await page.getByRole('button', { name: 'Connect it →' }).click();
    await expect(page.locator('#svWaitCard')).toBeHidden();
    await expect(page.locator('#domainCard')).toContainText(`${DOMAIN} is live and secure.`);
    expect(sent).toEqual([{ domain: DOMAIN }]);
  });

  test('not known whether there is a domain: nothing is said about waiting', async ({ page }) => {
    const w = world(null);
    const site = w['/site'] as { data: { site: Record<string, unknown> } };
    delete site.data.site.custom_domain;
    const vis = w['/visibility'] as { data: Record<string, unknown> }, health = w['/search/health'] as { data: Record<string, unknown> };
    delete vis.data.waits_for_domain; delete health.data.waits_for_domain;
    await openGoogle(page, w);
    await expect(page.locator('#svWaitCard')).toBeHidden();
    await expect(tile(page, 'hide')).toHaveText('Off: Google can list it');
  });

  test('someone who can’t change the domain is told who can', async ({ page }) => {
    await openGoogle(page, world(null, { '/portal/context': { data: { site_role: 'business_staff', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, is_managed_client: false,
      sees_full_workspace: true, is_client_portal: false, capabilities: capabilitiesOf('business_staff'), landing: '/today.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null, scope: null } } }));
    const card = page.locator('#svWaitCard');
    await expect(card.getByText('Ask the account owner to connect it.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Connect your domain' })).toBeHidden();
  });
});
