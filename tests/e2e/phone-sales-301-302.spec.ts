import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { INBOX_98 } from './tap-targets-98.inbox';
import { STUDIO_CTX } from './tap-targets-98.fixtures';
import { PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';

// ── Sales items 301 and 302, from the phone pass of Nov 30 (P07, P09, P10, P11) ──
// 301 small layout faults on a phone: an Inbox update row with no ▸ began its words under its icon
//     ("ou sent an update"); the record's project card broke "0 %" over two lines and its Activity
//     filter left System alone on a second row; the deal page's stage bar opened on New lead with the
//     deal's own stage off the right edge, and Expected close stuck out past its column.
// 302 the proposal editor's top bar took 207 of a phone's 714 points on three rows, and its Design menu
//     was 25 points tall with 14px words, which zoom an iPhone's page when tapped. On a phone it is one
//     row (Close, the title, ⋯ and Send), and Design, the view, Undo and Save draft open from ⋯.
// 308 the stage bar was scrolled to the deal's stage as it was drawn, and a font landing after that
//     could leave the stage cut off at the edge; it stays on the stage now (the tests near the end).
// The made-up businesses are invented.

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 760;

test.describe('301: small layout faults on a phone', () => {
  test.beforeEach(async ({ page }) => { test.skip(!phone(page), 'a phone'); await pinClock(page); });

  test('an Inbox update row with no ▸ starts its words clear of its icon', async ({ page }) => {
    await installApp(page, { api: { ...INBOX_98, '/crm/activity': { data: { upcoming: [], items: [
      { id: 'i0', kind: 'broadcast', type: 'email', title: 'You sent an update — Winter hours from the studio', body: null, at: '2026-07-16T00:00:00Z', meta: 'Update', href: null },
      { id: 'i1', kind: 'message', type: 'message', title: 'The client sent a message', body: 'Hello — how is it going?', at: '2026-07-15T00:00:00Z', meta: null, href: null },
    ], reply_to: '/projects/aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa/messages', reply_support_to: null } } } as never });
    await page.goto('/inbox.html');
    await page.locator('#rows [role=option]').filter({ hasText: 'Sent you a message' }).first().click();
    // sales item 243: the conversation has no icons now; the update is a thin line and the message a bubble,
    // and each starts inside the pane, its words in full view
    const rows = page.locator('#rpane .convo > .cv-ev, #rpane .convo > .bub');
    await expect(rows.first()).toBeVisible();
    await expect(rows).toHaveCount(2);
    const inside = await rows.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(), p = (e.closest('.convo') as HTMLElement).getBoundingClientRect(); return r.left >= p.left - 0.5 && r.right <= p.right + 0.5; }));
    expect(inside).toEqual([true, true]);
    await expect(page.locator('#rpane .cv-ev')).toContainText('You sent an update — Winter hours from the studio');
    await expect(page.locator('#rpane .bub.theirs .bub-w')).toHaveText('Hello — how is it going?');
  });

  test('the record: the project card keeps its percent on one line, and the six Activity filters share one row', async ({ page }) => {
    await installApp(page, { api: API() as never });
    await page.goto(`/crm.html?client=${CLIENT}`);
    const pct = page.locator('.sc-pct');
    await expect(pct).toHaveText('0%');
    const h = await pct.evaluate((el) => { const r = el.getBoundingClientRect(); return { h: r.height, line: parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.6 }; });
    expect(h.h).toBeLessThanOrEqual(h.line + 1);
    const tops = await page.locator('#fchips button').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
    expect(tops.length).toBe(6);
    expect(new Set(tops).size).toBe(1);
    const fits = await page.locator('#fchips').evaluate((el) => el.getBoundingClientRect().right <= innerWidth);
    expect(fits).toBe(true);
  });

  test('the deal page: the stage bar opens on the deal’s own stage, and Expected close keeps to its column', async ({ page }) => {
    const deal = { ...DEAL_ROW, stage: 'contract', expected_close: '2026-12-20', notes: '' };
    await installApp(page, { api: API({
      '/portal/context': STUDIO_CTX, '/sales/deals': { data: [{ ...deal, contact_name: 'Ivy Chen', company: 'Juniper Floral Co.' }] }, '/sales/contacts': { data: [] },
      '/settings': { data: { stage_stale_days: {} } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] },
      [`/sales/deals/${DEAL}`]: dealRead({ deal }),
    }) as never });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    const cur = page.locator('.path .pstep.current').first();
    await expect(cur).toBeVisible();
    await expect.poll(() => cur.evaluate((el) => { const p = el.closest('.path')!.getBoundingClientRect(), r = el.getBoundingClientRect(); return r.left >= p.left - 1 && r.right <= p.right + 1; })).toBe(true);
    const close = page.locator('#ed-close');
    // builder item 753: this was measured only if the box happened to be there
    await expect(close).toHaveCount(1);
    {
      await close.scrollIntoViewIfNeeded();
      // its right edge keeps inside the column's own edge, not just the card's: on a live iPhone it ran
      // 18 points past, through the card's padding to its border (live check of Dec 6)
      const out = await close.evaluate((el) => {
        const p = el.parentElement as HTMLElement, c = p.getBoundingClientRect(), cs = getComputedStyle(p);
        return Math.round(el.getBoundingClientRect().right - (c.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth)));
      });
      expect(out).toBeLessThanOrEqual(0);
      // An iPhone's own date box takes its width for its inside and adds its padding and border on top,
      // whatever box-sizing and max-width say; Playwright's WebKit draws a date box differently, so what
      // keeps it in on a real iPhone is drawing it without Safari's own look (seen in the iPhone 17 Simulator)
      const look = await close.evaluate((el) => { const st = (el as HTMLElement).style; return { width: st.width, appearance: st.getPropertyValue('appearance') || st.getPropertyValue('-webkit-appearance') }; });
      expect(look).toEqual({ width: '100%', appearance: 'none' });
    }
  });
});

