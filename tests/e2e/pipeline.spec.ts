import { test, expect } from '@playwright/test';
import { installApp, onAsk, pressButton } from './helpers/app';
import { installIosFocusSemantics } from './helpers/ios-focus';

// Pipeline (redesign slice 3): a 3-way List · Board · Table display (persisted),
// the Table as a sortable list view whose rows open the SAME full-screen drawer,
// and the drawer's "Move stage" button stack replaced by the Path chevron bar —
// visually the record page's (crm.html) Path, advancing via the EXISTING stage
// POST, with the guidance strip rendering BOTH the tip AND the action (the
// pipeline.html:694 g.suggested_action → g.action fix, regression-pinned here).

const DEAL = '11111111-1111-4111-8111-111111111111';
const DEAL2 = '22222222-2222-4222-8222-222222222222';
const past = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
const pastDay = (d: number) => past(d).slice(0, 10);

const DEALS = { data: [
  { id: DEAL, title: 'Acme website', stage: 'proposal', source: 'manual', expected_value_cents: 500000, expected_close: '2026-08-01', contact_id: 'ct-1', converted_client_id: null, updated_at: past(1), next_step: 'Follow up call', next_step_at: pastDay(2), last_contacted_at: past(3), agreement_signed: false },
  { id: DEAL2, title: 'Beta rebrand', stage: 'lead', source: 'enquiry', expected_value_cents: 250000, expected_close: null, contact_id: 'ct-2', converted_client_id: null, updated_at: past(2), next_step: null, next_step_at: null, last_contacted_at: null, agreement_signed: false },
] };

const DEAL_DETAIL = { data: {
  deal: { id: DEAL, title: 'Acme website', stage: 'proposal', expected_value_cents: 500000, expected_close: '2026-08-01', next_step: 'Follow up call', next_step_at: pastDay(2), notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
  contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', notes: '' },
  proposals: [], contracts: [], events: [], timeline: [], invoices: [],
  last_contacted_at: past(3),
} };

const API = {
  '/sales/deals': DEALS,
  [`/sales/deals/${DEAL}`]: DEAL_DETAIL,
  [`/sales/deals/${DEAL}/tasks`]: { data: [] },
  '/sales/summary': { data: { total: 2, open: { count: 2, value_cents: 750000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [{ label: 'New lead', count: 1, value_cents: 250000 }, { label: 'Proposal sent', count: 1, value_cents: 500000 }], ar: {} } },
  '/sales/contacts': { data: [{ id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', updated_at: past(1) }, { id: 'ct-2', name: 'Dana Lee', email: 'dana@example.com', phone: '', company: 'Beta', updated_at: past(2) }] },
  '/sales/templates': { data: [] },
  '/sales/services': { data: [] },
  '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/identity': { data: { business_name: 'Test Studio' } },
};

const pinTable = (page: import('@playwright/test').Page) =>
  page.addInitScript(() => { try { if (!localStorage.getItem('dds-display:pipeline')) localStorage.setItem('dds-display:pipeline', 'table'); } catch { /* denied */ } });

test.describe('Pipeline table view', () => {
  test('renders sortable columns; the Contact column joins names client-side', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await expect(page.locator('#viewTable')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#table table')).toBeVisible();
    // columns per the spec
    for (const col of ['Deal', 'Contact', 'Stage', 'Value', 'Next step (due)', 'Last contacted']) {
      await expect(page.locator('#table thead')).toContainText(col);
    }
    // default sort: next-step due first (overdue on top), aria-sort set
    await expect(page.locator('#table th[aria-sort="ascending"]')).toContainText('Next step');
    await expect(page.locator('#table tbody tr').first()).toContainText('Acme website');
    // the contact name arrives from the cached /sales/contacts join
    await expect(page.locator('#table tbody tr').first()).toContainText('Sam Rivera');
    // overdue next step is highlighted; stage renders as the chip
    await expect(page.locator('#table .over').first()).toContainText('Overdue: Follow up call');   // item 65: its day has passed
    await expect(page.locator('#table .stage').first()).toContainText('Proposal sent');
    // sorting flips: Deal column, ascending → Acme first; descending → Beta first
    await page.locator('[data-tsort="title"]').click();
    await expect(page.locator('#table th[aria-sort="ascending"]')).toContainText('Deal');
    await page.locator('[data-tsort="title"]').click();
    await expect(page.locator('#table th[aria-sort="descending"]')).toContainText('Deal');
    await expect(page.locator('#table tbody tr').first()).toContainText('Beta rebrand');
    // the summary strip and stage filter chips survive alongside the table
    await expect(page.locator('#summary')).toContainText('Open');
    await expect(page.locator('#filters .chip').first()).toBeVisible();
  });

  test('the Contact column degrades to “—” when the contacts read fails — and the failure is not cached', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: API });
    // fail the join read: registered AFTER installApp so this route wins
    await page.route('**/functions/v1/presence/sales/contacts**', (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: 'plan-gated' }) }));
    await page.goto('/pipeline.html');
    await expect(page.locator('#table table')).toBeVisible();
    await expect(page.locator(`#table tr[data-id="${DEAL}"] td`).nth(2)).toHaveText('—');
    await expect(page.locator(`#table tr[data-id="${DEAL2}"] td`).nth(2)).toHaveText('—');
    // the failed read was NOT cached: heal the route — the next render retries
    await page.unroute('**/functions/v1/presence/sales/contacts**');
    await page.locator('[data-tsort="title"]').click();
    await expect(page.locator(`#table tr[data-id="${DEAL}"] td`).nth(2)).toHaveText('Sam Rivera');
    await expect(page.locator(`#table tr[data-id="${DEAL2}"] td`).nth(2)).toHaveText('Dana Lee');
  });

  test('a table row opens the full-screen deal drawer', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await page.locator(`#table tr[data-id="${DEAL}"]`).click();
    await expect(page.locator('#detailWrap')).toBeVisible();
    await expect(page.locator('#dtitle')).toContainText('Acme website');
    await expect(page.locator('#listWrap')).toBeHidden();
  });

  test('the 3-way display toggle persists in localStorage', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    // no stored choice → the Board (the default since the bold redesign, Nov 2026)
    await expect(page.locator('#viewBoard')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#board .col').first()).toBeVisible();
    await page.locator('#viewList').click();
    await expect(page.locator('#list .card').first()).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('dds-display:pipeline'))).toBe('list');
    await page.locator('#viewTable').click();
    await expect(page.locator('#table table')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('dds-display:pipeline'))).toBe('table');
    await page.goto('/pipeline.html');                         // reload — the choice sticks
    await expect(page.locator('#viewTable')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#table table')).toBeVisible();
    // Board still works from the same control
    await page.locator('#viewBoard').click();
    await expect(page.locator('#board .col').first()).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('dds-display:pipeline'))).toBe('board');
  });
});

// builder item 165: ↻ is in the page header; on a phone it waits behind the header's ⋯
async function tapRefresh(page: import('@playwright/test').Page) {
  if (!(await page.locator('#refreshBtn').isVisible()) && await page.locator('.dds-ph-dots').isVisible()) await page.locator('.dds-ph-dots').click();
  await page.locator('#refreshBtn').click();
}
// ── SS5: pipeline to the roster standard — the one page header (builder item 165), soft ↻ refresh,
// client-side search across title/company/contact (caret-safe: the input is
// static; only the list re-renders). Money meta uses the page's money0.
test.describe('SS5 roster standard (the page header + search + soft refresh)', () => {
  test('boots under the one page header: ONE h1, money meta — zero console errors', async ({ page }) => {
    await pinList(page);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await expect(page.getByRole('heading', { level: 1, name: 'Pipeline' })).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('header.dds-ph .dds-ph-ic[data-ic="pipeline"]')).toBeVisible();
    // 2 deals, $5,000 + $2,500 expected value
    await expect(page.locator('#lmeta')).toContainText('2 deals · $7,500 total · Updated just now');
    await expect(page.locator('#refreshBtn, .dds-ph-dots').locator('visible=true')).toHaveCount(1);   // ↻, or the header's ⋯ on a phone
    await expect(page.locator('#dealSearch')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('↻ soft refresh keeps the last good list and toasts on failure — never the error screen', async ({ page }) => {
    await pinList(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(2);
    // now the network sours — the soft refresh must NOT wipe the list
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'boom' }) }));
    await tapRefresh(page);
    await expect(page.locator('.dds-toast')).toContainText('Couldn’t refresh just now.');
    await expect(page.locator('#list .card')).toHaveCount(2);          // last good render kept
    await expect(page.locator('.dds-error')).toHaveCount(0);           // no error screen on soft
    // the network heals — the same button refreshes in place
    await page.unroute(/\/functions\/v1\/presence\/sales\/deals(\?|$)/);
    await tapRefresh(page);
    await expect(page.locator('#list .card')).toHaveCount(2);
  });

  test('search filters by title, contact name, and company — the input keeps focus and caret', async ({ page }) => {
    await pinList(page);
    const contacts = { data: [
      { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', updated_at: past(1) },
      { id: 'ct-2', name: 'Dana Lee', email: 'dana@example.com', phone: '', company: 'Northwind', updated_at: past(2) },
    ] };
    await installApp(page, { api: { ...API, '/sales/contacts': contacts } });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(2);
    const s = page.locator('#dealSearch');
    // by title
    await s.pressSequentially('acme');
    await expect(page.locator('#list .card')).toHaveCount(1);
    await expect(page.locator('#list .card')).toContainText('Acme website');
    await expect(page.locator('#lmeta')).toContainText('1 deal · $5,000 total');
    // the input survived every list re-render: same element, focused, caret at the end
    await expect(s).toBeFocused();
    expect(await s.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(4);
    // by CONTACT name (client-side join)
    await s.fill('');
    await s.pressSequentially('dana');
    await expect(page.locator('#list .card')).toHaveCount(1);
    await expect(page.locator('#list .card')).toContainText('Beta rebrand');
    // by COMPANY (only the contact record knows "Northwind")
    await s.fill('northwind');
    await expect(page.locator('#list .card')).toHaveCount(1);
    await expect(page.locator('#list .card')).toContainText('Beta rebrand');
    // no match → the honest "no match" state, never the starter empty state
    await s.fill('zzz-nothing');
    await expect(page.locator('#list')).toContainText('No deals match that.');
    await expect(page.locator('#list')).not.toContainText('No deals yet');
    // clearing restores the roster
    await s.fill('');
    await expect(page.locator('#list .card')).toHaveCount(2);
  });

  test('mobile/tablet: the page body never scrolls horizontally — wide views scroll in their own containers', { tag: '@layout' }, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch-viewport pin');
    await pinList(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(2);
    const noOverflow = () => page.evaluate(() => {
      const d = document.scrollingElement!;
      return d.scrollWidth <= d.clientWidth + 1;
    });
    expect(await noOverflow()).toBe(true);
    await page.locator('#viewBoard').click();
    await expect(page.locator('#board .col').first()).toBeVisible();
    expect(await noOverflow()).toBe(true);   // the board scrolls inside .board-scroll, not the page
    await page.locator('#viewTable').click();
    await expect(page.locator('#table table')).toBeVisible();
    expect(await noOverflow()).toBe(true);   // the table scrolls inside .tscroll, not the page
  });

  test('search narrows the table and the board too', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await expect(page.locator('#table tbody tr')).toHaveCount(2);
    await page.locator('#dealSearch').fill('beta');
    await expect(page.locator('#table tbody tr')).toHaveCount(1);
    await expect(page.locator('#table tbody tr')).toContainText('Beta rebrand');
    // board: the same query keeps filtering
    await page.locator('#viewBoard').click();
    await expect(page.locator('#board .col').first()).toBeVisible();
    await expect(page.locator('#board .bcard')).toHaveCount(1);
    await expect(page.locator('#board .bcard')).toContainText('Beta rebrand');
  });
});

// ── SS5: request-generation guards (REQ_SEQ/DET_SEQ) + honest boot retry.
test.describe('SS5 stale-race guards + boot retry', () => {
  test('a slow older roster response can never paint over a newer one (REQ_SEQ)', async ({ page }) => {
    await pinList(page);
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((r) => { releaseSlow = r; });
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, async (route) => {
      const stage = new URL(route.request().url()).searchParams.get('stage');
      if (stage === 'qualified') {          // the OLDER request — held until the newer one has rendered
        await slowGate;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DEALS) });
    });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(2);
    await page.locator('#filters .chip[data-stage="qualified"]').click();   // starts the held request
    await page.locator('#filters .chip[data-stage=""]').click();           // newer request, resolves NOW
    await expect(page.locator('#list .card')).toHaveCount(2);
    releaseSlow();                                                          // stale empty arrives late…
    await page.waitForTimeout(150);
    await expect(page.locator('#list .card')).toHaveCount(2);               // …and is discarded, not painted
    await expect(page.locator('#list')).not.toContainText('Nothing in');
  });

  test('a slow older deal-detail response can never paint over a newer drawer (DET_SEQ)', async ({ page }) => {
    await pinList(page);
    const DETAIL2 = JSON.parse(JSON.stringify(DEAL_DETAIL));
    DETAIL2.data.deal = { ...DETAIL2.data.deal, id: DEAL2, title: 'Beta rebrand', stage: 'lead' };
    DETAIL2.data.contact = { id: 'ct-2', name: 'Dana Lee', email: 'dana@example.com', phone: '', company: 'Beta', notes: '' };
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((r) => { releaseSlow = r; });
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL2}`]: DETAIL2, [`/sales/deals/${DEAL2}/tasks`]: { data: [] } } });
    await page.route(new RegExp(`/functions/v1/presence/sales/deals/${DEAL}(\\?|$)`), async (route) => {
      await slowGate;                        // the FIRST deal opened — its read hangs
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DEAL_DETAIL) });
    });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(2);
    // open the hung deal, then the other one — the second render must win
    await page.evaluate((id) => { (window as any).openDeal(id); return 0; }, DEAL);   // fire-and-forget: this read hangs
    await page.evaluate((id) => { (window as any).openDeal(id); return 0; }, DEAL2);
    await expect(page.locator('#dtitle')).toContainText('Beta rebrand');
    releaseSlow();                                                          // the stale Acme response lands late…
    await page.waitForTimeout(150);
    await expect(page.locator('#dtitle')).toContainText('Beta rebrand');    // …and is discarded
  });

  test('a failed boot renders honest trouble with a Try again that recovers in place', async ({ page }) => {
    await pinList(page);
    await installApp(page, { api: API });
    // a supabase stub whose getSession fails until the test heals it
    await page.route(/@supabase\/supabase-js|\/vendor\/supabase-js/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: `
        window.supabase = { createClient: function(){ return { auth: {
          getSession: async function(){ if (!window.__HEALED) throw new Error('boom'); return { data: { session: window.__E2E_SESSION || null } }; },
          getUser: async function(){ return { data: { user: (window.__E2E_SESSION||{}).user || null } }; },
          onAuthStateChange: function(){ return { data: { subscription: { unsubscribe: function(){} } } }; },
          signOut: async function(){ return { error: null }; },
        } }; } };` }));
    await page.goto('/pipeline.html');
    await expect(page.locator('#list')).toContainText('We couldn’t load your pipeline just now.');
    const retry = page.locator('#list .retry');
    await expect(retry).toContainText('Try again');
    await page.evaluate(() => { (window as any).__HEALED = 1; });
    await retry.click();                                                    // recovers IN PLACE — no navigation
    await expect(page.locator('#list .card')).toHaveCount(2);
    await expect(page.locator('#lmeta')).toContainText('2 deals');
  });
});

// ── SS5: board affordances — the .bc-move popup's full keyboard contract and
// the tablist-shaped rows downgraded to what they are (role=group + pressed).
const pinBoard = (page: import('@playwright/test').Page) =>
  page.addInitScript(() => { try { if (!localStorage.getItem('dds-display:pipeline')) localStorage.setItem('dds-display:pipeline', 'board'); } catch { /* denied */ } });
// a phone shows one board stage at a time (bold redesign): bring a stage up first
const showOnPhone = async (page: import('@playwright/test').Page, stage: string) => {
  if ((page.viewportSize()?.width || 0) <= 760) await page.locator(`[data-stab="${stage}"]`).click();
};
const showCardOnPhone = async (page: import('@playwright/test').Page, id: string) => {
  if ((page.viewportSize()?.width || 0) > 760) return;
  const stage = await page.locator(`#board .bcard[data-id="${id}"]`).getAttribute('data-stage');
  if (stage) await page.locator(`[data-stab="${stage}"]`).click();
};
// the board is the default since the bold redesign (Nov 2026): tests of the List pin it
const pinList = (page: import('@playwright/test').Page) =>
  page.addInitScript(() => { try { if (!localStorage.getItem('dds-display:pipeline')) localStorage.setItem('dds-display:pipeline', 'list'); } catch { /* denied */ } });

