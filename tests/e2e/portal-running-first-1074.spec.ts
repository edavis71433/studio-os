import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock, daysFrom } from './helpers/clock';

// Builder items 1074, 1053, 1057 and 1039 (Dec 27 2026): the portal's Home went by the wrong project.
//  · 1074: a file sent from Home or Documents was offered to a finished project first.
//  · 1053: with no project running, a closed one's date read as the launch day.
//  · 1057: the first line gave a smaller number of things that need them than the list right under it.
//  · 1039 (1): with more than eight projects the ninth was never read, so what waited there wasn't said.
// Made-up names.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const NOW = '2026-12-22T18:00:00Z';
const P = (n: number) => `10740000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc', cover_url: null, font: 'fraunces' };
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'],
  is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'],
  landing: '/client.html', attention_count: 0, nav: [], studio: STUDIO, client_first_name: 'Pat', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
} };
type Project = { id: string; name: string; status: string; target_date: string | null };
const proj = (n: number, name: string, status = 'active', target_date: string | null = null): Project => ({ id: P(n), name, status, target_date });
type Bundle = { approvals?: unknown[]; tasks?: unknown[]; surveys?: unknown[]; milestones?: unknown[]; deliverables?: unknown[] };
const ok = (id: string, title: string) => ({ id, subject_type: 'custom', subject_id: null, title, summary: '', status: 'pending', content_hash: 'h', due_date: null });
const todo = (id: string, title: string) => ({ id, title, detail: '', status: 'todo', priority: 'normal', client_action_required: true, source: '', due_date: null, derived: {} });
const invoice = (id: string, title: string) => ({ id, number: 3, title, status: 'open', amount: 120, currency: 'usd', due_date: '2027-01-20', created_at: NOW, pay_url: null, page_url: null });

async function home(page: Page, projects: Project[], o: { bundles?: Record<string, Bundle>; invoices?: unknown[]; published?: boolean } = {}) {
  await pinClock(page, NOW);
  const api: Record<string, unknown> = {
    '/portal/context': CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: projects },
    '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: o.invoices || [] } }, '/client/reports': { data: { reports: [] } }, '/client/support': { data: [] },
    '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null }, '/client/portal-pages': { data: { pages: [], links: [] } },
    '/client/website-stats': { data: { published: o.published === true, month: null, search: null } }, '/portal/members': { data: [] },
  };
  for (const p of projects) {
    api[`/client/projects/${p.id}`] = { data: { project: p, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [], ...(o.bundles?.[p.id] || {}) } };
    api[`/client/projects/${p.id}/messages`] = { data: [] };
    api[`/client/projects/${p.id}/report`] = { data: { summary: null } };
  }
  await installApp(page, { api: api as never });
  await page.goto('/client.html');
  await expect(page.locator('.card[data-proj]').first()).toBeVisible();
}
const pick = (page: Page) => page.locator('#ffile').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('x') });

test('1074: a file is offered to the project that is running, never first to a finished one', async ({ page }) => {
  await home(page, [proj(2, 'Spring website'), proj(3, 'Shop front sign', 'on_hold'), proj(1, 'Logo', 'complete')]);
  await pick(page);
  const choice = page.getByLabel('Which project is this for?');
  await expect(choice).toHaveValue(P(2));
  await expect(choice.locator('option')).toHaveText(['Spring website', 'Shop front sign']);
});

test('1074: with one project running it goes there, and nobody is asked which; a finished project’s page doesn’t take it', async ({ page }) => {
  await home(page, [proj(2, 'Spring website'), proj(1, 'Logo', 'complete')], { bundles: { [P(1)]: { deliverables: [{ id: 'f1', title: 'The logo', status: 'shared', created_at: NOW }] } } });
  const went: string[] = [];
  await page.route('**/functions/v1/presence/client/projects/*/upload-url', (r) => { went.push(new URL(r.request().url()).pathname.split('/').at(-2)!); return r.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ message: 'Not today.' }) }); });
  await pick(page);
  await expect(page.locator('#fproj')).toHaveCount(0);
  await page.getByRole('button', { name: 'Send to your studio' }).click();
  await expect.poll(() => went).toEqual([P(2)]);
  await page.locator(`.card[data-proj="${P(1)}"]`).click();
  await expect(page.locator('#sec-files')).toContainText('The logo');
  await expect(page.locator('#fchoose')).toHaveCount(0);
});

test('1053: with no project running, no closed project’s date is a launch day', async ({ page }) => {
  await home(page, [proj(3, 'Shop front sign', 'on_hold', daysFrom(NOW, 9)), proj(1, 'Logo', 'complete', daysFrom(NOW, 24))]);
  await expect(page.locator('#hero-site')).toContainText('Your website is on its way.');
  await expect(page.locator('#hero-site')).not.toContainText(/launch/i);
  await expect(page.locator('#home-launch')).toBeEmpty();
});

test('1053: with one running, its own date is the launch day @touch', async ({ page }) => {
  await home(page, [proj(2, 'Spring website', 'active', daysFrom(NOW, 9)), proj(1, 'Logo', 'complete', daysFrom(NOW, 24))]);
  await expect(page.locator('#hero-site')).toContainText('Launching in 9 days.');
  await expect(page.locator('#home-launch')).toContainText('9 days to go.');
});

test('1057: the first line and the list count the same things, invoices too', async ({ page }) => {
  await home(page, [proj(2, 'Spring website'), proj(1, 'Shop front sign')], {
    bundles: { [P(2)]: { approvals: [ok('a1', 'The logo')], tasks: [todo('t1', 'Send your photos')] }, [P(1)]: { tasks: [todo('t2', 'Pick a colour')] } },
    invoices: [invoice('i1', 'Deposit')],
  });
  await expect(page.locator('#needs-h')).toHaveText('Needs you · 4');
  await expect(page.locator('#hero-site')).toContainText('Next: the 4 things that need you.');
});

test('1039: something waiting on the ninth project is said, and Home doesn’t say they’re all caught up', async ({ page }) => {
  await home(page, Array.from({ length: 10 }, (_, i) => proj(20 + i, 'Job ' + (i + 1))), { bundles: { [P(29)]: { approvals: [ok('a9', 'The tenth job’s sign')] } } });
  await expect(page.locator('#needs-body')).toContainText('The tenth job’s sign');
  await expect(page.locator('body')).not.toContainText('all caught up');
});