test.describe('302: the proposal editor’s bar on a phone', () => {
  const open = async (page: Page) => {
    await pinClock(page);
    await installApp(page, { api: { [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead() } as never });
    await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
    await expect(page.locator('.pp')).toBeVisible();
  };

  test('one row: Close, the title, ⋯ and Send; the rest opens from ⋯, and the Design menu can’t zoom the page', async ({ page }) => {
    test.skip(!phone(page), 'a phone');
    await open(page);
    const bar = page.locator('#bar');
    expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(70);   // it was 207 points on three rows
    await expect(page.locator('#send')).toBeVisible();
    await expect(page.locator('#close')).toBeVisible();
    await expect(page.locator('#design')).toBeHidden();
    const dots = page.locator('#barDots');
    await expect(dots).toHaveAttribute('aria-expanded', 'false');
    await dots.click();
    await expect(dots).toHaveAttribute('aria-expanded', 'true');
    const design = page.locator('#design');
    await expect(design).toBeVisible();
    const look = await design.evaluate((el) => ({ size: getComputedStyle(el).fontSize, h: el.getBoundingClientRect().height }));
    expect(look.size).toBe('16px');   // under 16px an iPhone zooms the page when it is tapped
    expect(look.h).toBeGreaterThanOrEqual(44);
    await expect(page.locator('#asPhone')).toBeVisible();
    await expect(page.locator('#undo')).toBeVisible();
    await expect(page.locator('#save')).toBeVisible();
    for (const id of ['#asComputer', '#asPhone', '#undo', '#save', '#design']) {
      const b = (await page.locator(id).boundingBox())!;
      const w = (await page.viewportSize())!.width;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(w);
    }
    // Escape closes it and gives the place back to ⋯; a tap outside closes it too
    await page.keyboard.press('Escape');
    await expect(design).toBeHidden();
    await expect(dots).toBeFocused();
    await dots.click();
    await expect(design).toBeVisible();
    await page.locator('#canvas').click({ position: { x: 10, y: 10 } });
    await expect(design).toBeHidden();
    await expect(dots).toHaveAttribute('aria-expanded', 'false');
  });

  test('a wider screen keeps the whole bar, with no ⋯', async ({ page }) => {
    test.skip(phone(page), 'the phone is the test above');
    await open(page);
    await expect(page.locator('#design')).toBeVisible();
    await expect(page.locator('#save')).toBeVisible();
    await expect(page.locator('#barDots')).toBeHidden();
  });
});

// ── Sales item 308: the stage bar kept to the deal's stage only until the font landed ──
// Both pages scrolled the bar to the deal's stage once, as it was drawn. The brand font often lands a
// moment later and the labels change width: on CI's Linux "✓ Proposal sent" grew 4 points after the
// scroll, and the current stage was left cut off at the bar's edge, on the first try and the retry
// (PRs 601, 605 and 606, Dec 6). Wider letters stand in for the late font here: the same change to the
// labels' widths after the bar is drawn, on any engine.
test.describe('308: the stage bar stays on the deal’s stage when the font lands late', () => {
  test.beforeEach(async ({ page }) => { test.skip(!phone(page), 'a phone'); await pinClock(page); });
  // where a fresh draw puts the deal's stage: in the middle of the bar, or as near it as the bar scrolls,
  // and never cut off at an edge
  const onStage = (page: Page) => page.locator('.path').evaluate((p) => {
    const cur = p.querySelector('.pstep.current')!, pr = p.getBoundingClientRect(), r = cur.getBoundingClientRect();
    const want = Math.min(Math.max(0, r.left - pr.left + p.scrollLeft - (p.clientWidth - r.width) / 2), p.scrollWidth - p.clientWidth);
    return Math.abs(p.scrollLeft - want) <= 1 && r.left >= pr.left - 1 && r.right <= pr.right + 1;
  });
  const lateFont = async (page: Page) => {
    const bar = page.locator('.path');
    const was = await bar.evaluate((el) => el.scrollWidth);
    // no transition: the record's steps ease into a new look, and the change is meant to land at once, as a font does
    await page.addStyleTag({ content: '.path .pstep{letter-spacing:1.5px;transition:none}' });
    expect(await bar.evaluate((el) => el.scrollWidth)).toBeGreaterThan(was + 10);   // the labels did get wider
  };
  const contract = () => ({ ...DEAL_ROW, stage: 'contract' });
  const openDeal = async (page: Page) => {
    await installApp(page, { api: API({
      '/portal/context': STUDIO_CTX, '/sales/deals': { data: [{ ...contract(), contact_name: 'Ivy Chen', company: 'Juniper Floral Co.' }] }, '/sales/contacts': { data: [] },
      '/settings': { data: { stage_stale_days: {} } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] },
      [`/sales/deals/${DEAL}`]: dealRead({ deal: contract() }),
    }) as never });
    await page.goto(`/pipeline.html?deal=${DEAL}`);
    await expect.poll(() => onStage(page)).toBe(true);
  };

  test('on the Pipeline’s deal, where Agreement out is the bar’s last step', async ({ page }) => {
    await openDeal(page);
    await lateFont(page);
    await expect.poll(() => onStage(page)).toBe(true);
  });

  test('with a real font that lands after the bar is drawn', async ({ page }) => {
    // Inter's file is held until the bar is drawn, then a wider face answers for it (Geist Mono, the
    // app's own): the bar grows 24 points after its scroll, as CI's grew 4
    let drawn!: () => void;
    const held = new Promise<void>((ok) => { drawn = ok; });
    const wide = readFileSync(join(__dirname, '..', '..', 'fonts', 'or3nQ6H-1_WfwkMZI_qYFrcdmg.woff2'));
    await page.route('**/fonts/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2', async (r) => { await held; await r.fulfill({ status: 200, contentType: 'font/woff2', body: wide }); });
    await installApp(page, { api: API({
      '/portal/context': STUDIO_CTX, '/sales/deals': { data: [{ ...contract(), contact_name: 'Ivy Chen', company: 'Juniper Floral Co.' }] }, '/sales/contacts': { data: [] },
      '/settings': { data: { stage_stale_days: {} } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] },
      [`/sales/deals/${DEAL}`]: dealRead({ deal: contract() }),
    }) as never });
    await page.goto(`/pipeline.html?deal=${DEAL}`, { waitUntil: 'commit' });   // the page's load waits for the font
    await expect(page.locator('.path .pstep.current')).toBeVisible();
    const was = await page.locator('.path').evaluate((p) => p.scrollWidth);
    drawn();
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    expect(await page.locator('.path').evaluate((p) => p.scrollWidth)).toBeGreaterThan(was + 10);
    await expect.poll(() => onStage(page)).toBe(true);
  });

  test('on the customer’s record, where it sits in the middle', async ({ page }) => {
    const rec = record();
    await installApp(page, { api: API({
      '/crm/record': { data: { ...rec.data, default_tab: 'deal', highlights: { ...rec.data.highlights, stage: 'contract' } } },
      [`/sales/deals/${DEAL}`]: dealRead({ deal: contract() }),
    }) as never });
    await page.goto(`/crm.html?client=${CLIENT}`);
    await expect(page.locator('#pathwrap .path .pstep.current')).toHaveAttribute('data-pstep', 'contract');
    await expect.poll(() => onStage(page)).toBe(true);
    await lateFont(page);
    await expect.poll(() => onStage(page)).toBe(true);
  });

  test('a bar the person has touched and scrolled stays where they put it', async ({ page }) => {
    await openDeal(page);
    const bar = page.locator('.path');
    // a touch on the bar, then the swipe back to its start (Playwright's WebKit can't drag a finger, so the
    // swipe is set directly); a late font after that leaves it there
    const box = (await bar.boundingBox())!;
    await page.touchscreen.tap(box.x + 10, box.y + box.height / 2);   // on a step that can't be pressed
    await bar.evaluate((el) => { el.scrollLeft = 0; });
    await lateFont(page);
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    expect(await bar.evaluate((el) => el.scrollLeft)).toBe(0);
  });
});