test.describe('SS5 board popup contract + group semantics', () => {
  test('the Move menu: opens focused, arrows walk it, Escape closes back to the invoker, outside click dismisses', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await showCardOnPhone(page, DEAL);
    const move = page.locator(`#board .bcard[data-id="${DEAL}"] .bc-move`);
    await move.click();
    const menu = page.locator('#board .bc-menu');
    await expect(menu).toBeVisible();
    await expect(move).toHaveAttribute('aria-expanded', 'true');
    // opening moves focus INTO the menu (keyboard users aren't stranded)
    const items = menu.locator('button');
    await expect(items.first()).toBeFocused();
    // arrows walk the options
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(items.first()).toBeFocused();
    // Escape closes and RETURNS focus to the invoker
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(move).toHaveAttribute('aria-expanded', 'false');
    await expect(move).toBeFocused();
    // outside click also dismisses (and resets the expanded state)
    await move.click();
    await expect(page.locator('#board .bc-menu')).toBeVisible();
    await page.locator('h1').click();
    await expect(page.locator('#board .bc-menu')).toHaveCount(0);
    await expect(move).toHaveAttribute('aria-expanded', 'false');
  });

  test('Move popup touch targets meet the 44px floor', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await showCardOnPhone(page, DEAL);
    const move = page.locator(`#board .bcard[data-id="${DEAL}"] .bc-move`);
    const mb = await move.boundingBox();
    expect(mb && mb.height).toBeGreaterThanOrEqual(44);
    await move.click();
    for (const it of await page.locator('#board .bc-menu button').all()) {
      const b = await it.boundingBox();
      expect(b && b.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('the filter row and the view toggle are role=group with aria-pressed — no fake tablists', async ({ page }) => {
    await pinList(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(2);
    await expect(page.locator('[role="tablist"]')).toHaveCount(0);
    await expect(page.locator('#filters')).toHaveAttribute('role', 'group');
    await expect(page.locator('.viewtog')).toHaveAttribute('role', 'group');
    await expect(page.locator('#viewList')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#viewTable')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#viewTable').click();
    await expect(page.locator('#viewTable')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#viewList')).toHaveAttribute('aria-pressed', 'false');
    // filter chips carry pressed-state too
    await expect(page.locator('#filters .chip[data-stage=""]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#filters .chip[data-stage="lead"]').click();
    await expect(page.locator('#filters .chip[data-stage="lead"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#filters .chip[data-stage=""]')).toHaveAttribute('aria-pressed', 'false');
  });
});

// ── SS5 item 4 (D1, pipeline half): a linkable ?stage= landing. The board hides
// won/lost, so analytics' "View won deals" needs a URL that provably renders
// them: ?stage=won lands in List with the Won chip pressed and values showing.
test.describe('SS5 ?stage=won landing (D1)', () => {
  const WON = '33333333-3333-4333-8333-333333333333';
  const WON_DEALS = { data: [
    { id: WON, title: 'Gamma launch', stage: 'won', source: 'manual', expected_value_cents: 999000, expected_close: null, contact_id: 'ct-1', converted_client_id: 'cl-9', updated_at: past(4), next_step: null, next_step_at: null, last_contacted_at: past(9), agreement_signed: true },
  ] };

  test('?stage=won renders the won List view: chip pressed, values + Won ✓ badges, stage sent to the API', async ({ page }) => {
    let sentStage = '';
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, (route) => {
      const stage = new URL(route.request().url()).searchParams.get('stage') || '';
      if (stage) sentStage = stage;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stage === 'won' ? WON_DEALS : DEALS) });
    });
    await page.goto('/pipeline.html?stage=won');
    await expect(page.locator('#viewList')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#filters .chip[data-stage="won"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#list .card')).toHaveCount(1);
    await expect(page.locator('#list .card .stage.won')).toContainText('Won ✓');
    await expect(page.locator('#list .card .val')).toContainText('$9,990');
    await expect(page.locator('#lmeta')).toContainText('1 deal · $9,990 total');
    expect(sentStage).toBe('won');
  });

  test('an empty won view is honest — never the "add your first deal" starter', async ({ page }) => {
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, (route) => {
      const stage = new URL(route.request().url()).searchParams.get('stage') || '';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stage === 'won' ? { data: [] } : DEALS) });
    });
    await page.goto('/pipeline.html?stage=won');
    await expect(page.locator('#list')).toContainText('No won deals yet');
    await expect(page.locator('#list')).toContainText('Deals you win show up here with their values.');
    await expect(page.locator('#list')).not.toContainText('No deals yet');
  });

  test('a persisted Board choice yields to the ?stage= landing without being overwritten', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, (route) => {
      const stage = new URL(route.request().url()).searchParams.get('stage') || '';
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stage === 'won' ? WON_DEALS : DEALS) });
    });
    await page.goto('/pipeline.html?stage=won');
    await expect(page.locator('#list .card')).toHaveCount(1);           // List rendered, not the board
    await expect(page.locator('#board')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('dds-display:pipeline'))).toBe('board');   // choice untouched
  });

  test('chip clicks keep the URL linkable, and closing a deal restores it', async ({ page }) => {
    await pinList(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await page.locator('#filters .chip[data-stage="proposal"]').click();
    await expect(page).toHaveURL(/\?stage=proposal$/);
    await page.locator(`#list [data-id="${DEAL}"]`).click();
    await expect(page.locator('#dtitle')).toContainText('Acme website');
    await page.locator('#closeD').click();
    await expect(page).toHaveURL(/\?stage=proposal$/);                  // the filter survives the round-trip
    await expect(page.locator('#filters .chip[data-stage="proposal"]')).toHaveAttribute('aria-pressed', 'true');
  });
});

// ── SS5 honest .lmeta math: the roster read asks for the server's real page cap
// (MAX_PAGE=100 — not the 25-row DEFAULT_PAGE the old bare read got clamped to),
// and when a FULL page comes back the meta stops claiming a "total" it can't
// prove (the server may hold more rows). Below the cap the exact complete-set
// wording is already pinned above (:133, :169, :387).
test.describe('SS5 honest meta (fetch cap + at-cap wording)', () => {
  test('the roster read requests limit=100, and a full page drops the "total" claim', async ({ page }) => {
    await pinList(page);
    let dealsUrl = '';
    // 100 rows = exactly the server cap; one fractional value pins money0's cents pair
    const capped = { data: Array.from({ length: 100 }, (_, i) => ({
      id: `dd-${String(i).padStart(3, '0')}`, title: `Deal ${i}`, stage: 'lead', source: 'manual',
      expected_value_cents: i === 0 ? 100050 : 100000, expected_close: null, contact_id: null,
      converted_client_id: null, updated_at: past(1), next_step: null, next_step_at: null,
      last_contacted_at: null, agreement_signed: false })) };
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, (route) => {
      dealsUrl = route.request().url();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(capped) });
    });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(100);
    // (a) the read asked for the server's MAX_PAGE — not the 25-row default
    expect(new URL(dealsUrl).searchParams.get('limit')).toBe('100');
    // (b) at the cap the meta scopes itself to what it actually has — never "total"
    //     99 × $1,000 + one $1,000.50 = $100,000.50 (the cents pair, never "$….5")
    await expect(page.locator('#lmeta')).toContainText('Latest 100 deals · $100,000.50');
    await expect(page.locator('#lmeta')).not.toContainText('total');
    // a search over a capped page stays scoped too ("N of the latest 100")
    await page.locator('#dealSearch').fill('Deal 1');   // Deal 1, Deal 10…19 → 11 matches
    await expect(page.locator('#list .card')).toHaveCount(11);
    await expect(page.locator('#lmeta')).toContainText('11 of the latest 100 deals · $11,000');
    await expect(page.locator('#lmeta')).not.toContainText('total');
  });

  // SS5 item 2: the Board renders ONLY open, unconverted deals — so in Board
  // view the meta must count and sum exactly those cards ("$X open", the sweep's
  // wording), never the won/lost rows the board deliberately hides. The
  // board-foot keeps explaining where the rest live; List restores the
  // full-fetched-set meta.
  test('Board view: the meta counts only the rendered open cards — "$X open"', async ({ page }) => {
    const mixed = { data: [
      ...DEALS.data,   // proposal $5,000 + lead $2,500 — the two open cards
      { id: '55555555-5555-4555-8555-555555555555', title: 'Gamma launch', stage: 'won', source: 'manual', expected_value_cents: 999000, expected_close: null, contact_id: 'ct-1', converted_client_id: 'cl-9', updated_at: past(4), next_step: null, next_step_at: null, last_contacted_at: past(9), agreement_signed: true },
      { id: '66666666-6666-4666-8666-666666666666', title: 'Delta site', stage: 'lost', source: 'manual', expected_value_cents: 100000, expected_close: null, contact_id: 'ct-2', converted_client_id: null, updated_at: past(5), next_step: null, next_step_at: null, last_contacted_at: past(20), agreement_signed: false },
    ] };
    await pinBoard(page);
    // item 121: the board asks for the open deals only (open=1) and takes the won and not-a-fit counts from the summary
    const summary = { data: { ...API['/sales/summary'].data, total: 4, win_rate: { pct: 50, won: 1, lost: 1 } } };
    await installApp(page, { api: { ...API, '/sales/deals': mixed, '/sales/summary': summary } });
    const asked: string[] = [];
    await page.route('**/functions/v1/presence/sales/deals?**', (route) => {
      const q = new URL(route.request().url()).searchParams; asked.push(q.toString());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(q.get('open') === '1' ? { data: mixed.data.filter((d) => d.stage !== 'won' && d.stage !== 'lost') } : mixed) });
    });
    await page.goto('/pipeline.html');
    await expect(page.locator('#board .bcard')).toHaveCount(2);
    expect(asked.some((q) => /(^|&)open=1(&|$)/.test(q))).toBe(true);
    // the meta reflects what the board shows: 2 open cards, $5,000 + $2,500
    await expect(page.locator('#lmeta')).toContainText('2 open deals · $7,500 open');
    await expect(page.locator('#lmeta')).not.toContainText('total');
    // the board-foot still explains the hidden outcomes
    await expect(page.locator('.board-foot')).toContainText('2 won or not-a-fit deals — see them in List view.');   // batch C: "closed" retired
    // switching to List restores the full-fetched-set semantics (item 1)
    await page.locator('#viewList').click();
    await expect(page.locator('#list .card')).toHaveCount(4);
    await expect(page.locator('#lmeta')).toContainText('4 deals · $18,490 total');
  });

  // SS5 item 3: creating a deal with a NEW contact invalidated only the Table's
  // CONTACT_NAME join — the search index (CONTACT_TEXT) kept the stale set, so
  // searching the new contact's company found nothing until a full reload.
  test('after creating a deal with a new contact, searching that company finds the deal', async ({ page }) => {
    await pinList(page);
    const DEAL3 = '44444444-4444-4444-8444-444444444444';
    const NEWDEAL = { id: DEAL3, title: 'Gamma site', stage: 'lead', source: 'manual', expected_value_cents: 0, expected_close: null, contact_id: 'ct-3', converted_client_id: null, updated_at: past(0), next_step: null, next_step_at: null, last_contacted_at: null, agreement_signed: false };
    const DETAIL3 = { data: {
      deal: { id: DEAL3, title: 'Gamma site', stage: 'lead', expected_value_cents: 0, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-3', converted_client_id: null, retainer: null },
      contact: { id: 'ct-3', name: 'Pat Field', email: 'pat@newco.com', phone: '', company: 'Newco', notes: '' },
      proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null,
    } };
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL3}`]: DETAIL3, [`/sales/deals/${DEAL3}/tasks`]: { data: [] } } });
    let created = false;   // flips when the new contact is POSTed — the fixtures grow with it
    await page.route(/\/functions\/v1\/presence\/sales\/contacts(\?|$)/, (route) => {
      if (route.request().method() === 'POST') {
        created = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'ct-3' } }) });
      }
      const base = [
        { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', updated_at: past(1) },
        { id: 'ct-2', name: 'Dana Lee', email: 'dana@example.com', phone: '', company: 'Beta', updated_at: past(2) },
      ];
      const contacts = created ? [{ id: 'ct-3', name: 'Pat Field', email: 'pat@newco.com', phone: '', company: 'Newco', updated_at: past(0) }, ...base] : base;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: contacts }) });
    });
    await page.route(/\/functions\/v1\/presence\/sales\/deals(\?|$)/, (route) => {
      if (route.request().method() === 'POST') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: DEAL3 } }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(created ? { data: [NEWDEAL, ...DEALS.data] } : DEALS) });
    });
    await page.goto('/pipeline.html');
    await expect(page.locator('#list .card')).toHaveCount(2);
    // prime the contact-search cache with the OLD contact set
    const s = page.locator('#dealSearch');
    await s.fill('acme');
    await expect(page.locator('#list .card')).toHaveCount(1);
    await s.fill('');
    await expect(page.locator('#list .card')).toHaveCount(2);
    // create a deal with a brand-new contact at a brand-new company
    await page.locator('#newDeal').click();
    await page.locator('#f-title').fill('Gamma site');
    await page.locator('#f-email').fill('pat@newco.com');
    await page.locator('#f-name').fill('Pat Field');
    await page.locator('#f-go').click();   // item 105: Save & New is the form's other submit
    await expect(page.locator('#dtitle')).toContainText('Gamma site');   // lands straight in the new deal
    await page.locator('#closeD').click();
    await expect(page.locator('#list .card')).toHaveCount(3);
    // the company search must find the new deal — the search cache was invalidated too
    await s.fill('newco');
    await expect(page.locator('#list .card')).toHaveCount(1);
    await expect(page.locator('#list .card')).toContainText('Gamma site');
    await expect(page.locator('#list')).not.toContainText('No deals match that.');
  });

  // SS5 item 4: the contacts join asked for limit=500, but the server's
  // clampLimit caps every read at MAX_PAGE=100 — code must never claim a
  // capacity the server refuses. Pin the honest request.
  test('the contacts-name join requests the 100 the server actually grants — never 500', async ({ page }) => {
    let contactsUrl = '';
    await pinTable(page);
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/contacts(\?|$)/, (route) => {
      contactsUrl = route.request().url();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(API['/sales/contacts']) });
    });
    await page.goto('/pipeline.html');
    await expect(page.locator(`#table tr[data-id="${DEAL}"] td`).nth(2)).toHaveText('Sam Rivera');
    expect(new URL(contactsUrl).searchParams.get('limit')).toBe('100');
  });
});

// ── SS5 polish: tab-out closes the Move menu (no zombie aria-expanded), and an
// OPEN-stage ?stage= landing respects a persisted Board choice — only won/lost
// (the outcomes the board can't show) force the List view.
test.describe('SS5 polish (menu focusout + open-stage landings)', () => {
  test('tabbing out of the Move menu closes it and resets aria-expanded', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await showCardOnPhone(page, DEAL);
    const move = page.locator(`#board .bcard[data-id="${DEAL}"] .bc-move`);
    await move.click();
    const items = page.locator('#board .bc-menu button');
    await expect(items.first()).toBeFocused();
    // walk the options (proposal → contract · qualified · lost) …
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(2)).toBeFocused();
    // … then Tab OUT to a real element outside the menu. Shift+Tab from the
    // first option lands on the invoker: focus demonstrably left the menu, so
    // the menu goes and aria-expanded resets.
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#board .bc-menu')).toHaveCount(0);
    await expect(move).toHaveAttribute('aria-expanded', 'false');
  });

  // Touch. This menu was the worst of the six null-relatedTarget sites: it does
  // not hide, it `menu.remove()`s — so on iOS the option was DESTROYED between
  // pointerdown and click and the tap landed on the card underneath (which
  // opens the deal). See tests/e2e/helpers/ios-focus.ts.
  test('touch: tapping a Move option actually moves the deal', { tag: '@touch' }, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'desktop-chromium', 'touch-only behaviour');
    await pinBoard(page);
    await installApp(page, { api: API });
    await installIosFocusSemantics(page);
    let moved: string | null = null;
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/stage`, (route) => {
      moved = JSON.parse(route.request().postData() || '{}').to;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto('/pipeline.html');
    await showCardOnPhone(page, DEAL);
    const move = page.locator(`#board .bcard[data-id="${DEAL}"] .bc-move`);
    await move.tap();
    const menu = page.locator('#board .bc-menu');
    await expect(menu).toBeVisible();
    await menu.locator('button[data-to="contract"]').tap();
    await expect.poll(() => moved).toBe('contract');
  });

  // The mobile focusout fix forfeits one case: focus leaving the DOCUMENT gives a
  // null relatedTarget, indistinguishable from an iOS tap, so the menu must not
  // close on it. On the board that case used to come from a forward Tab off the
  // last option (the menu was the last focusable thing). Since sales review item
  // 30 the board ends with the Won column, so that Tab now lands on "See won
  // deals" — a real element — and the menu closes the ordinary way.
  test('Tab off the last option moves on (to the column’s + Add a deal) and closes the menu', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'keyboard Tab order at one width');
    await pinBoard(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    const move = page.locator(`#board .bcard[data-id="${DEAL}"] .bc-move`);
    await move.click();
    const items = page.locator('#board .bc-menu button');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(2)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator(`#board .col:has(.bcard[data-id="${DEAL}"]) .col-addbtn`)).toBeFocused();
    await expect(page.locator('#board .bc-menu')).toHaveCount(0);
  });

  test('?stage=<open stage> keeps a persisted Board choice — only won/lost force List', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: API });
    await page.goto('/pipeline.html?stage=proposal');
    await expect(page.locator('#board .col').first()).toBeVisible();   // the board survives
    await expect(page.locator('#list .card')).toHaveCount(0);
    // switching to List applies the carried filter: the Proposal chip is pressed
    await page.locator('#viewList').click();
    await expect(page.locator('#filters .chip[data-stage="proposal"]')).toHaveAttribute('aria-pressed', 'true');
  });
});

