import { test, expect, type Page } from '@playwright/test';
import { installApp, onAsk } from './helpers/app';
import { PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';
import { pinClock } from './helpers/clock';

/** Sales item 302: on a phone the bar's Design, the view, Undo and Save draft wait behind ⋯ (#barDots). */
async function inBar(page: Page, sel: string) {
  const el = page.locator(sel);
  if (!(await el.isVisible()) && (await page.locator('#barDots').isVisible())) await page.locator('#barDots').click();
  return el;
}

// Sales items from the full hands-on test of Nov 30 2026, the fix-first ones that are urgent:
//   264  Add a point (and every Add on the price) puts the cursor in what it added, never in a price
//   265  the proposal editor's messages and questions show on screen (it loads the shared styles)
//   266  the first send of a proposal, an estimate or an agreement asks first, naming the address
// Every name, address and price is made up.

type Body = Record<string, any>;
// the fixtures hold calendar dates, so the page's clock holds still (tests/presence/clock_rule_test.mjs)
test.beforeEach(async ({ page }) => { await pinClock(page); });

// ── the proposal editor (264, 265) ──
async function openEditor(page: Page, extra: Record<string, unknown> = {}) {
  const saves: Body[] = [];
  await installApp(page, { api: {
    [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead(),
    [`PUT /sales/proposals/${PAGE_ID}/page`]: (sent: Body) => { saves.push(sent); return { data: { id: PAGE_ID, title: sent.page.cover.title, status: 'draft' } }; },
    ...extra,
  } });
  await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
  await expect(page.locator('.pp.edit')).toBeVisible();
  return saves;
}
const lastSave = async (saves: Body[]) => { await expect.poll(() => saves.length, { timeout: 8000 }).toBeGreaterThanOrEqual(1); return saves[saves.length - 1]; };
const PRICES = { packages: [240000, 390000, 590000], addons: [90000, 75000, 45000] };
const pricesOf = (s: Body) => ({ packages: s.page.price.packages.map((p: Body) => p.cents), addons: s.page.price.addons.map((a: Body) => a.cents) });
/** the middle of a box against the middle of the window, in pixels */
async function offCentre(page: Page, sel: string) {
  return page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: Math.abs(r.left + r.width / 2 - innerWidth / 2), top: r.top, bottom: innerHeight - r.bottom }; });
}

test.describe('264: an Add on the proposal puts the cursor in what it added', () => {
  test('Add a point on the second package: the words go in the new point, and no price changes', async ({ page }) => {
    const saves = await openEditor(page);
    await page.locator('[data-act="add-point"][data-pkg="1"]').click();
    const point = page.locator('[data-path="price.packages.1.points.2"]');
    await expect(point).toBeFocused();
    await page.keyboard.type('8 pages');
    await expect(point).toHaveText('8 pages');
    await expect.poll(async () => (await lastSave(saves)).page.price.packages[1].points, { timeout: 8000 }).toEqual(['7 pages', 'I write the words with you', '8 pages']);
    expect(pricesOf(await lastSave(saves))).toEqual(PRICES);
    await expect(page.locator('input[data-path="price.addons.2.cents"]')).toHaveValue('450');
  });

  test('Add a line that’s always in: the words go in the new line’s name, not its price', async ({ page }) => {
    const saves = await openEditor(page);
    await page.locator('[data-act="add-line"]').click();
    await expect(page.locator('[data-path="price.lines.0.label"]')).toBeFocused();
    await page.keyboard.type('Domain set-up');
    await expect.poll(async () => (await lastSave(saves)).page.price.lines, { timeout: 8000 }).toEqual([{ label: 'Domain set-up', qty: 1, unit_cents: 0 }]);
    expect(pricesOf(await lastSave(saves))).toEqual(PRICES);
  });

  test('Add a package, Add an add-on and Add a step each start in their own first place to type', async ({ page }) => {
    await openEditor(page);
    await page.locator('[data-act="add-pkg"]').click();
    await expect(page.locator('[data-path="price.packages.3.name"]')).toBeFocused();
    await page.locator('[data-act="add-addon"]').click();
    await expect(page.locator('[data-path="price.addons.3.name"]')).toBeFocused();
    // the When section's new step has its "Week 5" written already, so the cursor waits in its date
    await page.locator('.pp [data-kind="when"] [data-act="add-item"]').click();
    await expect(page.locator('[data-path="sections.2.items.4.date"]')).toBeFocused();
    await page.locator('.pp [data-kind="do"] [data-act="add-item"]').click();
    await expect(page.locator('[data-path="sections.1.items.3.title"]')).toBeFocused();
  });
});

