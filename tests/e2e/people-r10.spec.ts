import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, OWNER_SESSION, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Round ten, people-r10 (Dec 19 2026): builder 796, 784b and 783d/e in the browser ──
// - 796: someone who is a studio's client and also works in another business here (a seat on the studio's own
//   site) used to land, from the studio door, on the client page, which keeps its sign-in apart and asked them
//   to sign in again. The door opens the one business they work in, or lets them pick.
// - 784b: Switch studio in the account menu for someone on two studios' teams; a pick pins the tab, is
//   remembered for new tabs, and opens Home; ?studio= pins a tab once; a refused pin is dropped.
// - 783d/e: a teammate whose role has no seat on the studio's home gets the studio-only frame (Home, Sites).
// - 784a: the client portal works in no studio ('none'); a studio's preview of it keeps the tab's studio.

// the seats here carry dates, so every page reads the one pinned clock
test.beforeEach(async ({ page }) => { await pinClock(page); });

const HOME = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', OWN = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', OTHER = 'cccccccc-3333-4333-8333-cccccccccccc';
const PINE = 'a7a7a7a7-0000-4000-8000-000000000001', OAK = 'a7a7a7a7-0000-4000-8000-000000000002';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const jwtFor = (sub: string) => 'h.' + Buffer.from(JSON.stringify({ sub })).toString('base64url') + '.s';
// a sign-in whose token and user agree, as a real one's do
const samSession = { ...OWNER_SESSION, access_token: jwtFor('sam'), user: { ...OWNER_SESSION.user, id: 'sam' } };
const base = { edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_operator: false, attention_count: 0, scope: null };
// a studio's client (their own business, Eric-Test-like) who also holds a Staff seat on the studio's own site
const CLIENT_WITH_SEAT = (businesses: Array<Record<string, unknown>>) => ({ data: { ...base, site_role: 'business_owner', is_agency: false, is_managed_client: true, sees_full_workspace: true,
  capabilities: ['view_all', 'edit'], landing: '/client.html', nav: [], businesses, business: businesses.find((b) => b.current) || null } });
const SEAT_CTX = { data: { ...base, site_role: 'business_staff', is_agency: false, is_managed_client: false, sees_full_workspace: true, capabilities: ['view_all', 'edit'],
  landing: '/today.html', nav: STUDIO_NAV, businesses: [], business: { site_id: HOME, name: 'Pine Studio', role: 'business_staff', role_words: 'Staff', current: true, default: false } } };
const contextScopes = (page: Page) => { const seen: string[] = []; page.on('request', (r) => { if (/\/presence\/portal\/context$/.test(new URL(r.url()).pathname)) seen.push(r.headers()['x-dds-scope-site'] || ''); }); return seen; };

test.describe('The studio door for a client who also works here (builder 796)', () => {
  const OWN_ROW = { site_id: OWN, name: 'Eric Test Bakery', role: 'business_owner', role_words: 'Owner', current: true, default: true };
  const HOME_ROW = { site_id: HOME, name: 'Pine Studio', role: 'business_staff', role_words: 'Staff', current: false, default: false };

  test('one business they work in: the door opens it as itself, never the client page that asks them to sign in again', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': CLIENT_WITH_SEAT([OWN_ROW, HOME_ROW]) } });
    await page.route(/\/presence\/portal\/context$/, (route) => route.request().headers()['x-dds-scope-site'] === HOME ? route.fulfill(json(SEAT_CTX)) : route.fallback());
    const scopes = contextScopes(page);
    await page.goto('/studio.html');
    await page.waitForURL(new RegExp(`/today(\\.html)?\\?client=${HOME}`));
    expect(scopes.slice(0, 2)).toEqual(['', HOME]);
  });

  test('several: the door asks where to work, each opening as itself, with their client portal offered too', async ({ page }) => {
    const OTHER_ROW = { site_id: OTHER, name: 'Juniper Floral Co.', role: 'business_owner', role_words: 'Co-owner', current: false, default: false };
    await installApp(page, { api: { '/portal/context': CLIENT_WITH_SEAT([OWN_ROW, HOME_ROW, OTHER_ROW]) } });
    await page.goto('/studio.html');
    const list = page.getByRole('list', { name: 'Where do you want to work?' });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await expect(list.getByRole('listitem').nth(0)).toHaveAttribute('href', `/studio.html?client=${HOME}`);
    await expect(list.getByRole('listitem').nth(0)).toContainText('You’re Staff');
    await expect(list.getByRole('listitem').nth(1)).toHaveAttribute('href', `/studio.html?client=${OTHER}`);
    await expect(page.locator('#bizPortal')).toHaveAttribute('href', '/portal.html');
  });

  test('a client who works nowhere else lands on their client page, as before', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': CLIENT_WITH_SEAT([]), '/client/projects': { data: [] }, '/portal/feed': { data: { role: 'business_owner', moments: [], pending_approvals: [], last_published: null } } } });
    await page.goto('/studio.html');
    await page.waitForURL(/\/client(\.html)?/);
  });

  test('the picker passes axe, light and dark', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    const OTHER_ROW = { site_id: OTHER, name: 'Juniper Floral Co.', role: 'business_owner', role_words: 'Co-owner', current: false, default: false };
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await installApp(page, { api: { '/portal/context': CLIENT_WITH_SEAT([OWN_ROW, HOME_ROW, OTHER_ROW]) } });
      await page.goto('/studio.html');
      await expect(page.locator('#bizPanel')).toBeVisible();
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), scheme).toEqual([]);
    }
  });
});