// sales item 124: the studio's "what to do now" note for each stage (GET /sales/stages notes)
const STAGES_124 = { data: {
  labels: { lead: 'New lead', qualified: 'Qualified', proposal: 'Proposal sent', contract: 'Agreement out', won: 'Won', lost: 'Not a fit' }, custom: {},
  chances: { lead: 10, qualified: 25, proposal: 50, contract: 75, won: 100, lost: 0 },
  notes: { lead: 'Reply the same day.', qualified: 'Send the proposal while it is fresh.', proposal: 'Follow up two days after it goes out.\nAsk what they’d change.', contract: 'Check they’ve signed, and nudge them after two days.\nAsk for the deposit as soon as it is signed.', won: 'Send the welcome and the kickoff details.', lost: 'Note why it didn’t fit.' },
  notes_custom: { proposal: 'Follow up two days after it goes out.\nAsk what they’d change.' },
} };
test.describe('Deal drawer Path', () => {
  test('the Path chevron bar renders, with the stage’s “what to do now” note under it (item 124)', async ({ page }) => {
    await installApp(page, { api: { ...API, '/sales/stages': STAGES_124 } });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await expect(page.locator('#detailWrap')).toBeVisible();
    // four chevron steps: done ✓ · current · todo
    await expect(page.locator('#pathHost .pstep')).toHaveCount(4);
    await expect(page.locator('#pathHost .pstep.done')).toHaveCount(2);        // lead + qualified
    await expect(page.locator('#pathHost .pstep.current')).toContainText('Proposal sent');
    await expect(page.locator('#pathHost .pstep.done').first()).toContainText('✓');
    // ONLY the current step and the one legal back-target are interactive
    await expect(page.locator('#pathHost .pstep[aria-disabled="true"]')).toHaveCount(2); // lead (not a legal back-move) + contract (todo)
    await expect(page.locator('#pathHost .pstep.canback')).toHaveCount(1);     // qualified — the one BOARD_NEXT back-target
    // item 124: the studio's own note for the stage replaced the one-line tip strip
    const note = page.locator('#pathHost .stage-note');
    await expect(note.getByRole('heading', { name: 'What to do now' })).toBeVisible();
    await expect(note.locator('.sn-chip')).toHaveText('Proposal sent');
    await expect(note.locator('.sn-steps li')).toHaveText(['Follow up two days after it goes out.', 'Ask what they’d change.']);
    await expect(note.locator('.sn-foot')).toContainText('Your studio’s note for every deal at Proposal sent.');
    await expect(page.locator('#pathHost .path-guide')).toHaveCount(0);
    // forward is the brand "Mark stage complete" button (sentence case, Oct 2026 experience review)
    await expect(page.locator('#markComplete')).toContainText('Mark stage complete');
    // "Mark as not a fit" stays the separate quiet action, outside the Path (batch C: "lost" retired)
    await expect(page.locator('#markLost')).toContainText('Mark as not a fit');
  });

  test('the current chevron toggles the guidance; the back-target asks before moving', async ({ page }) => {
    await installApp(page, { api: { ...API, '/sales/stages': STAGES_124 } });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await expect(page.locator('#pathHost .stage-note')).toBeVisible();
    await page.locator('#pathHost .pstep.current').click();                    // toggle the note off
    await expect(page.locator('#pathHost .stage-note')).toHaveCount(0);
    await page.locator('#pathHost .pstep.current').click();                    // and back on
    await expect(page.locator('#pathHost .stage-note')).toBeVisible();
    await page.locator('#pathHost .pstep.canback').click();                    // one-back needs a confirm
    await expect(page.locator('#pathHost .path-confirm')).toContainText('Move this deal back to');
    await page.locator('#backNo').click();
    await expect(page.locator('#pathHost .path-confirm')).toHaveCount(0);
  });

  test('Mark stage complete advances via the existing stage POST', async ({ page }) => {
    let stagePost = '';
    await installApp(page, { api: API });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/stage`, async (route) => {
      stagePost = route.request().postData() || '';
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await page.locator('#markComplete').click();
    await expect(page.locator('.dds-toast')).toContainText('Moved to Agreement out');
    expect(JSON.parse(stagePost)).toEqual({ to: 'contract' });
  });

  test('embed mode still renders the drawer + Path with the list hidden', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto(`/pipeline.html?deal=${DEAL}&embed=1`);
    await expect(page.locator('#detailWrap')).toBeVisible();
    await expect(page.locator('#pathHost .pstep')).toHaveCount(4);
    await expect(page.locator('#listWrap')).toBeHidden();                      // html.dds-embed hides the list side
    await expect(page.locator('.backbar')).toBeHidden();                       // and the backbar
  });
});

// ── CRM deal page (ask 2): the deal's CONTACT is editable ────────────────────
// The real bug: a deal created with neither a name nor an email had contact_id
// null forever, so emailSalesDoc always returned false and contracts/proposals/
// invoices could never send themselves — with no way to fix it from the deal.
const DEAL3 = '33333333-3333-4333-8333-333333333333';
const CONTACTLESS = { data: {
  deal: { id: DEAL3, title: 'Nameless enquiry', stage: 'contract', expected_value_cents: 380000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: null, converted_client_id: null, retainer: null },
  contact: null,
  proposals: [], contracts: [{ id: 'k-1', title: 'Service agreement', status: 'draft', body: 'A complete agreement with no blanks left in it.', signer_name: null, signed_at: null, version: 1, terms_snapshot: null }],
  events: [], timeline: [], invoices: [], last_contacted_at: null,
} };
const CONTACT_API = { ...API, [`/sales/deals/${DEAL3}`]: CONTACTLESS, [`/sales/deals/${DEAL3}/tasks`]: { data: [] } };

test.describe('deal page — Contact block (ask 2)', () => {
  test('renders pre-filled for a deal that HAS a contact, and Save patches that contact', async ({ page }) => {
    let patched: { url: string; body: string } | null = null;
    await installApp(page, { api: CONTACT_API });
    await page.route('**/functions/v1/presence/sales/contacts/**', async (route) => {
      patched = { url: route.request().url(), body: route.request().postData() || '' };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'ct-1' } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    // pre-filled from data.contact — no hunting to crm.html to edit it
    await expect(page.locator('#ed-cname')).toHaveValue('Sam Rivera');
    await expect(page.locator('#ed-cemail')).toHaveValue('sam@example.com');
    await expect(page.locator('#ed-cphone')).toHaveValue('');
    await expect(page.locator('#ed-cnote')).toContainText('email themselves');
    await page.locator('#ed-cphone').fill('555-0101');
    await page.locator('#ed-save').click();
    await expect(page.locator('.dds-toast')).toContainText('Saved');
    expect(patched!.url).toContain('/sales/contacts/ct-1');
    expect(JSON.parse(patched!.body)).toEqual({ name: 'Sam Rivera', email: 'sam@example.com', phone: '555-0101' });
  });

  test('a CONTACTLESS deal gains a contact: create, then link it to the deal', async ({ page }) => {
    const calls: Array<{ path: string; method: string; body: string }> = [];
    await installApp(page, { api: CONTACT_API });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      const method = route.request().method();
      if (method !== 'GET') {
        calls.push({ path, method, body: route.request().postData() || '' });
        if (path === '/sales/contacts') return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'ct-new', name: 'Jo Vance', email: 'jo@example.com' } }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
      }
      return route.fallback();
    });
    await page.goto(`/pipeline.html?deal=${DEAL3}`);
    await expect(page.locator('#ed-cname')).toHaveValue('');
    await expect(page.locator('#ed-cnote')).toContainText('Add their email');
    await page.locator('#ed-cname').fill('Jo Vance');
    await page.locator('#ed-cemail').fill('jo@example.com');
    await page.locator('#ed-save').click();
    await expect(page.locator('.dds-toast')).toContainText('Saved');
    // two steps, in order: create the contact, then LINK it via the deal PATCH
    const create = calls.find((c) => c.path === '/sales/contacts' && c.method === 'POST');
    const link = calls.find((c) => c.path === `/sales/deals/${DEAL3}` && c.method === 'PATCH' && c.body.includes('contact_id'));
    expect(create).toBeTruthy();
    expect(JSON.parse(create!.body)).toMatchObject({ name: 'Jo Vance', email: 'jo@example.com' });
    expect(link).toBeTruthy();
    expect(JSON.parse(link!.body).contact_id).toBe('ct-new');
    expect(calls.indexOf(create!)).toBeLessThan(calls.indexOf(link!));
  });

  // Saving a contactless deal is TWO calls — create the contact, then link it.
  // If the link fails, the contact already exists; a plain retry used to POST a
  // second one. Server dedupe keys on (site, email) only, so an email-bearing
  // contact self-heals but a NAME-ONLY contact duplicated on every retry.
  test('a failed LINK doesn’t leave a duplicate contact behind on retry', async ({ page }) => {
    const creates: string[] = [];
    let linkFails = true;
    await installApp(page, { api: CONTACT_API });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      const method = route.request().method();
      if (method === 'GET') return route.fallback();
      if (path === '/sales/contacts' && method === 'POST') {
        creates.push(route.request().postData() || '');
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'ct-new', name: 'Jo Vance' } }) });
      }
      if (path === `/sales/deals/${DEAL3}` && method === 'PATCH' && (route.request().postData() || '').includes('contact_id')) {
        if (linkFails) { linkFails = false; return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ message: 'That didn’t go through.' }) }); }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL3}`);
    await page.locator('#ed-cname').fill('Jo Vance');            // NAME ONLY — no email to dedupe on
    await page.locator('#ed-save').click();
    await expect(page.locator('.dds-toast').last()).toContainText('didn’t go through');
    expect(creates).toHaveLength(1);
    // retry the identical save — the contact from the first attempt is REUSED
    await page.locator('#ed-save').click();
    await expect(page.locator('.dds-toast').last()).toContainText('Saved');
    expect(creates).toHaveLength(1);
  });

  // The server's (site, email) dedupe hands back SOMEBODY ELSE's contact row and
  // links it — discarding the name and phone that were just typed. The edit path
  // already refuses this with a 409; the create path must at least say so.
  test('an email that already belongs to someone else says whose — never a silent swap', async ({ page }) => {
    await installApp(page, { api: CONTACT_API });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      if (route.request().method() === 'GET') return route.fallback();
      if (path === '/sales/contacts') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'ct-2', name: 'Dana Lee', email: 'dana@example.com', phone: '555-0000' }, deduped: true }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL3}`);
    await page.locator('#ed-cname').fill('Jo Vance');
    await page.locator('#ed-cemail').fill('dana@example.com');   // already Dana Lee's
    await page.locator('#ed-save').click();
    const toast = page.locator('.dds-toast').last();
    await expect(toast).toContainText('dana@example.com');
    await expect(toast).toContainText('Dana Lee');
    await expect(toast).toContainText('Jo Vance');               // …and that the typed name was NOT kept
  });

  test('a phone with no name or email is refused with a plain reason (never a silent no-op)', async ({ page }) => {
    await installApp(page, { api: CONTACT_API });
    await page.goto(`/pipeline.html?deal=${DEAL3}`);
    await page.locator('#ed-cphone').fill('555-0199');
    await page.locator('#ed-save').click();
    await expect(page.locator('.dds-toast')).toContainText('needs a name or an email');
  });

  test('sending with NO client email says exactly why, and points at the fix', async ({ page }) => {
    await installApp(page, { api: CONTACT_API });
    await page.route(`**/functions/v1/presence/sales/contracts/k-1/send`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'https://example.test/sign/abc', emailed: false }) }));
    await onAsk(page, () => true);   // sales item 266: a first send asks who it goes to
    await page.goto(`/pipeline.html?deal=${DEAL3}&dtab=billing`);
    await page.locator('[data-send-contract="k-1"]').first().click();
    const toast = page.locator('.dds-toast');
    await expect(toast).toContainText('there’s no client email on this deal, so nothing was sent');
    await expect(toast).toContainText('Add their email in Details');
  });
});

// ── CRM deal page (ask 3): the to-do box knows what stage the deal is at ─────
test.describe('deal page — stage-aware to-do presets (ask 3)', () => {
  test('the dropdown offers THIS stage’s to-dos and fills the still-editable input', async ({ page }) => {
    let posted = '';
    await installApp(page, { api: API });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/tasks`, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posted = route.request().postData() || '';
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'tk-1' } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL}`);                            // DEAL is at stage 'proposal'
    const pick = page.locator('#dt-preset');
    await expect(pick).toBeVisible();
    await expect(pick.locator('option')).toContainText([
      'Pick a to-do for this stage…', 'Follow up on the proposal', 'Answer their questions', 'Send the agreement once they say yes', 'Something else…',
    ]);
    // picking a preset FILLS the input — it does not post on its own
    await pick.selectOption({ label: 'Follow up on the proposal' });
    await expect(page.locator('#dt-title')).toHaveValue('Follow up on the proposal');
    expect(posted).toBe('');
    // …and it stays editable before Add
    await page.locator('#dt-title').fill('Follow up on the proposal — call, not email');
    await page.locator('#dt-add').click();
    await expect.poll(() => posted).not.toBe('');
    expect(JSON.parse(posted).title).toBe('Follow up on the proposal — call, not email');
    // "Something else…" hands back to a blank free-text box
    await pick.selectOption('__custom__');
    await expect(page.locator('#dt-title')).toHaveValue('');
  });

  test('a lead-stage deal is offered the LEAD to-dos, not the proposal ones', async ({ page }) => {
    const LEAD_DETAIL = { data: { ...DEAL_DETAIL.data, deal: { ...DEAL_DETAIL.data.deal, id: DEAL2, stage: 'lead' } } };
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL2}`]: LEAD_DETAIL, [`/sales/deals/${DEAL2}/tasks`]: { data: [] } } });
    await page.goto(`/pipeline.html?deal=${DEAL2}`);
    await expect(page.locator('#dt-preset option')).toContainText(['Pick a to-do for this stage…', 'Call them', 'Send an intro email', 'Book a discovery call', 'Look at their current site', 'Something else…']);
  });
});

// ── CRM deal page (ask 1): the services catalog seeds itself ─────────────────
// The proposal line-item DROPDOWN already existed — it was hidden only because
// the catalog was empty (hasCat false). NOTE: the shared API fixture stubs
// '/sales/services' as { data: [] }, which now renders the starter rows; that is
// deliberate and is exactly what these cases assert.
const STARTER = [
  ['Website — Template build', '1500'],
  ['Website — Custom + Photography', '3800'],
  ['Growth Partnership (monthly)', '400'],
  ['Site audit — Starter Audit', '99'],
  ['Site audit — Digital Health Check', '499'],
  ['Site audit — Competitive Intelligence', '899'],
] as const;

// builder item 165: "Manage services" is in the page header; on a phone it waits behind the header's ⋯
async function openServices(page: import('@playwright/test').Page) {
  if (await page.locator('.dds-ph-dots').isVisible()) await page.locator('.dds-ph-dots').click();
  await page.locator('#mngServicesTop').click();
}
test.describe('services catalog — starter list (ask 1)', () => {
  test('“Manage services” is reachable from the page header, not just inside a deal', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/pipeline.html');
    await expect(page.locator('#mngServicesTop, .dds-ph-dots').locator('visible=true')).toHaveCount(1);   // the button, or the header's ⋯ on a phone
    await openServices(page);
    await expect(page.locator('#svcDlg')).toBeVisible();
  });

  test('an EMPTY catalog opens pre-filled with the studio’s own prices — and writes nothing until Save', async ({ page }) => {
    let puts = 0;
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/sales/services', async (route) => {
      if (route.request().method() === 'PUT') { puts++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
    });
    await page.goto('/pipeline.html');
    await openServices(page);
    await expect(page.locator('#svcStarterNote')).toContainText('Starting points from your pricing page');
    await expect(page.locator('#svcRows .svc-row')).toHaveCount(STARTER.length);
    for (const [i, [name, price]] of STARTER.entries()) {
      await expect(page.locator('#svcRows .svc-row').nth(i).locator('.svc-name')).toHaveValue(name);
      await expect(page.locator('#svcRows .svc-row').nth(i).locator('.svc-price')).toHaveValue(price);
    }
    // merely LOOKING at them persists nothing
    expect(puts).toBe(0);
    await page.locator('#svcCancel').click();
    expect(puts).toBe(0);
  });

  test('the starter rows are editable and deletable, and Save sends exactly what’s on screen', async ({ page }) => {
    let body = '';
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/sales/services', async (route) => {
      if (route.request().method() === 'PUT') { body = route.request().postData() || ''; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
    });
    await page.goto('/pipeline.html');
    await openServices(page);
    await page.locator('#svcRows .svc-row').nth(0).locator('.svc-price').fill('1750');   // his price, not ours
    await page.locator('#svcRows .svc-row').nth(5).locator('.svc-del').click();          // drop one he doesn't sell
    await page.locator('#svcSave').click();
    await expect.poll(() => body).not.toBe('');
    const sent = JSON.parse(body).services;
    expect(sent).toHaveLength(5);
    expect(sent[0]).toEqual({ name: 'Website — Template build', price_cents: 175000 });
    expect(sent[2]).toEqual({ name: 'Growth Partnership (monthly)', price_cents: 40000 });
    expect(sent.some((s: { name: string }) => s.name.includes('Competitive Intelligence'))).toBe(false);
  });

  test('a catalog that already has services is shown as-is — no starter note, no seeding', async ({ page }) => {
    await installApp(page, { api: { ...API, '/sales/services': { data: [{ name: 'Logo refresh', price_cents: 60000 }] } } });
    await page.goto('/pipeline.html');
    await openServices(page);
    await expect(page.locator('#svcRows .svc-row')).toHaveCount(1);
    await expect(page.locator('#svcRows .svc-name').first()).toHaveValue('Logo refresh');
    await expect(page.locator('#svcStarterNote')).toHaveCount(0);
  });

  // The editor no longer opens on one blank row, so a late autofocus is a real
  // input bug, not a test flake: an operator with six pre-filled rows in front of
  // them clicks a PRICE, starts typing, and a focus() firing 20ms after the paint
  // redirects those keystrokes into the first name field ("1750Website — …").
  test('a PRE-FILLED editor never steals the caret — the operator’s first click wins', async ({ page }) => {
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/sales/services', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }));
    await page.goto('/pipeline.html');
    await openServices(page);
    await expect(page.locator('#svcRows .svc-row').first()).toBeVisible();
    await page.waitForTimeout(200);                                   // well past the old 20ms focus()
    // nothing inside the seeded editor may have grabbed the caret
    await expect(page.locator('#svcRows .svc-name').first()).not.toBeFocused();
    // …so a click on a price owns it, and the keystrokes land in the price
    const price = page.locator('#svcRows .svc-row').nth(0).locator('.svc-price');
    await price.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('1750');
    await expect(page.locator('#svcRows .svc-row').nth(0).locator('.svc-name')).toHaveValue(STARTER[0][0]);
    await expect(price).toHaveValue('1750');
  });

  // …but a genuinely blank row is still one keystroke away from typing: an
  // editor that opens on a nameless row takes the caret straight away.
  test('an editor that opens BLANK still takes the caret', async ({ page }) => {
    await installApp(page, { api: { ...API, '/sales/services': { data: [{ name: '', price_cents: 0 }] } } });
    await page.goto('/pipeline.html');
    await openServices(page);
    await expect(page.locator('#svcRows .svc-row')).toHaveCount(1);
    await expect(page.locator('#svcRows .svc-name').first()).toHaveValue('');
    await expect(page.locator('#svcRows .svc-name').first()).toBeFocused();
  });

  test('"Add a service" focuses the row it just added', async ({ page }) => {
    await installApp(page, { api: { ...API, '/sales/services': { data: [{ name: 'Logo refresh', price_cents: 60000 }] } } });
    await page.goto('/pipeline.html');
    await openServices(page);
    await expect(page.locator('#svcRows .svc-row')).toHaveCount(1);
    await page.locator('#svcAdd').click();
    await expect(page.locator('#svcRows .svc-name').nth(1)).toBeFocused();
  });
});

