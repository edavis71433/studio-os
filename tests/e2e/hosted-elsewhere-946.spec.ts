import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 946 (Dec 22 2026): a client's portal said "Your website is live", with a green Live tag and a button to a
// page that didn't open, all through an outage, hosted here or elsewhere; and a customer with no website at all was
// told one was on its way. While it isn't answering, Home says so plainly, and that the studio has been told only when
// it has; taken offline reads as offline; with no website planned nothing speaks of one.
// What the server answers, and when: tests/presence/portal_down_946_test.mjs.

const PID = '11111111-1111-4111-8111-111111111111';
const STUDIO_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#2f5d8a', is_default: false, site_id: STUDIO_SITE, cover_url: null, font: 'fraunces' };
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: STUDIO, client_first_name: 'Gary', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: '' } },
} };
const MONTH = { visitors: 14, has_data: true, enquiries: 1, bookings: 0, taps: 3, sources: [] };
const SITE = { url: 'https://greenway.example', temporary: false, last_published_at: '2026-12-05T18:00:00Z' };   // went live yesterday: the day the portal would celebrate
const HERE = (over: Record<string, unknown>) => ({ data: { published: true, month: MONTH, search: null, site: SITE, ...over } });
const ELSEWHERE = (over: Record<string, unknown>) => ({ data: { published: true, elsewhere: true, month: null, search: { clicks: 41, impressions: 900, period: '2026-11', top_terms: [] }, site: { url: 'https://harborbakery.example', last_published_at: null }, ...over } });
async function home(page: Page, stats: unknown, project: Record<string, unknown> = {}, more: Record<string, unknown> = {}, at = '', first: () => Promise<unknown> = async () => {}) {
  const PROJECT = { id: PID, name: 'greenway.example', status: 'active', target_date: null, ...project };
  await pinClock(page, '2026-12-06T18:00:00Z');
  await installApp(page, { api: {
    '/portal/context': CTX,
    '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: [], unread_count: 0 },
    '/client/projects': { data: [PROJECT] },
    [`/client/projects/${PID}`]: { data: { project: PROJECT, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
    [`/client/projects/${PID}/messages`]: { data: [] },
    '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [] } }, '/client/reports': { data: { reports: [] } },
    '/client/support': { data: [] }, '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null },
    '/client/portal-pages': { data: { pages: [], links: [] } },
    '/client/website-stats': stats,
    '/client/website-thumb': { data: { html: '<html><body><h1>Greenway Plumbing</h1></body></html>', version: 'live' } },
    '/client/book': { data: { site_id: STUDIO_SITE } }, '/portal/members': { data: [] },
    '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
    ...more,
  } });
  await first();
  await page.goto('/client.html' + at);
  if (!at) await expect(page.locator('#needs-body')).toContainText('You’re all caught up.');
}
const hero = (page: Page) => page.locator('#hero-site');
const card = (page: Page) => page.locator('#home-website');
/** Nothing on Home calls the website live, or sends anybody to it. */
async function neverLive(page: Page) {
  await expect(page.locator('.pill-live')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /See your site|Visit your site|\.example/ })).toHaveCount(0);
  await expect(page.locator('#main')).not.toContainText(/is live|Live since|itself is fine|ready to be found|finding you|Live, and/);
  await expect(page.locator('#toast')).not.toContainText('is live');   // nor is the day it went live celebrated
  await expect(page.locator('.confetti')).toHaveCount(0);
}

