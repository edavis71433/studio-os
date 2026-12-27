import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled, STUDIO_LEVEL_NAV, CLIENT_NAV, ALL_FEATURES } from './helpers/app';
import { headerAction } from './helpers/page-header';
import { pinClock } from './helpers/clock';

// Builder item 774 (findings F485 and F491 of the Dec 13 review): Usage, Changes and Sites said "Updated just
// now" for as long as they stayed open. On Usage, switching the month once the sign-in had run out drew the old
// numbers over the page that says to sign in. And Sites read Home's Needs you again only on Refresh, so after a
// new site, one moved to the Trash or one restored its strip, its band and its header said what was true before.
// The clock runs here, and the tests move it on. Names are made up.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* a page that never quiets is the test's own failure */ }); });

const NOW = '2026-12-22T18:00:00Z', MIN = 60_000, HOUR = 60 * MIN;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const presence = (path: string) => (u: URL) => u.pathname.endsWith('/functions/v1/presence' + path);
const CTX = (over: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null, ...over,
} });
type Row = Record<string, unknown> & { site_id: string; name: string };
const site = (site_id: string, name: string, over: Record<string, unknown> = {}): Row => ({
  site_id, name, edition: 'presence', state: 'live', state_words: 'Live', address: `https://${site_id}.example`, domain: null, domain_registrar: null, domain_expires_at: null,
  plan: { key: 'presence', words: 'Website + tools', status: 'active', term: 'monthly', renews: { kind: 'renews', at: '2027-01-15T00:00:00Z' } }, team: [], tags: [],
  published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-20T00:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null, ...over,
});

// ── Usage and Changes ──
const use = (publishes: number) => ({ publishes, restores: 0, skipped: 0, cost_cents: publishes * 10, publishes_why: null, burst: null, storage: { bytes: 1024 ** 2, files: 3 }, visits: { value: 100, prior: 90 }, visits_why: null });
const USAGE = (label: string, publishes: number) => ({
  data: { bakery: use(publishes), bar: use(1) }, totals: { publishes: publishes + 1, restores: 0, skipped: 0, cost_cents: 10, bytes: 2 * 1024 ** 2, files: 6, visits: 200 }, days: [{ day: '2026-12-01', publishes: 1 }],
  month: '2026-12', month_label: label, visits_month: '2026-11', visits_label: 'November', prior_label: 'October', plan: { cost_cents: 10, credits: 15, host: null }, storage_limit: 1024 ** 3, partial: false,
});
async function openUsage(page: Page) {
  const ctl = { status: 200 };
  await pinClock(page, NOW, { ticking: true });
  await installApp(page, { api: { '/portal/context': CTX(), '/agency/sites': { data: [site('bakery', 'Bluebird Bakery'), site('bar', 'Pine & Pour')], partial: false, can_open: true, can_create: true, trash: [], trash_days: 90 } } as never });
  await page.route(presence('/agency/usage'), (route: Route) => route.fulfill(ctl.status === 200 ? json(new URL(route.request().url()).searchParams.get('month') ? USAGE('November', 4) : USAGE('December', 18)) : json({ error: 'no' }, ctl.status)));
  await page.goto('/usage.html');
  await expect(page.locator('.uband .big')).toHaveText('19 publishes');
  return ctl;
}
const S1 = '11111111-1111-4111-8111-111111111111';
const change = (id: string, at: string, text: string) => ({ id, at, from: null, site_id: S1, area: 'website', who: 'Mia', who_note: '', side: 'studio', text, detail: '', where: 'Website', go: '/presence.html#business', count: 1, key: 'k', site: 'Bluebird Bakery' });
const LOG = (items: unknown[], next: string | null) => ({ data: { items, next_before: next, sites: { [S1]: 'Bluebird Bakery' }, week: null, month: null, can_people: true, viewer_side: 'studio', site_name: 'Bluebird Bakery' } });
async function openChanges(page: Page, at: string) {
  await pinClock(page, NOW, { ticking: true });
  await installApp(page, { api: { '/portal/context': at.includes('client=') ? CTX({ nav: CLIENT_NAV, scope: { site_id: S1, name: 'Bluebird Bakery' } }) : CTX(), '/agency/sites': { data: [], partial: false, can_open: true, can_create: true, trash: [], trash_days: 90 } } as never });
  await page.route(/\/functions\/v1\/presence\/(agency\/)?change-log(\?.*)?$/, (route: Route) => route.fulfill(json(new URL(route.request().url()).searchParams.get('before')
    ? LOG([change('c2', '2026-12-10T09:00:00Z', 'changed the menu')], null) : LOG([change('c1', '2026-12-22T17:00:00Z', 'changed the opening hours')], '2026-12-22T17:00:00Z'))));
  await page.goto(at);
  await expect(page.locator('li.ch')).toHaveCount(1);
}