// NOTE (Oct 2026 review): the deal page groups its sections under Overview ·
// Billing · Activity tabs; every id/data-* hook below is unchanged, but the
// proposal / agreement / invoice / convert controls live on the Billing tab, so
// the tests that act on them open the deal at `&dtab=billing` (the deep link the
// page's own openers use). Hidden-tab content still exists in the DOM.
// ── CRM deal page (ask 4): the studio's real agreement is the default ────────
test.describe('agreement form — the studio’s standard contract (ask 4)', () => {
  test('an empty agreement form opens with the real 19-section agreement, placeholders FILLED', async ({ page }) => {
    await installApp(page, { api: API });                                      // '/sales/templates': { data: [] } → no saved templates
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addCon').click();
    const body = page.locator('#conForm textarea');
    await expect(body).toBeVisible();
    await expect.poll(async () => (await body.inputValue()).length, { timeout: 7000 }).toBeGreaterThan(10000);
    const text = await body.inputValue();
    expect(text).toContain('Project Agreement & Scope of Work');
    expect(text).toContain('19. ENTIRE AGREEMENT');
    expect(text).not.toContain('SAMPLE');
    // the placeholders are RESOLVED — a client must never receive a raw token
    expect(text).not.toMatch(/\{\{/);
    expect(text).toContain('Test Studio');                                     // {{studio_name}} ← /identity
    // ONE legal seller, everywhere: this tenant is "Test Studio", so the
    // letterhead, the operative parties clause and the signature block must all
    // name THEM — a contract that binds a company the client never dealt with is
    // not a contract they can sign.
    expect(text.split('\n')[0]).toBe('TEST STUDIO');                           // letterhead ← {{studio_name_upper}}
    expect(text).toContain('entered into between Test Studio ("Studio")');     // the operative parties clause
    expect(text).toMatch(/\nTest Studio +\[Client Name \/ Title\]/);           // the signature block
    expect(text).not.toMatch(/Davis Digital Studio/i);                         // …and never anyone else's name
    expect(text).not.toContain('Eric Davis');                                  // nor anyone else's PERSON
    expect(text).toContain('Acme');                                            // {{client_company}} ← the contact
    expect(text).toMatch(/\nProject: +the project\n/);                         // {{deal_title}}: no proposal names the work for them yet (sales item 488)
    expect(text).not.toContain('Acme website');                                // the deal's title is the studio's own name for it
    expect(text).toContain('$5,000');                                          // {{deal_value}}
    expect(text).toContain('$2,500');                                          // 50/50 deposit + balance
    // the title is prefilled too, and everything stays editable
    await expect(page.locator('#conForm input').first()).toHaveValue('Service agreement — Sam Rivera');
    await expect(body).toBeEditable();
  });

  test('a SAVED agreement template wins over the built-in default', async ({ page }) => {
    const saved = { data: [{ id: 'tpl-1', kind: 'contract', name: 'My agreement', title: 'My agreement', line_items: [], updated_at: past(1) }] };
    await installApp(page, { api: { ...API, '/sales/templates': saved } });
    await page.route('**/functions/v1/presence/sales/templates?with_body=contract*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ id: 'tpl-1', name: 'My agreement', title: 'My agreement', body: 'MY OWN WORDING for {{client_company}} — {{deal_value}}.' }] }) }));
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addCon').click();
    const body = page.locator('#conForm textarea');
    await expect.poll(async () => await body.inputValue(), { timeout: 7000 }).toContain('MY OWN WORDING');
    const text = await body.inputValue();
    expect(text).toBe('MY OWN WORDING for Acme — $5,000.');                     // his tokens filled too
    expect(text).not.toContain('DAVIS DIGITAL STUDIO');                         // the built-in default stood aside
  });

  test('a deal with no value and no contact degrades readably — no {{tokens}}, no misleading $0', async ({ page }) => {
    const BARE = { data: { ...CONTACTLESS.data, deal: { ...CONTACTLESS.data.deal, expected_value_cents: 0, title: '' }, contracts: [] } };
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL3}`]: BARE, [`/sales/deals/${DEAL3}/tasks`]: { data: [] } } });
    await page.goto(`/pipeline.html?deal=${DEAL3}&dtab=billing`);
    await page.locator('#addCon').click();
    const body = page.locator('#conForm textarea');
    await expect.poll(async () => (await body.inputValue()).length, { timeout: 7000 }).toBeGreaterThan(10000);
    const text = await body.inputValue();
    expect(text).not.toMatch(/\{\{/);
    expect(text).toContain('[project fee]');
    expect(text).toContain('[50% deposit]');
    expect(text).toContain('[50% balance]');
    expect(text).toContain('the client');
    expect(text).toContain('the project');
    expect(text).not.toMatch(/\$0(?!\d)/);                                      // never a made-up price
  });
});

// ── Removing an unsent draft (Eric's duplicate $3,200 proposal) ─────────────
// Two drafts of the same proposal landed on one deal and there was no way to
// take either off. The rule is the server's: only a never-sent DRAFT goes, and
// it goes softly. The deal page must offer Delete on exactly those rows — a
// sent proposal or a signed agreement is a record and shows no control at all,
// so the page can never ask for something the API would refuse.
const DEAL4 = '44444444-4444-4444-8444-444444444444';
const DRAFTS = { data: {
  deal: { id: DEAL4, title: 'Larkspur', stage: 'proposal', expected_value_cents: 320000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
  contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', notes: '' },
  proposals: [
    { id: 'p-dup', title: 'Website build', status: 'draft', version: 1, line_items: [{ label: 'Build', qty: 1, unit_cents: 320000 }], first_viewed_at: null, expires_at: null },
    { id: 'p-sent', title: 'Website build', status: 'sent', version: 1, line_items: [{ label: 'Build', qty: 1, unit_cents: 320000 }], first_viewed_at: null, expires_at: null },
  ],
  contracts: [
    { id: 'k-draft', title: 'Service agreement', status: 'draft', signer_name: null, signed_at: null, version: 1, terms_snapshot: null },
    { id: 'k-signed', title: 'Service agreement', status: 'signed', signer_name: 'Sam Rivera', signed_at: past(2), version: 1, terms_snapshot: null },
  ],
  events: [], timeline: [], invoices: [], last_contacted_at: null,
} };
const DRAFT_API = { ...API, [`/sales/deals/${DEAL4}`]: DRAFTS, [`/sales/deals/${DEAL4}/tasks`]: { data: [] } };

const rowFor = (page: import('@playwright/test').Page, sel: string) => page.locator(`#detailInner .lr:has(${sel})`);

test.describe('deal page — remove an unsent draft', () => {
  test('a DRAFT proposal offers Delete and removes on confirm; a SENT one offers nothing', async ({ page }) => {
    const calls: Array<{ path: string; method: string }> = [];
    await installApp(page, { api: DRAFT_API });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      if (route.request().method() === 'GET') return route.fallback();
      calls.push({ path, method: route.request().method() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL4}&dtab=billing`);

    // the draft row carries a Delete; the sent row carries none
    await expect(page.locator('[data-del-prop="p-dup"]')).toBeVisible();
    await expect(page.locator('[data-del-prop="p-sent"]')).toHaveCount(0);
    // …and the sent row's own controls are still there, so this is a targeted absence
    await expect(page.locator('[data-link-proposal="p-sent"]')).toBeVisible();
    await expect(rowFor(page, '[data-link-proposal="p-sent"]')).not.toContainText('Delete');

    // destructive → confirm first; dismissing does nothing at all
    await onAsk(page, () => false);
    await page.locator('[data-del-prop="p-dup"]').click();
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);

    // accepting sends the DELETE, then re-renders the deal and says so plainly
    await onAsk(page, () => true);
    await page.locator('[data-del-prop="p-dup"]').click();
    await expect(page.locator('.dds-toast')).toContainText('Draft removed');
    expect(calls).toContainEqual({ path: '/sales/proposals/p-dup', method: 'DELETE' });
  });

  test('a DRAFT agreement offers Delete; a SIGNED one never does', async ({ page }) => {
    const calls: Array<{ path: string; method: string }> = [];
    await installApp(page, { api: DRAFT_API });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      if (route.request().method() === 'GET') return route.fallback();
      calls.push({ path, method: route.request().method() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL4}&dtab=billing`);

    await expect(page.locator('[data-del-con="k-draft"]')).toBeVisible();
    await expect(page.locator('[data-del-con="k-signed"]')).toHaveCount(0);
    // the signed row still shows its evidence — nothing about it became removable
    await expect(rowFor(page, '[data-doc-con="k-signed"]')).toContainText('Signed');
    await expect(rowFor(page, '[data-doc-con="k-signed"]')).not.toContainText('Delete');

    await onAsk(page, () => true);
    await page.locator('[data-del-con="k-draft"]').click();
    await expect(page.locator('.dds-toast')).toContainText('Draft removed');
    expect(calls).toContainEqual({ path: '/sales/contracts/k-draft', method: 'DELETE' });
  });

  test('a server refusal is surfaced honestly, and the row stays', async ({ page }) => {
    await installApp(page, { api: DRAFT_API });
    await page.route('**/functions/v1/presence/sales/proposals/**', async (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'already_sent', message: 'This was already sent — it stays on the record.' }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL4}&dtab=billing`);
    await onAsk(page, () => true);
    await page.locator('[data-del-prop="p-dup"]').click();
    await expect(page.locator('.dds-toast')).toContainText('already sent');
    await expect(page.locator('[data-del-prop="p-dup"]')).toBeVisible();        // still there to try again
  });
});

// ── An agreement PER PACKAGE ────────────────────────────────────────────────
// The old single template hardcoded "Package: Custom + Photography" on its cover
// and carried that package's what's-included list, so every deal — Growth or not
// — got that document. pipeline.html now ships one agreement per package with
// the scope of work INSIDE it (cover → scope → legal terms: one document, one
// signature), and the form asks which package before it seeds anything.
const DEAL5 = '55555555-5555-4555-8555-555555555555';
const GROWTH_DEAL = { data: {
  deal: { id: DEAL5, title: 'Larkspur website', stage: 'contract', expected_value_cents: 640000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
  contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Larkspur Wine Bar', notes: '' },
  proposals: [], contracts: [], events: [], timeline: [], invoices: [], last_contacted_at: null,
} };
const PKG_API = { ...API, [`/sales/deals/${DEAL5}`]: GROWTH_DEAL, [`/sales/deals/${DEAL5}/tasks`]: { data: [] } };
const conBody = (page: import('@playwright/test').Page) => page.locator('#conForm textarea');
const seeded = async (page: import('@playwright/test').Page) => {
  await expect.poll(async () => (await conBody(page).inputValue()).length, { timeout: 7000 }).toBeGreaterThan(10000);
  return conBody(page).inputValue();
};

test.describe('agreement — one per package', () => {
  test('the form asks which package, defaults to the first, and seeds Growth with the deal’s fees', async ({ page }) => {
    await installApp(page, { api: PKG_API });
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();

    // the chooser offers every shipped package, in order, and defaults sensibly
    const pick = page.locator('#conPkg');
    await expect(pick).toBeVisible();
    await expect(pick.locator('option')).toHaveText(['Growth', 'Custom + Photography', 'Template build']);
    await expect(pick).toHaveValue('growth');

    const text = await seeded(page);
    // the cover names THIS package — never another one's
    expect(text).toContain('Package:        Growth');
    expect(text).not.toContain('Custom + Photography');
    // the scope of work is IN the agreement, ahead of the legal terms
    expect(text).toContain('SCOPE OF WORK — GROWTH PACKAGE');
    for (const h of ['1. THE PACKAGE', '4. WHAT IS NOT INCLUDED', '11. SCOPE ACKNOWLEDGMENT']) expect(text).toContain(`\n${h}\n`);
    expect(text.indexOf('SCOPE OF WORK — GROWTH PACKAGE')).toBeLessThan(text.indexOf('\nPROJECT AGREEMENT\n'));
    expect(text).toContain('19. ENTIRE AGREEMENT');
    // the fee lines are FILLED from the deal — $6,400 split 50/50
    expect(text).not.toMatch(/\{\{/);
    expect(text).toContain('Growth package, one time project fee                    $6,400');
    expect(text).toContain('Deposit due at signing, 50 percent                      $3,200');
    expect(text).toContain('Balance due at launch, 50 percent                       $3,200');
    expect(text).toContain('Larkspur Wine Bar');                                  // {{client_company}}
    expect(text.split('\n')[0]).toBe('TEST STUDIO');                             // one legal seller, still
    // the fill-in blanks survive into the box so he can complete them
    expect(text).toContain('[LIST THE FIVE CORE PAGES]');
    await expect(conBody(page)).toBeEditable();
  });

  test('choosing Custom + Photography swaps to that agreement, scope and all', async ({ page }) => {
    await installApp(page, { api: PKG_API });
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();
    await seeded(page);
    await page.locator('#conPkg').selectOption('custom_photography');
    await expect(page.locator('.dds-toast')).toContainText('Custom + Photography agreement loaded');
    const text = await conBody(page).inputValue();
    expect(text).toContain('Package:        Custom + Photography');
    expect(text).toContain('Art-directed photography direction');                // its own what's-included list
    expect(text).toContain('SCOPE OF WORK — CUSTOM + PHOTOGRAPHY PACKAGE');      // its own scope now, same 11-section skeleton
    // the docx's crisp line: photography DIRECTION is bought — the SHOOT is not
    expect(text).toContain('This scope covers photography direction: the art direction and the shot list. It does not include the shoot itself.');
    expect(text).not.toContain('SCOPE OF WORK — GROWTH PACKAGE');                // …and none of Growth's scope
    expect(text).not.toContain('[LIST THE FIVE CORE PAGES]');
    expect(text).not.toMatch(/\{\{/);
    expect(text).toContain('$6,400');
    expect(text).toContain('Custom + Photography package, one time project fee      $6,400');   // money flows through the tokens
  });

  test('choosing Template build seeds the published tier — SEO stays a bracketed option, never a promise', async ({ page }) => {
    await installApp(page, { api: PKG_API });
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();
    await seeded(page);
    await page.locator('#conPkg').selectOption('template_build');
    await expect(page.locator('.dds-toast')).toContainText('Template build agreement loaded');
    const text = await conBody(page).inputValue();
    expect(text).toContain('Package:        Template build');
    expect(text).toContain('SCOPE OF WORK — TEMPLATE BUILD PACKAGE');
    expect(text).toContain('One revision round');                                // the published tier: 1 round, not Growth's 2
    // the $800 SEO add-on decision is still open with Eric — only the bracketed block may mention strategy work
    expect(text).toContain('[OPTIONAL SEO STRATEGY ADD-ON');
    expect(text).not.toContain('SEMrush');                                       // Growth-only research never leaks in
    expect(text).not.toContain('Art-directed photography');                      // nor Custom + Photography's promise
    expect(text).not.toMatch(/\{\{/);
    expect(text).toContain('Template build package, one time project fee            $6,400');
  });

  test('the legal terms are byte-identical whichever package is chosen', async ({ page }) => {
    await installApp(page, { api: PKG_API });
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();
    const growth = await seeded(page);
    await page.locator('#conPkg').selectOption('custom_photography');
    const custom = await conBody(page).inputValue();
    const legalOf = (t: string) => t.slice(t.indexOf('\nPROJECT AGREEMENT\n\n'));
    expect(legalOf(growth).length).toBeGreaterThan(10000);
    expect(legalOf(growth)).toBe(legalOf(custom));                               // one shared const, not two copies
  });

  test('switching away from words HE typed asks first; declining keeps them', async ({ page }) => {
    await installApp(page, { api: PKG_API });
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();
    await seeded(page);
    await conBody(page).fill('MY OWN WORDING, typed by hand.');
    let asked = '';
    await onAsk(page, (q) => { asked = q; return false; });
    await page.locator('#conPkg').selectOption('custom_photography');
    await expect(page.locator('#conPkg')).toHaveValue('growth');                 // …and the select snapped back
    await expect(conBody(page)).toHaveValue('MY OWN WORDING, typed by hand.');   // untouched
    expect(asked).toContain('Custom + Photography');
  });
});

// ── The unfilled-blanks guard ───────────────────────────────────────────────
// The Growth skeleton ships 26 [BRACKETED] fill-in points. A client must never
// receive "[LIST THE FIVE CORE PAGES]" — but a half-filled draft sent to himself
// is legitimate, so this warns and lets him through, never blocks.
test.describe('agreement — the unfilled-blanks warning', () => {
  const postsTo = async (page: import('@playwright/test').Page, calls: string[]) =>
    page.route('**/functions/v1/presence/sales/**', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      calls.push(path);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'k-new' }, url: 'https://example.test/sign/x', emailed: true }) });
    });

  test('Save & send warns, names the blanks, and sends nothing when he declines', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: PKG_API });
    await postsTo(page, calls);
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();
    await seeded(page);
    let msg = '';
    await onAsk(page, (q) => { msg = q; return false; });
    await page.locator('#conForm .row2 .btn:not(.ghost)').click();               // Save & send for signature →
    await expect(page.locator('.dds-toast')).toContainText('Not sent — fill in the blanks');
    expect(msg).toContain('26 fill-in blanks');
    expect(msg).toContain('[LIST THE FIVE CORE PAGES]');
    expect(msg).toContain('Send it anyway?');
    expect(calls).toHaveLength(0);                                              // not even saved as a draft
  });

  test('…and sends it anyway when he says yes — the warning never blocks', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: PKG_API });
    await postsTo(page, calls);
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();
    await seeded(page);
    await onAsk(page, () => true);
    await page.locator('#conForm .row2 .btn:not(.ghost)').click();
    await expect.poll(() => calls).toContain(`/sales/deals/${DEAL5}/contracts`);
    await expect.poll(() => calls).toContain('/sales/contracts/k-new/send');
  });

  test('no warning at all once every blank is filled', async ({ page }) => {
    const calls: string[] = [];
    let dialogs = 0;
    await installApp(page, { api: PKG_API });
    await postsTo(page, calls);
    await onAsk(page, (q) => { if (q.startsWith('Send this to')) return true; dialogs++; return false; });   // sales item 266: the send question is answered, warnings counted
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('#addCon').click();
    const text = await seeded(page);
    await conBody(page).fill(text.replace(/\[[A-Z]{2}[^\]\n]*\]/g, 'Squarespace'));
    await page.locator('#conForm .row2 .btn:not(.ghost)').click();
    await expect.poll(() => calls).toContain('/sales/contracts/k-new/send');
    expect(dialogs).toBe(0);
  });

  test('a SAVED draft still full of blanks warns at its own Send button', async ({ page }) => {
    const withBlanks = { data: { ...GROWTH_DEAL.data, contracts: [
      { id: 'k-blank', title: 'Service agreement', status: 'draft', signer_name: null, signed_at: null, version: 1, terms_snapshot: null, body: 'Five core pages: [LIST THE FIVE CORE PAGES] built on [PLATFORM].' },
    ] } };
    const calls: string[] = [];
    await installApp(page, { api: { ...PKG_API, [`/sales/deals/${DEAL5}`]: withBlanks } });
    await postsTo(page, calls);
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    let msg = '';
    await onAsk(page, (q) => { msg = q; return false; });
    await page.locator('[data-send-contract="k-blank"]').first().click();
    await expect(page.locator('.dds-toast')).toContainText('Not sent — fill in the blanks');
    expect(msg).toContain('2 fill-in blanks');
    expect(calls).toHaveLength(0);
  });

  test('a SAVED draft with nothing left to fill asks only who it goes to, then sends', async ({ page }) => {
    const done = { data: { ...GROWTH_DEAL.data, contracts: [
      { id: 'k-done', title: 'Service agreement', status: 'draft', signer_name: null, signed_at: null, version: 1, terms_snapshot: null, body: 'Five core pages: Home, About, Menu, Events, Contact — built on Squarespace.' },
    ] } };
    const calls: string[] = [];
    let dialogs = 0;
    await installApp(page, { api: { ...PKG_API, [`/sales/deals/${DEAL5}`]: done } });
    await postsTo(page, calls);
    await onAsk(page, (q) => { if (q.startsWith('Send this to')) return true; dialogs++; return false; });   // sales item 266: the send question is answered, warnings counted
    await page.goto(`/pipeline.html?deal=${DEAL5}&dtab=billing`);
    await page.locator('[data-send-contract="k-done"]').first().click();
    await expect.poll(() => calls).toContain('/sales/contracts/k-done/send');
    expect(dialogs).toBe(0);
  });
});

// ── The price flows to the end (operator audit 1, 2, 8) ─────────────────────
// Stage 'contract' conflates sent and signed, so the drawer used to render
// "Signed ✓" beside "Do next: Get it signed"; the renewal reminder armed only
// off a field nothing prompted for; and the signed agreement promised a deposit
// nobody minted. These pin the drawer half of each fix.
const DEAL7 = '77777777-7777-4777-8777-777777777777';
const contractDeal = (contract: Record<string, unknown>, dealExtras: Record<string, unknown> = {}) => ({ data: {
  deal: { id: DEAL7, title: 'Marlow rebuild', stage: 'contract', expected_value_cents: 500000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null, ...dealExtras },
  contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', notes: '' },
  proposals: [], contracts: [contract], events: [], timeline: [], invoices: [], last_contacted_at: null,
} });
const conApi = (contract: Record<string, unknown>, dealExtras: Record<string, unknown> = {}) =>
  ({ ...API, [`/sales/deals/${DEAL7}`]: contractDeal(contract, dealExtras), [`/sales/deals/${DEAL7}/tasks`]: { data: [] }, '/sales/stages': STAGES_124 });
const SIGNED_NO_TERM = { id: 'k-sg', title: 'Service agreement', status: 'signed', signer_name: 'Sam Rivera', signed_at: '2026-07-15T10:00:00.000Z', version: 1, terms_snapshot: null, body: 'A non-refundable deposit of 50% of the total project fee is due before work begins.' };

test.describe('deal drawer — signed fact, renewal hint, deposit mint', () => {
  test('a SIGNED deal’s guidance says convert — never "Get it signed" — and deep-links the button', async ({ page }) => {
    await installApp(page, { api: conApi(SIGNED_NO_TERM) });
    await page.goto(`/pipeline.html?deal=${DEAL7}`);
    // item 124: the fact the deal knows rides above the studio's note
    const guide = page.locator('#pathHost .stage-note .sn-fact');
    await expect(guide).toContainText('They’ve signed.');
    await expect(guide).toContainText('Start building');   // round ten (builder item 808): Convert is Start building
    await expect(page.locator('#pathHost .stage-note')).not.toContainText('Get it signed');   // the contradiction is dead
    // the "Do next" is a live deep-link straight to the convert button
    await page.locator('#guideConvert').click();
    await expect(page.locator('#convert')).toBeFocused();
    // …and the stage to-do presets follow the fact too
    await expect(page.locator('#dt-preset option', { hasText: 'Start building' })).toHaveCount(1);
  });

  test('an UNSIGNED sent agreement keeps the current copy', async ({ page }) => {
    await installApp(page, { api: conApi({ ...SIGNED_NO_TERM, id: 'k-un', status: 'sent', signer_name: null, signed_at: null }) });
    await page.goto(`/pipeline.html?deal=${DEAL7}`);
    await expect(page.locator('#pathHost .stage-note .sn-steps')).toContainText('Check they’ve signed');   // item 124: the studio's note for the stage
    await expect(page.locator('#pathHost .stage-note .sn-fact')).toHaveCount(0);                            // nothing signed: no "convert" line
  });

  test('a signed agreement missing its renewal date says the reminder can’t arm (no invented default)', async ({ page }) => {
    await installApp(page, { api: conApi(SIGNED_NO_TERM) });
    await page.goto(`/pipeline.html?deal=${DEAL7}`);
    // the body states no operative term, so: hint yes, prefilled date NO
    await expect(page.locator('#detailInner')).toContainText('No renewal date — the renewal reminder can’t arm.');
    await expect(page.locator('#con-term-k-sg')).toHaveValue('');
  });

  test('an agreement that STATES a term prefills signed_at + N months — set only by pressing Save', async ({ page }) => {
    const termed = { ...SIGNED_NO_TERM, body: 'This engagement is a 12-month term beginning at signing. A 50% deposit is due.' };
    let saved = '';
    await installApp(page, { api: conApi(termed) });
    await page.route('**/functions/v1/presence/sales/contracts/k-sg/term', async (route) => {
      saved = route.request().postData() || '';
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { term_end: '2027-07-15' } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL7}&dtab=billing`);
    await expect(page.locator('#detailInner')).toContainText('reads as a 12-month term');
    await expect(page.locator('#con-term-k-sg')).toHaveValue('2027-07-15');      // signed 2026-07-15 + 12 months
    expect(saved).toBe('');                                                      // NOTHING was written yet — the default is only a prefill
    await page.locator('[data-set-term="k-sg"]').click();
    await expect(page.locator('.dds-toast')).toContainText('Renewal reminder set');
    expect(JSON.parse(saved)).toEqual({ term_end: '2027-07-15' });               // one tap of Save confirms it
  });

  test('once a renewal date is set, the hint goes away', async ({ page }) => {
    await installApp(page, { api: conApi({ ...SIGNED_NO_TERM, terms_snapshot: { term_end: '2027-01-01' } }) });
    await page.goto(`/pipeline.html?deal=${DEAL7}`);
    await expect(page.locator('#detailInner')).not.toContainText('No renewal date');
    await expect(page.locator('#con-term-k-sg')).toHaveValue('2027-01-01');
  });

  test('sending the agreement reports the deposit the server minted alongside it', async ({ page }) => {
    const draft = { ...SIGNED_NO_TERM, id: 'k-dr', status: 'draft', signer_name: null, signed_at: null };
    let dialogs = 0;
    await installApp(page, { api: conApi(draft) });
    await onAsk(page, (q) => { if (q.startsWith('Send this to')) return true; dialogs++; return false; });   // sales item 266: the send question is answered, warnings counted
    await page.route('**/functions/v1/presence/sales/contracts/k-dr/send', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'k-dr', status: 'sent' }, url: 'https://example.test/sign/x', emailed: true, deposit: { minted: true, amount_cents: 250000, invoice_id: 'inv-1' } }) }));
    await page.goto(`/pipeline.html?deal=${DEAL7}&dtab=billing`);
    await page.locator('[data-send-contract="k-dr"]').first().click();
    await expect(page.locator('.dds-toast')).toContainText('deposit request is ready — they can pay the moment they sign');
    expect(dialogs).toBe(0);                                                     // a valued deal warns about nothing
  });

  test('a VALUELESS agreement warns before send — the doc prints "[50% deposit]" nobody computed', async ({ page }) => {
    const blank = { ...SIGNED_NO_TERM, id: 'k-bl', status: 'draft', signer_name: null, signed_at: null,
      body: 'Project fee: [project fee]. A deposit of [50% deposit] is due at signing.' };
    const calls: string[] = [];
    await installApp(page, { api: conApi(blank, { expected_value_cents: 0 }) });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      calls.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL7}&dtab=billing`);
    let msg = '';
    await onAsk(page, (q) => { msg = q; return false; });
    await page.locator('[data-send-contract="k-bl"]').first().click();
    await expect(page.locator('.dds-toast')).toContainText('Not sent — set the deal value in Details first.');
    expect(msg).toContain('the deal has no value set');
    expect(msg).toContain('the deposit request will make itself when you send');
    expect(calls).toHaveLength(0);                                               // declining sends nothing at all
  });
});

// ── ONE LINK from proposal to deposit (benchmark 2026-10, item 5) ──────────
// With BOTH a proposal and an agreement drafted on an open deal, the drawer's
// Billing shows ONE "Send proposal & agreement" (POST /sales/deals/:id/send —
// one email, one page: accept → sign → pay). The row sends and Request a
// deposit move under More ▾; the agreement's blanks guards still run.
const DEAL8 = '88888888-8888-4888-8888-888888888888';
const bothDeal = (over: Record<string, unknown> = {}) => ({ data: {
  deal: { id: DEAL8, title: 'Marlow rebuild', stage: 'qualified', expected_value_cents: 500000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
  contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', notes: '' },
  proposals: [{ id: 'p-b', title: 'Website build', status: 'draft', version: 1, line_items: [{ label: 'Build', qty: 1, unit_cents: 500000 }], first_viewed_at: null, expires_at: null }],
  contracts: [{ id: 'k-b', title: 'Service agreement', status: 'draft', signer_name: null, signed_at: null, version: 1, terms_snapshot: null, body: 'A non-refundable deposit of 50% of the total project fee is due before work begins.' }],
  events: [], timeline: [], invoices: [], last_contacted_at: null, ...over,
} });
const bothApi = (over: Record<string, unknown> = {}) => ({ ...API, [`/sales/deals/${DEAL8}`]: bothDeal(over), [`/sales/deals/${DEAL8}/tasks`]: { data: [] } });

test.describe('deal drawer — one "Send proposal & agreement"', () => {
  test('both drafted: one filled send, the row sends under More ▾, the rows keep their chips and other actions', async ({ page }) => {
    await installApp(page, { api: bothApi() });
    await page.goto(`/pipeline.html?deal=${DEAL8}&dtab=billing`);
    const band = page.locator('#sendBoth');
    await expect(band).toBeVisible();
    await expect(band).toContainText('Sam Rivera accepts, signs, then pays the deposit on one page.');
    await expect(page.locator('#sendBothBtn')).toHaveText('Send proposal & agreement to Sam Rivera →');
    // the rows: chip + View / print + Delete stay; their own Send is gone
    await expect(page.locator('.lr [data-send-proposal="p-b"]')).toHaveCount(0);
    await expect(page.locator('.lr [data-send-contract="k-b"]')).toHaveCount(0);
    await expect(page.locator('.lr .stage', { hasText: 'Draft — not sent yet' })).toHaveCount(2);
    await expect(page.locator('[data-doc-prop="p-b"]')).toBeVisible();
    await expect(page.locator('[data-del-con="k-b"]')).toBeVisible();
    // More ▾ — the per-document sends + Request a deposit, with the menu-button contract
    const more = page.locator('#sendMore');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#sendMoreMenu')).toBeHidden();
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = page.locator('#sendMoreMenu');
    await expect(menu.locator('[data-send-proposal="p-b"]')).toHaveText('Send the proposal only');
    await expect(menu.locator('[data-send-contract="k-b"]')).toHaveText('Send the agreement only');
    await expect(menu.locator('#moreDeposit')).toHaveText('Request a deposit');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
    // Request a deposit from More opens the deposit mini-form in the invoice section
    await more.click();
    await menu.locator('#moreDeposit').click();
    await expect(page.locator('#invForm #mf-amount')).toBeVisible();
  });

  test('the one button POSTs /sales/deals/:id/send with both ids; the toast names the client and the minted deposit', async ({ page }) => {
    let dialogs = 0;
    await installApp(page, { api: bothApi() });
    await onAsk(page, (q) => { if (q.startsWith('Send this to')) return true; dialogs++; return false; });   // sales item 266: the send question is answered, warnings counted
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL8}/send`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { proposal: { id: 'p-b', status: 'sent' }, contract: { id: 'k-b', status: 'sent' }, deposit: { minted: true, amount_cents: 250000, invoice_id: 'inv-1' } }, url: 'https://example.test/sign.html?t=flow', emailed: true, sent: { proposal: true, contract: true } }) }));
    await page.goto(`/pipeline.html?deal=${DEAL8}&dtab=billing`);
    const posted = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes(`/sales/deals/${DEAL8}/send`));
    await page.locator('#sendBothBtn').click();
    expect(JSON.parse((await posted).postData() || '{}')).toEqual({ proposal_id: 'p-b', contract_id: 'k-b' });
    // one toast carries both facts (it is brief — read it in one go)
    await expect(page.locator('.dds-toast')).toContainText('Proposal and agreement sent — emailed to Sam Rivera. A $2,500 deposit request is ready — they can pay the moment they sign.');
    expect(dialogs).toBe(0);                                                     // a complete, valued agreement warns about nothing
  });

  test('the agreement’s blanks guard runs on the combined send too — declining sends nothing at all', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: bothApi({ contracts: [{ id: 'k-bl', title: 'Service agreement', status: 'draft', signer_name: null, signed_at: null, version: 1, terms_snapshot: null, body: 'Pages: [LIST THE FIVE CORE PAGES]. A deposit is due at signing.' }] }) });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      calls.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL8}&dtab=billing`);
    let msg = '';
    await onAsk(page, (q) => { msg = q; return false; });
    await page.locator('#sendBothBtn').click();
    await expect(page.locator('.dds-toast')).toContainText('Not sent — fill in the blanks, then send it.');
    expect(msg).toContain('[LIST THE FIVE CORE PAGES]');
    expect(calls).toHaveLength(0);
  });

  test('with no client email the combined send says exactly why, and copies the link', async ({ page }) => {
    await installApp(page, { api: bothApi({ contact: null, deal: { id: DEAL8, title: 'Marlow rebuild', stage: 'qualified', expected_value_cents: 500000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: null, converted_client_id: null, retainer: null } }) });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL8}/send`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { deposit: { minted: false } }, url: 'https://example.test/sign.html?t=flow', emailed: false, sent: { proposal: true, contract: true } }) }));
    await onAsk(page, () => true);   // sales item 266: a first send asks who it goes to
    await page.goto(`/pipeline.html?deal=${DEAL8}&dtab=billing`);
    await page.locator('#sendBothBtn').click();
    const toast = page.locator('.dds-toast');
    await expect(toast).toContainText('Proposal and agreement prepared — there’s no client email on this deal, so nothing was sent.');
    await expect(toast).toContainText('Add their email in Details');
  });

  test('a won deal, or only one document drafted, never shows the combined send', async ({ page }) => {
    await installApp(page, { api: bothApi({ proposals: [] }) });
    await page.goto(`/pipeline.html?deal=${DEAL8}&dtab=billing`);
    await expect(page.locator('#sendBoth')).toHaveCount(0);
    await expect(page.locator('.lr [data-send-contract="k-b"]')).toBeVisible();   // the agreement's own Send stands
  });
});