test.describe('265: the proposal editor’s messages and questions show on screen', () => {
  test('Save draft says so where it can be seen, and the page keeps its own look', async ({ page }) => {
    await openEditor(page);
    await (await inBar(page, '#save')).click();
    const t = page.locator('.dds-toast').filter({ hasText: 'Draft saved' });
    await expect(t).toBeVisible();
    await expect(t).toHaveCSS('position', 'fixed');
    await expect(t).toBeInViewport();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(236, 235, 242)');
    await expect(page.locator('#bar')).toHaveCSS('position', 'sticky');
  });

  test('a refusal to send is a message on screen, not silence', async ({ page }) => {
    await installApp(page, { api: { [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead({ page: { ...editorRead().data.page, cover: { ...editorRead().data.page.cover, title: '' } } }) } });
    await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
    await page.locator('#send').click();
    const t = page.locator('.dds-toast').filter({ hasText: 'Give the proposal a headline on its cover first.' });
    await expect(t).toBeInViewport();
    await expect(t).toHaveClass(/err/);
  });

  test('the Send question is a styled card in the middle; Cancel sends nothing', async ({ page }) => {
    const sends: Body[] = [];
    await openEditor(page, { [`POST /sales/proposals/${PAGE_ID}/send`]: (b: Body) => { sends.push(b || {}); return { data: { id: PAGE_ID, status: 'sent' }, emailed: true }; } });
    await page.locator('#send').click();
    const q = page.locator('dialog.ask-yes[open]');
    await expect(q).toBeVisible();
    await expect(q.locator('.dlg-t')).toHaveText('Send this to Sam?');
    await expect(q.locator('.dlg-d')).toContainText('They get one email at sam@example.com with the link to this page.');
    await expect(q).toHaveCSS('border-top-left-radius', '20px');
    const at = await offCentre(page, 'dialog.ask-yes[open]');
    expect(at.x).toBeLessThan(4);
    expect(Math.abs(at.top - at.bottom)).toBeLessThan(4);
    await q.locator('.ask-cancel').click();
    await expect(q).toHaveCount(0);
    expect(sends).toEqual([]);
  });

  test('the cover photo picker opens in the middle', async ({ page }) => {
    await openEditor(page, { 'GET /assets': { data: { assets: [] } } });   // sales item 295: the picker reads /assets
    await page.getByRole('button', { name: 'Add a photo' }).click();
    const d = page.locator('dialog.ed-dlg[open]');
    await expect(d).toBeVisible();
    await expect(d).toContainText('You have no photos here yet.');
    const at = await offCentre(page, 'dialog.ed-dlg[open]');
    expect(at.x).toBeLessThan(4);
    expect(Math.abs(at.top - at.bottom)).toBeLessThan(4);
  });
});

// ── the deal page and the customer record (266) ──
const DEAL = '26626626-6266-4266-8266-266266266266';
const PROP = '26626626-1111-4111-8111-266266266266', EST = '26626626-2222-4222-8222-266266266266', CON = '26626626-3333-4333-8333-266266266266';
const CLIENT = '26626626-4444-4444-8444-266266266266', CID = '26626626-5555-4555-8555-266266266266';
const SAM = { id: CID, name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Juniper Floral', notes: '' };
const PLAIN = { id: PROP, title: 'Proposal', status: 'draft', version: 1, line_items: [{ label: 'Website', qty: 1, unit_cents: 120000 }], subtotal_cents: 120000, total_cents: 120000, expires_at: null };
const ESTIMATE = { id: EST, title: 'Estimate', status: 'draft', version: 1, line_items: [{ label: 'Photos', qty: 1, unit_cents: 30000 }], subtotal_cents: 30000, total_cents: 30000, expires_at: null };
const AGREEMENT = { id: CON, title: 'Service agreement', body: 'We build the shop for the price in the proposal.', status: 'draft', signer_name: '', signed_at: null, version: 1, terms_snapshot: {} };
function dealApi(over: Body = {}) {
  const deal = { id: DEAL, title: 'Juniper Floral shop', stage: 'qualified', expected_value_cents: 120000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: CID, converted_client_id: null, retainer: null, lost_reason: '' };
  return {
    '/sales/deals': { data: [{ ...deal, source: 'manual', updated_at: '2026-11-20T12:00:00Z' }] },
    [`/sales/deals/${DEAL}`]: { data: { deal, contact: SAM, proposals: [], contracts: [], events: [], invoices: [], last_contacted_at: null, timeline: [], estimates: [], recurring: [], deposit_next: null, ...over } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 120000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
    '/sales/contacts': { data: [{ ...SAM, updated_at: '2026-11-20T12:00:00Z' }] },
    '/sales/templates': { data: [] }, '/sales/services': { data: [] },
    '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Example Studio' } },
  };
}
async function recordSends(page: Page) {
  const sends: string[] = [];
  await page.route((u) => u.pathname.includes('/functions/v1/presence/') && /\/send$/.test(u.pathname), (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    sends.push(path);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'x', status: 'sent' }, url: 'https://app.example/sign.html?t=x', emailed: true }) });
  });
  return sends;
}
const PATIENT = { timeout: 20_000 };

