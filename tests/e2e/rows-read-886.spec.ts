import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 886 (Dec 2026): in four lists a row had a label of its own, "Open Harbor Bakery", and a screen reader reads
// that in place of everything the row holds: what is owed, when it was added, whether the site is up. Sales item 366 made
// the name in the row the button that opens it on Customers, People and Contacts; these are the other four: Home's Clients,
// Files, Sites and Pipeline. A press anywhere on the row still opens it. Every name is made up.
const S1 = 'aaaaaaaa-0000-4000-8000-000000000001', S2 = 'aaaaaaaa-0000-4000-8000-000000000002', DEAL = '11111111-1111-4111-8111-111111111111', WON = '22222222-2222-4222-8222-222222222222';
const NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const context = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: NAV, plan_key: 'agency', upsell: null } };
const NOTHING = { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } };
const client = (site_id: string, name: string, over = {}) => ({ site_id, name, edition: 'presence', status: 'live', archived: false, tags: [], owner: 'owner@studio.example', assigned: [], has_notes: false, domain: null, domain_expires_at: null, moments: 0, criticals: 0,
  open_opportunities: 0, plans_waiting: 0, drafts_waiting: 0, leads_waiting: 0, files_pending: 0, search_issues: 0, billing_issue: false, attention: 0, review_open: false, migration: null, last_published_at: '2026-11-20T00:00:00Z', unpublished_changes: false, last_change_at: null, ...over });
const site = (site_id: string, name: string, over = {}) => ({ site_id, name, edition: 'presence', state: 'live', state_words: 'Live', address: `https://${name.split(' ')[0].toLowerCase()}.example`, domain: null, domain_expires_at: null,
  plan: { key: 'presence_site', words: 'Site', status: 'active', term: '', renews: { kind: 'none', at: null } }, team: [{ who: 'owner@studio.example', email: 'owner@studio.example', side: 'studio', role: 'Owner', me: true, invited: false }],
  tags: ['Bakery'], published_at: '2026-11-20T18:00:00Z', updated_at: '2026-11-20T18:00:00Z', unpublished_changes: false, billing_issue: false, opened_at: null, pinned: false, thumb: null, copied: null, no_owner: false, owner: null, transfer: null, ...over });
