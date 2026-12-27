import { test, expect, Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { galleryPayload } from '../../supabase/functions/presence/lib/design_gallery.ts';
import { openingsPayload } from '../../supabase/functions/presence/lib/kind_openings.ts';

// Builder item 809, the website's path (the Dec 15 whole-app trace, reports/ease-of-use-2026-12-15/WHOLE-APP-PLAN.md):
// + New site never asked for the phone, the address and the hours that Publish then refused without; four words named
// where a site starts (template, kit, design, opening); six lists said what was left. This file: + New site.

const TEMPLATES = [['atelier', 'Atelier'], ['aurora', 'Aurora'], ['business-classic', 'Business Classic'], ['editorial', 'Editorial'],
  ['harbor', 'Harbor'], ['meadow', 'Meadow'], ['restaurant-classic', 'Restaurant Classic'], ['slate', 'Slate']].map(([slug, name]) => ({ slug, name }));
const SITES_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const studioContext = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: SITES_NAV, plan_key: 'agency', upsell: null,
} };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CID = 'cccccccc-8090-4809-8809-cccccccccccc';
// the one list for the new site, as GET /changes gives it (lib/site_left.ts)
const row = (key: string, title: string, o: Record<string, unknown> = {}) => ({ key, stage: 'golive', title, why: '', done: false, blocks: true, action: 'Add it', href: '#business', ...o });
const LEFT_NEW = { rows: [
  row('contact', 'Add a phone number or an email', { done: true, blocks: false }),
  row('place', 'Say where the business is', { fix: ['goes_to_customers'] }),
  row('hours', 'Add opening hours', { fix: ['typical_hours'], href: '#hours' }),
  row('about', 'Write a line about the business'),
  { key: 'publish', stage: 'publish', title: 'Publish the website', why: '', done: false, blocks: false, action: 'Publish', href: '#publish' },
], left: 4, total: 5, blocking: 3 };

async function openSheet(page: Page, opts: { customer?: boolean; answers?: Record<string, unknown> | null; changes?: Record<string, unknown>; ticking?: boolean } = {}) {
  const made: Array<Record<string, unknown>> = [];
  await installApp(page, { api: {
    '/portal/context': studioContext,
    '/agency/sites': { data: [], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90, room: { used: 0, limit: 25, full: false } },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
    '/agency/designs': { data: galleryPayload(TEMPLATES, openingsPayload()) },
    '/agency/kits': { data: [{ id: 'k1', name: 'Bakery basics', kind: 'kit' }, { id: 'k2', name: 'My bakery site', kind: 'template', summary: { pages: 3 } }] },
    '/changes': { data: { count: 2, first_publish: true, changes: [], blockers: 3, warnings: 0, blocker_list: [], left: LEFT_NEW, draft_hash: 'h', ...(opts.changes || {}) } },
    [`/sales/customers/${CID}`]: { data: { client_id: CID, business_name: 'Ridge Plumbing', person: { name: 'Rae Ridge', email: 'rae@ridge.example' }, website: { state: 'none' }, offers: { create_website: true, invite: true } } },
    [`/agency/customers/${CID}/start-answers`]: { data: opts.answers === undefined ? { found: false, photos: [] } : opts.answers },
  } });
  await page.route(/\/functions\/v1\/presence\/agency\/designs\/[a-z0-9-]+\/draft(\?|$)/, (route: Route) => route.fulfill(json({ data: { html: '<!doctype html><html><body><main><h1>Draft</h1></main></body></html>', pages: [{ key: 'home', label: 'Home' }], photos: 0 } })));
  await page.route(/\/functions\/v1\/presence\/agency\/sites$/, async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON(); made.push(body);
    return route.fulfill(json({ data: { site_id: 's-made', client_id: 'c-made', name: String(body.business_name), kit: null, look: null, industry: null, photo: 'stock', for_customer: !!body.client_id,
      start: { services: 0, area: false, line: false, description: false, from_record: [], booking: null, blog: null, photos: 0, cover_theirs: false, facts: { contact: ['phone'], where: 'shop', hours: 'typical' } } } }, 201));
  });
  await pinClock(page, undefined, opts.ticking ? { ticking: true } : {});
  if (opts.customer) await page.goto(`/sites.html?for=${CID}`);
  else { await page.goto('/sites.html'); await page.getByRole('button', { name: '+ New site' }).first().click(); }
  const dlg = page.locator('#newDlg');
  await expect(dlg.locator('#new-designs .dcard')).toHaveCount(8);
  return { dlg, made };
}

test.describe('+ New site asks once for what Publish needs (builder item 809)', () => {
  test('a phone, a shop’s address and typical hours in one press go with Create', async ({ page }) => {
    const { dlg, made } = await openSheet(page);
    await dlg.locator('#new-biz').fill('Ridge Bakery');
    await dlg.locator('#new-town').fill('Burbank, CA');
    await expect(dlg.getByRole('group', { name: 'So it can go live' })).toBeVisible();
    await dlg.getByLabel('Phone').fill('(818) 555-0184');
    await expect(dlg.locator('#new-addr')).toBeHidden();
    await dlg.getByText('At a shop or office').click();
    await expect(dlg.locator('#new-addr')).toBeVisible();
    // the town typed above fills the city and state still empty
    await expect(dlg.getByLabel('City')).toHaveValue('Burbank');
    await expect(dlg.getByLabel('State')).toHaveValue('CA');
    await dlg.getByLabel('Street address').fill('12 Olive Ave');
    await dlg.getByLabel('ZIP').fill('91502');
    await dlg.getByText('Monday to Friday, 9 to 5').click();
    await dlg.locator('#new-submit').click();
    await expect.poll(() => made.length).toBe(1);
    await expect(dlg.locator('#new-golive')).not.toBeEmpty(); await page.waitForLoadState('networkidle');   // the reads Create starts land before the test ends
    expect(made[0].facts).toEqual({ phone: '(818) 555-0184', email: '', where: 'shop', hours: 'typical', street: '12 Olive Ave', city: 'Burbank', region: 'CA', zip: '91502' });
    // the ready card says what landed, and what is left before the first publish comes from the one list
    await expect(dlg.locator('#new-start-line')).toContainText('Their phone, their address and their hours are in Business details.');
    const gl = dlg.locator('#new-golive');
    await expect(gl).toContainText('Before its first publish');
    await expect(gl.getByRole('button', { name: 'We go to our customers' })).toBeVisible();
    await expect(gl.getByRole('button', { name: 'Use typical hours: Monday to Friday, 9 to 5' })).toBeVisible();
    await expect(gl).toContainText('Also needed: Write a line about the business');
  });

  test('one that goes to its customers names the towns it serves, filled from the town', async ({ page }) => {
    const { dlg, made } = await openSheet(page);
    await dlg.locator('#new-biz').fill('Ridge Mobile');
    await dlg.locator('#new-town').fill('Burbank, CA');
    await dlg.getByText('They go to their customers').click();
    await expect(dlg.getByLabel('Towns they serve')).toHaveValue('Burbank, CA');
    await expect(dlg.locator('#new-addr')).toBeHidden();
    await dlg.getByLabel('Towns they serve').fill('Burbank, Glendale and Pasadena');
    await dlg.getByText('By appointment').click();
    await dlg.locator('#new-submit').click();
    await expect.poll(() => made.length).toBe(1);
    await expect(dlg.locator('#new-golive')).not.toBeEmpty(); await page.waitForLoadState('networkidle');   // the reads Create starts land before the test ends
    expect(made[0].facts).toEqual({ phone: '', email: '', where: 'goes', hours: 'appointment', area: 'Burbank, Glendale and Pasadena' });
  });

  test('nothing said, nothing sent: the facts are asked, never demanded', async ({ page }) => {
    const { dlg, made } = await openSheet(page);
    await dlg.locator('#new-biz').fill('Quiet Co');
    await dlg.locator('#new-submit').click();
    await expect.poll(() => made.length).toBe(1);
    await expect(dlg.locator('#new-golive')).not.toBeEmpty(); await page.waitForLoadState('networkidle');   // the reads Create starts land before the test ends
    expect(made[0].facts).toBeUndefined();
  });

  test('for a customer, their record’s phone and email are filled in, and it says so', async ({ page }) => {
    const { dlg } = await openSheet(page, { customer: true, answers: { found: false, photos: [], contact: { phone: '(818) 555-0199', email: 'rae@ridge.example' } } });
    await expect(dlg.getByLabel('Phone')).toHaveValue('(818) 555-0199');
    await expect(dlg.getByLabel('Email')).toHaveValue('rae@ridge.example');
    await expect(dlg.locator('#new-reach-rec')).toHaveText('Their phone and email came from their customer record.');
  });

  test('a saved site of yours still takes the facts: it brings no business details', async ({ page }) => {
    const { dlg, made } = await openSheet(page);
    await dlg.locator('#new-biz').fill('From mine');
    await dlg.locator('[data-template="k2"]').click();
    await expect(dlg.locator('#new-about-wrap')).toBeHidden();
    await expect(dlg.locator('#new-reach-wrap')).toBeVisible();
    await dlg.getByLabel('Email').fill('hi@mine.example');
    await dlg.locator('#new-submit').click();
    await expect.poll(() => made.length).toBe(1);
    await expect(dlg.locator('#new-golive')).not.toBeEmpty(); await page.waitForLoadState('networkidle');   // the reads Create starts land before the test ends
    expect(made[0].kit_id).toBe('k2');
    expect(made[0].facts).toEqual({ phone: '', email: 'hi@mine.example', where: '', hours: '' });
    expect(made[0].about).toBeUndefined();
  });
});