// ── Sites, with Home's list as the server would tell it: what the sites in the list need, and nothing of one in the Trash ──
const BAKERY = site('bakery', 'Bluebird Bakery'), BAR = site('bar', 'Pine & Pour');
const TRASHED = { site_id: 'photos', name: 'Ortiz Photography', trashed_at: '2026-12-10T12:00:00Z', trashed_by: 'owner@studio.example', was_live: true, goes_at: '2027-03-10T12:00:00Z', days_left: 78 };
type Needs = Record<string, string>;
async function openSites(page: Page, o: { needs?: Needs; list?: string; hold?: Promise<unknown>; fail?: boolean } = {}) {
  const st = { rows: [BAKERY, BAR] as Row[], trash: [TRASHED] as Array<Record<string, unknown>>, needs: { ...(o.needs || {}) } as Needs, fail: !!o.fail };
  const asked: string[] = [];   // each read of Needs you, by what it asked for
  const all = () => Object.entries(st.needs).filter(([id]) => st.rows.some((r) => r.site_id === id)).map(([id, what]) => ({ key: 'k:' + id, site_id: id, name: st.rows.find((r) => r.site_id === id)!.name, what, href: `/presence.html?client=${id}`, verb: 'Open', kind: 'site' }));
  if (o.list) await page.addInitScript((v) => { try { localStorage.setItem('dds-display:sites', v); } catch { /* storage may be denied */ } }, o.list);
  await pinClock(page, NOW, { ticking: true });
  await installApp(page, { api: {
    '/portal/context': CTX(), '/agency/sites/organize': { data: {} }, '/agency/kits': { data: [] },
    'GET /agency/sites': () => ({ data: st.rows, partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: st.trash, trash_days: 90 }),
    'POST /agency/sites': (b: { business_name: string }) => { st.rows = [...st.rows, site('floral', b.business_name, { state: 'not_live', state_words: 'Not live yet', address: '', published_at: null })]; st.needs.floral = 'Finish their website'; return { data: { site_id: 'floral', client_id: 'c-floral', name: b.business_name, kit: null } }; },
    'POST /agency/sites/bar/trash': () => { st.rows = st.rows.filter((r) => r.site_id !== 'bar'); st.needs.bakery = 'Their domain renews on Friday'; return { data: { site_id: 'bar', trashed_at: NOW, goes_at: '2027-03-22T18:00:00Z', was_live: true, offline: true } }; },
    'POST /agency/sites/photos/restore': () => { st.trash = []; st.rows = [...st.rows, site('photos', 'Ortiz Photography', { state: 'offline', state_words: 'Offline' })]; st.needs.photos = 'It is still offline'; return { data: { site_id: 'photos', restored: true } }; },
  } as never });
  await page.route(presence('/agency/needs-you'), async (route: Route) => {
    asked.push(new URL(route.request().url()).searchParams.get('fresh') === '1' ? 'fresh' : 'kept');
    if (o.hold) await o.hold;
    if (st.fail) return route.fulfill(json({ error: 'read_failed' }, 502));
    const rows = all();
    return route.fulfill(json({ data: { rows, rest: [], more: 0, total: rows.length, empty_line: '', partial: false, own_site: true, next_by_site: Object.fromEntries(rows.map((r) => [r.site_id, { what: r.what, verb: r.verb, href: r.href, kind: r.kind }])), next_by_client: {} } }));
  });
  await page.goto('/sites.html');
  await expect(page.locator('#phLine')).toContainText('sites you look after');
  return { st, asked };
}
const strip = (page: Page) => page.locator('#needsHost .nstrip');
const kpi = (page: Page) => page.locator('.sband .kpi[data-filter="needs"]');
const pill = (page: Page, id: string) => page.locator(`.scard[data-site="${id}"] [data-pill]`).first();

