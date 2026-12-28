import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { galleryPayload } from '../../supabase/functions/presence/lib/design_gallery.ts';

// Builder items 522 and 524 (Nov 29 2026 whole-product check, going-live gaps 2 and 4):
//   · a customer whose website lives on its own host is offered Move this website here: New
//     site's sheet builds their new site, and the old address stays on file;
//   · the editor's Search tab shows the move's steps in order, each with its button;
//   · the Old addresses sheet keeps the old site's page list, checks each old address on the
//     live site, and lists the addresses people tried last week that aren't here, each with
//     Add a forward; the switch opens Domain & email with the old domain typed in.
// Hermetic; every name is made up. The server's side is tests/presence/move_over_524_test.mjs
// and tests/presence/customers_241_test.mjs.

const CID = 'cccccccc-5220-4522-8522-cccccccccccc';
const SITE = 'eeeeeeee-5220-4522-8522-eeeeeeeeeeee';
const OLD = 'old-bakery.example';
const NOW = '2026-11-30T15:00:00Z';   // the dates below are this week's

// ═══ the customer's profile, and New site's sheet for a move ═══
const customer = (over: Record<string, unknown> = {}) => ({ data: {
  client_id: CID, business_name: 'Acme Bakery', person: { name: 'Rae Lin', email: 'rae@acme.example', company: 'Acme Bakery' },
  website: { state: 'elsewhere', site_id: SITE, address: OLD, live: false, last_published_at: null, in_trash: false },
  portal: { state: 'none', email: 'rae@acme.example', invited_at: null, seen_at: null },
  offers: { create_website: false, move_here: true, invite: true, invite_again: false, delete: true, can_manage_sites: true },
  ...over,
} });
const RECORD = { data: {
  identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: SITE, project_id: null },
  header: { name: 'Acme Bakery', person: 'Rae Lin', company: 'Acme Bakery', email: 'rae@acme.example', phone: '', status: 'customer' },
  highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false },
  default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [],
} };
const PROFILE_API = (over: Record<string, unknown> = {}) => ({
  '/crm/record': RECORD,
  '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } },
  '/sales/stages': { data: { chances: {} } },
  [`/sales/customers/${CID}`]: customer(),
  ...over,
});

test.describe('item 522: Move this website here', () => {
  test('a customer whose site lives on its own host is offered the move, which keeps the address', async ({ page }) => {
    await installApp(page, { api: PROFILE_API() });
    await pinClock(page, NOW); await page.goto(`/crm.html?client_id=${CID}`);
    const steps = page.locator('#custsteps');
    await expect(steps.getByRole('heading', { name: 'Hosted elsewhere' })).toBeVisible();
    await expect(steps).toContainText(`Build their new website here. ${OLD} stays up, untouched, until you switch the domain.`);
    await expect(steps.getByRole('link', { name: /Move this website here/ })).toHaveAttribute('href', `/sites.html?for=${CID}&move=1`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('once moved, the profile says where it moves from', async ({ page }) => {
    await installApp(page, { api: PROFILE_API({ [`/sales/customers/${CID}`]: customer({
      website: { state: 'ours', site_id: SITE, address: 'https://presence-eeeeeeee5220.netlify.app', live: false, state_words: 'Not live yet', last_published_at: null, in_trash: false, moving_from: OLD },
      offers: { create_website: false, move_here: false, invite: true, invite_again: false, delete: true, can_manage_sites: true },
    }) }) });
    await pinClock(page, NOW); await page.goto(`/crm.html?client_id=${CID}`);
    await expect(page.locator('#csMovingFrom')).toHaveText(`Moving from ${OLD}, which stays up until the switch.`);
    await expect(page.locator('#custsteps').getByRole('link', { name: /Edit website/ })).toBeVisible();
  });

  test('New site’s sheet builds it as a move, says the old site stays up, and opens the editor on Search', async ({ page }) => {
    const TEMPLATES = [['atelier', 'Atelier'], ['aurora', 'Aurora'], ['business-classic', 'Business Classic'], ['editorial', 'Editorial'], ['harbor', 'Harbor'], ['meadow', 'Meadow'], ['restaurant-classic', 'Restaurant Classic'], ['slate', 'Slate']].map(([slug, name]) => ({ slug, name }));
    const SITES_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
    const studioContext = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: SITES_NAV, plan_key: 'agency', upsell: null } };
    let sent: Record<string, unknown> | null = null;
    await installApp(page, { api: {
      '/portal/context': studioContext,
      '/agency/sites': { data: [], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90, room: { used: 2, limit: 25, full: false } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
      '/agency/designs': { data: galleryPayload(TEMPLATES) }, '/agency/kits': { data: [] },
      [`/sales/customers/${CID}`]: customer(),
    } });
    await page.route(/\/functions\/v1\/presence\/agency\/sites$/, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const b = route.request().postDataJSON(); sent = b;
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { site_id: SITE, client_id: CID, name: String(b.business_name), kit: null, look: null, industry: null, for_customer: true } }) });
    });
    await pinClock(page, NOW); await page.goto(`/sites.html?for=${CID}&move=1`);
    const dlg = page.locator('#newDlg');
    await expect(dlg.locator('#newHead')).toHaveText('Move Acme Bakery’s website here');
    await expect(dlg).toContainText(`Build the new site in private. ${OLD} stays up, untouched, until you switch the domain. Nobody is emailed.`);
    await expect(dlg.locator('#new-submit')).toHaveText('Build the new site');
    await expect.poll(() => new URL(page.url()).search).toBe('');   // a reload doesn't open the sheet again
    await dlg.locator('#new-submit').click();
    await expect.poll(() => sent && sent.client_id).toBe(CID);
    expect(sent).toMatchObject({ business_name: 'Acme Bakery', client_id: CID, move: true });
    await expect(dlg.locator('#new-move-line')).toHaveText(`Their old address stays on file: ${OLD}. Next, in the editor’s Google tab, keep the old site’s page list while it still shows the old site.`);
    await expect(dlg.locator('#new-open')).toHaveAttribute('href', /\/presence\.html\?client=.*#search$/);
  });
});

