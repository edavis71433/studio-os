import { test, expect, type Download, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock, PINNED_EVENING } from './helpers/clock';
import { headerAction } from './helpers/page-header';

// Builder item 735 (Dec 2026): what a page says about a day is said on the clock of the person reading it. Each of these
// cut a day from London's clock, already tomorrow in Burbank from 4 PM: a client's to-do due that day read "Overdue"
// (seen live at 10:07 PM on Dec 21), a domain confirmed on the 30th was kept as the 1st, and a file saved that evening
// was named for tomorrow; Analytics (sales item 345) called an invoice due that day a day late. It is 7:30 PM on Monday
// Nov 30 in Burbank here, already Dec 1 in London. The server's half is tests/presence/london_days_735_test.mjs. Every
// name is made up.
const AT_SIX = '2026-12-01T02:00:00Z';          // 6 PM on Nov 30 in Burbank, 2 AM on Dec 1 in London
const PAST_MIDNIGHT = '2026-12-01T08:10:00Z';   // 12:10 AM on Dec 1 in Burbank
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const context = (over: Record<string, unknown> = {}) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null, ...over } });
const words = async (d: Download) => { let t = ''; for await (const c of await d.createReadStream()) t += c; return t; };
test.use({ timezoneId: 'America/Los_Angeles' });

