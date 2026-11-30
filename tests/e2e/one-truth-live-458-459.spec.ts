import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder items 458 and 459 (full review, Nov 29 2026): one truth about live.
// 458: Home's roster, the Overview's Website tile and the editor say the one live rule's words
// (lib/site_live.ts), as Sites does; Publish shows no count before a first publish, and
// after a publish the editor's chip says Live without a reload.
// 459: "Published" is a report under Updates (Got it, seen once shown), never "Take care of it";
// the Overview shows the site's visits for the last 30 days, the number its Sites card shows; a
// Sites card has one status line. Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T18:00:00Z'); });
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

// ── Home's roster ──
const row = (over: Record<string, unknown>) => ({
  site_id: '', name: '', edition: 'presence', status: 'live', archived: false, tags: [], owner: 'owner@studio.example', assigned: [], has_notes: false,
  domain: null, domain_registrar: null, domain_expires_at: null, moments: 0, criticals: 0, open_opportunities: 0, plans_waiting: 0, drafts_waiting: 0,
  leads_waiting: 0, files_pending: 0, search_issues: 0, billing_issue: false, attention: 0, review_open: false, migration: null,
  last_published_at: '2026-11-01T00:00:00Z', unpublished_changes: false, last_change_at: null, state: 'live', state_words: 'Live', ...over,
});
const HOME_API = {
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } },
  '/agency/portfolio': { data: [
    row({ site_id: 'h1', name: 'Alder Plumbing' }),
    row({ site_id: 'h2', name: 'Birch Bakery', state: 'down', state_words: 'Not answering' }),
    row({ site_id: 'h3', name: 'Cedar Dental', state: 'offline', state_words: 'Offline' }),
    row({ site_id: 'h4', name: 'Dogwood Florist', status: 'ready', last_published_at: null, state: 'not_live', state_words: 'Not live yet' }),
  ] },
  '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: 'Everything is paid and published.', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  '/agency/kits': { data: [] },
  '/studio/customers': { data: [] },
};

test.describe('Home: the one live rule’s words on the roster (item 458)', () => {
  test('a site taken offline says Offline and one missing its checks says Not answering, as Sites does', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('dds-display:agency', 'table'); } catch { /* denied */ } });
    await installApp(page, { api: HOME_API });
    await page.goto('/agency.html');
    const pill = (name: string) => page.locator('tbody tr', { hasText: name }).locator('.pill');
    await expect(pill('Alder Plumbing')).toHaveText('Live');
    await expect(pill('Birch Bakery')).toHaveText('Not answering');
    await expect(pill('Birch Bakery')).toHaveClass(/\bdown\b/);
    await expect(pill('Cedar Dental')).toHaveText('Offline');
    await expect(pill('Cedar Dental')).toHaveClass(/\bneeds\b/);
    await expect(pill('Dogwood Florist')).toHaveText('Not live yet');
  });
});

// ── a client's Overview ──
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const PUB = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const ctx = (extra: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, capabilities: ['edit', 'publish', 'view_all'], landing: '/today.html', attention_count: 1, nav: STUDIO_NAV,
  scope: { site_id: CLIENT, name: 'Maple Street Studio' }, site_live: true, site_state: { key: 'live', words: 'Live' }, ...extra,
} });
const RECORD = { data: { identity: { contact_id: null, deal_id: null, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null },
  header: { name: 'Maple Street Studio', company: '', email: 'hello@example.com', phone: '', status: 'customer' }, highlights: { value_cents: 0, stage: 'won', owed_cents: 0 },
  sections: { overview: true, messages: true, deal: false, delivery: false, details: false }, default_tab: 'overview', canonical: { key: 'client', value: CLIENT } } };