// ═══ the editor: the move's steps, and the old addresses sheet ═══
const PAGE_API = {
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/health': { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Sun, Nov 29', detail: 'published by you' }, domain: { label: 'Not connected', state: 'none', detail: '' } } } },
  '/settings': { data: { blocks: [], section_meta: {}, pages: [], search_hidden: false, llms_txt: null } },
  '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/site': { data: { site: { id: SITE, status: 'live', edition: 'presence', custom_domain: null, template_slug: 'harbor', last_published_at: '2026-11-29T00:00:00Z', netlify_site_id: 'n1' }, identity: { business_name: 'Acme Bakery', seo_title: '', seo_description: '' }, location: {}, voice: {}, offerings: [], faqs: [], testimonials: [], posts: [] } },
  '/search/health': { data: { verification: { google: false, bing: false }, seo_fields: { title: false, description: false }, schema: { type: 'Bakery', industry: 'bakery' }, sitemap: true, robots: true, internal_links: 'correct_by_construction', hidden_pages: [], links: [] } },
  '/visibility': { data: { state: 'ready', address: { url: 'https://presence-eeeeeeee5220.netlify.app/', domain: null, hosted: true }, score: null, ai: null, ai_check_url: '', console: { status: 'disconnected', health: 'unknown', reason: '', last_sync_at: null, connect_href: '/connections.html', readiness: 'connect', unavailable: false, has_data: false }, listing: { status: 'disconnected', health: 'unknown', reason: '', last_sync_at: null, connect_href: '/connections.html', property: null, data: null }, tools: { ready: true, redirects: 2, verification: { google: false, bing: false }, sitemap: 'https://presence-eeeeeeee5220.netlify.app/sitemap.xml', llms: { set: false, chars: 0, url: '', max: 4000 }, hidden: false }, tasks: [], movers: null, follow: null } },
};
const MOVE = { data: { moving: true, ready: true, host: OLD, address: `https://${OLD}/`, switched: false, domain: null, facts: {}, done: 2, total: 6, steps: [
  { key: 'list', state: 'done', title: 'Keep the old site’s page list', words: '3 page addresses kept on Nov 30.' },
  { key: 'forwards', state: 'todo', title: 'Send every old address somewhere', words: '1 old address has nowhere to go yet.' },
  { key: 'publish', state: 'done', title: 'Publish, and look it over at the built-in address', words: 'Published. The old site stays up until the switch.' },
  { key: 'switch', state: 'todo', title: `Switch ${OLD} over`, words: `When the client says yes, connect ${OLD} on Domain & email. Until then nothing changes for their visitors.` },
  { key: 'check', state: 'todo', title: 'Check every old address', words: 'Ask for each kept address on the live site, before the switch and again on the day.' },
  { key: 'tried', state: 'waiting', title: 'Watch the addresses people try', words: 'After the switch, the addresses visitors try that aren’t here are listed, each with Add a forward.' },
] } };
const OLD_LIST = (checked = false) => ({ data: { ready: true, host: OLD, read_at: '2026-11-30T10:00:00Z', total: 3, live: true, address: 'https://presence-eeeeeeee5220.netlify.app',
  counts: { page: 0, forward: 2, none: 1 }, checked: checked ? { page: 0, forwards: 2, missing: 1, error: 0, at: '2026-11-30T11:00:00Z' } : { page: 0, forwards: 0, missing: 0, error: 0, at: null },
  pages: [
    { path: '/about-us', source: 'sitemap', now: 'forward', to: '/about/', checked_at: checked ? '2026-11-30T11:00:00Z' : null, check: checked ? 'forwards' : null, lands_at: checked ? '/about/' : '' },
    { path: '/blog/fresh-bread', source: 'sitemap', now: 'forward', to: '/updates/*', checked_at: checked ? '2026-11-30T11:00:00Z' : null, check: checked ? 'forwards' : null, lands_at: checked ? '/updates/fresh-bread/' : '' },
    { path: '/careers', source: 'sitemap', now: 'none', to: null, checked_at: checked ? '2026-11-30T11:00:00Z' : null, check: checked ? 'missing' : null, lands_at: '' },
  ] } });