test.describe('946: a website that isn’t answering is never called live', () => {
  test('hosted here: Home says so, and that the studio has been told; its numbers stay @layout @touch', async ({ page }) => {
    await home(page, HERE({ down: true, told: true }));
    await expect(hero(page).locator('.hkick')).toHaveText('Your website · greenway.example');
    await expect(hero(page).locator('.hline')).toHaveText('Your website isn’t answering right now.');
    await expect(hero(page).locator('.hsub')).toHaveText('Marlow & Co has been told. We look again every 15 minutes, so open this page later to see if it’s back.');
    await expect(card(page).locator('.pill-down')).toHaveText('Not answering');
    await expect(card(page).locator('.wslead')).toContainText('14 people visited your website this month');
    await neverLive(page);
    await expect(page.locator(`[data-pstatus="${PID}"]`)).toHaveText('In progress');
    // the one thing to do is to write to the studio, and it opens the box
    await hero(page).getByRole('button', { name: 'Write to Marlow & Co' }).click();
    await expect(page.locator('#hero-site')).toHaveCount(0);
  });

  test('hosted elsewhere, and nobody could be told: it doesn’t say the studio was, and says who to ask @layout @touch', async ({ page }) => {
    await home(page, ELSEWHERE({ down: true, told: false }));
    await expect(hero(page).locator('.hkick')).toHaveText('Your website · harborbakery.example');
    await expect(hero(page).locator('.hline')).toHaveText('Your website isn’t answering right now.');
    await expect(hero(page).locator('.hsub')).toHaveText('It’s hosted elsewhere, so the company that hosts it is the one to ask. We look again every 15 minutes, so open this page later to see if it’s back.');
    await expect(page.locator('#main')).not.toContainText('has been told');
    await expect(card(page).locator('.pill-down')).toHaveText('Not answering');
    await expect(card(page).locator('.wslead')).toHaveText('41 clicks from Google search · in November.');
    await expect(card(page).locator('.wsfoot')).toHaveCount(0);                 // nowhere to go while it's down, so no line with nothing under it
    await neverLive(page);
    await expect(page.locator(`[data-pstatus="${PID}"]`)).toHaveText('Hosted elsewhere');
  });

  test('its numbers couldn’t be read either: it never says the website itself is fine', async ({ page }) => {
    await home(page, HERE({ down: true, told: true, month: null }));
    await expect(card(page).locator('.wslead')).toHaveText('We couldn’t check your visitor numbers just now.');
    await neverLive(page);
  });

  test('nobody has visited it yet: it isn’t “ready to be found” while it doesn’t answer', async ({ page }) => {
    await home(page, HERE({ down: true, told: true, month: { ...MONTH, visitors: 0, has_data: false } }));
    await expect(card(page).locator('.wslead')).toHaveText('No visits counted this month yet.');
    await neverLive(page);
  });

  test('taken offline on purpose: it says offline, not that something is wrong @layout @touch', async ({ page }) => {
    await home(page, HERE({ offline: true }));
    await expect(hero(page).locator('.hline')).toHaveText('Your website is offline right now.');
    await expect(hero(page).locator('.hsub')).toHaveText('Visitors can’t see it. If that’s a surprise, write to Marlow & Co.');
    await expect(card(page).locator('.pill-down')).toHaveText('Offline');
    await neverLive(page);
  });

  test('it answers: live, as before', async ({ page }) => {
    await home(page, HERE({}));
    await expect(hero(page).locator('.hline')).toHaveText('Live since December 5.');
    await expect(card(page).locator('.pill-live')).toHaveText('Live');
    await expect(page.locator('.pill-down')).toHaveCount(0);
    await expect(page.locator(`[data-pstatus="${PID}"]`)).toHaveText('Live, and we’re still finishing a few things');
  });
});