// ── Voiding an invoice raised in error ───────────────────────────────────────
// `presence_invoices.status` has allowed 'void' since migration 0086 and this
// page has always rendered a "Voided" row — but nothing in the platform ever
// wrote it, so the state was unreachable and the render was dead code. An
// invoice raised in error could only be cleared by PAYING it, and the
// undismissable `deal_followup`/`invremind:<id>` money notice it stranded had no
// teardown but the money landing.
//
// POST /sales/invoices/:id/void is that second exit. The control mirrors the
// server's rule exactly — an OPEN invoice (sent or not) can be withdrawn, a PAID
// one never can — and the page must not offer what the API refuses.
const DEAL6 = '66666666-6666-4666-8666-666666666666';
const INV_SENT = 'aaaaaaa1-1111-4111-8111-aaaaaaaaaaaa';
const INV_UNSENT = 'aaaaaaa2-2222-4222-8222-aaaaaaaaaaaa';
const INV_PAID = 'aaaaaaa3-3333-4333-8333-aaaaaaaaaaaa';
const INV_VOID = 'aaaaaaa4-4444-4444-8444-aaaaaaaaaaaa';

const invoiceDeal = (invoices: unknown[]) => ({ data: {
  deal: { id: DEAL6, title: 'Acme website', stage: 'contract', expected_value_cents: 500000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
  contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', notes: '' },
  proposals: [], contracts: [], events: [], timeline: [], invoices, last_contacted_at: null,
} });

const OPEN_SENT = { id: INV_SENT, title: 'Website build', amount_cents: 320000, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/x', due_date: null, paid_at: null };
const OPEN_UNSENT = { id: INV_UNSENT, title: 'Deposit', amount_cents: 50000, purpose: 'deposit', status: 'open', stripe_url: null, due_date: null, paid_at: null };
const PAID = { id: INV_PAID, title: 'Discovery', amount_cents: 90000, purpose: 'service', status: 'paid', stripe_url: 'https://pay.example/p', due_date: null, paid_at: past(2) };
const VOIDED = { id: INV_VOID, title: 'Duplicate build', amount_cents: 320000, purpose: 'service', status: 'void', stripe_url: null, due_date: null, paid_at: null };

test.describe('invoice — the Void control', () => {
  const invApi = (invoices: unknown[]) => ({ ...API, [`/sales/deals/${DEAL6}`]: invoiceDeal(invoices), [`/sales/deals/${DEAL6}/tasks`]: { data: [] } });

  test('Void is offered on an OPEN invoice — sent or not — and never on a paid or already-voided one', async ({ page }) => {
    await installApp(page, { api: invApi([OPEN_SENT, OPEN_UNSENT, PAID, VOIDED]) });
    await page.goto(`/pipeline.html?deal=${DEAL6}&dtab=billing`);
    // The already-emailed invoice is exactly the one that needs withdrawing.
    await expect(page.locator(`[data-void-inv="${INV_SENT}"]`)).toBeVisible();
    await expect(page.locator(`[data-void-inv="${INV_UNSENT}"]`)).toBeVisible();
    // Money changed hands — no control at all, matching the server's 409.
    await expect(page.locator(`[data-void-inv="${INV_PAID}"]`)).toHaveCount(0);
    // Already withdrawn — nothing left to do.
    await expect(page.locator(`[data-void-inv="${INV_VOID}"]`)).toHaveCount(0);
    // …and the paid row still says Paid, so the guard is visible, not just absent.
    const paidRow = page.locator('.lr').filter({ hasText: 'Discovery' });
    await expect(paidRow).toContainText('Paid');
  });

  test('the existing "Voided" render displays correctly now a row can reach that state', async ({ page }) => {
    await installApp(page, { api: invApi([VOIDED]) });
    await page.goto(`/pipeline.html?deal=${DEAL6}&dtab=billing`);
    const row = page.locator('.lr').filter({ hasText: 'Duplicate build' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Voided');
    await expect(row).toContainText('$3,200');   // the amount stays legible — a void is a record, not a hole
    // A withdrawn invoice offers no way to charge it and no "due now" nag.
    await expect(row).not.toContainText('due now');
    await expect(row.locator(`[data-send-inv="${INV_VOID}"]`)).toHaveCount(0);
    await expect(row.locator('[data-copy-pay]')).toHaveCount(0);
    // The printable Document of Record survives — the withdrawal is on the record.
    await expect(row.locator(`[data-doc-inv="${INV_VOID}"]`)).toBeVisible();
  });

  test('confirming a void POSTs the route and the row re-renders as Voided', async ({ page }) => {
    const calls: Array<{ path: string; method: string }> = [];
    let voided = false;
    await installApp(page, { api: invApi([OPEN_SENT]) });
    // The re-read after the void returns the SAME invoice, now withdrawn — so the
    // assertion is on what the page draws from fresh server state, not optimism.
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      const method = route.request().method();
      if (method === 'POST' && path === `/sales/invoices/${INV_SENT}/void`) {
        calls.push({ path, method });
        voided = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, id: INV_SENT, status: 'void' } }) });
      }
      if (method === 'GET' && path === `/sales/deals/${DEAL6}`) {
        const body = invoiceDeal([voided ? { ...OPEN_SENT, status: 'void', stripe_url: null } : OPEN_SENT]);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      }
      return route.fallback();
    });
    await page.goto(`/pipeline.html?deal=${DEAL6}&dtab=billing`);
    await expect(page.locator(`[data-void-inv="${INV_SENT}"]`)).toBeVisible();

    // Destructive → confirms first, and declining sends nothing.
    let declined = 0;   // sales item 372: the question comes once the server has said whether part of it is paid
    await onAsk(page, () => { declined++; return false; });
    await page.locator(`[data-void-inv="${INV_SENT}"]`).click();
    await expect.poll(() => declined).toBe(1);
    await expect.poll(() => calls.length).toBe(0);
    await expect(page.locator(`[data-void-inv="${INV_SENT}"]`)).toBeVisible();

    let msg = '';
    await onAsk(page, (q) => { msg = q; return true; });
    await page.locator(`[data-void-inv="${INV_SENT}"]`).click();
    await expect(page.locator('.dds-toast')).toContainText('Invoice voided');
    expect(msg).toContain('Void this invoice?');
    await expect.poll(() => calls.map((c) => c.path)).toContain(`/sales/invoices/${INV_SENT}/void`);
    // …and the drawer re-renders the row in the state the server now reports.
    const row = page.locator('.lr').filter({ hasText: 'Website build' });
    await expect(row).toContainText('Voided');
    await expect(row).not.toContainText('Awaiting payment');
    await expect(page.locator(`[data-void-inv="${INV_SENT}"]`)).toHaveCount(0);
  });

  test('a refused void (the payment landed first) surfaces the server’s reason and leaves the row alone', async ({ page }) => {
    await installApp(page, { api: invApi([OPEN_SENT]) });
    await page.route('**/functions/v1/presence/sales/invoices/**', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'already_paid', message: 'That payment landed while you were voiding — a paid invoice is a financial record and stays.' }) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL6}&dtab=billing`);
    await onAsk(page, () => true);
    await page.locator(`[data-void-inv="${INV_SENT}"]`).click();
    await expect(page.locator('.dds-toast')).toContainText('financial record');
    // Nothing was hidden on a refusal — the invoice is still there, still waiting
    // (its chip is the money state word now, not "Awaiting payment"), still sendable.
    await expect(page.locator('.lr').filter({ hasText: 'Website build' }).locator('.stage')).toHaveText('Upcoming');
    await expect(page.locator(`[data-void-inv="${INV_SENT}"]`)).toBeEnabled();
  });
});

// ── "Who owes you" — per-invoice actions on the receivables list ─────────────
// The list behind the AR strip used to offer only "Open deal": withdrawing a
// mistaken invoice (or resending its link) meant a detour through the deal
// drawer. The rows now carry the drawer's per-invoice actions — Send/Resend,
// Copy link (only when a payment link exists), Void — via the ONE shared wiring
// (wireInvoiceActions), and after a void the list re-reads itself honestly:
// the row leaves, the Outstanding total updates, an emptied list says so.
const RINV1 = 'ccccccc1-1111-4111-8111-cccccccccccc';   // sent — has a payment link
const RINV2 = 'ccccccc2-2222-4222-8222-cccccccccccc';   // minted, never sent
const RCV_ITEM1 = { id: RINV1, title: 'Deposit', amount_cents: 40000, due_date: null, overdue: false, deal_id: DEAL, deal: 'Foreign Code', stripe_url: 'https://pay.example/fc' };
const RCV_ITEM2 = { id: RINV2, title: 'Deposit', amount_cents: 160000, due_date: null, overdue: false, deal_id: DEAL2, deal: 'Larkspur Kitchen + Wine Bar', stripe_url: null };
const summaryWithAr = (outstanding: number, count: number) => ({ data: {
  total: 2, open: { count: 2, value_cents: 750000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 },
  by_stage: [{ label: 'Proposal sent', count: 2, value_cents: 750000 }],
  ar: { outstanding_cents: outstanding, count, overdue_cents: 0, overdue_count: 0 },
} });

test.describe('receivables — the "Who owes you" list carries the invoice actions', () => {
  const rcvApi = (items: unknown[], total: number) => ({
    ...API,
    '/sales/summary': summaryWithAr(total, items.length),
    '/sales/receivables': { data: { items, total_cents: total, overdue_cents: 0 } },
  });
  const openList = async (page: import('@playwright/test').Page) => {
    await page.goto('/pipeline.html');
    await page.locator('#arOpen').click();
    await expect(page.locator('#detailInner')).toContainText('Who owes you');
  };

  test('each row offers Send/Resend · Copy link (only with a link) · Void · Open deal', async ({ page }) => {
    await installApp(page, { api: rcvApi([RCV_ITEM1, RCV_ITEM2], 200000) });
    await openList(page);
    await expect(page.locator('#detailInner')).toContainText('Outstanding: $2,000');
    const sent = page.locator('.rcv-row').filter({ hasText: 'Foreign Code' });
    const unsent = page.locator('.rcv-row').filter({ hasText: 'Larkspur Kitchen + Wine Bar' });
    // The already-emailed invoice: Resend + Copy link + Void + Open deal.
    await expect(sent.locator(`[data-send-inv="${RINV1}"]`)).toHaveText('Resend');
    await expect(sent.locator('[data-copy-pay]')).toHaveAttribute('data-copy-pay', 'https://pay.example/fc');
    await expect(sent.locator(`[data-void-inv="${RINV1}"]`)).toBeVisible();
    await expect(sent.locator(`[data-rcdeal="${DEAL}"]`)).toBeVisible();
    // Never sent: Send (first send), no link to copy, and still voidable.
    await expect(unsent.locator(`[data-send-inv="${RINV2}"]`)).toHaveText('Send');
    await expect(unsent.locator('[data-copy-pay]')).toHaveCount(0);
    await expect(unsent.locator(`[data-void-inv="${RINV2}"]`)).toBeVisible();
    // The verb stayed Void — the drawer already taught it; nothing says "Delete".
    await expect(page.locator('#detailInner')).not.toContainText('Delete');
  });

  test('voiding from the list removes the row, updates the Outstanding total, and re-totals the AR strip', async ({ page }) => {
    const calls: string[] = [];
    let voided = false;
    await installApp(page, { api: rcvApi([RCV_ITEM1, RCV_ITEM2], 200000) });
    // Dynamic server: after the void, the re-read returns only the survivor —
    // the assertions are on what the page draws from fresh state, not optimism.
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      const method = route.request().method();
      if (method === 'POST' && path === `/sales/invoices/${RINV1}/void`) {
        calls.push(path); voided = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, id: RINV1, status: 'void', link_deactivated: true } }) });
      }
      if (method === 'GET' && path === '/sales/receivables' && voided) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { items: [RCV_ITEM2], total_cents: 160000, overdue_cents: 0 } }) });
      }
      if (method === 'GET' && path === '/sales/summary' && voided) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(summaryWithAr(160000, 1)) });
      }
      return route.fallback();
    });
    await openList(page);

    // Declining the confirm sends nothing and the row stays.
    let declined = 0;   // sales item 372: the question comes once the server has said whether part of it is paid
    await onAsk(page, () => { declined++; return false; });
    await page.locator(`[data-void-inv="${RINV1}"]`).click();
    await expect.poll(() => declined).toBe(1);
    await expect.poll(() => calls.length).toBe(0);
    await expect(page.locator('.rcv-row').filter({ hasText: 'Foreign Code' })).toBeVisible();

    let msg = '';
    await onAsk(page, (q) => { msg = q; return true; });
    await page.locator(`[data-void-inv="${RINV1}"]`).click();
    await expect(page.locator('.dds-toast')).toContainText('Invoice voided');
    expect(msg).toContain('Void this invoice?');   // the drawer's exact confirm — shared wiring, not a copy
    await expect.poll(() => calls).toContain(`/sales/invoices/${RINV1}/void`);
    // The row leaves and the header total moves — the survivor stays put.
    await expect(page.locator('.rcv-row').filter({ hasText: 'Foreign Code' })).toHaveCount(0);
    await expect(page.locator('#detailInner')).toContainText('Outstanding: $1,600');
    await expect(page.locator('.rcv-row').filter({ hasText: 'Larkspur Kitchen + Wine Bar' })).toBeVisible();
  });

  test('voiding the last invoice leaves an honest empty state', async ({ page }) => {
    let voided = false;
    await installApp(page, { api: rcvApi([RCV_ITEM2], 160000) });
    await page.route('**/functions/v1/presence/sales/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      const method = route.request().method();
      if (method === 'POST' && path === `/sales/invoices/${RINV2}/void`) {
        voided = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, id: RINV2, status: 'void', link_deactivated: null } }) });
      }
      if (method === 'GET' && path === '/sales/receivables' && voided) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { items: [], total_cents: 0, overdue_cents: 0 } }) });
      }
      return route.fallback();
    });
    await openList(page);
    await onAsk(page, () => true);
    await page.locator(`[data-void-inv="${RINV2}"]`).click();
    await expect(page.locator('#detailInner')).toContainText('Nobody owes you anything');
    await expect(page.locator('.rcv-row')).toHaveCount(0);
  });

  test('a refused void (the payment landed meanwhile) surfaces the server’s reason and the row stays', async ({ page }) => {
    await installApp(page, { api: rcvApi([RCV_ITEM1, RCV_ITEM2], 200000) });
    await page.route('**/functions/v1/presence/sales/invoices/**', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'already_paid', message: 'That payment landed while you were voiding — a paid invoice is a financial record and stays.' }) });
    });
    await openList(page);
    await onAsk(page, () => true);
    await page.locator(`[data-void-inv="${RINV1}"]`).click();
    await expect(page.locator('.dds-toast')).toContainText('financial record');
    // Nothing was hidden on a refusal — both rows and the total are untouched.
    await expect(page.locator('.rcv-row').filter({ hasText: 'Foreign Code' })).toBeVisible();
    await expect(page.locator('#detailInner')).toContainText('Outstanding: $2,000');
    await expect(page.locator(`[data-void-inv="${RINV1}"]`)).toBeEnabled();
  });

  test('Resend from the list POSTs the shared send route and the list re-reads', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: rcvApi([RCV_ITEM1, RCV_ITEM2], 200000) });
    await page.route('**/functions/v1/presence/sales/invoices/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      if (route.request().method() === 'POST' && path === `/sales/invoices/${RINV1}/send`) {
        calls.push(path);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: RINV1 }, resent: true, emailed: true, url: 'https://pay.example/fc' }) });
      }
      return route.fallback();
    });
    await openList(page);
    await page.locator(`[data-send-inv="${RINV1}"]`).click();
    await expect(page.locator('.dds-toast')).toContainText('Re-sent — emailed to the client');
    await expect.poll(() => calls).toContain(`/sales/invoices/${RINV1}/send`);
    // The re-read leaves both rows — a resend changes nothing to hide.
    await expect(page.locator('.rcv-row')).toHaveCount(2);
  });
});

// ── Oct 2026 benchmark (item 2): money in four states on this page too ───────
// PR #31 gave client.html / today.html / crm.html ONE formula (lib/money_state.ts,
// mirrored verbatim, pinned byte-identical by tests/presence/money_state_test.mjs)
// for Paid · Processing · Upcoming · Overdue. This page's two invoice surfaces —
// the drawer's "Invoice & deposit" rows and the "Who owes you" list — still
// printed the raw status word ("Awaiting payment", a lowercase "overdue" pill)
// and offered Resend / Copy link / Void on a settling payment the server already
// 409s. Now both wear the one chip in its one tone, "overdue" is judged on the
// studio's local day, and a processing row has no Send/Resend · Copy link · Void
// — the client already paid; the money is on its way.
const DEAL10 = '10101010-1010-4010-8010-101010101010';
const M_PAID = 'bbbbbbb1-1111-4111-8111-bbbbbbbbbbbb';
const M_PROC = 'bbbbbbb2-2222-4222-8222-bbbbbbbbbbbb';
const M_UP = 'bbbbbbb3-3333-4333-8333-bbbbbbbbbbbb';
const M_OVER = 'bbbbbbb4-4444-4444-8444-bbbbbbbbbbbb';
const M_VOID = 'bbbbbbb5-5555-4555-8555-bbbbbbbbbbbb';
const futureDay = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const MONEY_INVOICES = [
  { id: M_PAID, title: 'Discovery', amount_cents: 90000, purpose: 'service', status: 'paid', stripe_url: 'https://pay.example/p', due_date: null, paid_at: past(2), processing_since: null },
  // due three days ago, but the client paid on Stripe and the ACH is settling — settling beats late
  { id: M_PROC, title: 'Deposit', amount_cents: 160000, purpose: 'deposit', status: 'open', stripe_url: 'https://pay.example/d', due_date: pastDay(3), paid_at: null, processing_since: past(0) },
  { id: M_UP, title: 'Balance', amount_cents: 160000, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/b', due_date: futureDay(5), paid_at: null, processing_since: null },
  { id: M_OVER, title: 'Hosting', amount_cents: 12000, purpose: 'service', status: 'open', stripe_url: null, due_date: pastDay(1), paid_at: null, processing_since: null },
  { id: M_VOID, title: 'Duplicate', amount_cents: 12000, purpose: 'service', status: 'void', stripe_url: null, due_date: null, paid_at: null, processing_since: null },
];
// the receivables read ships the open rows as the server composes them (status,
// processing_since, its UTC `state`) — the page re-runs the mirror on its own day
const MONEY_RCV = MONEY_INVOICES.filter((i) => i.status === 'open').map((i) => ({
  id: i.id, title: i.title, amount_cents: i.amount_cents, due_date: i.due_date, status: 'open', processing_since: i.processing_since,
  state: i.processing_since ? 'processing' : i.id === M_OVER ? 'overdue' : 'upcoming', overdue: i.id === M_OVER, deal_id: DEAL10, deal: 'Harbor Dental', stripe_url: i.stripe_url,
}));
const MONEY_API = {
  ...API,
  [`/sales/deals/${DEAL10}`]: { data: {
    deal: { id: DEAL10, title: 'Harbor Dental', stage: 'won', expected_value_cents: 420000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, created_project_id: null, retainer: null },
    contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Harbor Dental', notes: '' },
    proposals: [], contracts: [], events: [], timeline: [], invoices: MONEY_INVOICES, last_contacted_at: past(1),
  } },
  [`/sales/deals/${DEAL10}/tasks`]: { data: [] },
  '/sales/summary': { data: {
    total: 2, open: { count: 2, value_cents: 750000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 },
    by_stage: [{ label: 'Proposal sent', count: 2, value_cents: 750000 }],
    ar: { outstanding_cents: 172000, count: 2, overdue_cents: 12000, overdue_count: 1, processing_cents: 160000, processing_count: 1 },
  } },
  '/sales/receivables': { data: { items: MONEY_RCV, total_cents: 172000, overdue_cents: 12000, processing_cents: 160000 } },
};

test.describe('money in four states — the drawer rows and the "Who owes you" list', () => {
  test('every row wears Paid · Processing · Upcoming · Overdue from the one formula, and a processing row has no Resend / Copy link / Void', async ({ page }) => {
    await installApp(page, { api: MONEY_API });
    await page.goto(`/pipeline.html?deal=${DEAL10}&dtab=billing`);
    const row = (t: string) => page.locator('#detailInner .lr').filter({ hasText: t });
    // the chip is the state word in its one tone — never the raw status word
    await expect(row('Discovery').locator('.stage')).toHaveText('Paid');
    await expect(row('Discovery').locator('.stage')).toHaveClass(/\bgood\b/);
    await expect(row('Deposit').locator('.stage')).toHaveText('Processing');
    await expect(row('Deposit').locator('.stage')).toHaveClass(/\binfo\b/);
    await expect(row('Balance').locator('.stage')).toHaveText('Upcoming');
    await expect(row('Balance').locator('.stage')).not.toHaveClass(/\b(good|info|bad)\b/);
    await expect(row('Hosting').locator('.stage')).toHaveText('Overdue');
    await expect(row('Hosting').locator('.stage')).toHaveClass(/\bbad\b/);
    await expect(row('Duplicate').locator('.stage')).toHaveText('Voided');
    await expect(page.locator('#detailInner')).not.toContainText('Awaiting payment');
    // the processing row: the client paid — nothing to resend, copy or void (the
    // server 409s all three); the printable copy stays, and no "due now" nag
    const proc = row('Deposit');
    await expect(proc).toContainText('payment on its way');
    await expect(proc).not.toContainText('due');
    await expect(proc.locator(`[data-send-inv="${M_PROC}"]`)).toHaveCount(0);
    await expect(proc.locator('[data-copy-pay]')).toHaveCount(0);
    await expect(proc.locator(`[data-void-inv="${M_PROC}"]`)).toHaveCount(0);
    await expect(proc.locator(`[data-doc-inv="${M_PROC}"]`)).toBeVisible();
    // the waiting rows keep the drawer's rules: sent → Resend + Copy link + Void;
    // never sent (and overdue) → Send + Void, no link to copy
    await expect(row('Balance').locator(`[data-send-inv="${M_UP}"]`)).toHaveText('Resend');
    await expect(row('Balance').locator('[data-copy-pay]')).toHaveAttribute('data-copy-pay', 'https://pay.example/b');
    await expect(row('Balance').locator(`[data-void-inv="${M_UP}"]`)).toBeVisible();
    await expect(row('Hosting').locator(`[data-send-inv="${M_OVER}"]`)).toHaveText('Send');
    await expect(row('Hosting')).toContainText('not sent yet');
    await expect(row('Hosting').locator('[data-copy-pay]')).toHaveCount(0);
    await expect(row('Hosting').locator(`[data-void-inv="${M_OVER}"]`)).toBeVisible();
    // paid and void rows: no chase controls either (as before)
    await expect(row('Discovery').locator('[data-void-inv], [data-send-inv]')).toHaveCount(0);
    await expect(row('Duplicate').locator('[data-void-inv], [data-send-inv]')).toHaveCount(0);
    // the Overview Money card: Outstanding is what still WAITS (upcoming + overdue);
    // the settling payment rides along as processing, never inside the total
    await page.locator('#detailInner .tabs [data-dtab="overview"]').click();
    const money = page.locator('#dpanel-overview .dkv');
    await expect(money).toContainText('Outstanding $1,720 · 2 invoices');
    await expect(money).toContainText('$1,600 processing');
    await expect(page.locator('#detailInner .tabs [data-dtab="billing"] .n')).toHaveText('3 open');

    // "Who owes you": the same chips by the same rule, and the header says what's settling.
    // The Outstanding tile's sub is at its longest here — "2 invoices · $120 overdue ·
    // $1,600 processing · see who →" — and it wraps rather than ellipsising, so a real
    // tap lands on the link on the phone and tablet too (not just a dispatched click).
    await page.goto('/pipeline.html');
    await expect(page.locator('#arOpen')).toBeInViewport({ ratio: 1 });
    await page.locator('#arOpen').click();
    await expect(page.locator('#detailInner')).toContainText('Who owes you');
    await expect(page.locator('#detailInner .dhead')).toContainText('Outstanding: $1,720 · $120 overdue · $1,600 processing');
    const rc = (t: string) => page.locator('.rcv-row').filter({ hasText: t });
    await expect(rc('Deposit').locator('.stage')).toHaveText('Processing');
    await expect(rc('Deposit').locator('.stage')).toHaveClass(/\binfo\b/);
    await expect(rc('Balance').locator('.stage')).toHaveText('Upcoming');
    await expect(rc('Hosting').locator('.stage')).toHaveText('Overdue');
    await expect(rc('Hosting').locator('.stage')).toHaveClass(/\bbad\b/);
    await expect(page.locator('.rcv-row .pill')).toHaveCount(0);   // the old lowercase "overdue" pill is gone
    // the processing row: Open deal only
    await expect(rc('Deposit')).toContainText('payment on its way');
    await expect(rc('Deposit').locator('[data-send-inv], [data-copy-pay], [data-void-inv]')).toHaveCount(0);
    await expect(rc('Deposit').locator(`[data-rcdeal="${DEAL10}"]`)).toBeVisible();
    // the waiting rows keep chasing
    await expect(rc('Balance').locator(`[data-send-inv="${M_UP}"]`)).toHaveText('Resend');
    await expect(rc('Balance').locator('[data-copy-pay]')).toHaveCount(1);
    await expect(rc('Balance').locator(`[data-void-inv="${M_UP}"]`)).toBeVisible();
    await expect(rc('Hosting').locator(`[data-send-inv="${M_OVER}"]`)).toHaveText('Send');
    await expect(rc('Hosting').locator('[data-copy-pay]')).toHaveCount(0);
    await expect(rc('Hosting').locator(`[data-void-inv="${M_OVER}"]`)).toBeVisible();
  });
});

// ── Oct 2026 review: the deal page's tab strip ───────────────────────────────
// Overview (details · to-dos · a Money card) · Billing (proposals, agreement,
// invoices, retainer, convert) · Activity (quick-log + timeline). Every section
// is still rendered — the tabs only toggle `hidden` — the URL mirrors the tab
// (?dtab=), and the openers that live outside the strip switch tab first.
const WON_DEAL = '88888888-8888-4888-8888-888888888888';
const WON_DETAIL = { data: {
  deal: { id: WON_DEAL, title: 'Larkspur rebuild', stage: 'won', expected_value_cents: 320000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: 'c-larkspur', created_project_id: null, retainer: null },
  contact: { id: 'ct-1', name: 'Jordan Ellis', email: 'jordan@example.com', phone: '', company: 'Larkspur', notes: '' },
  proposals: [], contracts: [{ id: 'k-w', title: 'Service agreement', status: 'signed', signer_name: 'Jordan Ellis', signed_at: '2026-08-08T10:00:00.000Z', version: 1, terms_snapshot: { term_end: '2027-08-08' }, body: 'Agreed.' }],
  events: [], timeline: [{ at: '2026-08-08T10:00:00.000Z', text: 'Agreement signed', icon: '✍️' }, { at: '2026-08-01T10:00:00.000Z', text: 'Proposal sent', icon: '📄' }],
  invoices: [
    { id: 'inv-paid', title: 'Deposit', amount_cents: 160000, purpose: 'deposit', status: 'paid', stripe_url: 'https://pay.example/d', due_date: null, paid_at: '2026-08-08T12:00:00.000Z' },
    { id: 'inv-open', title: 'Balance', amount_cents: 160000, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/b', due_date: null, paid_at: null },
  ],
  last_contacted_at: past(0),
} };
const TAB_API = { ...API, [`/sales/deals/${WON_DEAL}`]: WON_DETAIL, [`/sales/deals/${WON_DEAL}/tasks`]: { data: [] } };

test.describe('deal page — Overview · Billing · Activity tabs', () => {
  test('opens on Overview: details + to-dos + the Money card; Billing and Activity are rendered but hidden', async ({ page }) => {
    await installApp(page, { api: TAB_API });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}`);
    await expect(page.locator('#detailInner .tabs [data-dtab="overview"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#ed-cname')).toBeVisible();
    await expect(page.locator('#dt-preset')).toBeVisible();
    // the lifecycle bar sits above the tabs — visible on every tab
    await expect(page.locator('#pathHost .pstep')).toHaveCount(4);
    // the Money card reads the facts already on the deal read
    const money = page.locator('#dpanel-overview .dkv');
    await expect(money).toContainText('Paid $1,600');
    await expect(money).toContainText('Outstanding $1,600');
    await expect(money).toContainText('Agreement signed');
    await expect(money).toContainText('No proposal yet');
    // counts on the strip: one open invoice, two timeline items
    await expect(page.locator('#detailInner .tabs [data-dtab="billing"] .n')).toHaveText('1 open');
    await expect(page.locator('#detailInner .tabs [data-dtab="activity"] .n')).toHaveText('2');
    // the other panels exist (every id keeps its home) but are hidden
    await expect(page.locator('#sendInvoice')).toBeHidden();
    await expect(page.locator('#sendInvoice')).toHaveCount(1);
    await expect(page.locator('#qlSave')).toBeHidden();
  });

  test('a tab click shows that panel and mirrors it in the URL; the arrow keys move selection', async ({ page }) => {
    await installApp(page, { api: TAB_API });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}`);
    await page.locator('#detailInner .tabs [data-dtab="billing"]').click();
    await expect(page.locator('#sendInvoice')).toBeVisible();
    await expect(page.locator('#ed-cname')).toBeHidden();
    await expect(page).toHaveURL(/dtab=billing/);
    await page.locator('#detailInner .tabs [data-dtab="billing"]').press('ArrowRight');
    await expect(page.locator('#detailInner .tabs [data-dtab="activity"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#qlSave')).toBeVisible();
    await expect(page).toHaveURL(/dtab=activity/);
    await page.locator('#detailInner .tabs [data-dtab="activity"]').press('Home');
    await expect(page.locator('#ed-cname')).toBeVisible();
    await expect(page).not.toHaveURL(/dtab=/);
  });

  test('?dtab=billing deep-links straight to Billing', async ({ page }) => {
    await installApp(page, { api: TAB_API });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}&dtab=billing`);
    await expect(page.locator('#detailInner .tabs [data-dtab="billing"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-void-inv="inv-open"]')).toBeVisible();
    await expect(page.locator('#ed-cname')).toBeHidden();
  });

  test('the won deal’s "Send invoice" opener switches to Billing and opens the invoice form', async ({ page }) => {
    await installApp(page, { api: TAB_API });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}`);
    await page.locator('#wonInvoice').click();
    await expect(page.locator('#detailInner .tabs [data-dtab="billing"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#invForm form')).toBeVisible();
  });

  test('the signed guidance’s "Convert them" deep-link lands on the Billing tab’s convert button', async ({ page }) => {
    await installApp(page, { api: conApi(SIGNED_NO_TERM) });
    await page.goto(`/pipeline.html?deal=${DEAL7}`);
    await page.locator('#guideConvert').click();
    await expect(page.locator('#detailInner .tabs [data-dtab="billing"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#convert')).toBeFocused();
  });

  test('the Money card’s "Billing →" link opens the tab and focuses it', async ({ page }) => {
    await installApp(page, { api: TAB_API });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}`);
    await page.locator('#dpanel-overview [data-goto-tab="billing"]').click();
    await expect(page.locator('#detailInner .tabs [data-dtab="billing"]')).toBeFocused();
    await expect(page.locator('[data-void-inv="inv-open"]')).toBeVisible();
  });
});