test.describe('"Start from" in place of template, kit, design and opening (builder item 809)', () => {
  test('one choice, named Start from, and none of the four words on the sheet', async ({ page }) => {
    const { dlg } = await openSheet(page);
    await expect(dlg.getByRole('heading', { name: 'Start from' })).toBeVisible();
    await expect(dlg.locator('#new-tpl-wrap legend')).toHaveText('Or start from one you saved');
    await expect(dlg.getByLabel('Also bring saved services and questions, if you like')).toBeVisible();
    await expect(dlg.locator('#new-sum-b')).toContainText('Starts from ');
    // the words a person reads on the sheet: its questions, its headings, its notes and the summary at its foot
    const words = await dlg.evaluate((d) => [...d.querySelectorAll('h3, h4, legend, label.fl, p.fl, .shint, .lookline, .ohead, #new-sum-b, .tcard .tw span')]
      .filter((n) => (n as HTMLElement).offsetParent !== null || n.tagName === 'LEGEND').map((n) => n.textContent || '').join(' \n '));
    expect(words).not.toMatch(/\b(templates?|starter kits?|kits?|designs?)\b|\bopenings?\b(?! hours)/i);   // opening hours are hours
  });
});

// ── The editor: one list of what's left (GET /changes `left`), the publish card, the Google tab, the health card, the
//    receipt's next steps and Undo this publish ──
const ED_HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Ridge Bakery</h1></section></main></body></html>';
const lrow = (key: string, title: string, o: Record<string, unknown> = {}) => ({ key, stage: 'polish', title, why: '', done: false, blocks: false, action: 'Open', href: '#', ...o });
const LEFT_ED = { rows: [
  lrow('contact', 'Add a phone number or an email', { stage: 'golive', why: 'So customers can get in touch. Publish needs one of them.', blocks: true, href: '#business', field: 'identity.phone' }),
  lrow('place', 'Say where the business is', { stage: 'golive', why: 'Still missing: the street address and the ZIP code.', blocks: true, href: '#business', field: 'location.address_line1', fix: ['goes_to_customers'] }),
  lrow('hours', 'Add opening hours', { stage: 'golive', why: 'Shown on the site, so nobody comes to a locked door.', blocks: true, href: '#hours', field: 'location.hours', fix: ['typical_hours'] }),
  lrow('publish', 'Publish the website', { stage: 'publish', why: 'Once the rows above are done, it can go live.', href: '#publish' }),
  lrow('domain', 'Connect a domain', { stage: 'after', href: '#domain' }),
  lrow('google', 'Connect Google', { stage: 'after', href: '#google' }),
  lrow('logo', 'Add a logo', { href: '#media' }),
  lrow('picture', 'Swap the stand-in photo at the top of the home page', { href: '#cover' }),
  lrow('offerings', 'Add the services', { done: true, href: '#offerings' }),
], left: 8, total: 9, blocking: 3 };
const READY = { rows: LEFT_ED.rows.map((r) => (r.blocks ? { ...r, done: true, blocks: false, fix: undefined } : r.key === 'publish' ? { ...r, why: 'Look it over, then put it live.' } : r)), left: 5, total: 9, blocking: 0 };
const PUBS = [
  { id: 'p-now', kind: 'publish', status: 'live', summary: 'Changed the opening hours', label: '', at: '2026-12-19T10:42:00Z', restorable: true, by_kind: 'client' },
  { id: 'p-fail', kind: 'publish', status: 'failed', summary: 'A publish that didn’t finish', label: '', at: '2026-12-18T10:00:00Z', restorable: false, by_kind: 'client' },
  { id: 'p-old', kind: 'publish', status: 'live', summary: 'The new lunch page', label: 'Spring menu', at: '2026-12-08T09:15:00Z', restorable: true, by_kind: 'operator' },
];
const edCtx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: [], plan_key: 'presence', upsell: null } };
type EdOpts = { changes?: Record<string, unknown>; site?: Record<string, unknown>; hash?: string; api?: Record<string, unknown> };
async function mountEditor(page: Page, o: EdOpts = {}) {
  const site = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'n1', last_published_at: null, ...(o.site || {}) };
  await installApp(page, { api: {
    '/site': { data: { site, identity: { business_name: 'Ridge Bakery', description: 'Bread' }, location: {} } },
    '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 2, first_publish: true, changes: [{ section: 'site', sentence: 'Your website goes live for the first time.' }], blockers: 3, warnings: 0, blocker_list: [
      { field: 'identity.phone', message: 'Add a phone number or an email so customers can reach you.' }, { field: 'location.address_line1', message: 'Your street address is required before publishing.' },
      { field: 'location.postal_code', message: 'Your ZIP code is required before publishing.' }, { field: 'location.hours', message: 'Hours must cover all seven days (mark days you’re closed as closed).' }], warning_list: [], left: LEFT_ED, draft_hash: 'h', ...(o.changes || {}) } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
    '/commerce/first-run': { data: { dismissed: false } },
    '/publishes': { data: PUBS, stars: [], more: false },
    '/preview/status': { data: { draft: { unpublished_changes: 1 }, preview: { exists: false }, live: { published: !!site.last_published_at, last_published_at: site.last_published_at } } },
    '/portal/context': edCtx,
    ...(o.api || {}),
  } });
  const writes: Array<{ method: string; path: string; body: any }> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    writes.push({ method: req.method(), path, body });
    if (path === '/publish') return route.fulfill(json({ data: { status: 'live' } }));
    if (path === '/restore') return route.fulfill(json({ data: { status: 'live' } }));
    return route.fulfill(json({ data: body || {} }));
  });
  await page.route('**/functions/v1/presence/preview?**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: ED_HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html' + (o.hash || ''));
  return { writes };
}