async function openSearch(page: Page, list?: unknown) {
  const checks: unknown[] = [];
  let checked = false;
  await installApp(page, { api: {
    ...PAGE_API, '/move': MOVE,
    '/redirects/missed': { data: { days: 7, rows: [{ path: '/old-specials', tries: 5, people: 3, last_at: '2026-11-29T10:00:00Z', suggest: '/menu/' }] } },
    '/foundations': { data: { domain: { name: null, sentence: 'No custom domain yet.' }, dns: { record_count: 0, records: [], sentence: 'Nothing to read yet.' }, ssl: { state: 'n/a', sentence: 'The padlock comes by itself.' }, email: { has_mail: false, spf: false, dmarc: false, provider: null, missing: [], sentence: 'No email.' }, hosting: { managed: true, sentence: 'Your site is hosted here.' }, cleared_plans: [] } },
    '/foundations/plans': { data: [] }, '/foundations/domain': { data: { custom_domain: null, health: 'none' } },
    '/foundations/domain/lookup': { data: { name: OLD, found: true, registered_name: OLD, records_at: { company: 'Squarespace Domains', sign_in: 'https://account.squarespace.example/domains' }, renew_at: { company: 'Squarespace Domains' } } },
  } });
  await page.route(/\/functions\/v1\/presence\/redirects\/old(\/check)?$/, async (route: Route) => {
    const r = route.request();
    if (r.method() === 'POST' && r.url().endsWith('/check')) {
      const b = r.postDataJSON(); checks.push(b); checked = true;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { at: '2026-11-30T11:00:00Z', checked: (b.paths || []).map((p: string) => ({ path: p, check: p === '/careers' ? 'missing' : 'forwards', lands_at: '', checked_at: '2026-11-30T11:00:00Z' })) } }) });
    }
    if (r.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list || OLD_LIST(checked)) });
    return route.fallback();
  });
  await page.route(/\/functions\/v1\/presence\/redirects(\?.*)?$/, (route: Route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ id: 'r1', from_path: '/about-us/', to_path: '/about/' }, { id: 'r2', from_path: '/blog/*', to_path: '/updates/*' }], cap: 500 }) })
    : route.fallback());
  await pinClock(page, NOW); await page.goto('/presence.html#search');
  const got = page.getByRole('button', { name: 'Got it' }); if (await got.count()) await got.first().click().catch(() => {});
  const card = page.locator('#mvCard');
  await expect(card).toBeVisible();
  return { card, checks };
}