// ── "Manage their access →" drills sharing.html into the CUSTOMER (studio audit
// 2026-10, change 1). The converted deal's customer site is on the deal read
// (presence_deals.converted_site_id, select=*); the link carries it as ?client=
// so Sharing & access acts on the new customer's site, not the studio's own.
// Unknown (older rows, a convert that made no site) → the bare link, as before.
const CUSTOMER_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const DEAL9 = '99999999-9999-4999-8999-999999999999';
const wonDeal = (dealExtras: Record<string, unknown>) => ({ data: {
  deal: { id: DEAL9, title: 'Marlow rebuild', stage: 'won', expected_value_cents: 500000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: 'c-marlow', created_project_id: null, retainer: null, ...dealExtras },
  contact: { id: 'ct-1', name: 'Sam Rivera', email: 'sam@example.com', phone: '', company: 'Acme', notes: '' },
  proposals: [], contracts: [SIGNED_NO_TERM], events: [], timeline: [], invoices: [], last_contacted_at: null,
} });
const accessLink = (page: import('@playwright/test').Page) => page.getByRole('link', { name: 'Manage their access →' });

test.describe('deal page — "Manage their access" carries the customer', () => {
  test('a converted deal with a customer site links /sharing.html?client=<that site>', async ({ page }) => {
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL9}`]: wonDeal({ converted_site_id: CUSTOMER_SITE }), [`/sales/deals/${DEAL9}/tasks`]: { data: [] } } });
    await page.goto(`/pipeline.html?deal=${DEAL9}&dtab=billing`);
    await expect(accessLink(page)).toHaveAttribute('href', `/sharing.html?client=${CUSTOMER_SITE}`);
  });

  // builder item 615: a customer converted with no site has no access to manage yet; the deal opens their profile
  test('no customer site on the deal: no access link, their profile instead; a non-uuid value is not trusted', async ({ page }) => {
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL9}`]: wonDeal({}), [`/sales/deals/${DEAL9}/tasks`]: { data: [] } } });
    await page.goto(`/pipeline.html?deal=${DEAL9}&dtab=billing`);
    await expect(page.locator('#openProfile')).toHaveAttribute('href', '/crm.html?client_id=c-marlow');
    await expect(accessLink(page)).toHaveCount(0);
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL9}`]: wonDeal({ converted_site_id: 'javascript:alert(1)' }), [`/sales/deals/${DEAL9}/tasks`]: { data: [] } } });
    await page.goto(`/pipeline.html?deal=${DEAL9}&dtab=billing`);
    await expect(page.locator('#openProfile')).toHaveAttribute('href', '/crm.html?client_id=c-marlow');
    await expect(accessLink(page)).toHaveCount(0);
  });

  test('right after convert, the re-read deal’s customer site lands on the link', async ({ page }) => {
    // the deal read flips from "signed, not yet converted" to "converted" once
    // the convert POST has answered — exactly what the server does.
    let converted = false;
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL7}/tasks`]: { data: [] } } });
    await page.route((u) => new RegExp(`/presence/sales/deals/${DEAL7}(/convert)?$`).test(u.pathname), (route) => {
      if (route.request().method() === 'POST') {
        converted = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { converted: true, client_id: 'c-marlow', site_id: CUSTOMER_SITE, project_id: null, invited: true } }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(converted
        ? { data: { ...contractDeal(SIGNED_NO_TERM).data, deal: { ...contractDeal(SIGNED_NO_TERM).data.deal, stage: 'won', converted_client_id: 'c-marlow', converted_site_id: CUSTOMER_SITE } } }
        : contractDeal(SIGNED_NO_TERM)) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL7}&dtab=billing`);
    await expect(accessLink(page)).toHaveCount(0);
    await page.locator('#convert').click();   // round ten (builder item 808): Start building, the one box
    await page.locator('#startDlg #st-inv').uncheck();
    await page.locator('#startDlg #st-go').click();
    await page.locator('#startDlg #st-close').click();
    await expect(accessLink(page)).toHaveAttribute('href', `/sharing.html?client=${CUSTOMER_SITE}`);
  });

  // Builder item 615 (Eric, Nov 30): "it shouldnt auto create a site when i create a record unless i
  // indicate it". Convert saves the customer and their project, nothing more: no website, no email.
  // Round ten (builder item 808): Convert is Start building, the one box: the ticks decide the rest.
  test('convert saves the customer with no website: the box says so, and the deal opens their profile', async ({ page }) => {
    let converted = false;
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL7}/tasks`]: { data: [] } } });
    await page.route((u) => new RegExp(`/presence/sales/deals/${DEAL7}(/convert)?$`).test(u.pathname), (route) => {
      if (route.request().method() === 'POST') {
        converted = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { converted: true, client_id: 'c-marlow', site_id: null, project_id: null, invited: false, profile_url: '/crm.html?client_id=c-marlow' } }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(converted
        ? { data: { ...contractDeal(SIGNED_NO_TERM).data, deal: { ...contractDeal(SIGNED_NO_TERM).data.deal, stage: 'won', converted_client_id: 'c-marlow', converted_site_id: null } } }
        : contractDeal(SIGNED_NO_TERM)) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL7}&dtab=billing`);
    await expect(page.locator('#convWrap')).toContainText('Only what’s ticked in the box is made or sent.');
    await page.locator('#convert').click();
    const box = page.locator('#startDlg');
    await expect(box.locator('#st-web')).not.toBeChecked();
    await expect(page.locator('#convPlan')).toHaveCount(0);   // no "what kind of work" choice: nothing is set up here
    await box.locator('#st-inv').uncheck();
    await box.locator('#st-go').click();
    await expect(box.locator('#st-done')).toContainText('Nobody was emailed.');
    await expect(box.locator('#st-done')).toContainText('No website was made.');
    await expect(box).not.toContainText('welcome email');
    await box.locator('#st-close').click();
    await expect(page.locator('#convSaved')).toHaveText('Saved as your customer. No website was made and nobody was emailed. Their page has Start building, for their website and their portal invite when you’re ready.');
    await expect(page.locator('#openProfile')).toHaveAttribute('href', '/crm.html?client_id=c-marlow');
    await expect(accessLink(page)).toHaveCount(0);
  });

  // Final pass (Nov 8, S1): the deal's email already has someone else's account →
  // the server asks them instead of taking it; the page says so and can try again
  test('an email that is someone else\'s account: the request is explained, nothing converts', async ({ page }) => {
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL7}/tasks`]: { data: [] } } });
    await page.route((u) => new RegExp(`/presence/sales/deals/${DEAL7}(/convert)?$`).test(u.pathname), (route) => {
      if (route.request().method() === 'POST') return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'needs_acceptance', message: 'They already have a Studio OS account, so we asked them to accept you. Convert again once they say yes.' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(contractDeal(SIGNED_NO_TERM)) });
    });
    await page.goto(`/pipeline.html?deal=${DEAL7}&dtab=billing`);
    await page.locator('#convert').click();
    await page.locator('#startDlg #st-inv').uncheck();
    await page.locator('#startDlg #st-go').click();
    await expect(page.locator('#startDlg #st-err')).toContainText('so we asked them to accept you');
    await expect(page.locator('#startDlg #st-go')).toBeEnabled();
    await expect(accessLink(page)).toHaveCount(0);
  });
});