test.describe('735: a client’s to-do on its last day', () => {
  const PID = '11111111-1111-4111-8111-111111111111';
  const open = async (page: Page, at: string, serverSays: boolean) => {
    await pinClock(page, at);
    const bundle = { data: { project: { id: PID, name: 'Website redesign', status: 'active', target_date: null }, milestones: [], events: [], deliverables: [], surveys: [], approvals: [], progress: { total: 1, done: 0, pct: 0 },
      tasks: [{ id: 't1', title: 'Send your logo', status: 'todo', client_action_required: true, source: 'manual', due_date: '2026-11-30', derived: { overdue: serverSays } }] } };
    await installApp(page, { api: {
      '/portal/context': context({ edition_features: ['website', 'client_portal'], is_agency: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', nav: [{ key: 'client', label: 'Your updates', items: [{ key: 'feed', label: 'Updates', href: '/client.html' }] }] }),
      '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } }, '/client/notifications': { data: [], unread_count: 0 },
      '/client/projects': { data: [{ id: PID, name: 'Website redesign', status: 'active', target_date: null }] }, [`/client/projects/${PID}`]: bundle, [`/client/projects/${PID}/report`]: { data: { summary: null } }, [`/client/projects/${PID}/messages`]: { data: [] },
      '/client/support': { data: [] }, '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [], summary: { open_count: 0, paid_count: 0 } } },
    } });
    await page.goto(`/client.html?project=${PID}`);
    const card = page.locator('#sec-todos .card');
    await expect(card).toContainText('Send your logo');
    return card;
  };
  const ownScreen = async (page: Page) => { await page.goto('/client.html'); await page.locator('[data-open-todo="t1"]').click(); return page.locator('.apdue'); };   // from Home's "Needs you"
  test('at 7:30 PM it is due today, on the project and on its own screen', async ({ page }) => {
    const card = await open(page, PINNED_EVENING, true);   // a studio further east: its own day is over already, theirs isn’t
    await expect(card).not.toContainText('Overdue');
    const due = await ownScreen(page);
    await expect(due).toHaveText('Due Nov 30, 2026.');
    await expect(due).not.toHaveClass(/late/);
  });
  test('once the day is over it is overdue', async ({ page }) => {
    const card = await open(page, PAST_MIDNIGHT, false);   // and a studio further west hasn’t got there yet
    await expect(card).toContainText('Overdue · ');
    await expect(await ownScreen(page)).toHaveText('Overdue — this was due Nov 30, 2026.');
  });
});

test.describe('735: the studio’s pages in the evening', () => {
  test('a client’s Home asks what is owed as of today here', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    const asked: string[] = [];
    page.on('request', (r) => { const u = new URL(r.url()); const m = /\/presence(\/sales\/(?:summary|receivables)|\/analytics\/dashboard)$/.exec(u.pathname); if (m) asked.push(m[1] + u.search); });
    await installApp(page);
    await page.goto('/today.html');
    await expect.poll(() => new Set(asked).size).toBeGreaterThan(2);
    expect([...new Set(asked)].sort()).toEqual(['/analytics/dashboard?tzo=480', '/sales/receivables?today=2026-11-30&tzo=480', '/sales/summary?today=2026-11-30&tzo=480']);
  });

  test('sales 345: Analytics asks for its reports as of today here', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    const asked: string[] = [];
    page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.endsWith('/presence/sales/reports')) asked.push(u.search); });
    await installApp(page, { api: { '/portal/context': context() } });
    await page.goto('/analytics.html');
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    expect([...new Set(asked)]).toEqual(['?today=2026-11-30']);
  });

  test('Home: this month’s won deals are held against October’s, not against November’s own', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    const won = (id: string, at: string, cents: number) => ({ id, title: id, stage: 'won', expected_value_cents: cents, converted_client_id: 'c-' + id, converted_at: at, created_at: at, updated_at: at });
    await installApp(page, { api: { '/portal/context': context(), '/sales/deals': { data: [won('Bright Dental', AT_SIX, 800000), won('Corner Bakery', '2026-11-01T01:00:00Z', 300000)] },   // 6 PM on Nov 30; 6 PM on Oct 31
      '/sales/summary': { data: { total: 2, open: { count: 0, value_cents: 0 }, won_month: { count: 1, value_cents: 800000 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], expected: { value_cents: 0 }, ar: { outstanding_cents: 0, count: 0, overdue_cents: 0, overdue_count: 0 } } } } });
    await page.goto('/agency.html');
    await expect(page.locator('#stat-won .dchip')).toHaveText('$5,000 more than Oct');
  });

  test('Domains: “Renews by itself” is confirmed today, and the download’s days are the ones on the page', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    const row = { domain: 'bakery.example', site_id: 'bakery', name: 'Corner Bakery', own: false, status: 'ok', status_words: 'Fine', tone: 'ok', days_left: 300, provider: 'Registrar A', expires_at: '2027-09-26T18:00:00Z', expires_on: '2027-09-26',
      checked_at: AT_SIX, record: 'ok', padlock_until: '2027-01-01T03:00:00Z', checks: [], padlock_blocked: '', forward_checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'unknown', renews_confirmed_at: null, access: null, mail_words: '', signed: null };
    await installApp(page, { api: { '/portal/context': context(), '/agency/domains': { data: { domains: [row], builtin: [] }, partial: false } } });
    let sent: Record<string, unknown> = {};
    await page.route(/\/functions\/v1\/presence\/agency\/domains\/bakery\/notes$/, (route: Route) => { sent = route.request().postDataJSON(); return route.fulfill(json({ data: { renews: sent.renews, renews_confirmed_at: sent.renews_confirmed_at } })); });
    await page.goto('/domains.html');
    const pick = page.locator('[data-renews="bakery"]').first();
    await pick.selectOption('yes');
    await expect(page.locator('[data-renews-conf="bakery"]').first()).toHaveText('confirmed Nov 30, 2026');
    expect(sent).toEqual({ renews: 'yes', renews_confirmed_at: '2026-11-30' });
    const button = await headerAction(page, '#dlBtn');
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const line = (await words(file)).split('\n')[1];
    expect(line.endsWith('"2026-12-31","2026-11-30"')).toBe(true);   // the padlock runs out at 7 PM on Dec 31; last checked at 6 PM today
  });

  test('Recently deleted: a message sent and a call logged at 6 PM are from today', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    await installApp(page, { api: { '/portal/context': context(), '/sales/deleted': { data: { days: 30, partial: [], deals: [], contacts: [], todos: [],
      enquiries: [{ id: 'eeeeeeee-0000-4000-8000-000000000001', name: 'Ana Ruiz', email: 'ana@example.com', created_at: AT_SIX, deleted_at: PINNED_EVENING }],
      logs: [{ id: 'aaaaaaaa-0000-4000-8000-000000000002', kind: 'call', body: 'Talked about photos', for_name: 'Harbor Yoga', at: AT_SIX, deleted_at: PINNED_EVENING }] } } } });
    await page.goto('/recently-deleted.html');
    await expect(page.locator('.drow', { hasText: 'Ana Ruiz' }).locator('.ds')).toHaveText('Enquiry · ana@example.com · sent Nov 30');
    await expect(page.locator('.drow', { hasText: 'Talked about photos' }).locator('.ds')).toHaveText(/ · with Harbor Yoga · from Nov 30$/);
  });

  test('Usage: the day the limit changed', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    await installApp(page, { api: { '/portal/context': context(), '/agency/sites': { data: [{ site_id: 's1', name: 'Bluebird Bakery', edition: 'presence', state: 'live', state_words: 'Live', address: 'https://bluebird.example', domain: null }], partial: false, can_open: true, trash: [], trash_days: 90 } } });
    const day = (n: number) => ({ day: `2026-11-${String(n).padStart(2, '0')}`, publishes: 0 });
    await page.route(/\/functions\/v1\/presence\/agency\/usage(\?.*)?$/, (route: Route) => route.fulfill(json({ data: { s1: { publishes: 0, restores: 0, skipped: 0, cost_cents: 0, publishes_why: null, burst: null, storage: { bytes: 0, files: 0 }, visits: { value: 1, prior: 1 }, visits_why: null } }, totals: { publishes: 0, restores: 0, skipped: 0, cost_cents: 0, bytes: 0, files: 0, visits: 0 }, days: Array.from({ length: 30 }, (_, i) => day(i + 1)),
      month: '2026-11', month_label: 'November', visits_month: '2026-10', visits_label: 'October', prior_label: 'September', plan: null, partial: false,
      room: { used: 3, limit: 40, full: false, near: false, archived: 0, near_words: '' }, room_limit: { can_change: false, min: 1, max: 1000, set: { from: 25, to: 40, by: 'owner@platform.example', at: AT_SIX } } })));
    await page.goto('/usage.html');
    await expect(page.locator('section.uroom .rsub')).toContainText('Changed from 25 to 40 on Nov 30, 2026.');
  });
});

