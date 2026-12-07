import { test, expect, Page, Route } from '@playwright/test';
import { installApp, settled, ALL_FEATURES, STUDIO_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';
import { mountCanvas } from './helpers/editor';
import { AGENCY_API } from './tap-targets-98.fixtures';

// ── Builder item 611 (the phone pass of Nov 30, P03 and P04): the taps item 98's walk never reached ──
// About 190 taps on a phone were under 44 points: the account menu's rows (Sign out 36 points tall,
// right under Support), the bell's buttons, a Sites card's ⋯ menu (Move to trash included), the client
// bar (which also cut "Back to studio" to "Back to"), the editor's Pages card and Photos panel, the
// "Open … →" links on Health, and the star on each Files card. These open each one on the phone and
// tablet projects and run item 98's walk over it: a finger landing anywhere in the 44x44 box centred on
// a control must press that control. The made-up businesses are invented.

const touch = () => test.skip(!test.info().project.use.hasTouch, 'touch screens only: a mouse keeps the compact desktop sizes');

test.describe('611: @touch every control a finger meets on a phone or tablet is a 44-point target', () => {
  test.beforeEach(async ({ page }) => { touch(); await pinClock(page, '2026-11-16T18:00:00Z'); });

  test('the account menu', async ({ page }) => {
    await installApp(page, { api: AGENCY_API as never });
    await page.goto('/agency.html');
    await expect(page.locator('header.dds-ph')).toBeVisible();
    await page.locator('#dds-profile').click();
    const menu = page.locator('.dds-pop.open[aria-label="Account menu"]');
    await expect(menu.getByText('Sign out')).toBeVisible();
    await settled(page);
    const small = await smallTargets(page, '.dds-pop.open[aria-label="Account menu"]');
    expect(small, say(small)).toEqual([]);
  });

  test('the bell', async ({ page }) => {
    await installApp(page, { api: AGENCY_API as never });
    await page.goto('/agency.html');
    await expect(page.locator('header.dds-ph')).toBeVisible();
    await page.locator('#dds-bell').click();
    const bell = page.locator('.dds-bell-pop.open');
    await expect(bell.locator('.row').first()).toBeVisible();
    await settled(page);
    const small = await smallTargets(page, '.dds-bell-pop.open');
    expect(small, say(small)).toEqual([]);
  });

  test('the client bar keeps the way back whole, and its buttons are finger-sized', async ({ page }) => {
    const ctx = (AGENCY_API as Record<string, { data: Record<string, unknown> }>)['/portal/context'];
    await installApp(page, { api: { ...AGENCY_API, '/portal/context': { data: { ...ctx.data, scope: { site_id: CLIENT, name: 'Juniper & Sage Garden Design Studio' } } } } as never });
    await page.goto(`/today.html?client=${CLIENT}`);
    const bar = page.locator('#dds-ctxbar');
    await expect(bar).toBeVisible();
    await settled(page);
    const small = await smallTargets(page, '#dds-ctxbar');
    expect(small, say(small)).toEqual([]);
    // every control on the bar is on the screen and shows all its words (it read "Back to" on a phone)
    const cut = await bar.evaluate((b) => Array.from(b.querySelectorAll('a[href], button')).filter((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      if (!r.width) return false;
      return r.left < -1 || r.right > innerWidth + 1 || (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1;
    }).map((el) => (el as HTMLElement).innerText.trim() || el.getAttribute('aria-label')));
    expect(cut).toEqual([]);
  });

  test('Health: the "Open … →" links', async ({ page }) => {
    await installApp(page, { api: { '/admin/health-center': HEALTH, '/admin/accounts': ACCOUNTS } as never });
    await page.goto('/admin-health.html#behind');
    await expect(page.locator('.go').first()).toBeVisible();
    await settled(page);
    const small = await smallTargets(page, 'main');
    expect(small, say(small)).toEqual([]);
  });

  test('Files: the star on each card', async ({ page }) => {
    await installApp(page, { api: FILES as never });
    await page.goto('/files.html');
    await expect(page.getByText('Storefront').first()).toBeVisible();
    await settled(page);
    const small = await smallTargets(page, 'main');
    expect(small, say(small)).toEqual([]);
  });

  test('Sites: a card and its ⋯ menu, Move to trash included', async ({ page }) => {
    await openSites(page);
    const card = page.locator('.scard[data-site="s1"]');
    await expect(card).toBeVisible();
    await settled(page);
    // the card's ⋯, buttons and tags (its name and address stay at their words' height: item 459's short card)
    let small = (await smallTargets(page, '.scard[data-site="s1"]')).filter((m) => !/^a(\.|$|#)/.test(m.el) || /sbtn/.test(m.el));
    expect(small, say(small)).toEqual([]);
    await card.locator('[data-menu]').click();
    await expect(page.locator('#rowMenuHost [role="menuitem"]', { hasText: 'Move to trash' })).toBeVisible();
    small = await smallTargets(page, '#rowMenuHost');
    expect(small, say(small)).toEqual([]);
  });

  test('the editor: the Pages card', async ({ page }) => {
    await mountCanvas(page);
    await page.locator('#dkPages').click();
    const card = page.locator('#pagesCard');
    await expect(card).toHaveClass(/\bon\b/);
    await card.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))));
    await settled(page);
    const small = await smallTargets(page, '#pagesCard');
    expect(small, say(small)).toEqual([]);
  });

  test('the editor: the Photos panel', async ({ page }) => {
    await mountCanvas(page);
    await page.locator('#dkPhotos').click();
    const panel = page.locator('#trayPanel');
    await expect(panel).toHaveClass(/\bon\b/);
    await panel.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))));
    await settled(page);
    const small = await smallTargets(page, '#trayPanel');
    expect(small, say(small)).toEqual([]);
  });
});

