import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { PAGE, PAGE_ID, HALF } from './helpers/proposal-page-fixture';

// Sales item 178 (Nov 29 2026 review): the deal page's side of the proposal page. + Proposal
// opens Start a proposal (three designs, the first draft box, the plain price list one click
// away); a page proposal's Edit, Revise and Open go to its page in the editor; and when the
// client can choose, the agreement waits for them. Fake data only; every save is planned.

const DEAL = 'dddddddd-1780-4178-8178-dddddddddd01';
const NEW_ID = 'abcd0178-0000-4000-8000-000000000178';
const CON_ID = 'cccccccc-1780-4178-8178-cccccccccc01';
const past = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const deal = { id: DEAL, title: 'Corner Café website', stage: 'proposal', expected_value_cents: 0, contact_id: 'c1', converted_client_id: null, next_step: null, next_step_at: null, notes: '', lost_reason: '', retainer: null };
const card = { ...deal, source: 'manual', updated_at: past(1), created_at: past(5), last_contacted_at: null, agreement_signed: false };
const pageProposal = (status: string, page: unknown = PAGE) => ({ id: PAGE_ID, title: 'A new website for Corner Café', line_items: [{ label: 'Growth', qty: 1, unit_cents: 390000 }, { __meta__: { schedule: HALF } }], subtotal_cents: 390000, currency: 'usd', status, version: 1, sent_at: status === 'draft' ? null : past(1), decided_at: null, page });
const draftAgreement = { id: CON_ID, title: 'Service agreement', body: 'Brightline Studio builds the website described in the proposal.', status: 'draft', created_at: past(1), deal_id: DEAL };
const api = (detail: Record<string, unknown> = {}) => ({
  '/sales/deals': { data: [card] },
  [`/sales/deals/${DEAL}`]: { data: { deal, contact: { id: 'c1', name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' }, proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null, ...detail } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] },
  '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], expected: { value_cents: 0 }, ar: { outstanding_cents: 0, count: 0 } } },
  '/sales/contacts': { data: [{ id: 'c1', name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', updated_at: past(1) }] },
  '/sales/templates': { data: [] },
  '/sales/services': { data: [{ name: 'Website build', price_cents: 320000 }, { name: 'Logo refresh', price_cents: 60000 }] },
  '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/identity': { data: { business_name: 'Brightline Studio' } },
});
/** The editor itself is proven in proposal-editor-178.spec.ts; here only where the deal page sends you. */
async function stubEditor(page: Page) {
  await page.route(/\/proposal(\.html)?\?id=/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Proposal editor</title><h1>Editor</h1>' }));
}
const editorUrl = (id: string, extra = '') => new RegExp(`/proposal(\\.html)?\\?id=${id}&deal=${DEAL}${extra}$`);
const dialog = (page: Page) => page.locator('dialog.pp-start');

test.describe('Starting a proposal on a deal (sales item 178)', () => {
  test('+ Proposal opens Start a proposal: three designs and the first draft box; Start makes the page and opens it', async ({ page }) => {
    const sent: unknown[] = [];
    // sales item 276: the first draft box can be ticked while AI help is on; sales item 334: the person ticks it
    await installApp(page, { api: { ...api(), '/sales/goal-ai': { data: { ai_on: true, ready: true, can_switch: true } }, [`POST /sales/deals/${DEAL}/proposals/page`]: (b: unknown) => { sent.push(b); return { data: { id: NEW_ID, deal_id: DEAL } }; } } });
    await stubEditor(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('h2')).toHaveText('Start a proposal');
    await expect(dialog(page).locator('input[name="ppDesign"]')).toHaveCount(3);
    await expect(dialog(page).locator('input[name="ppDesign"][value="photo"]')).toBeChecked();
    await expect(dialog(page).locator('#ppAi')).toBeEnabled();
    await expect(dialog(page).locator('#ppAi')).not.toBeChecked();
    await dialog(page).locator('#ppAi').check();
    await dialog(page).locator('label.pp-design', { hasText: 'Simple letter' }).click();
    await dialog(page).locator('#ppStartGo').click();
    await page.waitForURL(editorUrl(NEW_ID, '&ai=1'));
    expect(sent).toEqual([{ design: 'letter', start: 'deal' }]);   // sales item 275: one package to start, priced on the page (this deal has no value)
  });

  // sales item 334 (live Dec 12): the box ticked itself when the AI help read landed, so Start asked for the paid draft
  // though the box read unticked a moment before. Left alone, it asks for none
  test('with AI help on and the box left alone, Start asks for no first draft', async ({ page }) => {
    await installApp(page, { api: { ...api(), '/sales/goal-ai': { data: { ai_on: true, ready: true, can_switch: true } }, [`POST /sales/deals/${DEAL}/proposals/page`]: { data: { id: NEW_ID, deal_id: DEAL } } } });
    await stubEditor(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await expect(dialog(page).locator('#ppAi')).toBeEnabled();
    await expect(dialog(page).locator('#ppAi')).not.toBeChecked();
    await dialog(page).locator('#ppStartGo').click();
    await page.waitForURL(editorUrl(NEW_ID));
    expect(page.url()).not.toContain('ai=1');
  });

  test('with the first draft box unticked, the editor opens with no draft asked for', async ({ page }) => {
    await installApp(page, { api: { ...api(), '/sales/goal-ai': { data: { ai_on: true, ready: true, can_switch: true } }, [`POST /sales/deals/${DEAL}/proposals/page`]: { data: { id: NEW_ID, deal_id: DEAL } } } });
    await stubEditor(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await expect(dialog(page).locator('#ppAi')).toBeEnabled();
    await dialog(page).locator('#ppAi').uncheck();
    await dialog(page).locator('#ppStartGo').click();
    await page.waitForURL(editorUrl(NEW_ID));
  });

  test('Cancel closes it and writes nothing', async ({ page }) => {
    await installApp(page, { api: api() });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await dialog(page).locator('#ppStartCancel').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('#propForm .prop-line')).toHaveCount(0);
  });

  test('A plain price list instead opens the price list as before, and Custom… puts you in the name', async ({ page }) => {
    await installApp(page, { api: api() });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await dialog(page).locator('#ppPlain').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('#propForm .prop-line .pl-pick')).toBeVisible();
    await page.locator('#plMore').click();
    const line = page.locator('#propForm .prop-line').last();
    await line.locator('.pl-pick').selectOption('__custom__');
    await expect(line.locator('.pl-label')).toBeFocused();   // the phone lost this when the price list opened before the dialog had gone
  });

  test('before the database update, it says so and opens the price list instead', async ({ page }) => {
    await installApp(page, { api: api() });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/proposals/page`, (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'needs_update', message: 'Proposal pages need a database update.' }) })
      : route.fallback());
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await dialog(page).locator('#ppStartGo').click();
    await expect(page.locator('.dds-toast').last()).toContainText('quick database update first');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('#propForm .prop-line')).toHaveCount(1);
  });

  test('a draft page proposal’s Edit opens its page, never the price list', async ({ page }) => {
    await installApp(page, { api: api({ proposals: [pageProposal('draft')] }) });
    await stubEditor(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator(`[data-edit-prop="${PAGE_ID}"]`).click();
    await page.waitForURL(editorUrl(PAGE_ID));
  });

  test('a sent page proposal has Open the page', async ({ page }) => {
    await installApp(page, { api: api({ proposals: [pageProposal('sent')] }) });
    await stubEditor(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator(`[data-open-page="${PAGE_ID}"]`).click();
    await page.waitForURL(editorUrl(PAGE_ID));
  });

  test('Revise on a sent page proposal makes the next version as a page and opens it', async ({ page }) => {
    const sent: unknown[] = [];
    await installApp(page, { api: { ...api({ proposals: [pageProposal('sent')] }), [`POST /sales/proposals/${PAGE_ID}/revise`]: (b: unknown) => { sent.push(b); return { data: { id: NEW_ID, status: 'draft', version: 2 } }; } } });
    await stubEditor(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator(`[data-revise-prop="${PAGE_ID}"]`).click();
    await page.waitForURL(editorUrl(NEW_ID));
    expect(sent).toEqual([{}]);
    await expect(page.locator('#propForm .prop-line')).toHaveCount(0);
  });

  test('when they can choose, the agreement waits: no Send proposal & agreement, and a note says why', async ({ page }) => {
    await installApp(page, { api: api({ proposals: [pageProposal('draft')], contracts: [draftAgreement] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('#chooseFirst')).toContainText('They choose first.');
    await expect(page.locator('#sendBothBtn')).toHaveCount(0);
    await expect(page.locator(`[data-send-proposal="${PAGE_ID}"]`)).toBeVisible();
  });

  test('a page with nothing to choose still sends with its agreement, as before', async ({ page }) => {
    const one = { ...PAGE, price: { ...PAGE.price, packages: [PAGE.price.packages[1]], addons: [] } };
    await installApp(page, { api: api({ proposals: [pageProposal('draft', one)], contracts: [draftAgreement] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('#sendBothBtn')).toBeVisible();
    await expect(page.locator('#chooseFirst')).toHaveCount(0);
  });

  // sales item 506: on a customer's record it opened at the very top left, over the menu
  const inTheMiddle = async (page: Page) => {
    await expect(dialog(page)).toBeVisible();
    const at = await dialog(page).evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom }; });
    expect(Math.abs(at.left - at.right), JSON.stringify(at)).toBeLessThanOrEqual(2);
    expect(Math.abs(at.top - at.bottom), JSON.stringify(at)).toBeLessThanOrEqual(2);
    expect(at.left).toBeGreaterThan(8);
    await expect(dialog(page).locator('.pp-design', { hasText: 'Studio color' })).toContainText('Your color across the top');
    await expect(dialog(page)).not.toContainText(/colour/i);
  };
  const openRecord = async (page: Page) => {
    const write = { step: 'proposal', done: ['enquiry'], state: 'todo', key: 'proposal:write', title: 'Write the proposal.', words: 'Start it from what they asked for.', button: { label: 'Write the proposal', act: 'write_proposal' }, after: [], note_stage: null, value_cents: 0 };
    const contact = { id: 'c1', name: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '' };
    await installApp(page, { api: { ...api({ next_job: write }),
      '/crm/record': { data: { identity: { contact_id: 'c1', deal_id: DEAL, client_id: null, customer_site_id: null, project_id: null }, header: { ...contact, person: 'Sam Lee', status: 'lead' }, highlights: {}, sections: { overview: false, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'deal', value: DEAL } } },
      '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
      '/sales/contacts/c1': { data: { contact, custom_fields: [], deals: [] } },
    } });
  };
  test('Start a proposal stands in the middle of the window, on the Pipeline and on a customer’s record', async ({ page }) => {
    await openRecord(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await inTheMiddle(page);
    await page.goto(`/crm.html?deal=${DEAL}`);
    await page.locator('#nxGo').click();
    await inTheMiddle(page);
  });

  // Sales item 531: the record reads your services before the box opens, with the button off meanwhile. A button that is off
  // loses the keyboard's place, so Escape left you at the top of the page.
  test('Escape in Start a proposal goes back to the button that opened it, on the record and on the Pipeline', async ({ page }) => {
    await openRecord(page);
    for (const [at, id] of [[`/crm.html?deal=${DEAL}`, '#nxGo'], [`/pipeline.html?deal=${DEAL}&dtab=billing`, '#addProp']]) {
      await page.goto(at);
      await page.locator(id).focus();
      await page.keyboard.press('Enter');
      await expect(dialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      await expect(page.locator(id)).toBeFocused();
    }
  });

  test('Start a proposal passes the accessibility checks', async ({ page }) => {
    await installApp(page, { api: api() });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await expect(dialog(page)).toBeVisible();
    const res = await new AxeBuilder({ page }).include('dialog.pp-start').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(res.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});