test.describe('item 524: the move’s steps and the old addresses', () => {
  test('the Search tab shows the move’s steps in order, each one’s state said in words', async ({ page }) => {
    const { card } = await openSearch(page);
    await expect(card.getByRole('heading', { name: `Moving from ${OLD}` })).toBeVisible();
    await expect(page.locator('#mvN')).toHaveText('2 of 6 done');
    const steps = card.locator('.mv-step');
    await expect(steps).toHaveCount(6);
    await expect(steps.nth(0)).toHaveClass(/done/);
    await expect(steps.nth(0)).toContainText('Done: Keep the old site’s page list');
    await expect(steps.nth(1)).toContainText('To do: Send every old address somewhere');
    await expect(steps.nth(5)).toContainText('Later: Watch the addresses people try');
    await expect(steps.nth(1).getByRole('button', { name: 'Forward them' })).toBeVisible();
    await expect(steps.nth(3).getByRole('button', { name: 'Domain & email' })).toBeVisible();
    await expect(steps.nth(5).getByRole('button')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('Forward them opens the kept list at the addresses with nowhere to go; Add a forward fills the form', async ({ page }) => {
    const { card } = await openSearch(page);
    await card.getByRole('button', { name: 'Forward them' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    await expect(dlg.getByRole('heading', { name: 'The old site’s pages' })).toBeVisible();
    await expect(dlg).toContainText(`3 page addresses of ${OLD}, kept`);
    await expect(dlg).toContainText('2 land on a page or a forward; 1 has nowhere to go yet.');
    await expect(dlg.getByRole('button', { name: 'Nowhere to go 1' })).toHaveAttribute('aria-pressed', 'true');
    const rows = dlg.locator('.oa-part').first().locator('.oa-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('/careers');
    await expect(rows.first()).toContainText('Nowhere to go yet');
    await rows.first().getByRole('button', { name: 'Add a forward' }).click();
    await expect(dlg.getByRole('textbox', { name: 'Old address' })).toHaveValue('/careers');
    await expect(dlg.getByRole('textbox', { name: 'Old address' })).toBeFocused();
    await dlg.getByRole('button', { name: 'All 3' }).click();
    await expect(dlg.locator('.oa-part').first().locator('.oa-row')).toHaveCount(3);
    await expect(dlg.locator('.oa-part').first()).toContainText('Forwards to /updates/*');
  });

  test('Check every old address asks the live site and says what it found', async ({ page }) => {
    const { card, checks } = await openSearch(page);
    await card.getByRole('button', { name: 'Check every old address' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    await expect.poll(() => checks.length).toBe(1);
    expect(checks[0]).toEqual({ paths: ['/about-us', '/blog/fresh-bread', '/careers'] });
    await expect(page.getByText('Checked 3 old addresses: 1 not found.')).toBeVisible();
    await expect(dlg).toContainText('2 land somewhere, 1 not found.');
    await dlg.getByRole('button', { name: 'Not found 1' }).click();
    const rows = dlg.locator('.oa-part').first().locator('.oa-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Not found');
    await expect(dlg.getByRole('button', { name: 'Check again' })).toBeEnabled();
  });

  // builder item 873: one whose forward waits in the draft still read "Not found", with Add a forward beside it
  test('an address the live check missed says what waits for it, and asks for a forward only when it has none', async ({ page }) => {
    const at = '2026-11-30T11:00:00Z', was = '2026-11-28T11:00:00Z';   // the site was published between the two, on Nov 29
    const row = (path: string, now: string, to: string | null, check = 'missing', checked_at = at, lands_at = '') => ({ path, source: 'sitemap', now, to, checked_at, check, lands_at });
    const pages = [row('/contact-us', 'forward', '/contact/'), row('/our-team', 'page', '/our-team/'), row('/careers', 'none', null),
      row('/find-us', 'forward', '/contact/', 'missing', was), row('/cakes', 'forward', '/gone/', 'missing', at, '/gone/'), row('/about-us', 'forward', '/about/', 'forwards', at, '/about/')];
    const { card } = await openSearch(page, { data: { ready: true, host: OLD, read_at: '2026-11-28T10:00:00Z', total: pages.length, live: true, address: 'https://presence-eeeeeeee5220.netlify.app',
      counts: { page: 1, forward: 4, none: 1 }, checked: { page: 0, forwards: 1, missing: 5, error: 0, at }, pages } });
    await card.getByRole('button', { name: 'Forward them' }).click();
    const dlg = page.locator('dialog.sv-dlg'), part = dlg.locator('.oa-part').first();
    await dlg.getByRole('button', { name: 'All 6' }).click();
    const says = (path: string) => part.locator('.oa-row', { has: page.locator('.oa-path', { hasText: new RegExp(`^${path}$`) }) });
    await expect(says('/contact-us').locator('.oa-what')).toHaveText('Forwards to /contact/ when you publish');
    await expect(says('/our-team').locator('.oa-what')).toHaveText('A page here when you publish');
    await expect(says('/careers').locator('.oa-what')).toHaveText('Not found');
    await expect(says('/find-us').locator('.oa-what')).toHaveText('Forwards to /contact/, not checked since you published');
    await expect(says('/cakes').locator('.oa-what')).toHaveText('Forwards to /gone/, which isn’t there');
    await expect(says('/about-us').locator('.oa-what')).toHaveText('Forwards to /about/');
    await expect(part.getByRole('button', { name: 'Add a forward' })).toHaveCount(1);   // the server refuses a second forward from one address
    await expect(says('/careers').getByRole('button', { name: 'Add a forward' })).toBeVisible();
    expect(await part.locator('.oa-row.bad .oa-path').allTextContents(), 'only these two need something done').toEqual(['/careers', '/cakes']);
  });

  test('the addresses people tried that aren’t here, each with Add a forward to the page suggested', async ({ page }) => {
    const { card } = await openSearch(page);
    await card.getByRole('button', { name: 'Forward them' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    const tried = dlg.locator('.oa-part').nth(1);
    await expect(tried.getByRole('heading', { name: 'Addresses people tried last week that aren’t here' })).toBeVisible();
    await expect(tried.locator('.oa-row')).toHaveCount(1);
    await expect(tried).toContainText('/old-specials');
    await expect(tried).toContainText('3 people, 5 tries');
    await tried.getByRole('button', { name: 'Add a forward' }).click();
    await expect(dlg.getByRole('textbox', { name: 'Old address' })).toHaveValue('/old-specials');
    await expect(dlg.getByRole('textbox', { name: 'Where it goes now' })).toHaveValue('/menu/');
  });

  test('the switch opens Domain & email with the old domain typed in, and its company found', async ({ page }) => {
    const { card } = await openSearch(page);
    await card.getByRole('button', { name: 'Domain & email' }).click();
    const box = page.getByRole('textbox', { name: 'Your domain' });
    await expect(box).toHaveValue(OLD);
    await expect(box).toBeFocused();
    await expect(page.locator('[data-look="provider"]')).toContainText('Squarespace Domains');
  });
});

// ═══ item 525: the launch's lines outside the site ═══
const OUTSIDE = (state: Record<string, string> = {}) => [
  { key: 'listing', group: 'outside', state: state.listing || 'todo', title: 'Point the Google listing at the new site', words: 'The Google listing points at old-bakery.wixsite.com. Change it to old-bakery.example in Google Business Profile.' },
  { key: 'proof', group: 'outside', state: state.proof || 'todo', title: 'Carry over the old site’s codes', words: 'The old site proved itself to Google with a code. Carry it over, so Search Console keeps its history.' },
  { key: 'sitemap', group: 'outside', state: state.sitemap || 'todo', title: 'Hand the sitemap to Google and Bing', words: `In Search Console, add https://${OLD}/sitemap.xml under Sitemaps. In Bing Webmaster Tools, import the site from Search Console.` },
  { key: 'mail', group: 'outside', state: 'done', title: 'Check where the mailboxes live', words: 'Their email runs at Google Workspace, apart from the old web host. Leave its MX records alone at the switch.' },
  { key: 'cancel', group: 'outside', state: 'waiting', title: 'Cancel the old Squarespace plan', words: 'Keep it until Dec 30, 30 days after the switch. A to-do waits on the studio’s list for that day.' },
];
test.describe('item 525: the lines outside the site', () => {
  test('they follow the move’s steps under their own heading; Carry the codes over and Mark as handed over do what they say', async ({ page }) => {
    const sent: Array<{ method: string; path: string; body: unknown }> = [];
    let marked = false;
    await installApp(page, { api: {
      ...PAGE_API,
      '/move': () => ({ data: { ...MOVE.data, facts: { google: ['old-proof-1'], bing: [], tags: [], platform: 'squarespace' }, steps: [...MOVE.data.steps, ...OUTSIDE(marked ? { sitemap: 'done' } : {})], total: 11 } }),
      'POST /move/mark': (b: unknown) => { sent.push({ method: 'POST', path: '/move/mark', body: b }); marked = true; return { data: { key: 'sitemap', done: true } }; },
    } });
    await page.route(/\/functions\/v1\/presence\/settings$/, (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const b = route.request().postDataJSON(); sent.push({ method: 'PUT', path: '/settings', body: b });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { blocks: [], section_meta: {}, pages: [], ...b } }) });
    });
    await pinClock(page, NOW); await page.goto('/presence.html#search');
    const got = page.getByRole('button', { name: 'Got it' }); if (await got.count()) await got.first().click().catch(() => {});
    const card = page.locator('#mvCard');
    await expect(card.locator('.mv-group')).toHaveText('Outside the site');
    const steps = card.locator('.mv-step');
    await expect(steps).toHaveCount(11);
    await expect(steps.nth(6)).toContainText('Point the Google listing at the new site');
    await expect(steps.nth(6).getByRole('link', { name: /Google Business Profile/ })).toHaveAttribute('href', 'https://business.google.com/');
    await steps.nth(7).getByRole('button', { name: 'Carry the codes over' }).click();
    await expect.poll(() => sent.find((x) => x.path === '/settings')?.body).toEqual({ google_site_verification: 'old-proof-1' });
    await expect(steps.nth(8).getByRole('link', { name: /Search Console/ })).toHaveAttribute('href', 'https://search.google.com/search-console/sitemaps');
    await steps.nth(8).getByRole('button', { name: 'Mark as handed over' }).click();
    await expect.poll(() => sent.find((x) => x.path === '/move/mark')?.body).toEqual({ key: 'sitemap', done: true });
    await expect(card.locator('.mv-step[data-step="sitemap"]')).toHaveClass(/done/);
    await expect(card.locator('.mv-step[data-step="cancel"]').getByRole('button')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('Domain & email offers a third email route: forward to an address they already have', async ({ page }) => {
    let prepared: unknown = null;
    await installApp(page, { api: {
      ...PAGE_API,
      '/foundations': { data: { domain: { name: OLD, sentence: `Your address is ${OLD}.` }, dns: { record_count: 0, records: [], sentence: 'Nothing to read yet.' }, ssl: { state: 'issued', sentence: 'The padlock is on.' }, email: { has_mail: false, spf: false, dmarc: false, provider: null, missing: [], sentence: 'No email runs on this domain, so there is nothing to protect.' }, hosting: { managed: true, sentence: 'Your site is hosted here.' }, cleared_plans: [] } },
      '/foundations/plans': { data: [] },
      '/foundations/domain': { data: { custom_domain: OLD, health: 'ok', checklist: [{ key: 'padlock', ok: true, words: 'The padlock is on' }], all_ok: true, names: [], records: [], forwards: [], forward_checks: [], changes: [] } },
      'POST /foundations/prepare': (b: unknown) => { prepared = b; return { data: { id: 'p1', kind: 'email_setup', title: `Email to ${OLD}, forwarded to an address the business already has`, steps: [] } }; },
    } });
    await pinClock(page, NOW); await page.goto('/presence.html#domain');
    await expect(page.getByText('Three easy routes:', { exact: false })).toBeVisible();
    await expect(page.locator('[data-route="forward"]')).toContainText('mail to any address at the domain arrives in the inbox you already use');
    await page.getByRole('button', { name: 'Forward it to an address I already have' }).click();
    await expect.poll(() => prepared).toEqual({ goal: 'email_setup', provider: 'improvmx' });
  });
});