// ── Money and signature (studio audit 2026-10 change 7 · benchmark item 13) ──
// The deal page keeps ONE filled button per view: Overview's is the stage's
// do-next (the Path side button), Billing's is the single most likely money
// action, and the back bar's record link went quiet. The board's "Stalled"
// badge now follows the per-stage "stale after N days" setting; ticking the
// last open to-do asks "what's next?" with this stage's presets.
const filledIn = (page: import('@playwright/test').Page, scope: string) =>
  page.locator(`${scope} .btn:not(.ghost):visible`).filter({ hasNot: page.locator('.more-menu .btn') });

test.describe('deal page — one filled button per view', () => {
  test('an open deal with nothing drafted: Overview = Mark stage complete, Billing = + Proposal, the record link is quiet', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await expect(page.locator('#markComplete')).toBeVisible();
    await expect(page.locator('.backbar a')).toHaveClass(/ghost/);
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'markComplete');
    await page.locator('#detailInner .tabs [data-dtab="billing"]').click();
    // the Path bar stays above the tabs — its do-next goes quiet here so Billing's one is the only one
    await expect(page.locator('#markComplete')).toHaveClass(/ghost/);
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'addProp');
    await page.locator('#detailInner .tabs [data-dtab="activity"]').click();
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'qlSave');
    await page.locator('#detailInner .tabs [data-dtab="overview"]').click();
    await expect(page.locator('#markComplete')).not.toHaveClass(/ghost/);
    await expect(page.locator('#sendInvoice')).toHaveClass(/ghost/);
    await expect(page.locator('#sendDeposit')).toHaveClass(/ghost/);
    await expect(page.locator('#setupPlan')).toHaveClass(/ghost/);
    await expect(page.locator('#setupRetainer')).toHaveClass(/ghost/);
  });

  test('a SIGNED deal: Overview = Start building, Billing = Start building — the agreement row and the words before a signature are quiet', async ({ page }) => {
    await installApp(page, { api: conApi(SIGNED_NO_TERM) });
    await page.goto(`/pipeline.html?deal=${DEAL7}`);
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'pathConvert');
    await expect(page.locator('#pathConvert')).toHaveText('Start building ↓');   // builder item 818: one name for it on the whole page
    await page.locator('#detailInner .tabs [data-dtab="billing"]').click();
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'convert');
  });

  test('a drafted agreement on an unsigned deal: its row Send is Billing’s one; the convert card’s duplicate send is quiet', async ({ page }) => {
    const DRAFT = { id: 'k-dr', title: 'Service agreement', status: 'draft', signer_name: null, signed_at: null, version: 1, terms_snapshot: null, body: 'Agreed.' };
    await installApp(page, { api: conApi(DRAFT, { stage: 'proposal' }) });   // not yet at Agreement out, so Convert is not on offer
    await page.goto(`/pipeline.html?deal=${DEAL7}&dtab=billing`);
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('data-send-contract', 'k-dr');
    await expect(page.locator('#dpanel-billing [data-send-contract="k-dr"]')).toHaveCount(2);   // the row AND the convert card both still send it…
    await expect(page.locator('#dpanel-billing [data-send-contract="k-dr"]').nth(1)).toHaveClass(/ghost/);   // …but only the row is filled
  });

  test('Agreement out with BOTH documents drafted and nothing signed: Billing’s one is Send proposal & agreement — Convert waits for the signature', async ({ page }) => {
    const atContract = { id: DEAL8, title: 'Marlow rebuild', stage: 'contract', expected_value_cents: 500000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null };
    await installApp(page, { api: bothApi({ deal: atContract }) });
    await page.goto(`/pipeline.html?deal=${DEAL8}&dtab=billing`);
    await expect(page.locator('#sendBothBtn')).toBeVisible();
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'sendBothBtn');
    // no Convert on offer before a signature — the card says what has to happen first
    await expect(page.locator('#convert')).toHaveCount(0);
    await expect(page.locator('#dpanel-billing')).toContainText('Your agreement is drafted but hasn’t been sent yet');
    await expect(page.locator('#dpanel-billing [data-send-contract="k-b"]').last()).toHaveClass(/ghost/);
  });

  test('a WON deal that is not converted yet: Won is not terminal — Convert is the do-next, guidance says so, Send invoice is quiet', async ({ page }) => {
    const WON_UNCONVERTED = { ...contractDeal(SIGNED_NO_TERM, { stage: 'won' }) };
    await installApp(page, { api: { ...API, [`/sales/deals/${DEAL7}`]: WON_UNCONVERTED, [`/sales/deals/${DEAL7}/tasks`]: { data: [] } } });
    await page.goto(`/pipeline.html?deal=${DEAL7}`);
    await expect(page.locator('#pathConvert')).toBeVisible();
    await expect(page.locator('#wonInvoice')).toHaveClass(/ghost/);
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(page.locator('#pathHost .pstep.done')).toHaveCount(4);   // every step done — but not terminal
    await expect(page.locator('#dt-preset option')).toContainText(['Start building']);   // the signed guidance's to-dos, not "Open their project"
    await page.locator('#pathConvert').click();
    await expect(page.locator('#convert')).toBeFocused();
  });

  test('a converted deal: the header’s Send invoice is the one filled button on Overview; Billing adds none', async ({ page }) => {
    await installApp(page, { api: TAB_API });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}`);
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'wonInvoice');
    await page.locator('#detailInner .tabs [data-dtab="billing"]').click();
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);   // still the header's Send invoice
    await expect(filledIn(page, '#detailInner').first()).toHaveAttribute('id', 'wonInvoice');
    await page.locator('#detailInner .tabs [data-dtab="activity"]').click();
    await expect(page.locator('#wonInvoice')).toHaveClass(/ghost/);   // Activity's one is Log call
    await expect(filledIn(page, '#detailInner')).toHaveCount(1);
  });
});

test.describe('pipeline hygiene — stale after N days per stage, and what’s next', () => {
  const pinBoard = (page: import('@playwright/test').Page) =>
    page.addInitScript(() => { try { localStorage.setItem('dds-display:pipeline', 'board'); } catch { /* denied */ } });
  const quietDeals = { data: [
    { id: DEAL, title: 'Acme website', stage: 'proposal', source: 'manual', expected_value_cents: 500000, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: past(10), next_step: null, next_step_at: null, last_contacted_at: past(10), agreement_signed: false },
    { id: DEAL2, title: 'Beta rebrand', stage: 'lead', source: 'enquiry', expected_value_cents: 250000, expected_close: null, contact_id: 'ct-2', converted_client_id: null, updated_at: past(10), next_step: null, next_step_at: null, last_contacted_at: null, agreement_signed: false },
  ] };

  test('the default (14 days): a deal quiet for 10 days is not stalled', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: { ...API, '/sales/deals': quietDeals, '/settings': { data: { stage_stale_days: {} } } } });
    await page.goto('/pipeline.html');
    await expect(page.locator('#board .bcard')).toHaveCount(2);
    await expect(page.locator('#board .bcard.is-stale')).toHaveCount(0);
  });

  test('Settings says proposal: 7 → the proposal deal is stalled (and names N); the lead deal keeps the default', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: { ...API, '/sales/deals': quietDeals, '/settings': { data: { stage_stale_days: { proposal: 7 } } } } });
    await page.goto('/pipeline.html');
    const stale = page.locator('#board .bcard.is-stale');
    await expect(stale).toHaveCount(1);
    await expect(stale).toContainText('Acme website');
    await expect(stale.locator('.bc-stale')).toHaveAttribute('title', /No movement in 7\+ days/);
    await expect(page.locator(`#board .bcard[data-id="${DEAL2}"]`)).not.toHaveClass(/is-stale/);
  });

  test('a failed /settings read leaves the default threshold — never an error', async ({ page }) => {
    await pinBoard(page);
    await installApp(page, { api: { ...API, '/sales/deals': quietDeals } });
    await page.route(/\/functions\/v1\/presence\/settings$/, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
    await page.goto('/pipeline.html');
    await expect(page.locator('#board .bcard')).toHaveCount(2);
    await expect(page.locator('#board .bcard.is-stale')).toHaveCount(0);
  });

  test('ticking the LAST open to-do asks what’s next with this stage’s presets; a chip adds the to-do', async ({ page }) => {
    const tasks: Array<{ id: string; title: string; due_date: string | null; status: string }> = [
      { id: 't1', title: 'Follow up on the proposal', due_date: null, status: 'open' },
      { id: 't2', title: 'Answer their questions', due_date: null, status: 'done' },
    ];
    const posted: string[] = [];
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/(deals\/[^/]+\/tasks|deal-tasks\/[^/]+)$/, async (route) => {
      const req = route.request();
      if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: tasks }) });
      if (req.method() === 'PATCH') { const id = new URL(req.url()).pathname.split('/').pop()!; const t = tasks.find((x) => x.id === id); if (t) t.status = req.postDataJSON().status; return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"ok":true}}' }); }
      if (req.method() === 'POST') { const b = req.postDataJSON(); posted.push(b.title); tasks.push({ id: 't' + (tasks.length + 1), title: b.title, due_date: null, status: 'open' }); return route.fulfill({ status: 201, contentType: 'application/json', body: '{"data":{"ok":true}}' }); }
      return route.fallback();
    });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await expect(page.locator('#dealTasks [data-tk]')).toHaveCount(2);
    await expect(page.locator('#whatsNext')).toHaveCount(0);           // a plain load never prompts
    await page.locator('#dealTasks [data-tk="t1"]').check();
    await expect(page.locator('#whatsNext')).toBeVisible();
    await expect(page.locator('#whatsNext')).toContainText('what’s next?');
    await expect(page.locator('#whatsNext [data-next-todo]').first()).toContainText('Follow up on the proposal');   // the proposal stage's presets
    await page.locator('#whatsNext [data-next-todo="Send the agreement once they say yes"]').click();
    await expect.poll(() => posted).toEqual(['Send the agreement once they say yes']);
    await expect(page.locator('#dealTasks [data-tk]')).toHaveCount(3);
    await expect(page.locator('#whatsNext')).toHaveCount(0);           // there is an open to-do again
  });

  test('ticking a to-do while others stay open does not prompt; un-ticking never prompts', async ({ page }) => {
    const tasks = [
      { id: 't1', title: 'Call them', due_date: null, status: 'open' },
      { id: 't2', title: 'Send an intro email', due_date: null, status: 'open' },
    ];
    await installApp(page, { api: API });
    await page.route(/\/functions\/v1\/presence\/sales\/(deals\/[^/]+\/tasks|deal-tasks\/[^/]+)$/, async (route) => {
      const req = route.request();
      if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: tasks }) });
      if (req.method() === 'PATCH') { const id = new URL(req.url()).pathname.split('/').pop()!; const t = tasks.find((x) => x.id === id); if (t) t.status = req.postDataJSON().status; }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"ok":true}}' });
    });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await page.locator('#dealTasks [data-tk="t1"]').check();
    await expect(page.locator('#dealTasks [data-tk="t1"]')).toBeChecked();
    await expect(page.locator('#whatsNext')).toHaveCount(0);
    await page.locator('#dealTasks [data-tk="t1"]').uncheck();
    await expect(page.locator('#dealTasks [data-tk="t1"]')).not.toBeChecked();
    await expect(page.locator('#whatsNext')).toHaveCount(0);
  });
});