const file = (id: string, name: string, over = {}) => ({ id, name, alt_text: name, tags: [], asset_status: 'approved', state: 'approved', created_at: '2026-11-20T18:00:00Z', favorite: false, in_use: false, kind: 'image', mime: 'image/jpeg', bytes: 620000, width: 1600, height: 1100, ...over });
const SHOP = file(S1, 'Shopfront at dusk', { in_use: true }), TEAM = file(S2, 'Team photo');
const detail = (a: Record<string, unknown>) => ({ data: { asset: a, usage: [], usage_complete: true, versions: { has_history: false }, summary: { headline: '' } } });
const deal = (id: string, title: string, over = {}) => ({ id, title, stage: 'proposal', source: 'manual', expected_value_cents: 500000, expected_close: '2026-12-18', contact_id: 'ct-1', converted_client_id: null, updated_at: '2026-12-01T18:00:00Z', next_step: 'Follow up call', next_step_at: '2026-12-10', last_contacted_at: '2026-12-05T18:00:00Z', agreement_signed: false, ...over });
const API = {
  '/portal/context': context, '/agency/needs-you': NOTHING, '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {} } }, '/agency/kits': { data: [] },
  '/agency/portfolio': { data: [client(S1, 'Harbor Bakery', { tags: ['Bakery'] }), client(S2, 'Shah Florist')] },
  '/studio/customers': { data: [{ client_id: 'c1', customer_site_id: S1, project_id: 'p1', name: 'Harbor Bakery', email: 'ana@harbor.example' }, { client_id: 'c2', customer_site_id: S2, project_id: null, name: 'Shah Florist' }] },
  '/agency/sites': { data: [site(S1, 'Harbor Bakery', { unpaid: { count: 1, cents: 60000, since: '2026-11-03' } }), site(S2, 'Shah Florist')], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90 },
  '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } }, '/assets': { data: { assets: [SHOP, TEAM], total: 2, shown: 2, policy: 'immediate' } }, [`/assets/${S1}`]: detail(SHOP), [`/assets/${S2}`]: detail(TEAM),
  '/sales/deals': { data: [deal(DEAL, 'Harbor Bakery website'), deal(WON, 'Shah Florist shop', { stage: 'won', next_step: null, next_step_at: null })] }, '/sales/contacts': { data: [{ id: 'ct-1', name: 'Ana Ruiz', email: 'ana@harbor.example', phone: '', company: 'Harbor Bakery', updated_at: '2026-12-01T18:00:00Z' }] },
  '/sales/summary': { data: { total: 2, open: { count: 1, value_cents: 500000 }, won_month: { count: 1, value_cents: 500000 }, win_rate: { pct: null, won: 1, lost: 0 }, by_stage: [], ar: {} } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
  ...Object.fromEntries([DEAL, WON].flatMap((id) => [[`/sales/deals/${id}/tasks`, { data: [] }], [`/sales/deals/${id}`, { data: { deal: { id, title: id === DEAL ? 'Harbor Bakery website' : 'Shah Florist shop', stage: id === DEAL ? 'proposal' : 'won', expected_value_cents: 500000, expected_close: '2026-12-18', next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
    contact: { id: 'ct-1', name: 'Ana Ruiz', email: 'ana@harbor.example', phone: '', company: 'Harbor Bakery', notes: '' }, proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null } }]])),
};
const LISTS = {
  agency: { url: '/agency.html', table: 'Clients', reads: /^(?=.*Harbor Bakery)(?=.*ana@harbor\.example)(?=.*Bakery)(?=.*all quiet)/, name: 'Open Harbor Bakery', other: 'Open Shah Florist' },
  files: { url: '/files.html', table: 'Files', reads: /^(?=.*Shopfront at dusk)(?=.*Photo)(?=.*605 KB)(?=.*2 weeks ago)(?=.*On your site)/, name: 'Open Shopfront at dusk', other: 'Open Team photo' },
  sites: { url: '/sites.html', table: 'Sites', reads: /^(?=.*Harbor Bakery)(?=.*harbor\.example)(?=.*Live)(?=.*Unpaid)/, name: 'Open Harbor Bakery’s website', other: 'Open Shah Florist’s website' },
  pipeline: { url: '/pipeline.html', table: 'Deals', reads: /^(?=.*Harbor Bakery website)(?=.*Ana Ruiz)(?=.*Proposal sent)(?=.*\$5,000)(?=.*Follow up call)/, name: 'Open Harbor Bakery website', other: 'Open Shah Florist shop' },
} as const;
type List = keyof typeof LISTS;
/** The page, its list as a table, with the list drawn. */
async function open(page: Page, list: List): Promise<Locator> {
  await page.addInitScript((k) => { try { localStorage.setItem('dds-display:' + k, 'table'); } catch { /* denied */ } }, list);
  await installApp(page, { api: API as never });
  await page.route(/\/(crm|presence)\.html\?/, (r: Route) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Opened</title>' }));   // only where the press went
  await page.goto(LISTS[list].url);
  const t = page.getByRole('table', { name: LISTS[list].table, exact: true });
  await expect(t.getByRole('row')).toHaveCount(3);
  return t;
}
test.use({ timezoneId: 'America/Los_Angeles' });
test.beforeEach(({ page }) => pinClock(page, '2026-12-08T18:00:00Z'));

test.describe('886: a row is read as a row, and the name in it is the button that opens it', () => {
  for (const list of Object.keys(LISTS) as List[]) {
    test(`${LISTS[list].table}: what the row holds is read, and its name is a button`, async ({ page }) => {
      const t = await open(page, list), row = t.getByRole('row', { name: LISTS[list].reads });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole('button', { name: LISTS[list].name, exact: true })).toBeVisible();
      await expect(t.getByRole('button', { name: LISTS[list].other, exact: true })).toHaveCount(1);
      // the row itself is no stop of its own: one press of Tab for one way in
      expect(await t.locator('tbody tr[tabindex]').count()).toBe(0);
    });
  }

  test('Home’s Clients: Enter on the name opens them, and so does a press anywhere on the row', async ({ page }) => {
    const t = await open(page, 'agency');
    await t.getByRole('button', { name: 'Open Harbor Bakery', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(new RegExp(`/crm\\.html\\?project=p1&client=${S1}`));   // they have a project
    await page.goBack();
    await t.locator(`tr[data-open="${S2}"]`).getByText('Nothing — all quiet').click();
    await page.waitForURL(new RegExp(`/crm\\.html\\?client=${S2}`));
    await page.goBack();
    await t.getByRole('button', { name: 'Open Shah Florist', exact: true }).click();
    await page.waitForURL(new RegExp(`/crm\\.html\\?client=${S2}`));
  });

  test('Sites: Enter on the name opens the website, and so does a press anywhere on the row', async ({ page }) => {
    const t = await open(page, 'sites');
    await t.getByRole('button', { name: 'Open Harbor Bakery’s website' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(new RegExp(`/presence\\.html\\?client=${S1}`));
    await page.goBack();
    await t.locator(`tr[data-row="${S2}"] td.num`).first().click();   // Health
    await page.waitForURL(new RegExp(`/presence\\.html\\?client=${S2}`));
  });

  test('Files: the file opens beside the list, once, and closing it goes back to its name', async ({ page }) => {
    const t = await open(page, 'files'), name = t.getByRole('button', { name: 'Open Shopfront at dusk' }), title = page.locator('#panel .ptitle');
    const asked: string[] = [];
    page.on('request', (r) => { const m = /\/presence\/assets\/([0-9a-f-]{36})$/.exec(new URL(r.url()).pathname); if (m) asked.push(m[1]); });
    await name.focus();
    await page.keyboard.press('Enter');
    await expect(title).toHaveText('Shopfront at dusk');
    await expect(t.locator(`tr[data-open="${S1}"]`)).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#panel')).not.toHaveClass(/\bon\b/);
    await expect(name).toBeFocused();
    expect(asked).toEqual([S1]);
    await t.locator(`tr[data-open="${S2}"]`).getByText('Not on your site').click();
    await expect(title).toHaveText('Team photo');
    // a tick still only picks
    await page.keyboard.press('Escape');
    await t.getByRole('checkbox', { name: 'Select Team photo' }).check();
    await expect(page.locator('#panel')).not.toHaveClass(/\bon\b/);
  });

  test('Pipeline: Enter opens the deal, and Back to pipeline returns to its name', async ({ page }) => {
    const t = await open(page, 'pipeline'), name = t.getByRole('button', { name: 'Open Harbor Bakery website' });
    await name.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#dtitle')).toContainText('Harbor Bakery website');
    await page.getByRole('button', { name: /Back to pipeline/ }).first().click();
    await expect(name).toBeFocused();
    await t.locator(`tr[data-id="${DEAL}"]`).getByText('Ana Ruiz').click();
    await expect(page.locator('#dtitle')).toContainText('Harbor Bakery website');
    await page.getByRole('button', { name: /Back to pipeline/ }).first().click();
    await expect(name).toBeFocused();
    // won and not a customer yet: the row says so, and its name opens it at Start building, as the row did
    await expect(t.getByRole('row', { name: /Shah Florist shop.*Won.*not a customer yet/ })).toHaveCount(1);
    await t.getByRole('button', { name: 'Open Shah Florist shop' }).click();
    await expect(page.locator('#dtitle')).toContainText('Shah Florist shop');
    await expect(page.locator('#convert')).toBeFocused();
  });

  // Safari's Tab passes over a plain button unless a setting is on, and stops on one that asks for it, as the rows did
  test('pressing Tab stops on each name, in Safari’s engine too', async ({ page }) => {
    for (const list of Object.keys(LISTS) as List[]) {
      const t = await open(page, list), name = LISTS[list].name, button = t.getByRole('button', { name, exact: true });
      await expect(button).toHaveCount(1);
      await page.getByRole('main').getByLabel(/^Search /).first().focus();
      const been: string[] = [];
      for (let n = 0; n < 40 && been.at(-1) !== name; n++) { await page.keyboard.press('Tab'); been.push(await page.evaluate(() => { const e = document.activeElement; return e?.getAttribute('aria-label') || e?.textContent?.trim().slice(0, 40) || e?.tagName || ''; })); }
      expect(been, LISTS[list].url).toContain(name);
      await expect(button).toBeFocused();
    }
  });
});