test.describe('266: the first send of any proposal, estimate or agreement asks first', () => {
  const ROWS: Array<{ name: string; over: Body; button: string; path: string; words: string }> = [
    { name: 'a proposal', over: { proposals: [PLAIN] }, button: `[data-send-proposal="${PROP}"]`, path: `/sales/proposals/${PROP}/send`, words: 'with the link to the proposal.' },
    { name: 'an estimate', over: { estimates: [ESTIMATE] }, button: `[data-send-est="${EST}"]`, path: `/sales/estimates/${EST}/send`, words: 'with the link to the estimate.' },
    { name: 'an agreement', over: { contracts: [AGREEMENT] }, button: `[data-send-contract="${CON}"]`, path: `/sales/contracts/${CON}/send`, words: 'with the link to the agreement to sign.' },
    { name: 'the proposal and the agreement in one link', over: { proposals: [PLAIN], contracts: [AGREEMENT] }, button: '#sendBothBtn', path: `/sales/deals/${DEAL}/send`, words: 'with the link to the proposal and the agreement.' },
  ];
  for (const r of ROWS) {
    test(`the deal page: ${r.name} goes only after a yes, and the question names the address`, async ({ page }) => {
      await installApp(page, { api: dealApi(r.over) });
      const sends = await recordSends(page);
      const asked: string[] = [];
      let yes = false;
      await onAsk(page, (q) => { asked.push(q); return yes; });
      await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
      const send = page.locator(r.button).filter({ visible: true }).first();
      await send.click();
      await expect.poll(() => asked.length, PATIENT).toBe(1);
      expect(asked[0]).toContain('Send this to Sam?');
      expect(asked[0]).toContain(`They get one email at sam@example.org ${r.words}`);
      await page.waitForTimeout(300);
      expect(sends).toEqual([]);
      await expect(send).toBeEnabled();
      yes = true;
      await send.click();
      await expect.poll(() => sends, PATIENT).toEqual([r.path]);
    });
  }

  test('the plain price list’s Send asks before anything is saved', async ({ page }) => {
    await installApp(page, { api: dealApi() });
    const sends = await recordSends(page);
    const saved: string[] = [];
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/proposals`, (route) => { saved.push(route.request().method()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: PROP } }) }); });
    const asked: string[] = [];
    let yes = false;
    await onAsk(page, (q) => { asked.push(q); return yes; });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await page.locator('dialog.pp-start #ppPlain').click();
    await expect(page.locator('dialog.pp-start')).toHaveCount(0);
    await page.locator('#propForm .pl-label').first().fill('Website');
    await page.locator('#propForm .pl-price').first().fill('1200');
    await page.locator('#plSaveSend').click();
    await expect.poll(() => asked.length, PATIENT).toBe(1);
    expect(asked[0]).toContain('They get one email at sam@example.org with the link to the proposal.');
    await page.waitForTimeout(300);
    expect(saved).toEqual([]);
    expect(sends).toEqual([]);
    yes = true;
    await page.locator('#plSaveSend').click();
    await expect.poll(() => sends, PATIENT).toEqual([`/sales/proposals/${PROP}/send`]);
    expect(saved).toEqual(['POST']);
  });

  test('with no email on file, the question says nothing is emailed', async ({ page }) => {
    const api = dealApi({ proposals: [PLAIN] }) as Body;
    api[`/sales/deals/${DEAL}`].data.contact = { ...SAM, email: '' };
    await installApp(page, { api });
    await recordSends(page);
    const asked: string[] = [];
    await onAsk(page, (q) => { asked.push(q); return false; });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator(`[data-send-proposal="${PROP}"]`).filter({ visible: true }).first().click();
    await expect.poll(() => asked.length, PATIENT).toBe(1);
    expect(asked[0]).toContain('They have no email on file, so nothing is emailed: you copy the link and send it yourself.');
  });

  test('the customer record: Send to client asks first, and Copy link does not', async ({ page }) => {
    const SENT = { ...PLAIN, id: '26626626-6666-4666-8666-266266266266', status: 'sent', sent_at: '2026-11-20T12:00:00Z', expires_at: '2099-01-01T00:00:00Z' };
    await installApp(page, { api: {
      '/crm/record': { data: {
        identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null },
        header: { name: 'Juniper Floral', person: 'Sam Lee', company: 'Juniper Floral', email: 'sam@example.org', phone: '', status: 'customer' }, highlights: {},
        sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT },
      } },
      [`/sales/deals/${DEAL}`]: { data: { deal: { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 120000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null }, contact: SAM, proposals: [PLAIN, SENT], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null } } },
      '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
      '/sales/stages': { data: { chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 } } },
      [`/sales/contacts/${CID}`]: { data: { contact: SAM, custom_fields: [], deals: [] } },
    } });
    const sends = await recordSends(page);
    const asked: string[] = [];
    let yes = false;
    await onAsk(page, (q) => { asked.push(q); return yes; });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    const send = page.locator(`#tabbody [data-send-prop="${PROP}"]`);
    await send.click();
    await expect.poll(() => asked.length, PATIENT).toBe(1);
    expect(asked[0]).toContain('They get one email at sam@example.org with the link to the proposal.');
    await page.waitForTimeout(300);
    expect(sends).toEqual([]);
    yes = true;
    await send.click();
    await expect.poll(() => sends, PATIENT).toEqual([`/sales/proposals/${PROP}/send`]);
    // a link for one already sent is copied without a question: nothing new goes to them
    await page.locator(`#tabbody [data-send-prop="${SENT.id}"]`).click();
    await expect.poll(() => sends.length, PATIENT).toBe(2);
    expect(asked).toHaveLength(2);
  });
});