// ── fixtures ──
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const account = (key: string, name: string, due: boolean) => ({ key, name, why: `What ${name} holds for Studio OS.`, checks: ['Two-step sign-in is on', 'Only the owner can sign in'], where: `https://${key}.example/settings`, due, checked_at: due ? null : '2026-10-01T00:00:00Z', checked_by: due ? null : 'owner@studio.example' });
const ACCOUNTS = { data: { accounts: [account('stripe', 'Stripe', true), account('netlify', 'Netlify', true), account('supabase', 'Supabase', false), account('resend', 'Resend', false), account('github', 'GitHub', true)], due: 3, can_tick: true, ready: true } };
const HEALTH = { data: { overall: 'attention', areas: [
  { key: 'platform', label: 'Platform', state: 'ok', detail: 'All required configuration is present.' },
  { key: 'domains', label: 'Domains', state: 'attention', detail: '2 expiring within 30 days.' },
  { key: 'billing', label: 'Billing', state: 'attention', detail: '1 with payment trouble, 0 lapsed.' },
  { key: 'email', label: 'Email delivery', state: 'ok', detail: 'Configured — notices and receipts can send.' },
  { key: 'usage', label: 'Usage', state: 'ok', detail: '12 sites live.' },
  { key: 'errors', label: 'Errors', state: 'ok', detail: 'No recent failures.' },
  { key: 'backups', label: 'Backups & recovery', state: 'attention', detail: 'Backups on, but a restore drill hasn’t been confirmed yet.' },
] } };

const fileRow = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `${String(n).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`, name: `Photo ${n}`, kind: 'image', mime: 'image/jpeg', in_use: false, favorite: n === 1,
  alt_text: `A clear description ${n}`, tags: [], collection: '', metadata: { title: `Photo ${n}` }, asset_status: 'approved', state: 'approved', bytes: 120000 + n, width: 800, height: 600,
  created_at: '2026-11-10T00:00:00Z', ...extra,
});
const FILES = {
  '/assets/collections': { data: [{ name: 'Outside', count: 2 }] },
  '/assets/health': { data: { findings: [] } },
  '/assets': { data: { assets: [fileRow(1, { name: 'Storefront', in_use: true, state: 'live' }), fileRow(2), fileRow(3)], total: 3, shown: 3, live_count: 1, policy: 'immediate', storage: { used_bytes: 125 * 1048576, files: 3, max_bytes: 1073741824, max_files: 100, level: 'ok' } } },
};

const SITE = {
  site_id: 's1', name: 'Bistro Nine', edition: 'presence', state: 'live', state_words: 'Live',
  address: 'https://bistro.example', domain: 'bistro.example', domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2026-12-01T00:00:00Z' } },
  team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }],
  tags: ['restaurant'], published_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-05T00:00:00Z',
  unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: 'live', copied: null, no_owner: false, owner: null, transfer: null,
};
async function openSites(page: Page) {
  const nav = [STUDIO_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_NAV.slice(2)];
  await installApp(page, { api: {
    '/portal/context': { data: {
      site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES,
      is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
      capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav, plan_key: 'agency', upsell: null,
    } },
    '/agency/sites': { data: [SITE], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  } as never });
  await page.route(/\/functions\/v1\/presence\/agency\/sites\/[^/]+\/thumb/, (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { html: '<!doctype html><html><body><h1>Bistro Nine</h1></body></html>', version: 'live' } }) }));
  await page.goto('/sites.html');
}