test.describe('"Updated … ago" stays true while the page stays open', () => {
  test('Usage: it moves on by itself; a new order for the list is no new read, and Refresh is one @touch', async ({ page }) => {
    await openUsage(page);
    const line = page.locator('#phLine');
    await expect(line).toHaveText('2 sites · What each client uses this month · Updated just now');
    await page.clock.fastForward(5 * MIN);
    await expect(line).toHaveText('2 sites · What each client uses this month · Updated 5 min ago');
    await page.getByLabel('Sort').selectOption('name');   // drawn again from the same numbers
    await expect(page.locator('.ushead h2')).toHaveText('Each client, A to Z');
    await expect(line).toHaveText(/ · Updated 5 min ago$/);
    await page.clock.fastForward(2 * HOUR);
    await expect(line).toHaveText(/ · Updated 2 hours ago$/);
    await (await headerAction(page, '#refreshBtn')).click();   // on a phone it waits behind the header's ⋯
    await expect(line).toHaveText(/ · Updated just now$/);
  });

  for (const [where, at] of [['every client’s site', '/changes.html'], ['one site', `/changes.html?client=${S1}`]] as const) {
    test(`Changes, ${where}: it moves on by itself; older changes are no news, and Refresh is @touch`, async ({ page }) => {
      await openChanges(page, at);
      const line = page.locator('.dds-ph-line, .lmeta').first();
      await expect(line).toHaveText(/ · Updated just now$/);
      await page.clock.fastForward(5 * MIN);
      await expect(line).toHaveText(/ · Updated 5 min ago$/);
      await page.getByRole('button', { name: 'Show older changes' }).click();
      await expect(page.locator('li.ch')).toHaveCount(2);
      await expect(line).toHaveText(/ · Updated 5 min ago$/);   // what is newest was read five minutes ago
      await (await headerAction(page, '#refreshBtn')).click();
      await expect(line).toHaveText(/ · Updated just now$/);
    });
  }

  test('Sites: it moves on by itself, and starts again on Refresh @touch', async ({ page }) => {
    await openSites(page);
    const line = page.locator('#lmeta');
    await expect(line).toHaveText('Pinned first, then the ones you opened last · Updated just now');
    await page.clock.fastForward(5 * MIN);
    await expect(line).toHaveText('Pinned first, then the ones you opened last · Updated 5 min ago');
    await (await headerAction(page, '#refreshBtn')).click();
    await expect(line).toHaveText(/ · Updated just now$/);
  });

  test('Sites on a small phone: the sort’s words give way, never how old the list is', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openSites(page);
    const line = page.locator('#lmeta'), label = line.locator('[data-updated]');
    await page.clock.fastForward(5 * MIN);
    await expect(label).toHaveText('Updated 5 min ago');
    const row = (await line.boundingBox())!, said = (await label.boundingBox())!;
    expect(said.x + said.width, 'all of it is in sight').toBeLessThanOrEqual(row.x + row.width + 0.5);
    expect(row.height, 'and it is still one row').toBeLessThan(24);
  });
});