// ── the record's fixtures (as client-record-212.spec.ts's) ──
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
const DEAL = 'dddddddd-4444-4444-8444-dddddddddddd';
const PROJECT = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee';
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const HEADER = { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: 'ivy@juniper.example', phone: '', status: 'customer' };
const record = () => ({ data: {
  identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: PROJECT },
  header: HEADER, highlights: { value_cents: 500000, stage: 'proposal', owed_cents: 0 },
  sections: { overview: true, messages: true, deal: true, delivery: true, details: true },
  default_tab: 'delivery', canonical: { key: 'client', value: CLIENT },
} });
const DEAL_ROW = { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 500000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null };
const dealRead = (over: Record<string, unknown> = {}) => ({ data: {
  deal: DEAL_ROW, contact: { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example' },
  proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null,
  retainer_paid: { cents: 0, count: 0, last_at: null }, ...over,
} });
const PROJECT_READ = { data: {
  project: { id: PROJECT, name: 'Juniper Floral Co. website, shop and booking pages', status: 'active', client_visible: true },
  milestones: [], tasks: [], events: [], deliverables: [], approvals: [], progress: { total: 0, done: 0, pct: 0 },
} };
const API = (over: Record<string, unknown> = {}) => ({
  '/crm/record': record(),
  [`/sales/deals/${DEAL}`]: dealRead(),
  [`/sales/deals/${DEAL}/tasks`]: { data: [] },
  [`/projects/${PROJECT}`]: PROJECT_READ,
  '/crm/activity': { data: { items: [], upcoming: [], project_id: PROJECT, deal_id: DEAL, reply_to: null, reply_support_to: null } },
  '/sales/stages': { data: { chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 } } },
  [`/sales/contacts/${CID}`]: { data: { contact: { id: CID, name: 'Ivy Chen', company: 'Juniper Floral Co.', email: 'ivy@juniper.example', phone: '' }, custom_fields: [], deals: [] } },
  ...over,
});