// ── Wave 2 doors (Oct 2026 studio audit change 12 + bug 10) ───────────────────
test.describe('Pipeline — the record’s Payment schedule link, ?tab=, #outstanding, Request deposit', () => {
  test('crm.html’s "Payment schedule" (…?deal=X#schedule) opens Billing with the schedule builder, and drops the hash', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto(`/pipeline.html?deal=${DEAL}#schedule`);
    await expect(page.locator('#dtab-billing')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#pl-create')).toBeVisible();                    // the builder, open
    await expect(page.locator('#invForm')).toContainText('Total to schedule');
    await expect.poll(() => new URL(page.url()).hash).toBe('');
  });

  test('?tab=billing is an alias of ?dtab=billing', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto(`/pipeline.html?deal=${DEAL}&tab=billing`);
    await expect(page.locator('#dtab-billing')).toHaveAttribute('aria-selected', 'true');
  });

  test('⌘K "billing" lands on #outstanding → "Who owes you"', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/pipeline.html#outstanding');
    await expect(page.locator('#detailInner')).toContainText('Who owes you');
    await expect.poll(() => new URL(page.url()).hash).toBe('');
  });

  test('the deposit mini-form’s button says "Request deposit", not Save', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#sendDeposit').click();
    await expect(page.locator('#invForm button[type="submit"]')).toHaveText('Request deposit');
  });
});

// ── Sales item 129 (Stripe review, finding 3): a retainer card that didn't go through ──
// The studio's line used to say "send a fresh authorization link", which the deal refuses
// while the retainer is past due. The Retainer box now says the charge failed, and Email the
// card link sends the client Stripe's own page for a new card.
test.describe('deal page — a retainer card that didn’t go through (sales item 129)', () => {
  const PAST_DUE = { status: 'past_due', amount_cents: 50000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', checkout_url: null, created_at: '2026-10-01T00:00:00Z' };
  const withRetainer = (retainer: unknown) => ({ ...TAB_API, [`/sales/deals/${WON_DEAL}`]: { data: { ...WON_DETAIL.data, deal: { ...WON_DETAIL.data.deal, retainer } } } });
  const retainerBox = (page: import('@playwright/test').Page) => page.locator('#detailInner .sec').filter({ has: page.getByRole('heading', { name: 'Retainer', exact: true }) });

  test('the Retainer box says the charge failed, and Email the card link sends the client Stripe’s page', async ({ page }) => {
    const sent: unknown[] = [];
    await installApp(page, { api: { ...withRetainer(PAST_DUE), [`POST /sales/deals/${WON_DEAL}/retainer/card-link`]: (body: unknown) => { sent.push(body); return { data: { emailed: true, to: 'j•••@example.com', url: 'https://app.example/card.html?t=x' } }; } } });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}&dtab=billing`);
    const box = retainerBox(page);
    await expect(box).toContainText('Payment overdue');
    await expect(box).toContainText('The last charge didn’t go through. Stripe tries the card again over the next few days.');
    await expect(box).not.toContainText('authorization link');
    const email = box.getByRole('button', { name: 'Email the card link' });
    await pressButton(email);
    await expect(page.locator('.dds-toast')).toContainText('Card link emailed to j•••@example.com');
    expect(sent).toHaveLength(1);
    await expect(email).toBeEnabled();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('no email on the contact: nothing is sent, the link is copied, and the words say so', async ({ page }) => {
    await installApp(page, { api: { ...withRetainer({ ...PAST_DUE, status: 'active' }), [`POST /sales/deals/${WON_DEAL}/retainer/card-link`]: { data: { emailed: false, reason: 'no_email', url: 'https://app.example/card.html?t=x' } } } });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}&dtab=billing`);
    const box = retainerBox(page);
    await expect(box).toContainText('Active');
    await expect(box).not.toContainText('The last charge didn’t go through.');
    await pressButton(box.getByRole('button', { name: 'Email the card link' }));
    await expect(page.locator('.dds-toast')).toContainText('There’s no email on the contact, so the card link is copied. Send it to them yourself.');
  });

  test('a retainer waiting for approval, or one Stripe hasn’t named a customer for, offers no card link', async ({ page }) => {
    await installApp(page, { api: withRetainer({ ...PAST_DUE, status: 'pending', stripe_customer_id: null, stripe_subscription_id: null, checkout_url: 'https://pay.example/r' }) });
    await page.goto(`/pipeline.html?deal=${WON_DEAL}&dtab=billing`);
    await expect(retainerBox(page)).toContainText('Awaiting the client’s authorization');
    await expect(retainerBox(page).getByRole('button', { name: 'Copy authorization link' })).toBeVisible();
    await expect(page.locator('#retCardLink')).toHaveCount(0);
  });
});
