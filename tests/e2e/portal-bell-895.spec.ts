import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, daysFrom } from './helpers/clock';

// Builder item 895: the bell in a client's own portal talked like the studio's ("A client sent a file"), no line said what
// it was about ("Your approval is requested", twice), and pressing an ask's line put the ask under the bar at the top: its
// name hidden, only "Approve" showing. What the client did itself is left out by the server: portal_bell_895_test.mjs.

const NOW = '2026-12-22T18:00:00Z';
const PID = '11111111-1111-4111-8111-111111111111', SHOP = '22222222-2222-4222-8222-222222222222';
const MENU = '33333333-3333-4333-8333-333333333333', COLORS = '44444444-4444-4444-8444-444444444444';
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [],
  studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc', cover_url: null, font: 'fraunces' },
  client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true } },
} };
const ask = (id: string, title: string) => ({ id, title, subject_type: 'custom', status: 'pending', summary: 'A few words to read before you say yes.', content_hash: 'h' + id[0], due_date: '2026-12-28', created_at: daysFrom(NOW, -1) });
const line = (kind: string, label: string, hours: number, detail: Record<string, string> | undefined, anchor = '') => ({ kind, label, ...(detail ? { detail } : {}), href: `/projects/${PID}${anchor}`, created_at: new Date(Date.parse(NOW) - hours * 3_600_000).toISOString(), read: false });
/** What the server sends now: the label it always sent, and what the line is about. */
const NEWS = [
  line('approval_requested', 'Your approval is requested', 1, { title: 'Menu words' }, `#approval-${MENU}`),
  line('approval_requested', 'Your approval is requested', 2, { title: 'Home page colors' }, `#approval-${COLORS}`),
  line('status_change', 'Project status changed', 3, { to: 'on_hold' }),
  line('deliverable_added', 'A file was shared', 4, { title: 'Logo files.zip' }, '#files'),
  line('client_action', 'Action needed', 5, { title: 'Send your opening hours' }),
  line('note', 'A note was added', 6, { care_month: '2026-11' }),
  line('message', 'New message', 7, {}, '#messages'),
];
const WORDS = ['Your OK was requested: Menu words', 'Your OK was requested: Home page colors', 'Your project is now on hold', 'Your studio shared a file: Logo files.zip', 'A to-do for you: Send your opening hours', 'What your studio did in November 2026', 'New message'];

async function open(page: Page, news: unknown[], projects = [{ id: PID, name: 'Harbor refresh' }]): Promise<void> {
  await pinClock(page, NOW);
  const files = Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, title: `File ${i + 1}.pdf`, created_at: daysFrom(NOW, -4) }));
  const api: Record<string, unknown> = {
    '/portal/context': CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: news, unread_count: news.length }, '/client/projects': { data: projects.map((p) => ({ status: 'active', target_date: null, ...p })) },
    '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [], retainers: [] } }, '/client/reports': { data: { reports: [] } }, '/client/support': { data: [] },
    '/client/website-stats': { data: { published: false, month: null, search: null } },
  };
  for (const p of projects) {
    api[`/client/projects/${p.id}`] = { data: { project: { status: 'active', target_date: null, ...p }, milestones: [], tasks: [], events: [], surveys: [], deliverables: p.id === PID ? files : [], approvals: p.id === PID ? [ask(COLORS, 'Home page colors'), ask(MENU, 'Menu words')] : [], progress: { total: 0, done: 0, pct: 0 } } };
    api[`/client/projects/${p.id}/messages`] = { data: [] }; api[`/client/projects/${p.id}/report`] = { data: { summary: null } };
  }
  await installApp(page, { api: api as never });
  await page.addInitScript(() => { try { localStorage.setItem('dds-portal-welcomed', '1'); } catch (_) { /* */ } });
  await page.goto('/client.html');
  await page.locator('#navbell').click();
}
const lines = (page: Page) => page.locator('.notifpanel:visible .nitem');

test('each line speaks to the client and says what it is about', async ({ page }) => {
  await open(page, NEWS);
  await expect(lines(page).locator('.nt')).toHaveText(WORDS);
  await expect(page.locator('.notifpanel:visible')).not.toContainText('Harbor refresh');   // one project: which one goes without saying
  await expect(page.locator('.nsince')).toHaveText('7 updates since you last looked');
});

test('with two projects each line says whose it is', async ({ page }) => {
  const shop = { ...line('approval_requested', 'Your approval is requested', 8, { title: 'Shelf labels' }), href: `/projects/${SHOP}#approval-x` };
  await open(page, [NEWS[0], shop], [{ id: PID, name: 'juniperfloral.example' }, { id: SHOP, name: 'Shop refresh' }]);
  await expect(lines(page).locator('.nw')).toHaveText(['1 hour ago · Your new website', '8 hours ago · Shop refresh']);
});

test('a server from before this change: its own words, as they were', async ({ page }) => {
  await open(page, [line('approval_requested', 'Your approval is requested', 1, undefined, `#approval-${MENU}`)]);
  await expect(lines(page).locator('.nt')).toHaveText('Your approval is requested');
});

test('pressing an ask’s line shows the ask with its name, clear of the bar at the top', { tag: '@layout' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });   // no gliding: where it stops is where it is
  await open(page, NEWS);
  await lines(page).first().click();
  const card = page.locator(`#approval-${MENU}`);
  await expect(card).toBeFocused();
  // the card is the page's second, with the files below it: the page has scrolled to it, and stands still
  const stopped = () => page.evaluate(() => new Promise<boolean>((done) => { const y = scrollY; setTimeout(() => done(y > 100 && scrollY === y), 200); }));
  await expect.poll(stopped).toBe(true);
  const at = await page.evaluate((id) => {
    const box = document.getElementById(id)!, bar = document.querySelector('.chipbar')!.getBoundingClientRect(), name = box.querySelector('h3')!.getBoundingClientRect();
    const seen = document.elementFromPoint(name.left + 4, name.top + name.height / 2);
    return { gap: Math.round(box.getBoundingClientRect().top - bar.bottom), nameShows: !!seen && box.contains(seen) };
  }, `approval-${MENU}`);
  expect(at.nameShows, 'its name can be read').toBe(true);
  expect(at.gap, 'room between the bar and the card').toBeGreaterThanOrEqual(4);
  expect(at.gap, 'and not far below it').toBeLessThanOrEqual(60);
});