test.describe('Usage: what the page says when a month can’t be read', () => {
  for (const [what, status, says] of [['the sign-in has run out', 401, 'Sign in to your studio.'], ['this is no studio any more', 403, 'This isn’t an agency account.']] as const) {
    test(`${what}: it says so, and the old numbers are not drawn over it @touch`, async ({ page }) => {
      const ctl = await openUsage(page);
      ctl.status = status;
      await page.getByRole('button', { name: 'Last month' }).click();
      await expect(page.locator('#main').getByRole('heading', { name: says })).toBeVisible();
      await settled(page);
      await expect(page.locator('#main').getByRole('heading', { name: says })).toBeVisible();
      await expect(page.locator('.uband')).toHaveCount(0);
      await expect(page.locator('table.utable')).toHaveCount(0);
    });
  }

  test('any other failure keeps the month that was showing, as before', async ({ page }) => {
    const ctl = await openUsage(page);
    ctl.status = 500;
    await page.getByRole('button', { name: 'Last month' }).click();
    await expect(page.locator('.dds-toast.err')).toContainText('Couldn’t read the numbers just now.');
    await expect(page.locator('.uband .big')).toHaveText('19 publishes');
    await expect(page.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('Sites: Needs you is asked again after each change there', () => {
  test('a new site @touch', async ({ page }) => {
    const { asked } = await openSites(page);
    await expect(kpi(page)).toContainText('nothing waiting');
    await page.getByRole('button', { name: '+ New site' }).click();
    await page.locator('#newDlg #new-biz').fill('Juniper Floral Co.');
    await page.locator('#newDlg #new-submit').click();
    await expect(page.locator('#newDlg #new-done')).toContainText('Juniper Floral Co.’s site is ready');
    await page.locator('#newDlg #new-close').click();
    await expect(strip(page)).toContainText('Finish their website');
    await expect(pill(page, 'floral')).toHaveText('Needs you');
    await expect(kpi(page)).toContainText('1');
    await expect(page.locator('#phLine')).toHaveText('3 sites you look after · 1 needs you');   // the header, the band and the strip agree
    expect(asked).toEqual(['kept', 'fresh']);   // just after a change, never an answer kept from before it
  });

  test('one moved to the Trash @touch', async ({ page }) => {
    const { asked } = await openSites(page, { needs: { bar: 'An enquiry waits for an answer' } });
    await expect(strip(page)).toContainText('An enquiry waits for an answer');
    await page.locator('.scard[data-site="bar"] [data-menu]').click();
    await page.locator('#rowMenuHost').getByRole('menuitem', { name: 'Move to trash' }).click();
    await page.locator('#trashDlg #trash-go').click();
    await expect(page.locator('.scard[data-site="bar"]')).toHaveCount(0);
    await expect(strip(page)).toContainText('Their domain renews on Friday');   // as Home tells it now
    await expect(strip(page)).not.toContainText('An enquiry waits');
    await expect(page.locator('#phLine')).toHaveText('1 site you look after · 1 needs you');
    expect(asked).toEqual(['kept', 'fresh']);
  });

  test('one restored @touch', async ({ page }) => {
    const { asked } = await openSites(page);
    await page.locator('section.trash').getByRole('button', { name: 'Restore Ortiz Photography' }).click();
    await expect(strip(page)).toContainText('It is still offline');
    await expect(pill(page, 'photos')).toHaveText('Needs you');
    await expect(page.locator('#phLine')).toHaveText('3 sites you look after · 1 needs you');
    expect(asked).toEqual(['kept', 'fresh']);
  });

  test('Refresh asks once, and takes an answer the server kept a moment ago', async ({ page }) => {
    const { st, asked } = await openSites(page);
    await expect(kpi(page)).toContainText('nothing waiting');
    st.needs.bar = 'An enquiry waits for an answer';
    await (await headerAction(page, '#refreshBtn')).click();
    await expect(strip(page)).toContainText('An enquiry waits for an answer');
    await settled(page);
    expect(asked).toEqual(['kept', 'kept']);
  });

  test('the header’s count follows when Home’s list answers after the sites', async ({ page }) => {
    let go = () => { /* set below */ };
    const hold = new Promise<void>((done) => { go = done; });
    await openSites(page, { needs: { bar: 'An enquiry waits for an answer' }, hold });
    await expect(page.locator('.scard')).toHaveCount(2);
    await expect(page.locator('#phLine')).toHaveText('2 sites you look after');
    go();
    await expect(strip(page)).toContainText('An enquiry waits for an answer');
    await expect(page.locator('#phLine')).toHaveText('2 sites you look after · 1 needs you');
  });

  test('until Home’s list has answered, and when it can’t be read, the band never says "nothing needs you"', async ({ page }) => {
    let go = () => { /* set below */ };
    const hold = new Promise<void>((done) => { go = done; });
    await openSites(page, { fail: true, hold });
    const band = page.locator('.sband');
    await expect(band).toContainText('2 live');
    for (const words of ['nothing needs you', 'nothing waiting']) await expect(band).not.toContainText(words);
    go();
    await expect(kpi(page)).toContainText('couldn’t be read');
    for (const words of ['nothing needs you', 'nothing waiting']) await expect(band).not.toContainText(words);
  });

  test('a list that fails after a change keeps what was there', async ({ page }) => {
    const { st, asked } = await openSites(page, { fail: true, needs: { bakery: 'Their domain renews on Friday' } });
    await expect.poll(() => asked.length).toBe(1);
    st.fail = false;
    await (await headerAction(page, '#refreshBtn')).click();
    await expect(strip(page)).toContainText('Their domain renews on Friday');
    st.fail = true;
    await page.keyboard.press('Escape');   // the phone's ⋯ sheet, where Refresh is
    await page.locator('section.trash').getByRole('button', { name: 'Restore Ortiz Photography' }).click();
    await expect.poll(() => asked.length).toBe(3);
    await settled(page);
    await expect(strip(page)).toContainText('Their domain renews on Friday');
    await expect(kpi(page)).toContainText('1');
  });

  for (const [on, find] of [['a site’s ⋯', '[data-menu="bakery"]'], ['a site’s name', 'tr[data-row="bakery"] .dds-rowgo']] as const) test(`the table keeps the keyboard’s place on ${on} when Home’s list answers late`, async ({ page }) => {
    let go = () => { /* set below */ };
    const hold = new Promise<void>((done) => { go = done; });
    await openSites(page, { needs: { bar: 'An enquiry waits for an answer' }, hold, list: 'table' });
    const dots = page.locator(`#tableHost ${find}`);
    await expect(dots).toBeVisible();
    await settled(page, { requests: false });
    await dots.focus();
    go();
    await expect(strip(page)).toContainText('An enquiry waits for an answer');
    await expect(dots).toBeFocused();
  });
});
