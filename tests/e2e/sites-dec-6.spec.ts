import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// The Sites page, Dec 6 2026 (backoffice-dec-6): builder item 632, a leaving client's day
// beside Needs you; items 504 and 604, each card's picture kept per version and asked for
// once at a time; item 598, the table's Tags column and its caption. The fixtures follow
// buildSites() in supabase/functions/presence/agency/sites.ts, as studio-sites.spec.ts does.

const site = (over: Record<string, unknown>) => ({
  site_id: '', name: '', edition: 'presence', state: 'live', state_words: 'Live',
  address: '', domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2026-12-01T00:00:00Z' } },
  team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }],
  tags: [], published_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-05T00:00:00Z',
  unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: 'live', copied: null, no_owner: false,
  owner: null, transfer: null,
  ...over,
});
const sitesBody = (rows: unknown[], over: Record<string, unknown> = {}) => ({ data: rows, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90, ...over });
const SITES_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [
  { key: 'sites', label: 'Sites', href: '/sites.html' }, { key: 'domains', label: 'Domains', href: '/domains.html', hidden: true },
] }, ...STUDIO_LEVEL_NAV.slice(1)];
const studioContext = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: SITES_NAV, plan_key: 'agency', upsell: null,
} };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const THUMB_HTML = (name: string) => `<!doctype html><html><head><style>body{margin:0;font:48px Georgia;background:#f4efe6}</style></head><body><h1 id="thumb-mark">${name} home page</h1></body></html>`;
// the fixtures hold dates, so the page's clock is held too (builder item 421)
const NOW = '2026-12-06T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const LATER = () => '2026-12-07T05:00:00Z';   // the server's keep_until: 11 hours on

type Opts = { rows?: unknown[]; needs?: Record<string, unknown>; numbers?: unknown; thumbDelay?: number; keepUntil?: (() => string) | null; session?: unknown };
/** The app and the Sites routes. Every picture asked for is counted by site. */
async function openSites(page: Page, o: Opts = {}) {
  const asked: string[] = [];
  const state = { rows: o.rows || [], keepUntil: o.keepUntil === undefined ? LATER : o.keepUntil };
  await installApp(page, { ...(o.session !== undefined ? { session: o.session } : {}), api: {
    '/portal/context': studioContext,
    '/agency/sites': (() => sitesBody(state.rows)) as never,
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: o.needs || {}, next_by_client: {} } },
    ...(o.numbers ? { '/agency/site-numbers': o.numbers as never } : {}),
  } });
  await page.route(/\/functions\/v1\/presence\/agency\/sites\/[^/]+\/thumb/, async (route: Route) => {
    const id = route.request().url().split('/agency/sites/')[1].split('/')[0];
    asked.push(id);
    await new Promise((r) => setTimeout(r, o.thumbDelay ?? 0));
    const s = (state.rows as Array<{ site_id: string; name: string }>).find((x) => x.site_id === id);
    const keep = state.keepUntil ? { keep_until: state.keepUntil() } : {};
    await route.fulfill(json({ data: { html: THUMB_HTML(s ? s.name : id), version: 'live', ...keep } })).catch(() => { /* the page moved on */ });
  });
  await page.goto('/sites.html');
  return { asked, state };
}
const picture = (page: Page, id: string) => page.frameLocator(`.scard[data-site="${id}"] .thumb iframe`).locator('#thumb-mark');
/** Wait until this browser keeps each picture at the version given (the page saves it after drawing
 *  it), before a reload: a reload a moment after the picture shows could leave the save in flight. Never
 *  creates the store: an open that would make it is cancelled. */
async function keptAs(page: Page, want: Record<string, string>) {
  await expect.poll(() => page.evaluate((w) => new Promise<boolean>((res) => {
    const rq = indexedDB.open('dds-pictures');
    rq.onupgradeneeded = () => { try { rq.transaction?.abort(); } catch { /* */ } };
    rq.onerror = () => res(false);
    rq.onsuccess = () => {
      const db = rq.result;
      try {
        const tx = db.transaction('sites', 'readonly'), st = tx.objectStore('sites'), got: Record<string, string> = {};
        for (const id of Object.keys(w)) { const g = st.get(id); g.onsuccess = () => { got[id] = (g.result && g.result.v) || ''; }; }
        tx.oncomplete = () => { db.close(); res(Object.keys(w).every((id) => got[id] === w[id])); };
        tx.onerror = tx.onabort = () => { db.close(); res(false); };
      } catch { db.close(); res(false); }
    };
  }), want), { timeout: 5000 }).toBe(true);
}
/** After a reload the page is where it was: scroll a card into view before looking at its picture. */
const seeCard = (page: Page, id: string) => page.locator(`.scard[data-site="${id}"]`).scrollIntoViewIfNeeded();

const BISTRO = site({ site_id: 's1', name: 'Bistro Nine', address: 'https://bistro.example', domain: 'bistro.example' });
const CAFE = site({ site_id: 's3', name: 'Cafe Eleven', state: 'not_live', state_words: 'Not live yet', thumb: 'draft', published_at: null, updated_at: '2026-11-20T10:00:00Z', unpublished_changes: true });
const GREENWAY = site({ site_id: 's5', name: 'Maple Lane', address: 'https://greenway.example', leaving: { until: '2026-12-07', words: 'Leaving: stays up until Dec 7', tone: 'calm' } });