// ── the website's own pages ──
const SITE_API = {
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/health': { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: {} } }, '/settings': { data: { blocks: [], section_meta: {}, pages: [] } },
  '/site': { data: { site: { id: '00000000-0000-4000-8000-000000000001', status: 'live', edition: 'presence', custom_domain: 'copperline.example', template_slug: 'bistro', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' }, identity: { business_name: 'Copperline Plumbing' }, location: {}, voice: {}, offerings: [], faqs: [], testimonials: [], posts: [] } },
};
// sales item 396: signed at 5:30 PM on Dec 21 in Burbank, already the 22nd in London
test.describe('sales 396: an agreement signed in the evening', () => {
  const SIGNED_AT = '2026-12-22T01:30:00Z', DEAL = '33333333-3333-4333-8333-333333333333', INV = '55555555-5555-4555-8555-555555555552';
  test('the page they signed on says when the rest comes from the day it was signed', async ({ page }) => {
    await pinClock(page, '2026-12-22T01:35:00Z');
    const part = (n: number, over: Record<string, unknown>) => ({ n, of: 3, pct: 33, amount_cents: 100000, when: 'done', words: 'Due when the work is done', date: null, days: null, ...over });
    await page.route('**/functions/v1/presence/**', (route) => route.fulfill(json({ data: { kind: 'flow', brand: { name: 'Example Studio' }, deal: { id: DEAL, title: 'New site' }, contract_pending: false,
      proposal: { id: 'p1', title: 'New site', line_items: [{ label: 'New site', qty: 1, unit_cents: 300000 }], subtotal_cents: 300000, currency: 'usd', terms: '', status: 'accepted', expired: false,
        schedule: [part(1, { when: 'sign', words: 'When you sign the agreement' }), part(2, { when: 'days', days: 30, words: 'Due 30 days after you sign' }), part(3, {})] },
      contract: { id: 'k1', title: 'Service agreement', body: 'The work is paid in three parts.', content_hash: 'ab'.repeat(32), status: 'signed', signed_at: SIGNED_AT, signed_day: '2026-12-21', signer_name: 'Riley Park', signer_email: 'riley@client.example', countersigned_at: SIGNED_AT, countersigned_name: 'Alex Rivera', countersigned_title: 'Owner' },
      deposit: { amount_cents: 100000, status: 'open', paid_at: null, url: 'https://pay.example/1' }, client: { name: 'Riley Park', business: 'Harbor Bakery' }, studio_signer: { name: 'Alex Rivera', title: 'Owner', business: 'Example Studio' } } })));
    await page.goto('/sign.html?t=Zmxvdw.abc123');
    await expect(page.getByRole('heading', { name: 'Signed by both of you on Dec 21, 2026' })).toBeVisible();
    await expect(page.locator('#step-pay')).toContainText('Then $1,000 by Jan 20, 2027 and $1,000 when the work is done.');   // it said Jan 21
  });

  test('the deal: a 12-month agreement ends a year from the day it was signed, and Remind now leaves the day to the studio’s own clock', async ({ page }) => {
    await pinClock(page, '2026-12-22T01:35:00Z');
    const agreement = { id: 'k1', title: 'Service agreement', status: 'signed', signer_name: 'Riley Park', signed_at: SIGNED_AT, version: 1, terms_snapshot: null, body: 'This is a 12-month term beginning at signing.' };
    const invoice = { id: INV, deal_id: DEAL, title: 'Website', amount_cents: 100000, currency: 'usd', purpose: 'service', status: 'open', stripe_url: 'https://pay.example/1', due_date: '2026-12-22', first_sent_at: '2026-12-10T18:00:00Z', created_at: '2026-12-10T18:00:00Z' };
    await installApp(page, { api: { '/portal/context': context(), '/sales/deals': { data: [] }, '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
      '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 300000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } }, [`/sales/deals/${DEAL}/tasks`]: { data: [] },
      [`/sales/deals/${DEAL}`]: { data: { deal: { id: DEAL, title: 'New site', stage: 'contract', expected_value_cents: 300000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
        contact: { id: 'ct-1', name: 'Riley Park', email: 'riley@client.example', phone: '', company: 'Harbor Bakery', notes: '' }, proposals: [], contracts: [agreement], events: [], timeline: [], invoices: [invoice], last_contacted_at: null } } } });
    const reminders: string[] = [];
    await page.route('**/functions/v1/presence/sales/invoices/*/remind**', (route) => { reminders.push(new URL(route.request().url()).pathname.replace(/^.*\/presence/, '') + new URL(route.request().url()).search); return route.fulfill(json({ data: { sent: true, to_first: 'Riley' } })); });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('#con-term-k1')).toHaveValue('2027-12-21');   // it said the 22nd
    await page.getByRole('button', { name: 'Remind now' }).click();
    await expect(page.locator('.dds-toast')).toContainText('Reminder emailed to Riley.');
    expect(reminders).toEqual([`/sales/invoices/${INV}/remind`]);   // it sent ?today=2026-12-22, and their email said “Due today” a day early
  });
});

test.describe('735: the website’s own pages in the evening', () => {
  test('Reviews: one left at 6 PM, one from Google, and someone who paid then are all from today', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    await installApp(page, { api: SITE_API });
    await page.route('**/functions/v1/presence/reviews**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
      if (path === '/reviews/google') return route.fulfill(json({ data: { state: 'ok', studio: false, can_show: true, show_max: 24, shown_count: 0, next: null, reviews: [{ id: 'AbCdEfGh123', author: 'Pat Example', rating: 5, text: 'Fixed it fast.', written_at: AT_SIX, shown: false, reply: null }] } }));
      return route.fulfill(json({ data: { counts: { pending: 1, approved: 0, hidden: 0 }, aggregate: { count: 0, average: 0 }, aggregate_text: '',
        reviews: [{ id: 'aaaaaaaa-0000-4000-8000-000000000003', reviewer_name: 'Lena Ford', rating: 5, body: 'Lovely work.', status: 'pending', created_at: AT_SIX }],
        google: { connected: true, link: 'https://search.google.com/local/writereview?placeid=FromGoogle123', source: 'google', place_id: null, can_save_place_id: true, listing: { rating: 4.6, review_count: 12, new_reviews: 1, unreplied: 1, name: 'Copperline Plumbing', maps_uri: 'https://maps.google.com/?cid=1', as_of: '2026-11-30T00:00:00Z' } },
        recently_paid: [{ contact_id: 'cccccccc-0000-4000-8000-000000000004', name: 'Sam Ortiz', email: 'sam@example.com', purpose: 'invoice', title: 'Water heater', paid_at: AT_SIX }] } }));
    });
    await page.goto('/presence.html#reviews');
    const view = page.locator('#view-reviews');
    await expect(view.locator('div', { hasText: /^★.*Lena Ford/ }).last()).toContainText('Mon, Nov 30');
    await expect(view.locator('label', { hasText: 'Sam Ortiz' })).toContainText('Paid — Water heater · Mon, Nov 30');
    await expect(view.getByText('Nov 30, 2026', { exact: true })).toBeVisible();   // Pat’s, from Google
    await expect(view).not.toContainText('Dec 1');
  });

  test('the map scans: “This month” is November, and counts the one from this evening', async ({ page }) => {
    await pinClock(page, PINNED_EVENING);
    const grid = Array.from({ length: 49 }, (_, i) => (i % 4) + 1);
    const hist = (id: string, scanned_at: string) => ({ id, phrase: 'plumber', kind: 'now', scanned_at, size: 7, ranks: grid, total: 49, top3: 36, found: 49, avg: 2.5, cost_usd: 0.005, cost_words: 'half a cent' });
    const history = [hist('s1', AT_SIX), hist('s2', '2026-11-15T17:00:00Z'), hist('s3', '2026-11-01T17:00:00Z'), hist('s4', '2026-10-15T17:00:00Z'), hist('s5', '2026-11-01T02:00:00Z'), hist('s6', '2026-09-15T17:00:00Z')];   // s5: 7 PM on Oct 31
    await installApp(page, { api: SITE_API });
    await page.route(/\/functions\/v1\/presence\/visibility\/maps(\/[a-z]+)?(\?.*)?$/, (route: Route) => route.fulfill(json({ data: { ready: true, studio: true, enabled: true, phrases: ['plumber'], size: 7, spacing: 1, next: 'Dec 1', history, key: true,
      latest: { plumber: { ...history[0], spacing: 1, read: 49, top10: 49, out: 0, change: null, place_id: 'ChIJ_copperline_plumbing_01', tops: [], rivals: [], center: { lat: 34.18, lng: -118.33 }, requests: { ids_only: 49, location: 1 } } },
      place: { id: 'ChIJ_copperline_plumbing_01', source: 'listing', confirmed_by: 'studio@example.com', confirmed_at: '2026-10-01T00:00:00Z', maps: 'https://www.google.com/maps/' }, suggested: null, last_result: { month: '2026-11', status: 'scanned', reason: null, at: AT_SIX }, today: { used: 1, cap: 3 },
      prices: { as_of: '2026-11-12', source: 'https://developers.google.com/', scan_usd: 0.005, scan_words: 'half a cent', hidden_usd: 0.037, hidden_words: '3½ cents', name_usd: 0.017, find_usd: 0.032 } } })));
    await page.goto('/presence.html#search');
    await expect(page.locator('#rgCard svg.rg-chart')).toHaveAttribute('aria-label', 'Spots in the top 3, month by month: September 36, October 36, November 36');   // this evening’s is one of November’s
    await page.locator('#rgCard').getByRole('button', { name: /all .*scans|See all|Every scan/i }).first().click();
    await expect(page.getByText(/^This month: /)).toHaveText(/^This month: 3 scans, /);
  });

  test('a file saved this evening carries today’s day', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'a file download is checked once, on the desktop browser');
    await pinClock(page, PINNED_EVENING);
    await installApp(page, { api: { ...SITE_API, '/identity': { data: { business_name: 'Example Studio' } }, '/connections': { data: { groups: {} } }, '/commerce/subscription': { data: { plan: 'studio', plan_name: 'Studio', status: 'active', can_manage_billing: true, current_period_end: '2026-12-03T00:00:00Z', in_grace: false, has_service_billing: false } } } });
    await page.route('**/functions/v1/presence/sales/export', (route) => route.fulfill({ status: 200, contentType: 'application/zip', body: Buffer.from('PK\u0005\u0006' + '\u0000'.repeat(18), 'binary') }));
    await page.goto('/settings.html#billing');
    const [zip] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
    expect(zip.suggestedFilename()).toBe('studio-data-2026-11-30.zip');
    // the answers to a form, and the health PDF when the server's own name for it doesn't come through
    await page.goto('/presence.html#search');
    const csv = await page.evaluate(async () => {
      await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/form-answers.js?t=735'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      return (window as unknown as { DDSFormAnswers: { fileName: (t: string) => string } }).DDSFormAnswers.fileName('Request a quote');
    });
    expect(csv).toBe('request-a-quote-answers-2026-11-30.csv');
  });
});