const QUIET = { data: { total: 0, open: { count: 0, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } };
const FEED = { data: {
  notices: [
    { id: PUB, kind: 'site_published', period: 'pub:p9', headline: 'Published 3 changes', body: 'The website is live with the latest changes. Open it to see them.', href: '/presence.html', dismissible: true, tier: 'update', priority: false },
    { id: 'cccccccc-3333-4333-8333-cccccccccccc', kind: 'lead_followup', period: 'lead:l1', headline: 'A quote request is waiting for a reply', body: 'From Sam, 2 days ago', href: '/inbox.html#enquiries', dismissible: true, tier: 'needs_you', priority: false },
  ],
  moments: [], pending_approvals: [], client_messages: [], enquiries: [],
} };
const DECK = { site_id: CLIENT, name: 'Maple Street Studio', edition: 'presence', state: 'live', state_words: 'Live', address: 'https://maplestreet.example', domain: 'maplestreet.example',
  domain_registrar: null, domain_expires_at: null, plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2026-12-01T00:00:00Z' } },
  team: [], tags: [], published_at: '2026-11-04T00:00:00Z', updated_at: '2026-11-07T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null };
const DASH = { data: { sales: { won: null, pipeline: null, enquiries: { count: 2, unanswered: 1 } }, website: { traffic: { visitors: 13, has_data: true } } } };

async function overview(page: Page, o: { ctxExtra?: Record<string, unknown>; numbers?: unknown } = {}) {
  const seen: unknown[] = [];
  await installApp(page, { api: {
    '/portal/context': ctx(o.ctxExtra), '/crm/record': RECORD, '/sales/summary': QUIET, '/portal/feed': FEED, '/analytics/dashboard': DASH,
    'POST /commerce/notices/dismiss': (sent: unknown) => { seen.push(sent); return { data: { ok: true } }; },
  } as never });
  await page.route(/\/functions\/v1\/presence\/agency\/sites(\/|$|\?)/, (route: Route) => route.fulfill(json({ data: [DECK], partial: false, can_open: true })));
  await page.route(/\/functions\/v1\/presence\/agency\/site-numbers\?site=/, (route: Route) => route.fulfill(json(o.numbers ?? { data: { [CLIENT]: { visitors: { value: 128, prior: 101 }, visitors_why: null } }, visits_label: 'last 30 days', visits_days: 30 })));
  await page.goto(`/today.html?client=${CLIENT}`);
  return seen;
}

test.describe('a client’s Overview: one story about the site (items 458 and 459)', () => {
  test('Published is an update with Got it, under Updates, never “Take care of it”, and isn’t counted as needing you', async ({ page }) => {
    const seen = await overview(page);
    const updates = page.locator('#updates');
    await expect(updates.locator('.seclab')).toHaveText('Updates');
    await expect(updates.locator('.moment.upd')).toHaveCount(1);
    await expect(updates).toContainText('Published 3 changes');
    await expect(updates.getByRole('button', { name: /^Got it/ })).toHaveCount(1);
    await expect(updates.locator('.fcta')).toHaveCount(0);
    await expect(page.locator('#needs-you .moment.todo')).toHaveCount(1);   // only the enquiry needs anyone
    await expect(page.locator('#needs-you')).not.toContainText('Published');
    await expect(page.locator('#sub')).toContainText('one thing needs you');
    await expect.poll(() => seen.length).toBe(1);                           // shown once is seen: it won't come back
    expect(seen[0]).toEqual({ id: PUB });
    await updates.getByRole('button', { name: /^Got it/ }).click();
    await expect(updates.locator('.moment.upd')).toHaveCount(0);
    expect(seen.length).toBe(1);                                              // already marked seen: no second call
  });

  test('the website card shows the visits of the last 30 days, the This month card leaves its own count out, and the tile says the one rule’s word', async ({ page }) => {
    await overview(page, { ctxExtra: { site_state: { key: 'offline', words: 'Offline' } } });
    const deck = page.locator('#client-site');
    await expect(deck.locator('#wvisits')).toHaveText('128 visits, last 30 days');
    await expect(page.locator('#rail-month')).toContainText('new enquiries');
    await expect(page.locator('#rail-month .mtile[data-k="visits"]')).toHaveCount(0);
    await expect(page.locator('#rail-month')).not.toContainText('visits this month');
    await expect(page.locator('#cf-site .hl-v')).toHaveText('Offline');
    await expect(page.locator('#cf-site .hl-s')).toHaveText('Taken offline');
  });

  test('without the 30-day number the month card keeps its own, with its period', async ({ page }) => {
    await overview(page, { numbers: { data: {} } });
    await expect(page.locator('#rail-month .mtile[data-k="visits"]')).toContainText('13');
    await expect(page.locator('#rail-month .mtile[data-k="visits"] .l')).toHaveText('visits this month');
    await expect(page.locator('#wvisits')).toHaveCount(0);
  });
});

// ── a Sites card: one status line ──
const card = (over: Record<string, unknown>) => ({
  site_id: '', name: '', edition: 'presence', state: 'live', state_words: 'Live', address: '', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2026-12-11T00:00:00Z' } },
  team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }],
  tags: [], published_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-20T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null, ...over,
});
const SITES_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const sitesCtx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: SITES_NAV, plan_key: 'agency', upsell: null } };

