import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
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

async function openSheet(page: Page, opts: { customer?: boolean; answers?: Record<string, unknown> | null; changes?: Record<string, unknown> } = {}) {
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
  await pinClock(page);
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