test.describe('946: no website planned', () => {
  test('a customer whose portal is for something else is told nothing about a website @layout @touch', async ({ page }) => {
    await home(page, { data: { published: false, no_website: true, month: null, search: null } }, { name: 'A logo for Pat', target_date: '2026-12-18' });
    await expect(page.locator('#home-hero .sub')).toHaveText('Here’s where your projects stand.');
    await expect(page.locator('#home-studio .launchcard .lk')).toHaveText('Due');
    await expect(page.locator('#home-studio .launchcard .ls')).toHaveText('12 days to go.');
    await expect(hero(page)).toBeHidden();
    await expect(card(page)).toBeHidden();
    await expect(page.locator('#main')).not.toContainText(/website|launch/i);
    await expect(page.locator('#home-projects')).toContainText('A logo for Pat');
  });

  const NONE = { data: { published: false, no_website: true, month: null, search: null } }, BUILDING = { data: { published: false, month: null, search: null } };
  const BILL = { id: 'i1', name: 'The logo', amount: 300, status: 'paid', paid_at: '2026-12-01T18:00:00Z', due_date: '2026-12-01', created_at: '2026-11-20T18:00:00Z', view_url: 'https://docs.example/i1' };
  const PAPER = { kind: 'contract', id: 'c1', title: 'Logo agreement', status: 'signed', signed_at: '2026-11-20T18:00:00Z', signed_words: 'Nov 20, 2026, 10:00 AM Pacific time', signed_on: '2026-11-20', created_at: '2026-11-19T16:00:00Z', view_url: 'https://docs.example/c1' };
  const subscription = (page: Page) => page.getByText('Your website subscription is billed separately.');
  for (const [what, invoices, says] of [['one there', [BILL], 'The logo'], ['none yet', [], 'No invoices yet.']] as const) {
    const bills = { '/client/billing': { data: { invoices } }, '/client/documents': { data: { documents: [PAPER] } } };
    test(`their invoices, ${what}: nothing about a subscription for a website they don’t have`, async ({ page }) => {
      await home(page, NONE, { name: 'A logo for Pat' }, bills, '#invoices');   // straight there, as from an email
      const list = page.locator('#shelf .shelfbody');
      await expect(list).toContainText(says);
      await page.waitForFunction(() => !!(0, eval)('PORTAL.wsRead'));            // the read of their website is in
      await expect(subscription(page)).toBeHidden();
      await expect(list).not.toContainText(/website/i, { useInnerText: true });
    });
    test(`their invoices, ${what}: somebody with a website reads that its subscription is billed separately`, async ({ page }) => {
      await home(page, BUILDING, {}, bills, '#invoices');
      await expect(page.locator('#shelf .shelfbody')).toContainText(says);
      await expect(subscription(page)).toBeVisible();
    });
  }
  test('the same by way of Home, which has read of their website already', async ({ page }) => {
    await home(page, NONE, { name: 'A logo for Pat' }, { '/client/billing': { data: { invoices: [BILL] } } });
    await expect(page.locator('#home-hero .sub')).toHaveText('Here’s where your projects stand.');
    await page.locator('#tabnav [data-tab="documents"]').click();
    await page.locator('#shelf [data-shelf="invoices"]').click();
    await expect(page.locator('#shelf .shelfbody')).toContainText('The logo');
    await expect(page.locator('#shelf .shelfbody')).not.toContainText(/website/i, { useInnerText: true });
  });

  test('a read of the website that fails says nothing of one on the invoices, and Home asks again', async ({ page }) => {
    let fails = true, asked = 0;
    await home(page, BUILDING, { target_date: '2026-12-18' }, { '/client/billing': { data: { invoices: [BILL] } } }, '#invoices', () =>
      page.route('**/functions/v1/presence/client/website-stats*', (r) => { if (r.request().method() !== 'GET') return r.fallback(); asked++; return fails ? r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"unavailable"}' }) : r.fallback(); }));
    await expect(page.locator('#shelf .shelfbody')).toContainText('The logo');
    await expect.poll(() => asked).toBeGreaterThan(0);
    await expect(subscription(page)).toBeHidden();
    fails = false;
    await page.locator('#tabnav [data-tab="home"]').click();
    await expect(hero(page).locator('.hline')).toHaveText('Launching in 12 days.');
  });

  test('the page of a finished project names its day as its own box does, whatever the work was', async ({ page }) => {
    const PROJECT = { id: PID, name: 'A logo for Pat', status: 'active', target_date: '2026-12-18' }, done = { id: 'm1', title: 'Final files', status: 'complete', completed_at: '2026-12-05T18:00:00Z' };
    await home(page, NONE, PROJECT, { [`/client/projects/${PID}`]: { data: { project: PROJECT, milestones: [done], tasks: [], events: [], surveys: [], progress: { total: 1, done: 1, pct: 100 }, deliverables: [], approvals: [] } } }, `?project=${PID}`);
    await expect(page.locator('#sec-overview .tracknow')).toHaveText('Every step is done.· target date Dec 18, 2026');
    await expect(page.locator('#main')).not.toContainText(/launch|website/i);
  });

  test('one being built is on its way, as before', async ({ page }) => {
    await home(page, { data: { published: false, month: null, search: null } }, { target_date: '2026-12-18' });
    await expect(hero(page).locator('.hline')).toHaveText('Launching in 12 days.');
    await expect(page.locator('#home-hero .sub')).toHaveText('Here’s where your website and projects stand.');
    await expect(page.locator('#home-studio .launchcard .lk')).toHaveText('Launch day');
  });
});