test.describe('Sites, Dec 6 (builder items 632, 504, 604, 598)', () => {
  test('632: a leaving client keeps its last day on its own line while something needs you', async ({ page }) => {
    await openSites(page, { rows: [GREENWAY, BISTRO], needs: { s5: { what: 'new enquiry', href: '/inbox.html' } } });
    const card = page.locator('.scard[data-site="s5"]');
    await expect(card.locator('[data-why="s5"]')).toHaveText('Needs you: new enquiry');
    await expect(card.locator('[data-leave="s5"]')).toHaveText('Leaving: stays up until Dec 7');
    await expect(card.locator('[data-leave="s5"]')).toBeVisible();
    // nothing needing you: the leaving words are the status line itself, said once
    await expect(page.locator('.scard[data-site="s1"] [data-leave="s1"]')).toBeHidden();
  });

  test('632: with nothing needing you, the leaving words stand alone, and a due day is in amber', async ({ page }) => {
    const due = { ...GREENWAY, leaving: { until: '2026-12-05', words: 'Leaving: Dec 5 has come', tone: 'due' } };
    await openSites(page, { rows: [due] });
    const card = page.locator('.scard[data-site="s5"]');
    await expect(card.locator('[data-why="s5"]')).toHaveText('Leaving: Dec 5 has come');
    await expect(card.locator('[data-why="s5"]')).toHaveClass(/warn/);
    await expect(card.locator('[data-leave="s5"]')).toBeHidden();
  });

  test('504: each picture is asked for once, then kept: the next visit draws it with no question', async ({ page }) => {
    const t = await openSites(page, { rows: [BISTRO, CAFE] });
    await expect(picture(page, 's1')).toHaveText('Bistro Nine home page');
    await page.locator('.scard[data-site="s3"]').scrollIntoViewIfNeeded();
    await expect(picture(page, 's3')).toHaveText('Cafe Eleven home page');
    expect(t.asked.sort()).toEqual(['s1', 's3']);
    await keptAs(page, { s1: 'live|2026-10-01T00:00:00Z', s3: 'draft|2026-11-20T10:00:00Z' });
    await page.reload();
    await seeCard(page, 's1');
    await expect(picture(page, 's1')).toHaveText('Bistro Nine home page');
    await seeCard(page, 's3');
    await expect(picture(page, 's3')).toHaveText('Cafe Eleven home page');
    await settled(page);
    expect(t.asked.sort()).toEqual(['s1', 's3']);   // drawn from what was kept
  });

  test('504: a new version is asked for once: a publish for a live site, an edit for one never published', async ({ page }) => {
    const t = await openSites(page, { rows: [BISTRO, CAFE] });
    await expect(picture(page, 's1')).toBeVisible();
    await page.locator('.scard[data-site="s3"]').scrollIntoViewIfNeeded();
    await expect(picture(page, 's3')).toBeVisible();
    await keptAs(page, { s1: 'live|2026-10-01T00:00:00Z', s3: 'draft|2026-11-20T10:00:00Z' });
    t.state.rows = [{ ...BISTRO, published_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T09:00:00Z' }, { ...CAFE }];
    await page.reload();
    await seeCard(page, 's1');
    await expect(picture(page, 's1')).toBeVisible();
    await seeCard(page, 's3');
    await expect(picture(page, 's3')).toBeVisible();
    await settled(page);
    expect(t.asked.sort()).toEqual(['s1', 's1', 's3']);
    await keptAs(page, { s1: 'live|2026-12-06T09:00:00Z', s3: 'draft|2026-11-20T10:00:00Z' });
    // a draft edit on a live site isn't its picture, which shows the live version
    t.state.rows = [{ ...BISTRO, published_at: '2026-12-06T09:00:00Z', updated_at: '2026-12-06T11:00:00Z' }, { ...CAFE, updated_at: '2026-12-06T11:00:00Z' }];
    await page.reload();
    await seeCard(page, 's1');
    await expect(picture(page, 's1')).toBeVisible();
    await seeCard(page, 's3');
    await expect(picture(page, 's3')).toBeVisible();
    await settled(page);
    expect(t.asked.sort()).toEqual(['s1', 's1', 's3', 's3']);
  });

  test('504: a picture store that never answers doesn’t keep a card blank: after a moment the picture is asked for', async ({ page }) => {
    // the store's open never answers, as a read after a quick reload has been seen to on WebKit for Linux
    await page.addInitScript(() => {
      const open = () => ({ result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null });
      Object.defineProperty(window, 'indexedDB', { configurable: true, value: { open, deleteDatabase: open } });
    });
    const t = await openSites(page, { rows: [BISTRO] });
    await expect(picture(page, 's1')).toHaveText('Bistro Nine home page', { timeout: 6000 });
    expect(t.asked).toEqual(['s1']);
  });

  test('504: an older server that says nothing of keeping is asked again on the next visit', async ({ page }) => {
    const t = await openSites(page, { rows: [BISTRO], keepUntil: null });
    await expect(picture(page, 's1')).toBeVisible();
    await page.reload();
    await expect(picture(page, 's1')).toBeVisible();
    await settled(page);
    expect(t.asked).toEqual(['s1', 's1']);
  });

  test('504: kept pictures are the signed-in person’s own: someone else here is asked afresh', async ({ page }) => {
    const t = await openSites(page, { rows: [BISTRO] });
    await expect(picture(page, 's1')).toBeVisible();
    // the same browser, another person signed in
    await page.addInitScript(() => { (window as unknown as { __E2E_SESSION: unknown }).__E2E_SESSION = { access_token: 'e2e-token-2', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'r2', user: { id: 'e2e-other', email: 'other@example.com', aud: 'authenticated', role: 'authenticated' } }; });
    await page.reload();
    await expect(picture(page, 's1')).toBeVisible();
    await settled(page);
    expect(t.asked).toEqual(['s1', 's1']);
  });

  test('504: Sign out empties the kept pictures', async ({ page }) => {
    await openSites(page, { rows: [BISTRO] });
    await expect(picture(page, 's1')).toBeVisible();
    const kept = () => page.evaluate(() => new Promise<number>((res) => {
      const rq = indexedDB.open('dds-pictures', 1);
      rq.onupgradeneeded = () => { try { rq.result.createObjectStore('sites'); } catch { /* */ } };
      rq.onsuccess = () => { const db = rq.result; const c = db.transaction('sites', 'readonly').objectStore('sites').count(); c.onsuccess = () => { db.close(); res(c.result); }; };
      rq.onerror = () => res(-1);
    }));
    await expect.poll(kept).toBe(1);
    await page.route('**/studio.html', (route: Route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Signed out</title><p>Signed out</p>' }));
    await page.evaluate(() => { (document.getElementById('dds-profile') as HTMLElement).click(); (document.getElementById('dds-signout') as HTMLElement).click(); });
    await page.waitForURL('**/studio.html');
    await expect.poll(kept).toBe(0);
  });

  test('604: a picture is asked for once, however often the cards are drawn while it comes', async ({ page }) => {
    const t = await openSites(page, { rows: [BISTRO], thumbDelay: 900 });
    await expect.poll(() => t.asked.length).toBe(1);
    await page.evaluate(() => { (document.getElementById('refreshBtn') as HTMLElement).click(); });   // the cards are drawn again while it is on its way
    await expect(picture(page, 's1')).toHaveText('Bistro Nine home page');
    await settled(page);
    expect(t.asked).toEqual(['s1']);
  });

  test('598: the table says why Search clicks are a whole month, and folds Tags under the name when it is too wide', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'a desktop table: the phone and tablet show their own layout');
    const rows = Array.from({ length: 4 }, (_, i) => site({ site_id: `s${i}`, name: ['Maple Lane Gardens', 'Copper Kettle', 'Sample Shop', 'Bistro Nine'][i], address: `https://c${i}.example`, domain: `c${i}.example`,
      tags: i % 2 ? ['landscaping', 'burbank'] : ['restaurant'], owner: { name: 'Sam Rivera-Lopez', email: 'sam@c.example' } }));
    const numbers = { data: Object.fromEntries(rows.map((r) => [(r as { site_id: string }).site_id, { visitors: { value: 812, prior: 688 }, visitors_why: null, search: { value: 64, prior: 59 }, search_why: null, health: { score: 92, prior: 88, to_look_at: 2, day: '2026-11-11', prior_day: '2026-10-12' }, health_why: null }])),
      month: '2026-10', prior_month: '2026-09', month_label: 'October', prior_label: 'September', partial: false, visits_label: 'last 30 days', visits_prior_label: 'the 30 days before', visits_days: 30, drops: {} };
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSites(page, { rows, numbers });
    await page.locator('#dispTable').click();
    await expect(page.locator('.tcap')).toContainText('Visits: the last 30 days, compared with the 30 days before. Google gives search clicks a whole month at a time: October, compared with September.');
    const box = page.locator('#tableHost .tscroll');
    const fits = () => box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    await expect(page.locator('#tableHost th.tagcol')).toBeVisible();
    expect(await fits()).toBe(true);
    await expect(page.locator('#tableHost td.name .tagbox')).toHaveCount(0);
    // narrower: the column folds, its words go under each name, and nothing is cut off
    await page.setViewportSize({ width: 1250, height: 900 });
    await expect(box).toHaveClass(/fold/);
    await expect(page.locator('#tableHost th.tagcol')).toBeHidden();
    await expect(page.locator('tr[data-row="s1"] td.name .tagbox')).toHaveText('landscapingburbank');
    await expect(page.locator('tr[data-row="s1"] .tagchip')).toHaveCount(2);   // moved, never drawn twice
    expect(await fits()).toBe(true);
    // wide again: back in its own column
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(box).not.toHaveClass(/fold/);
    await expect(page.locator('#tableHost th.tagcol')).toBeVisible();
    await expect(page.locator('tr[data-row="s1"] td.tagcol .tagchip')).toHaveCount(2);
  });
});