// the bar's Publish on a computer; on a phone it is in the dock at the foot
const pressPublish = (page: Page) => (page.viewportSize()!.width <= 760 ? page.locator('#dock button[data-tab="publish"]') : page.locator('#btnPublish')).click();

test.describe('one list of what’s left, in place of six (builder item 809)', () => {
  test('the to-do line, one card in the panel, its rows in their order with their one-press fixes, and no second card', async ({ page }) => {
    const { writes } = await mountEditor(page);
    const line = page.locator('#ssTodo');
    await expect(line).toContainText('3 things to finish before you can go live');
    await line.click();
    await expect(page.locator('#todoPanel')).toBeVisible();
    await expect(page.locator('#todoBlockers')).toBeHidden();   // "Before you can go live" said it all again
    const card = page.locator('#setupCard');
    await expect(card.locator('h2')).toHaveText('Set up your site');
    await expect(card.locator('.meta')).toHaveText('1 of 9 done');
    await expect(card.locator('.hb-task')).toHaveCount(9);
    expect(await card.locator('.hb-task').evaluateAll((ns) => ns.map((n) => (n as HTMLElement).dataset.step))).toEqual(['contact', 'place', 'hours', 'publish', 'domain', 'google', 'logo', 'picture', 'offerings']);
    await expect(card.locator('[data-step="place"]')).toContainText('Still missing: the street address and the ZIP code.');
    await expect(card.locator('[data-step="contact"]')).toContainText('Publish needs this');
    await expect(card.locator('[data-step="offerings"]')).toHaveClass(/\bdone\b/);
    await card.getByRole('button', { name: 'Use typical hours: Monday to Friday, 9 to 5' }).click();
    await expect.poll(() => writes.find((w) => w.method === 'PUT' && w.path === '/location')?.body?.hours?.filter((d: any) => !d.closed).map((d: any) => d.day).join()).toBe('mon,tue,wed,thu,fri');
  });

  test('a row is its own door: the way to reach them opens Business details on the phone box', async ({ page }) => {
    await mountEditor(page);
    await page.locator('#ssTodo').click();
    await page.locator('#setupCard [data-step="contact"] .hb-task-go').click();
    await expect(page.locator('#todoPanel')).toBeHidden();
    await expect(page.locator('#view-business')).toBeVisible();
    await expect(page.locator('#f-phone')).toBeFocused();
  });

  test('hidden by the owner, what stops a publish still shows', async ({ page }) => {
    await mountEditor(page, { api: { '/commerce/first-run': { data: { dismissed: true } } } });
    await page.locator('#ssTodo').click();
    await expect(page.locator('#setupCard .hb-task')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Hide this list' })).toHaveCount(0);
  });

  test('the publish card shows the same rows with their fixes, and says nothing twice', async ({ page }) => {
    await mountEditor(page);
    await pressPublish(page);
    const rit = page.locator('#ritBlockers');
    await expect(rit.locator('#ritLeft > li')).toHaveCount(3);
    await expect(rit.locator('#ritLeft > li .rit-msg')).toContainText(['Add a phone number or an email', 'Say where the business is', 'Add opening hours']);
    await expect(rit).toContainText('3 things to finish before this can publish. Your draft is safe meanwhile.');
    await expect(rit).not.toContainText('Look in Business');
    await expect(rit.getByRole('button', { name: 'We go to our customers' })).toBeVisible();
    await rit.getByRole('button', { name: 'Fix: Add a phone number or an email' }).click();
    await expect(page.locator('#ritualWrap')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#f-phone')).toBeFocused();
  });

  test('the Google tab’s checklist doesn’t list Publish and the domain again: it points to the list', async ({ page }) => {
    const tasks = [
      { key: 'publish', priority: 'critical', done: false, title: 'Publish your site so Google can find it', sub: 'Nothing is on Google until the site is live.', go: 'publish' },
      { key: 'domain', priority: 'high', done: false, title: 'Put the site on your own domain', sub: 'Google trusts yourbusiness.com more.', go: 'domain' },
      { key: 'title', priority: 'high', done: false, title: 'Add a search headline', sub: 'The blue words people click on Google.', go: 'wording' },
    ];
    await mountEditor(page, { hash: '#search', api: { '/visibility': { data: { state: 'ready', address: null, score: null, ai: null, console: null, listing: null, tools: { ready: true, redirects: 0, verification: { google: false, bing: false }, sitemap: null, llms: { set: false, chars: 0, url: null, max: 4000 }, hidden: false }, tasks, movers: null, follow: { count: 0, max: 10 } } } } });
    const host = page.locator('#seoTasks');
    await expect(host).toContainText('Add a search headline');
    await expect(host).not.toContainText('Publish your site so Google can find it');
    await expect(host).not.toContainText('Put the site on your own domain');
    await expect(host).toContainText('Also on Set up your site: Publish the website, Connect a domain.');
    await host.getByRole('button', { name: 'Open Set up your site' }).click();
    await expect(page.locator('#todoPanel')).toBeVisible();
  });

  test('the health card points to the list instead of a Before you go live of its own', async ({ page }) => {
    const health = { data: { overall: 'new', headline: 'Getting started', summary: 'A new site.', ok_count: 1, attention_count: 0, categories: [
      { key: 'golive', label: 'Before you go live', checks: [{ title: 'Add your phone number', why: 'Most visitors on a phone want to call.', state: 'attention', action_label: 'Add it', action_href: '/presence.html#business' }] },
    ] } };
    await mountEditor(page, { hash: '#search', api: { '/website-health': health, '/foundations/domain': { data: null } } });
    const card = page.locator('#healthCard');
    await expect(card).toBeVisible();
    await expect(card).not.toContainText('Before you go live');
    await expect(card).toContainText('8 things are left on Set up your site.');
    await expect(card.getByRole('button', { name: 'Open Set up your site' })).toBeVisible();
  });
});

test.describe('after publishing: what comes next, and Undo this publish (builder item 809)', () => {
  test('a first publish’s receipt offers Connect a domain and Connect Google', async ({ page }) => {
    await mountEditor(page, { changes: { blockers: 0, blocker_list: [], left: READY } });
    await pressPublish(page);
    await page.getByRole('button', { name: 'Publish my site' }).click();
    const acts = page.locator('#ritActions');
    await expect(acts.locator('#ritNext')).toContainText('Next, so people find it:');
    await expect(acts.locator('#ritNextDomain')).toHaveText('Connect a domain');
    await expect(acts.locator('#ritNextGoogle')).toHaveText('Connect Google');
    await expect(acts.locator('#ritUndo')).toHaveCount(0);   // nothing before a first publish to put back
    await acts.locator('#ritNextGoogle').click();
    await expect(page.locator('#ritualWrap')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#view-search')).toBeVisible();
  });

  // Dec 21 live check: a first publish has no version before it to put back, so its receipt offers to take the site
  // offline again instead, through Take offline's own question, route and seats
  test('a first publish’s receipt offers to take the site offline again, and only a press and a yes do it', async ({ page }) => {
    const { writes } = await mountEditor(page, { changes: { blockers: 0, blocker_list: [], left: READY } });
    await pressPublish(page);
    await page.getByRole('button', { name: 'Publish my site' }).click();
    const off = page.locator('#ritActions #ritOffline');
    await expect(off).toHaveText('Take the site offline again');
    await expect(page.locator('#ritActions #ritNext')).not.toContainText('Take the site offline again');   // not one of the ways people find it
    const ask = page.locator('dialog.ask-yes');
    await off.click();
    await expect(ask).toBeVisible();
    await expect(ask.locator('.ask-ok')).toHaveText('Take it offline');
    await ask.locator('.ask-cancel').click();
    await expect(ask).toHaveCount(0);
    await expect(page.locator('#ritualWrap')).toHaveClass(/\bon\b/);   // a No leaves the receipt where it was
    expect(writes.filter((w) => w.path === '/site/offline')).toHaveLength(0);
    await off.click();
    await ask.locator('.ask-ok').click();
    await expect.poll(() => writes.filter((w) => w.method === 'POST' && w.path === '/site/offline').length).toBe(1);
    await expect(page.locator('#ritualWrap')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('.dds-toast').filter({ hasText: 'Your site is offline.' }).first()).toBeVisible();
  });

  test('a seat that can’t take the site offline isn’t offered it on the receipt', async ({ page }) => {
    await mountEditor(page, { changes: { blockers: 0, blocker_list: [], left: READY },
      api: { '/portal/context': { data: { ...edCtx.data, site_role: 'business_staff', capabilities: ['edit', 'publish', 'approve', 'view_all'] } } } });
    await pressPublish(page);
    await page.getByRole('button', { name: 'Publish my site' }).click();
    await expect(page.locator('#ritActions #ritNextDomain')).toHaveCount(1);
    await expect(page.locator('#ritActions #ritOffline')).toHaveCount(1);   // drawn, and hidden by the seat's rules, as Take offline is
    await expect(page.locator('#ritActions #ritOffline')).toBeHidden();
  });

  test('a later publish: Undo this publish puts the version before back, after the one question it always asked', async ({ page }) => {
    const { writes } = await mountEditor(page, { site: { status: 'live', last_published_at: '2026-12-08T09:15:00Z' }, changes: { count: 1, first_publish: false, blockers: 0, blocker_list: [], left: { ...READY, rows: READY.rows.map((r) => (r.key === 'publish' ? { ...r, done: true, title: 'Published' } : r)) } } });
    await pressPublish(page);
    await page.getByRole('button', { name: 'Publish this change' }).click();
    const undo = page.locator('#ritActions #ritUndo');
    await expect(undo).toHaveText('Undo this publish');
    await expect(page.locator('#ritNextDomain')).toHaveCount(0);
    await undo.click();
    const sheet = page.locator('#againScrim');
    await expect(sheet).toHaveClass(/\bon\b/);
    await expect(sheet.locator('#againTitle')).toHaveText('Undo this publish?');
    await expect(sheet.locator('#againSub')).toContainText('The version before it, “Spring menu”');   // the failed one in between is skipped
    await sheet.getByRole('button', { name: 'Put it back' }).click();
    await expect.poll(() => writes.find((w) => w.path === '/restore')?.body).toEqual({ publish_id: 'p-old' });
    await expect(page.locator('.dds-toast').filter({ hasText: 'Undone. The version before is live again.' }).first()).toBeVisible();
  });

  test('the site’s status offers Undo the last publish when there is a version before it', async ({ page }) => {
    await mountEditor(page, { site: { status: 'live', last_published_at: '2026-12-19T10:42:00Z' }, changes: { count: 0, first_publish: false, blockers: 0, blocker_list: [], left: READY } });
    await page.locator('#ssTodo').click();
    const u = page.locator('#siteStatusCard #siteUndoBtn');
    await expect(u).toHaveText('Undo the last publish…');
    await u.click();
    await expect(page.locator('#againScrim #againTitle')).toHaveText('Undo this publish?');
  });
});

// ── Hours set in one place (builder items 806 and 809; review Dec 15: "Hours are set in two places") ──
// Business details holds the hours; online booking follows them unless it has hours of its own. Each place now says what
// the other does, with the way there.
const OWN_WEEK = [[], [], [{ start: '10:00', end: '16:00' }], [{ start: '10:00', end: '16:00' }], [{ start: '10:00', end: '16:00' }], [{ start: '10:00', end: '16:00' }], [{ start: '10:00', end: '16:00' }]];
const BIZ_WEEK = [[], [{ start: '09:00', end: '17:00' }], [{ start: '09:00', end: '17:00' }], [{ start: '09:00', end: '17:00' }], [{ start: '09:00', end: '17:00' }], [{ start: '09:00', end: '17:00' }], []];
const bookings = (o: Record<string, unknown>) => ({
  '/bookings/settings': { data: { enabled: true, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: false, review_asks: false, calendar: null, deposits: null, ...o } },
  '/bookings/types': { data: { types: [] } }, '/bookings/appointments': { data: { appointments: [], more: 0 } },
});
test.describe('hours set in one place (builder items 806 and 809)', () => {
  test('Business details says online booking has hours of its own, and opens them', async ({ page }) => {
    await mountEditor(page, { hash: '#business', api: bookings({ weekly: OWN_WEEK, hours_from: 'own' }) });
    const line = page.locator('#hoursBooking');
    await expect(line).toContainText('Online booking uses its own hours: Tuesday to Saturday, 10 AM to 4 PM. A change here doesn’t move them.');
    await line.getByRole('button', { name: 'Change them in Bookings' }).click();
    await expect(page.locator('#view-bookings')).toBeVisible();
    await expect(page.locator('#bkHoursCard h3')).toHaveText('Booking hours');
  });

  test('Business details says online booking follows these hours', async ({ page }) => {
    await mountEditor(page, { hash: '#business', api: bookings({ weekly: [[], [], [], [], [], [], []], hours_from: 'business', business_weekly: BIZ_WEEK }) });
    await expect(page.locator('#hoursBooking')).toHaveText('Online booking follows these hours.');
  });

  test('with online booking off, the Hours card says nothing about it', async ({ page }) => {
    await mountEditor(page, { hash: '#business', api: bookings({ enabled: false, weekly: OWN_WEEK, hours_from: 'own' }) });
    await expect(page.locator('#view-business')).toBeVisible();
    await expect(page.locator('#hoursBooking')).toBeHidden();
  });

  test('Bookings shows the business hours it follows, and the way to change them', async ({ page }) => {
    await mountEditor(page, { hash: '#bookings', api: bookings({ weekly: [[], [], [], [], [], [], []], hours_from: 'business', business_weekly: BIZ_WEEK }) });
    const note = page.locator('#bkHoursCard .bk-biz-hours');
    await expect(note).toContainText('Monday to Friday, 9 AM to 5 PM. Bookings follow your business hours.');
    await note.getByRole('button', { name: 'Change them in Business details' }).click();
    await expect(page.locator('#view-business')).toBeVisible();
  });

  test('By appointment, Bookings names the weekly hours it takes, kept in Business details', async ({ page }) => {
    await mountEditor(page, { hash: '#bookings', site: {}, api: { ...bookings({ weekly: [[], [], [], [], [], [], []], hours_from: 'business', business_weekly: BIZ_WEEK }),
      '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'n1', last_published_at: null }, identity: { business_name: 'Ridge Bakery' }, location: { hours_mode: 'appointment' } } } } });
    await expect(page.locator('#bkHoursCard .bk-biz-hours')).toContainText('Your site shows By appointment. Bookings take the weekly hours saved in Business details: Monday to Friday, 9 AM to 5 PM.');
  });
});

// ── One services list (builder item 740): a service of the site's own list ticked "Can be booked online", its order
//    chosen once (Move up, Move down, drag), and Bookings following it ──
const OFFS = [
  { id: 'o1', name: 'Leak repair', category: 'Services', price_text: '$95', description: '', is_visible: true, sort_order: 0 },
  { id: 'o2', name: 'Water heaters', category: 'Services', price_text: 'From $400', description: '', is_visible: true, sort_order: 1 },
  { id: 'o3', name: 'Drain cleaning', category: 'Services', price_text: '$120', description: '', is_visible: true, sort_order: 2 },
];
const TYPES = { data: { types: [{ id: 't1', offering_id: 'o1', name: 'Leak repair', duration_min: 60, price_cents: 9500, active: true, sort_order: 0, price_text: '$95', description: '', pay_url: '', pay_host: '', deposit_cents: null, deposit_text: '' }] } };
async function svcTab(page: Page, answer: (b: any, id: string) => unknown) {
  const sent: Array<{ id: string; body: any }> = [];
  const r = await mountEditor(page, { hash: '#offerings', api: { '/offerings': { data: OFFS.map((o) => ({ ...o })) }, '/bookings/types': TYPES } });
  await page.route(/\/functions\/v1\/presence\/offerings\/[a-z0-9-]+\/booking$/, (route: Route) => {
    const id = new URL(route.request().url()).pathname.split('/').slice(-2)[0], b = route.request().postDataJSON();
    sent.push({ id, body: b });
    return route.fulfill(json(answer(b, id)));
  });
  return { ...r, sent };
}
test.describe('one services list (builder item 740)', () => {
  test('a service is ticked bookable on its own row: how long, and a price only when its price is in words', async ({ page }) => {
    const { sent } = await svcTab(page, (b, id) => ({ data: { offering_id: id, type: { id: 't2', offering_id: id, name: 'Water heaters', duration_min: b.duration_min, price_cents: b.price_cents ?? null, active: true }, future: 0 } }));
    await expect(page.locator('[data-offering="o1"] .svc-booktag')).toBeVisible();
    await expect(page.locator('[data-offering="o2"] .svc-booktag')).toHaveCount(0);
    await expect(page.locator('[data-offering="o2"] .dn')).toHaveText('Water heaters');   // no hidden mark in a name's text: finding a service by its name finds it
    await page.locator('[data-offering="o2"] .dish').click();
    const ed = page.locator('[data-offering="o2"] .editor');
    await expect(ed.getByLabel('Price to book Water heaters online')).toBeHidden();   // shown once ticked
    await ed.getByText('Can be booked online').click();
    await expect.poll(() => sent.at(-1)?.body).toEqual({ bookable: true, duration_min: 60 });
    await ed.getByLabel('How long Water heaters takes').selectOption('90');
    await expect.poll(() => sent.at(-1)?.body).toEqual({ bookable: true, duration_min: 90 });
    await ed.getByLabel('Price to book Water heaters online').fill('400');
    await ed.getByLabel('Price to book Water heaters online').press('Tab');
    await expect.poll(() => sent.at(-1)?.body).toEqual({ bookable: true, duration_min: 90, price_cents: 40000 });
    await expect(page.locator('[data-offering="o2"] .svc-booktag')).toBeVisible();
    // a plain price is the booking's price: no price box for it
    await page.locator('[data-offering="o3"] .dish').click();
    await expect(page.locator('[data-offering="o3"] .editor [data-book-price]')).toHaveCount(0);
  });

  test('unticked, it says the bookings already made stay', async ({ page }) => {
    await svcTab(page, (b, id) => ({ data: { offering_id: id, type: { id: 't1', offering_id: id, name: 'Leak repair', duration_min: 60, price_cents: 9500, active: false }, future: 2 } }));
    await page.locator('[data-offering="o1"] .dish').click();
    await page.locator('[data-offering="o1"] .editor').getByText('Can be booked online').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Online booking is off for Leak repair. The 2 bookings already made stay.' }).first()).toBeVisible();
    await expect(page.locator('[data-offering="o1"] .svc-booktag')).toHaveCount(0);
    await expect(page.locator('[data-offering="o1"] .dn')).toHaveText('Leak repair');
  });

  // builder item 908: the whole list was drawn again when bookings answered, so a service opened before that closed by
  // itself and lost what was typed in it. Here the answer waits until the test lets it go, as on a slow connection.
  const YES = (b: any, id: string) => ({ data: { offering_id: id, type: { ...TYPES.data.types[0], id: 'pt-' + id, offering_id: id, duration_min: b.duration_min, active: b.bookable }, future: 0 } });
  const OFF = { data: { types: [{ ...TYPES.data.types[0], active: false }] } };
  async function waitsFor(page: Page, answer: ReturnType<typeof json>) {
    let go!: () => void;
    const held = new Promise<void>((r) => { go = r; });
    let asked = 0;
    await page.route('**/functions/v1/presence/bookings/types', async (route: Route) => { asked++; await held; await route.fulfill(answer); });
    return { go, asked: () => asked };
  }
  const openOf = (page: Page, id: string) => page.locator(`[data-offering="${id}"] .editor`);
  const markOf = (page: Page, id: string) => page.locator(`[data-offering="${id}"] .svc-booktag`);
  const row = (page: Page, name: string) => page.getByRole('button', { name: `Edit ${name}`, exact: true });

  test('908: a service opened before bookings answers stays open, with its words and the cursor, and is ticked there', async ({ page }) => {
    const { writes, sent } = await svcTab(page, YES);
    const late = await waitsFor(page, json(TYPES));
    await page.reload();
    await row(page, 'Water heaters').click();
    const words = openOf(page, 'o2').getByLabel('Description'), tick = openOf(page, 'o2').getByRole('checkbox', { name: 'Can be booked online' });
    await words.fill('Tank and tankless.');
    await expect(tick).toBeDisabled();   // not known yet, and its place is kept, so nothing moves under a finger later
    const doneAt = (await openOf(page, 'o2').getByRole('button', { name: 'Done' }).boundingBox())!.y - (await words.boundingBox())!.y;
    late.go();
    await expect(markOf(page, 'o1')).toBeVisible();   // the answer is in
    await expect(words).toBeFocused();
    await page.keyboard.type(' Fitted the same day.');
    await expect(words).toHaveValue('Tank and tankless. Fitted the same day.');
    await expect(page.locator('.svc-book-note')).toHaveCount(0);   // the line over the list waits, and pushes nothing down
    expect((await openOf(page, 'o2').getByRole('button', { name: 'Done' }).boundingBox())!.y - (await words.boundingBox())!.y).toBeCloseTo(doneAt, 0);
    await openOf(page, 'o2').getByText('Can be booked online').click();
    await expect.poll(() => sent).toEqual([{ id: 'o2', body: { bookable: true, duration_min: 60 } }]);
    await expect(markOf(page, 'o2')).toBeVisible();
    await openOf(page, 'o2').getByRole('button', { name: 'Done' }).click();
    await expect(openOf(page, 'o2')).toHaveCount(0);
    await expect(page.locator('[data-offering="o2"] .dd')).toHaveText('Tank and tankless. Fitted the same day.');
    await expect(page.locator('.svc-book-note')).toHaveText('Names, prices and order reach the booking form when you publish.');
    expect(writes.filter((w) => w.path === '/offerings/o2').at(-1)?.body.description).toBe('Tank and tankless. Fitted the same day.');
  });

  test('908: a new one being typed stays too, and so does the place reached with Tab', async ({ page }) => {
    await svcTab(page, YES);
    const late = await waitsFor(page, json(TYPES));
    await page.reload();
    await page.locator('#offeringsWrap .addline').first().click();
    const name = page.locator('.editor.adding [data-k="name"]');
    await name.fill('Gas lines');
    late.go();
    await expect(markOf(page, 'o1')).toBeVisible();
    await expect(name).toHaveValue('Gas lines');
    await expect(name).toBeFocused();
    await page.unroute('**/functions/v1/presence/bookings/types');
    const again = await waitsFor(page, json(TYPES));
    await page.reload();
    await row(page, 'Drain cleaning').focus();
    again.go();
    await expect(markOf(page, 'o1')).toBeVisible();
    await expect(row(page, 'Drain cleaning')).toBeFocused();
  });

  test('908: back on the tab, the answer puts an open one right, and an older answer never undoes a tick just made', async ({ page }) => {
    const { sent } = await svcTab(page, YES);
    await expect(markOf(page, 'o1')).toBeVisible();
    const tab = (view: string) => page.evaluate((v) => (window as unknown as { go: (v: string) => void }).go(v), view);
    const leaveAndCome = async () => { await tab('faqs'); await expect(page.locator('#view-offerings')).toBeHidden(); await tab('offerings'); await expect(row(page, 'Leak repair')).toBeVisible(); };
    // taken out of Bookings meanwhile: the service opened before the answer says so once it is in
    const off = await waitsFor(page, json(OFF));
    await leaveAndCome();
    await row(page, 'Leak repair').click();
    const tick = openOf(page, 'o1').getByRole('checkbox', { name: 'Can be booked online' });
    await expect(tick).toBeChecked();
    off.go();
    await expect(markOf(page, 'o1')).toHaveCount(0);
    await expect(tick).not.toBeChecked();
    await expect(openOf(page, 'o1')).toContainText('Online booking is off for this one.');
    // ticked while an answer asked for before it is still on its way
    await page.unroute('**/functions/v1/presence/bookings/types');
    const older = await waitsFor(page, json(OFF));
    await leaveAndCome();
    if (!(await openOf(page, 'o1').count())) await row(page, 'Leak repair').click();
    const answered = page.waitForResponse('**/functions/v1/presence/bookings/types');
    await tick.click();
    await expect.poll(() => sent.length).toBe(1);
    await expect(markOf(page, 'o1')).toBeVisible();
    older.go();
    await answered;
    await settled(page);
    await expect(markOf(page, 'o1')).toBeVisible();
    await expect(tick).toBeChecked();
  });

  test('908: when bookings can’t say, the open one keeps its words and only the tick goes', async ({ page }) => {
    await svcTab(page, YES);
    const late = await waitsFor(page, json({ error: 'server_error', message: 'Try again in a moment.' }, 500));
    await page.reload();
    await row(page, 'Water heaters').click();
    const words = openOf(page, 'o2').getByLabel('Description');
    await words.fill('Tank and tankless.');
    late.go();
    await expect(openOf(page, 'o2').getByRole('checkbox')).toHaveCount(0);
    await expect(words).toHaveValue('Tank and tankless.');
    await expect(words).toBeFocused();
  });

  test('908: the same list in a card beside the page, in Edit mode, asks bookings too', async ({ page }) => {
    await svcTab(page, YES);
    await page.goto('/presence.html#design');
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await page.waitForFunction(() => typeof (window as unknown as { eeEditCore?: unknown }).eeEditCore === 'function');
    await page.evaluate(() => (window as unknown as { eeEditCore: (v: string) => void }).eeEditCore('offerings'));
    const card = page.locator('#settingsPanel #view-offerings');
    await expect(card).toBeVisible();
    await expect(card.locator('[data-offering="o1"] .svc-booktag')).toBeVisible();
    await card.locator('[data-offering="o1"] button.dish').click();
    await expect(card.getByRole('checkbox', { name: 'Can be booked online' })).toBeChecked();
  });

  test('Move up and Move down choose the order, which Bookings follows', async ({ page }) => {
    const { writes } = await svcTab(page, () => ({ data: {} }));
    await page.getByRole('button', { name: 'Move Drain cleaning up' }).click();
    await expect.poll(() => writes.filter((w) => w.method === 'PATCH').map((w) => [w.path, w.body.sort_order]).sort()).toEqual([['/offerings/o2', 2], ['/offerings/o3', 1]]);   // the two places that moved, in either order
    expect(await page.locator('[data-offering] .dn').evaluateAll((ns) => ns.map((n) => (n.firstChild as Text).textContent))).toEqual(['Leak repair', 'Drain cleaning', 'Water heaters']);
    await expect(page.getByRole('button', { name: 'Move Leak repair up' })).toBeDisabled();
  });

  // live check Dec 20: two services added before the fix were both saved with order 0, and a move swapped two equal
  // numbers, so "Move … up" changed nothing and said Everything saved. The Add form also kept the last name and price.
  const TIED = [
    { id: 'o1', name: 'Beard trim', category: 'Services', price_text: '$20', description: '', is_visible: true, sort_order: 0 },
    { id: 'o2', name: 'Hot towel shave', category: 'Services', price_text: '$30', description: '', is_visible: true, sort_order: 0 },
  ];
  const shownNames = (page: Page) => page.locator('[data-offering] .dn').evaluateAll((ns) => ns.map((n) => (n.firstChild as Text).textContent));
  test('two services tied at order 0 move on the first press: the list is numbered in the order shown, then swapped', async ({ page }) => {
    const { writes } = await mountEditor(page, { hash: '#offerings', api: { '/offerings': { data: TIED.map((o) => ({ ...o })) }, '/bookings/types': { data: { types: [] } } } });
    await page.getByRole('button', { name: 'Move Hot towel shave up' }).click();
    // numbered in the order shown (Hot towel shave 0, Beard trim 1): only the one whose number changed is written
    await expect.poll(() => writes.filter((w) => w.method === 'PATCH').map((w) => [w.path, w.body.sort_order])).toEqual([['/offerings/o1', 1]]);
    expect(await shownNames(page)).toEqual(['Hot towel shave', 'Beard trim']);
    await page.getByRole('button', { name: 'Move Hot towel shave down' }).click();
    await expect.poll(() => writes.filter((w) => w.method === 'PATCH').length).toBe(3);
    expect(writes.filter((w) => w.method === 'PATCH').slice(1).map((w) => [w.path, w.body.sort_order]).sort()).toEqual([['/offerings/o1', 0], ['/offerings/o2', 1]]);
    expect(await shownNames(page)).toEqual(['Beard trim', 'Hot towel shave']);
  });

  test('Add: a new service goes after the last, and the form empties for the next one with the name ready to type', async ({ page }) => {
    await mountEditor(page, { hash: '#offerings', api: { '/offerings': { data: TIED.map((o) => ({ ...o })) }, '/bookings/types': { data: { types: [] } } } });
    const posted: any[] = [];
    await page.route(/\/functions\/v1\/presence\/offerings$/, (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const b = route.request().postDataJSON();
      posted.push(b);
      return route.fulfill(json({ data: { id: `n${posted.length}`, description: '', is_visible: true, media_id: null, ...b } }, 201));
    });
    await page.locator('#offeringsWrap .addline').first().click();
    const form = page.locator('.editor.adding');
    await form.locator('[data-k="name"]').fill('Kids cut');
    await form.locator('[data-k="price_text"]').fill('$15');
    await form.locator('[data-act="add"]').click();
    await expect(page.locator('[data-offering="n1"]')).toBeVisible();
    expect(posted[0]).toMatchObject({ name: 'Kids cut', price_text: '$15', sort_order: 1 });   // after the two at 0, never a third 0
    await expect(form.locator('[data-k="name"]')).toHaveValue('');
    await expect(form.locator('[data-k="price_text"]')).toHaveValue('');
    await expect(form.locator('[data-k="name"]')).toBeFocused();
    await form.locator('[data-k="name"]').fill('Fade');
    await form.locator('[data-act="add"]').click();
    await expect(page.locator('[data-offering="n2"]')).toBeVisible();
    expect(posted[1]).toMatchObject({ name: 'Fade', sort_order: 2 });
    expect(await shownNames(page)).toEqual(['Beard trim', 'Hot towel shave', 'Kids cut', 'Fade']);
  });

  test('Bookings: a service from the list says its name follows it there, and the list’s others are made bookable through the link', async ({ page }) => {
    const { writes } = await mountEditor(page, { hash: '#bookings', api: { ...bookings({ weekly: [[], [], [], [], [], [], []], hours_from: 'business', business_weekly: BIZ_WEEK }), '/offerings': { data: OFFS }, '/bookings/types': TYPES } });
    await page.route(/\/functions\/v1\/presence\/offerings\/[a-z0-9-]+\/booking$/, (route: Route) => route.fulfill(json({ data: { type: { id: 'tx', name: 'x', duration_min: 60, price_cents: null, active: true }, future: 0 } })));
    await expect(page.locator('#view-bookings')).toContainText('On your services list: its name, a plain price and its order follow it there when you publish.');
    const from = page.locator('#bkFromSite');
    await expect(from).toContainText('Water heaters');
    await expect(from).not.toContainText('Leak repair');   // already bookable, by its link
    await from.getByRole('button', { name: 'Add them all at 60 minutes' }).click();
    await expect.poll(() => writes.filter((w) => w.method === 'POST' && w.path === '/bookings/types').length).toBe(0);   // never a second, unlinked copy
  });
});

// ── Review of PR 720: a failed read says so (S1); no Undo of an Undo (S8); the tick says it starts now (M1) ──
test.describe('review of PR 720', () => {
  test('S1: a read of what’s left that fails says so, with Try again, never an older guess', async ({ page }) => {
    let fail = true;
    await mountEditor(page);
    await page.route(/\/functions\/v1\/presence\/changes(\?|$)/, (route: Route) => (fail ? route.fulfill(json({ error: 'read_failed', message: 'down' }, 503)) : route.fallback()));
    await page.reload();
    const line = page.locator('#ssTodo');
    await expect(line).toContainText('Couldn’t check what’s left just now');
    await line.click();
    const card = page.locator('#setupCard');
    await expect(card).toContainText('We couldn’t check what’s left just now.');
    await expect(card.locator('.hb-task')).toHaveCount(0);   // no ticks it can't stand behind
    fail = false;
    await card.getByRole('button', { name: 'Try again' }).click();
    await expect(card.locator('.hb-task')).toHaveCount(9);
    await expect(line).toContainText('3 things to finish before you can go live');
  });

  test('S8: after an Undo, the status offers no second one, which would only put back what was undone', async ({ page }) => {
    const pubs = [{ ...PUBS[0], id: 'p-undo', kind: 'restore', summary: 'Published again: Spring menu' }, ...PUBS];
    await mountEditor(page, { site: { status: 'live', last_published_at: '2026-12-19T10:42:00Z' }, changes: { count: 0, first_publish: false, blockers: 0, blocker_list: [], left: READY }, api: { '/publishes': { data: pubs, stars: [], more: false } } });
    await page.locator('#ssTodo').click();
    await expect(page.locator('#siteStatusCard')).toContainText('Anyone can visit your site.');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#siteUndoBtn')).toHaveCount(0);
  });

  test('M1: ticking says online booking starts now; the tab says names, prices and order reach the booking form when you publish', async ({ page }) => {
    await svcTab(page, (b, id) => ({ data: { offering_id: id, type: { id: 't2', offering_id: id, name: 'Water heaters', duration_min: 60, price_cents: null, active: true }, future: 0 } }));
    await expect(page.locator('#offeringsWrap .svc-book-note')).toHaveText('Names, prices and order reach the booking form when you publish.');
    await page.locator('[data-offering="o2"] .dish').click();
    await expect(page.locator('[data-offering="o2"] .editor .svc-book')).toContainText('Ticking it starts online booking for it now.');
    await page.locator('[data-offering="o2"] .editor').getByText('Can be booked online').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Online booking for Water heaters starts now, 60 minutes. Bookings has it.' }).first()).toBeVisible();
  });
});

// ── Live check Dec 20, after PR 721: a Create site that failed said why in a toast at the page's foot, half hidden behind
//    the open sheet and gone in about 10 seconds. It says so inside the sheet, above Create site, until something changes
//    or the sheet closes ──
const NETLIFY_NO = 'We couldn’t set up its hosting at Netlify just now, so nothing was made. Try again in a few minutes. If it keeps happening, the Netlify connection needs a look.';
async function refuseCreate(page: Page) {
  const r = { on: true };
  await page.route(/\/functions\/v1\/presence\/agency\/sites$/, (route: Route) => (route.request().method() === 'POST' && r.on
    ? route.fulfill(json({ error: 'hosting_create_failed 403', message: NETLIFY_NO }, 502)) : route.fallback()));
  return r;
}
test.describe('a Create site that fails says why inside the sheet (live check, Dec 20)', () => {
  test('the words sit above Create site and stay until something changes or the sheet closes', async ({ page }) => {
    const { dlg, made } = await openSheet(page, { ticking: true });
    const refuse = await refuseCreate(page);
    const err = dlg.locator('#new-err'), create = dlg.locator('#new-submit');
    await dlg.locator('#new-biz').fill('Ridge Bakery');
    await create.click();
    await expect(err).toHaveText(NETLIFY_NO);
    await expect(err).toHaveAttribute('role', 'alert');
    await expect(err).toBeInViewport();
    const e = (await err.boundingBox())!, b = (await create.boundingBox())!;
    expect(e.y + e.height).toBeLessThanOrEqual(b.y + 1);   // above Create site, in the sheet's own bar
    await expect(page.locator('.dds-toast').filter({ hasText: 'Netlify' })).toHaveCount(0);   // nothing behind the sheet
    await expect(create).toBeEnabled();
    await expect(create).toHaveText('Create site');
    await page.clock.runFor(15_000);   // a toast was gone by now
    await expect(err).toHaveText(NETLIFY_NO);
    // an answer changed: the words go
    await dlg.locator('#new-biz').fill('Ridge Bakery and Cafe');
    await expect(err).toBeHidden();
    // pressed again and refused again: said again; another look picked is a change too
    await create.click();
    await expect(err).toHaveText(NETLIFY_NO);
    await dlg.locator('#new-designs .dcard', { hasText: 'Meadow' }).click();
    await expect(err).toBeHidden();
    // closed with the words showing, then opened again: the sheet starts clean
    await create.click();
    await expect(err).toBeVisible();
    await dlg.locator('#new-x').click();   // the sheet's own close: a phone's sheet has no Cancel
    await expect(dlg).toBeHidden();
    await page.getByRole('button', { name: '+ New site' }).first().click();
    await expect(dlg.locator('#new-designs .dcard')).toHaveCount(8);
    await expect(err).toBeHidden();
    // and once the host takes it, the site is made
    refuse.on = false;
    await dlg.locator('#new-biz').fill('Ridge Bakery');
    await create.click();
    await expect.poll(() => made.length).toBe(1);
    await expect(err).toBeHidden();
    await expect(dlg.locator('#new-golive')).not.toBeEmpty(); await page.waitForLoadState('networkidle');   // the reads Create starts land before the test ends
  });

  test('a name left out, and a lost connection, say so in the same place', async ({ page }) => {
    const { dlg } = await openSheet(page);
    const err = dlg.locator('#new-err');
    await dlg.locator('#new-submit').click();
    await expect(err).toHaveText('Name the business.');
    await expect(dlg.locator('#new-biz')).toBeFocused();
    await dlg.locator('#new-biz').fill('Ridge Bakery');
    await expect(err).toBeHidden();
    await page.route(/\/functions\/v1\/presence\/agency\/sites$/, (route: Route) => (route.request().method() === 'POST' ? route.abort('failed') : route.fallback()));
    await dlg.locator('#new-submit').click();
    await expect(err).toHaveText('We lost the connection, so we can’t tell whether the site was made. Refresh Sites before trying again.');
    await expect(page.locator('.dds-toast').filter({ hasText: 'lost the connection' })).toHaveCount(0);
  });
});

// ── Usable by everyone: each surface these items changed, in light and dark (axe, serious and critical) ──
const axeClean = async (page: Page, scope?: string, leaveOut?: string) => {
  // a colour read mid-fade is no colour at all: wait for the page's own transitions to end (spinners run forever)
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || (a.effect && a.effect.getTiming().iterations === Infinity)), null, { timeout: 8000 }).catch(() => {});
  let b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
  if (scope) b = b.include(scope);
  if (leaveOut) b = b.exclude(leaveOut);
  const r = await b.analyze();
  const bad = r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(bad.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ') + ' ' + n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
};
for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme} (builder items 809, 800, 740 and hours)`, () => {
    test.beforeEach(async ({ page }) => { await page.emulateMedia({ colorScheme: scheme }); });
    test.describe.configure({ timeout: 90_000 });   // axe reads the whole New site sheet, its eight pictures and the draft beside it
    test('New site with what Publish needs', async ({ page }) => {
      const { dlg } = await openSheet(page);
      await dlg.getByText('At a shop or office').click();
      await axeClean(page, '#newDlg', '#new-pv-frame');   // the draft beside the questions is the site's own page, checked as a site
    });
    test('New site after a Create that failed (live check, Dec 20)', async ({ page }) => {
      const { dlg } = await openSheet(page);
      await refuseCreate(page);
      await dlg.locator('#new-biz').fill('Ridge Bakery');
      await dlg.locator('#new-submit').click();
      await expect(dlg.locator('#new-err')).toHaveText(NETLIFY_NO);
      await axeClean(page, '#newDlg', '#new-pv-frame');
    });
    test('Set up your site, with its one-press fixes', async ({ page }) => {
      await mountEditor(page);
      await page.locator('#ssTodo').click();
      await expect(page.locator('#setupCard .hb-task').first()).toBeVisible();
      await axeClean(page, '#todoPanel');
    });
    test('the publish card’s rows', async ({ page }) => {
      await mountEditor(page);
      await pressPublish(page);
      await expect(page.locator('#ritLeft > li').first()).toBeVisible();
      await axeClean(page, '#ritualWrap');
    });
    test('the receipt’s next steps', async ({ page }) => {
      await mountEditor(page, { changes: { blockers: 0, blocker_list: [], left: READY } });
      await pressPublish(page);
      await page.getByRole('button', { name: 'Publish my site' }).click();
      await expect(page.locator('#ritNext')).toBeVisible();
      await axeClean(page, '#ritualWrap');
    });
    test('the Services tab with its booking tick and order', async ({ page }) => {
      await svcTab(page, () => ({ data: {} }));
      await page.locator('[data-offering="o2"] .dish').click();
      await expect(page.locator('[data-offering="o2"] .editor [data-book]')).toBeVisible();
      await axeClean(page, '#view-offerings');
    });
    test('Business details’ hours and Bookings’ hours', async ({ page }) => {
      await mountEditor(page, { hash: '#business', api: bookings({ weekly: OWN_WEEK, hours_from: 'own' }) });
      await expect(page.locator('#hoursBooking')).toBeVisible();
      await axeClean(page, '#view-business');
      await page.locator('#hoursBooking').getByRole('button', { name: 'Change them in Bookings' }).click();
      await expect(page.locator('#bkHoursCard')).toBeVisible();
      await axeClean(page, '#view-bookings');
    });
  });
}