test.describe('Switch studio (builder 784b)', () => {
  const STUDIOS = (current: string) => [
    { agency_id: OAK, name: 'Oak Studio', role: 'owner', role_words: 'You own it', current: current === OAK, default: true },
    { agency_id: PINE, name: 'Pine Studio', role: 'account_manager', role_words: 'You’re Account manager', current: current === PINE, default: false },
  ];
  const AGENCY = (current: string) => ({ data: { ...base, site_role: 'business_owner', is_agency: true, sees_full_workspace: true, capabilities: ['view_all', 'edit', 'invite', 'configure'],
    landing: '/agency.html', nav: STUDIO_NAV, businesses: [], business: null, studios: STUDIOS(current), studio_id: current } });
  const studioHeaders = (page: Page) => { const seen: string[] = []; page.on('request', (r) => { if (/\/functions\/v1\/presence\//.test(r.url())) seen.push(r.headers()['x-dds-studio'] || ''); }); return seen; };
  const openMenu = async (page: Page) => { await page.locator('#dds-profile').click(); return page.locator('.dds-pop.open'); };

  test('the account menu lists both studios with the role in each; a pick pins this tab, is remembered, and opens Home', async ({ page }) => {
    await installApp(page, { session: samSession, api: { '/portal/context': AGENCY(OAK) } });
    await page.goto('/sites.html');
    const menu = await openMenu(page);
    await expect(menu.locator('[data-studio]')).toHaveCount(2);
    await expect(menu.locator(`[data-studio="${OAK}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(menu.locator(`[data-studio="${OAK}"]`)).toContainText('You own it · here now');
    await expect(menu.locator(`[data-studio="${PINE}"]`)).toContainText('You’re Account manager');
    const sent = studioHeaders(page);
    await menu.locator(`[data-studio="${PINE}"]`).click();
    await page.waitForURL(/\/agency(\.html)?$/);
    expect(await page.evaluate(() => sessionStorage.getItem('dds-studio'))).toBe(PINE);
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('dds-last-studio') || 'null'))).toEqual({ uid: 'sam', id: PINE });
    await expect.poll(() => sent.filter((h) => h === PINE).length).toBeGreaterThan(0);
    expect(sent.every((h) => h === PINE)).toBe(true);
  });

  test('a second tab keeps its own studio when the first one switches', async ({ page, context }) => {
    await installApp(page, { session: samSession, api: { '/portal/context': AGENCY(OAK) } });
    await page.goto('/sites.html');
    const other = await context.newPage();
    await installApp(other, { session: samSession, api: { '/portal/context': AGENCY(OAK) } });
    await other.addInitScript((id) => sessionStorage.setItem('dds-studio', id), OAK);
    await other.goto('/sites.html');
    const menu = await openMenu(page);
    await menu.locator(`[data-studio="${PINE}"]`).click();
    await page.waitForURL(/\/agency(\.html)?$/);
    const sent = studioHeaders(other);
    await other.goto('/sites.html');
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    expect(sent.every((h) => h === OAK)).toBe(true);
  });

  test('a link with ?studio= pins its tab once and leaves the address', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': AGENCY(PINE) } });
    const sent = studioHeaders(page);
    await page.goto(`/sites.html?studio=${PINE}`);
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).searchParams.has('studio')).toBe(false);
    expect(await page.evaluate(() => sessionStorage.getItem('dds-studio'))).toBe(PINE);
    expect(sent.every((h) => h === PINE)).toBe(true);
  });

  test('a studio the server refuses (they left that team) is dropped, and the page opens the default', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': AGENCY(OAK) } });
    let refused = 0;
    await page.route(/\/presence\/portal\/context$/, (route) => {
      if (route.request().headers()['x-dds-studio'] === PINE) { refused++; return route.fulfill(json({ error: 'studio_denied', message: 'You’re not on that studio’s team any more.' }, 403)); }
      return route.fallback();
    });
    await page.addInitScript((id) => { if (!sessionStorage.getItem('e2e-pinned')) { sessionStorage.setItem('e2e-pinned', '1'); sessionStorage.setItem('dds-studio', id); } }, PINE);
    await page.goto('/sites.html');
    await expect.poll(() => refused).toBeGreaterThan(0);
    // the page reloads itself once the pin is dropped, so a read may land mid-navigation
    await expect.poll(async () => { try { return await page.evaluate(() => sessionStorage.getItem('dds-studio')); } catch { return 'reloading'; } }).toBe(null);
  });

  test('someone in one studio sees no Switch studio', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': { data: { ...AGENCY(OAK).data, studios: [] } } } });
    await page.goto('/sites.html');
    const menu = await openMenu(page);
    await expect(menu).toContainText('Sign out');
    await expect(menu.locator('[data-studio]')).toHaveCount(0);
  });

  test('the menu with Switch studio passes axe, light and dark', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await installApp(page, { api: { '/portal/context': AGENCY(OAK) } });
      await page.goto('/sites.html');
      const menu = await openMenu(page);
      await expect(menu.locator('[data-studio]')).toHaveCount(2);
      const r = await new AxeBuilder({ page }).include('.dds-pop.open').withTags(['wcag2a', 'wcag2aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), scheme).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });
});

test.describe('A teammate with no seat on the studio’s home (builder 783d/e)', () => {
  const STUDIO_ONLY = { data: { site_role: null, capabilities: [], studio_only: true, edition: 'presence', edition_features: [], edition_flags: {}, is_agency: true, is_operator: false, is_managed_client: false,
    sees_full_workspace: false, is_client_portal: false, my_role: { role: 'designer', name: 'Designer', you: 'You see the client list and notes, and work on the sites the studio adds you to as Designer.', business: 'Pine Studio' },
    landing: '/agency.html', scope: null, attention_count: null, attention_stale: true, businesses: [], business: null, studios: [], studio_id: PINE,
    nav: [{ key: 'studio', label: 'Studio', items: [{ key: 'home', label: 'Home', href: '/agency.html' }, { key: 'sites', label: 'Sites', href: '/sites.html' }] }, { key: 'help', label: 'Help', items: [{ key: 'help', label: 'Help', href: '/help.html', hidden: true }], utility: true }] } };

  test('the studio door opens their studio’s Home, and the menu offers Home and Sites', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STUDIO_ONLY } });
    await page.goto('/studio.html');
    await page.waitForURL(/\/agency(\.html)?$/);
    // the menu holds Home and Sites (on a phone it is in the drawer, so drawn but out of sight)
    await expect.poll(() => page.locator('a[href^="/sites.html"]').count()).toBeGreaterThan(0);
    await expect.poll(() => page.locator('a[href^="/agency.html"]').count()).toBeGreaterThan(0);
  });
});

test.describe('The client portal works in no studio (builder 784a)', () => {
  const MANAGED = { data: { ...base, site_role: 'business_owner', is_agency: false, is_managed_client: true, sees_full_workspace: false, is_client_portal: false, capabilities: ['edit'], landing: '/client.html',
    nav: [{ key: 'client', label: 'Your updates', items: [{ key: 'feed', label: 'Updates', href: '/client.html' }] }] } };
  test('every request from the portal says “none”, so a client who is also on a team sees their own portal', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': MANAGED, '/client/projects': { data: [] }, '/portal/feed': { data: { role: 'business_owner', moments: [], pending_approvals: [], last_published: null } } } });
    const sent: string[] = [];
    page.on('request', (r) => { if (/\/functions\/v1\/presence\//.test(r.url())) sent.push(r.headers()['x-dds-studio'] || '(none sent)'); });
    await page.goto('/client.html');
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    expect(sent.every((h) => h === 'none')).toBe(true);
  });
});

test.describe('The studio’s own People sheet shows the team (builder 783g)', () => {
  const AGENCY_CTX = { data: { ...base, site_role: 'business_owner', is_agency: true, sees_full_workspace: true, capabilities: ['view_all', 'invite', 'configure'], landing: '/agency.html', nav: STUDIO_NAV, businesses: [], business: null } };
  const SEAT = { id: 'f0000000-0000-4000-8000-000000000001', email: 'pat@pine.example', role: 'business_staff', role_words: 'Staff', role_sentence: '', publish_words: '', status: 'active', joined: true, created_at: '2026-12-01T00:00:00Z', can_publish: false };
  const MEMBERS = { data: [SEAT], owner: { name: 'Owner', email: 'owner@pine.example', me: true, signed_in: true }, studio: null, transfer: null, transfer_ready: true, can_transfer: null,
    studio_home: { studio: 'Pine Studio', certain: true, can_change: true }, studio_home_checked: true,
    studio_team: [{ email: 'owner@pine.example', name: 'Olive', role_words: 'Owner', here: 'Everything here', seat: 'business_owner' }, { email: 'pat@pine.example', name: '', role_words: 'Account manager', here: 'Staff here, from their team role', seat: 'business_staff' }, { email: 'dee@pine.example', name: 'Dee', role_words: 'Designer', here: 'Nothing here; the studio’s Home and Sites', seat: null }] };
  test('each teammate with what their role reaches here, read-only; a seat given to a teammate says it can go', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': AGENCY_CTX, '/portal/members': MEMBERS } });
    await page.goto('/sharing.html?home=1');
    const team = page.getByRole('list', { name: 'Your team' });
    await expect(team.getByRole('listitem')).toHaveCount(3);
    await expect(team.getByRole('listitem').nth(1)).toContainText('Account manager · Staff here, from their team role');
    await expect(team.locator('select, button')).toHaveCount(0);
    await expect(page.locator(`[data-covered="${SEAT.id}"]`)).toHaveText('Also on your team as Account manager: their team role decides what they reach here, so this seat can go.');
  });
});