test.describe('Sites: each card says one thing about where it stands (item 459)', () => {
  test('Needs you and Changes waiting no longer stack; a site never published says so on the same line', async ({ page }) => {
    const BUSY = card({ site_id: 'k1', name: 'Juniper Floral', address: 'https://juniper.example', domain: 'juniper.example', unpublished_changes: true, no_owner: true });
    const DRAFT = card({ site_id: 'k2', name: 'Kestrel Garage', state: 'not_live', state_words: 'Not live yet', published_at: null, unpublished_changes: true });
    await installApp(page, { api: {
      '/portal/context': sitesCtx,
      '/agency/sites': { data: [BUSY, DRAFT], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
      '/agency/needs-you': { data: { rows: [{ key: 'publish:k1', kind: 'publish', site_id: 'k1', client_id: null, name: 'Juniper Floral', what: 'changes are sitting unpublished', when: 'Edited Nov 20', verb: 'Publish', href: '/presence.html?client=k1#publish' }], more: 0, rest: [], total: 1, empty_line: '', partial: false, own_site: true,
        next_by_site: { k1: { what: 'changes are sitting unpublished', verb: 'Publish', href: '/presence.html?client=k1#publish', kind: 'publish' } }, next_by_client: {} } },
    } as never });
    await page.goto('/sites.html');
    const busy = page.locator('.scard[data-site="k1"]');
    await expect(busy.locator('[data-why]')).toHaveText('Needs you: changes are sitting unpublished');
    await expect(busy).not.toContainText('Changes waiting to be published');   // said once, not twice
    await expect(busy.locator('.sbody > .sline:not([hidden])').filter({ hasText: /\S/ })).toHaveCount(1);
    await expect(busy.locator('.who .owner')).toContainText('No owner yet.');   // a line of the who box, not a box of its own
    await expect(busy.locator('.sfacts')).toContainText('Website + tools · Monthly · Renews Dec 11');
    const draft = page.locator('.scard[data-site="k2"]');
    await expect(draft.locator('[data-why]')).toContainText('Not published yet. There is work on it');
    await expect(draft.locator('.launch')).toHaveCount(0);
    // shorter: no box for "Not published yet", none for "No owner yet", one line for the plan and the domain
    const body = await busy.locator('.sbody').evaluate((n) => n.getBoundingClientRect().height);
    expect(body, 'the words under the picture fit in a short block').toBeLessThan(420);
    if ((page.viewportSize()?.width ?? 0) >= 1200) {   // where the review measured: three cards a row, each about 700 px tall
      const h = await busy.evaluate((n) => n.getBoundingClientRect().height);
      expect(h, 'a card is shorter than the ~700 px the review measured').toBeLessThan(600);
    }
  });
});

// ── the editor: Publish before a first publish, and the chip after it ──
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'n1', last_published_at: null };
const NOT_LIVE = { key: 'not_live', words: 'Not live yet', is_live: false, published: false };
const NOW_LIVE = { key: 'live', words: 'Live', is_live: true, published: true };
const FIVE = [
  { section: 'site', sentence: 'Your website goes live for the first time.' },
  { section: 'business', sentence: '“Test Studio”: name, description, and contact details go up.' },
  { section: 'business', sentence: 'Your address and weekly hours go up.' },
  { section: 'faqs', sentence: '2 answered questions appear on your FAQ page.' },
  { section: 'updates', sentence: '1 blog post appears on your Updates page.' },
];
const EDITOR_API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Test Studio', description: 'Hello' }, location: null, live: NOT_LIVE } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/settings': { data: {} }, '/notes': { data: [] },
  '/health': { data: { state: 'needs_attention', sentence: 'x', detail: '', first_run: true, facts: { website: { state: 'none', label: 'Not live yet', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: '—', detail: '' }, domain: { label: 'No custom domain yet', state: 'none', detail: '' } } } },
  '/changes': { data: { count: FIVE.length, first_publish: true, changes: FIVE, blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/moments': { data: [] }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [] } },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true,
    capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
  'POST /publish': { data: { status: 'live' } },
};

test.describe('the editor: Publish and its chip (item 458)', () => {
  test('before a first publish the button says Publish, not a count that never moves; after it the chip says Live', async ({ page }) => {
    let published = false;
    await installApp(page, { api: EDITOR_API as never });
    await page.route(/\/functions\/v1\/presence\/publish$/, (r) => { if (r.request().method() === 'POST') published = true; return r.fallback(); });
    await page.route(/\/functions\/v1\/presence\/site$/, (r) => (published && r.request().method() === 'GET'
      ? r.fulfill(json({ data: { site: { ...SITE, status: 'live', last_published_at: '2026-11-30T18:00:00Z' }, identity: { business_name: 'Test Studio', description: 'Hello' }, location: null, live: NOW_LIVE } }))
      : r.fallback()));
    await page.route(/\/functions\/v1\/presence\/health$/, (r) => (published
      ? r.fulfill(json({ data: { state: 'healthy', sentence: 'x', detail: '', facts: { website: { state: 'live', label: 'Live', detail: 'presence-s1.netlify.app' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Nov 30', detail: 'just now' }, domain: { label: 'No custom domain yet', state: 'none', detail: '' } } } }))
      : r.fallback()));
    await page.goto('/presence.html');
    await expect(page.locator('#btnPublish')).toHaveText('Publish');   // no count: everything goes up at once
    await expect(page.locator('#btnPublish')).toHaveClass(/\binked\b/);
    await expect(page.locator('#siteLiveChip')).toHaveText('Not live yet');
    await page.goto('/presence.html#publish');
    await page.getByRole('button', { name: 'Publish my site' }).click();   // the publish page's own button
    await expect(page.locator('#ritActions').getByRole('button', { name: 'Back to your website' })).toBeVisible();
    await expect(page.locator('#siteLiveChip')).toHaveText('Live');
    await expect(page.locator('#siteLiveChip')).toHaveClass(/\bgood\b/);
  });
});
