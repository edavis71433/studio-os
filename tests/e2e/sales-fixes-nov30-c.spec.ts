import { test, expect, type Page } from '@playwright/test';
import { installApp, onAsk } from './helpers/app';
import { pinClock } from './helpers/clock';
import { PAGE, PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';

// Sales items from the full hands-on test of Nov 30 2026, the simpler workflows:
//   275  Start a proposal starts from the deal (one package at its value) or the services you tick
//   276  the first draft box is ticked only while AI help is on, and the draft writes from the page's packages
//   277  the agreement is written from the proposal they accepted
//   278  the deal page saves a draft invoice (Save without sending)
//   279  a recurring invoice can be saved, not started, and started later on their yes
//   280  the proposal editor shows the live "Your project" card beside the cover too
// Every name, address and price is made up.

type Body = Record<string, any>;
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T20:00:00Z'); });

const DEAL = '27527527-5275-4275-8275-275275275275';
const NEW_ID = '27527527-1111-4111-8111-275275275275';
const SAM = { id: 'ct-275', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Juniper Floral', notes: '' };
const SERVICES = [{ name: 'Website build', price_cents: 380000 }, { name: 'Logo refresh', price_cents: 45000 }, { name: 'SEO: Homepage rewrite', price_cents: 40000 }];
function dealApi(over: Body = {}, deal: Body = {}) {
  const d = { id: DEAL, title: 'Juniper Floral site', stage: 'qualified', expected_value_cents: 480000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: SAM.id, converted_client_id: null, retainer: null, lost_reason: '', ...deal };
  return {
    '/sales/deals': { data: [{ ...d, source: 'manual', updated_at: '2026-11-29T12:00:00Z' }] },
    [`/sales/deals/${DEAL}`]: { data: { deal: d, contact: SAM, proposals: [], contracts: [], events: [], invoices: [], last_contacted_at: null, timeline: [], estimates: [], recurring: [], deposit_next: null, ...over } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 480000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
    '/sales/contacts': { data: [{ ...SAM, updated_at: '2026-11-29T12:00:00Z' }] },
    '/sales/templates': { data: [] }, '/sales/services': { data: SERVICES },
    '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Example Studio' } },
  };
}
const startBox = (page: Page) => page.locator('dialog.pp-start');
async function stubEditor(page: Page) {
  await page.route(/\/proposal(\.html)?\?id=/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Proposal editor</title><h1>Editor</h1>' }));
}

test.describe('275 + 276: Start a proposal', () => {
  async function openStart(page: Page, ai: Body | null) {
    const sent: Body[] = [];
    await installApp(page, { api: { ...dealApi(), ...(ai ? { '/sales/goal-ai': { data: ai } } : {}), [`POST /sales/deals/${DEAL}/proposals/page`]: (b: Body) => { sent.push(b); return { data: { id: NEW_ID, deal_id: DEAL } }; } } });
    await stubEditor(page);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    await expect(startBox(page)).toBeVisible();
    return sent;
  }
  test('it starts with one package at the deal’s value, and the first draft box follows AI help: off, it says so', async ({ page }) => {
    const sent = await openStart(page, { ai_on: false, can_switch: true, ready: true });
    await expect(startBox(page).locator('input[name="ppFrom"][value="deal"]')).toBeChecked();
    await expect(startBox(page).locator('label', { has: page.locator('input[name="ppFrom"][value="deal"]') })).toContainText('One package at the deal’s value, $4,800');
    await expect(startBox(page).locator('#ppSvcs')).toBeHidden();
    await expect(startBox(page).locator('#ppAi')).not.toBeChecked();
    await expect(startBox(page).locator('#ppAi')).toBeDisabled();
    await expect(startBox(page).locator('#ppAiWhy')).toContainText('AI help is off, so the words start empty.');
    await expect(startBox(page).locator('#ppAiWhy a')).toHaveAttribute('href', '/settings.html#goal');
    await startBox(page).locator('#ppStartGo').click();
    await page.waitForURL(new RegExp(`/proposal(\\.html)?\\?id=${NEW_ID}&deal=${DEAL}$`));   // no first draft asked for
    expect(sent).toEqual([{ design: 'photo', start: 'deal' }]);
  });

  // sales item 378: the deal's value counts the work already agreed, so an extra proposal or estimate never opens at it
  test('an extra proposal starts at nothing, and says so; so do the plain price list and an estimate', async ({ page }) => {
    const first = { id: PAGE_ID, title: 'Website', status: 'accepted', version: 1, line_items: [{ label: 'Website', qty: 1, unit_cents: 480000 }], subtotal_cents: 480000, created_at: '2026-11-20T12:00:00Z', decided_at: '2026-11-22T12:00:00Z' };
    await installApp(page, { api: { ...dealApi({ proposals: [first] }) } });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addProp').click();
    const from = startBox(page).locator('label', { has: page.locator('input[name="ppFrom"][value="deal"]') });
    await expect(from).toHaveText('One package, priced on the page. The work they already agreed to isn’t in it.');
    await startBox(page).locator('#ppPlain').click();
    await expect(page.locator('#propForm .pl-price').first()).toHaveValue('');
    await expect(page.locator('#propForm .pl-label').first()).toHaveValue('');
    await page.locator('#plCancel').click();
    await page.locator('#addEst').click();
    await expect(page.locator('#estForm .pl-price').first()).toHaveValue('');
  });

  test('Packages from your services: the ticked ones go, in order; with none ticked it asks', async ({ page }) => {
    const sent = await openStart(page, { ai_on: true, can_switch: true, ready: true });
    await expect(startBox(page).locator('#ppAi')).not.toBeChecked();   // sales item 334: the person ticks it
    await expect(startBox(page).locator('#ppAi')).toBeEnabled();
    await startBox(page).locator('input[name="ppFrom"][value="services"]').check();
    await expect(startBox(page).locator('#ppSvcs')).toBeVisible();
    await startBox(page).locator('#ppStartGo').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Tick the services that become packages' })).toBeVisible();
    expect(sent).toEqual([]);
    await startBox(page).locator('#ppSvcs label', { hasText: 'Logo refresh' }).locator('input').check();
    await startBox(page).locator('#ppSvcs label', { hasText: 'Website build' }).locator('input').check();
    await startBox(page).locator('#ppStartGo').click();
    await page.waitForURL(new RegExp(`/proposal(\\.html)?\\?id=${NEW_ID}&deal=${DEAL}$`));   // sales item 334: the box left unticked asks for no draft
    expect(sent).toEqual([{ design: 'photo', packages: ['Website build', 'Logo refresh'] }]);
  });
});

test.describe('276 + 280: the proposal editor', () => {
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
  test('280: the cover’s box carries the live total, and a price change shows there at once', async ({ page }) => {
    await openEditor(page);
    const card = page.locator('.pp-cover .ed-proj');
    await expect(card).toContainText('Your project');
    await expect(card.locator('[data-pp-total]')).toHaveText('$3,900');
    await page.locator('input[data-path="price.packages.1.cents"]').fill('4100');
    await expect(card.locator('[data-pp-total]')).toHaveText('$4,100');
    await expect(card).toContainText('Part 1 of 2, $2,050');
    await expect(card.getByRole('link', { name: 'To the prices' })).toHaveAttribute('href', '#pp-price');
  });
  test('276: the first draft is asked with the page’s packages and add-ons, never a price', async ({ page }) => {
    const empty = { ...PAGE, sections: PAGE.sections.map((s) => (s.kind === 'do' ? { ...s, items: s.items.map(() => ({ title: '', text: '', date: '' })) } : s.kind === 'asked' ? { ...s, body: '', who: '' } : s.kind === 'when' ? { ...s, items: s.items.map((i) => ({ ...i, text: '' })) } : s)) };
    const asks: Body[] = [];
    await openEditor(page, { [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead({ page: empty }), 'POST /sales/ai/draft': (b: Body) => { asks.push(b); return { data: { words: { title: '', asked: { quote: '', who: '' }, do: [{ title: 'Phones first', text: 'Big buttons.' }], when: [], letter: '' }, from: 'Sam’s messages', cost_cents: 0.4 } }; } });
    await page.getByRole('button', { name: 'Write the words for me' }).click();
    await expect.poll(() => asks.length).toBe(1);
    expect(asks[0].offer.packages.map((p: Body) => p.name)).toEqual(['Essentials', 'Growth', 'Signature']);
    expect(asks[0].offer.packages[1].points).toEqual(['7 pages', 'I write the words with you']);
    expect(asks[0].offer.addons.map((a: Body) => a.name)).toEqual(['Online ordering for pickup', 'Photo half-day', 'Logo tidy-up']);
    expect(JSON.stringify(asks[0].offer)).not.toContain('390000');
  });
});

test.describe('277: the agreement from the proposal they accepted', () => {
  const ACCEPTED = { id: 'pr-277', title: 'A new website for Juniper Floral', status: 'accepted', version: 1, decided_at: '2026-11-30T06:49:35Z', expires_at: '2099-01-01T00:00:00Z',
    line_items: [{ label: 'Domain and hosting set-up', qty: 1, unit_cents: 15000 }, { label: 'Full site', qty: 1, unit_cents: 560000 }, { label: 'Extra page', qty: 1, unit_cents: 30000 }, { __meta__: { discount: { mode: 'percent', value: 10 } } }],
    subtotal_cents: 605000, total_cents: 544500, terms: 'Hosting is billed on its own after launch.',
    page: { v: 1, design: 'photo', cover: { title: 'A new website for Juniper Floral' }, chosen: { package: 'p3', addons: ['a1'], at: '2026-11-30T06:49:35Z' },
      sections: [
        { id: 's2', kind: 'do', title: '', body: '', who: '', live_by: '', items: [{ title: 'A site made for phones', text: 'Big buttons and your menu one tap away.', date: '' }] },
        { id: 's3', kind: 'when', title: '', body: '', who: '', live_by: 'January 8', items: [{ title: 'Week 1', date: 'Dec 7', text: 'Kick-off call' }, { title: 'Week 2', date: 'Dec 14', text: 'The design' }] },
        { id: 's4', kind: 'price', title: '', body: '', who: '', live_by: '', items: [] },
      ],
      price: { lines: [{ label: 'Domain and hosting set-up', qty: 1, unit_cents: 15000 }], addons: [{ id: 'a1', name: 'Extra page', detail: 'One more page, written for you', cents: 30000, starts: false, in: [] }, { id: 'a2', name: 'Blog set-up', detail: '', cents: 60000, starts: false, in: ['p3'] }],
        packages: [{ id: 'p1', name: 'Starter site', blurb: '', cents: 240000, points: [], badge: '', starts: false }, { id: 'p3', name: 'Full site', blurb: 'With search set-up', cents: 560000, points: ['8 pages', 'Search set-up'], badge: '', starts: true }] } } };
  // sales item 345 (Dec 21 live check): drafted at 4:12 PM Pacific, the text to sign said "accepted on Dec 22, 2026" under
  // "Effective date: December 21, 2026", because the day was cut from the accept's UTC stamp
  for (const [who, tz, at, day, long] of [
    ['a Burbank studio at 4:12 PM', 'America/Los_Angeles', '2026-12-22T00:12:00Z', 'Dec 21, 2026', 'December 21, 2026'],
    ['a Burbank studio at 9 AM', 'America/Los_Angeles', '2026-12-21T17:00:00Z', 'Dec 21, 2026', 'December 21, 2026'],
    ['a New York studio at 1:30 AM', 'America/New_York', '2026-12-22T06:30:00Z', 'Dec 22, 2026', 'December 22, 2026'],
  ]) test(`345: %s: the agreement to sign says one day, ${day}`.replace('%s', who), async ({ page }) => {
    await pinClock(page, at);
    // the same page's other two moments: a proposal taken back then, and an estimate good until then
    const taken = { ...ACCEPTED, id: 'pr-345w', status: 'withdrawn', decided_at: null, withdrawn_at: at, page: null }, est = { id: 'es-345', title: 'Logo', status: 'sent', line_items: [{ label: 'Logo', qty: 1, unit_cents: 10000 }], total_cents: 10000, subtotal_cents: 10000, sent_at: '2026-12-01T18:00:00Z', created_at: '2026-12-01T18:00:00Z', expires_at: new Date(Date.parse(at) + 60_000).toISOString() };
    await installApp(page, { api: dealApi({ proposals: [{ ...ACCEPTED, decided_at: at }, taken], estimates: [est], studio_tz: tz }, { stage: 'contract' }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('#detailInner')).toContainText(`Withdrawn ${day}`);
    await expect(page.locator('#detailInner')).toContainText(`Good until ${day}`);
    await page.locator('#addCon').click();
    const text = page.locator('#conForm textarea');
    await expect(text).toHaveValue(new RegExp(`chose in the proposal they accepted on ${day};`), { timeout: 7000 });
    await expect(text).toHaveValue(new RegExp(`Effective date: ${long}`));
  });

  test('it is written from what they chose, with nothing in square brackets left to fill', async ({ page }) => {
    await installApp(page, { api: dealApi({ proposals: [ACCEPTED] }, { stage: 'contract' }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#addCon').click();
    const body = page.locator('#conForm textarea');
    await expect.poll(async () => (await body.inputValue()).length, { timeout: 7000 }).toBeGreaterThan(10000);
    await expect(page.locator('#conPkg')).toHaveValue('accepted');
    await expect(page.locator('#conPkg option[value="accepted"]')).toHaveText('Their accepted proposal: A new website for Juniper Floral');
    const text = await body.inputValue();
    for (const line of ['Project:        A new website for Juniper Floral', 'Package:        Full site, with Extra page', 'Project fee:    $5,445.00 (flat)', 'Timeline:       Live by January 8, as set out below',
      'Full site: With search set-up', '  - 8 pages', 'Extra page: One more page, written for you', 'Blog set-up (included in Full site)', 'Domain and hosting set-up (always included)',
      'A site made for phones: Big buttons and your menu one tap away.', 'Week 1, Dec 7: Kick-off call', 'Hosting is billed on its own after launch.', 'Sam Lee chose in the proposal they accepted on Nov 30, 2026'])
      expect(text).toContain(line);
    expect(text).toMatch(/Discount\s+-\$605/);
    expect(text).not.toMatch(/\[[A-Z]{2}[^\]\n]*\]/);   // no [BLANK] to fill (the signature line's own words are not one)
    expect(text).toContain('PROJECT AGREEMENT');
    // a standard agreement is still one pick away
    await page.locator('#conPkg').selectOption('growth');
    await expect.poll(async () => body.inputValue()).toContain('Package:        Growth');
  });
});

test.describe('278: the deal page saves a draft invoice', () => {
  test('Save without sending makes a draft; Send invoice sends', async ({ page }) => {
    const posts: Body[] = [];
    await installApp(page, { api: { ...dealApi({}, { stage: 'won' }), [`POST /sales/deals/${DEAL}/invoice`]: (b: Body) => { posts.push(b); return b.send === false ? { data: { id: 'inv-1', status: 'open' }, saved: true, url: null, emailed: false } : { data: { id: 'inv-2', status: 'open' }, url: 'https://pay.example.test/x', emailed: true }; } } });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#sendInvoice').click();
    await page.locator('#invForm input').fill('700');
    await page.locator('#invForm').getByRole('button', { name: 'Save without sending' }).click();
    await expect.poll(() => posts).toEqual([{ purpose: 'service', amount_cents: 70000, expect_cents: 70000, send: false }]);
    await expect(page.locator('.dds-toast').filter({ hasText: 'Invoice saved, not sent yet.' })).toBeVisible();
    await page.locator('#sendInvoice').click();
    await page.locator('#invForm input').fill('700');
    await page.locator('#invForm').getByRole('button', { name: 'Send invoice' }).click();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1]).toEqual({ purpose: 'service', amount_cents: 70000, expect_cents: 70000 });
  });
});

test.describe('279: a recurring invoice can be saved, not started', () => {
  test('Save, start later saves it paused; its row says so, and Start asks before it starts', async ({ page }) => {
    const posts: Body[] = [], acts: string[] = [];
    const saved = { id: 'rec-279', title: 'Website care', amount_cents: 50000, every: 'month', next_on: '2026-12-01', times: null, sent_count: 0, status: 'paused', paused_reason: 'not_started' };
    let recurring: Body[] = [];
    const api = dealApi({}, { stage: 'won' }) as Body;
    api[`/sales/deals/${DEAL}`] = () => ({ data: { ...(dealApi({ recurring }, { stage: 'won' }) as Body)[`/sales/deals/${DEAL}`].data } });
    await installApp(page, { api: { ...api,
      [`POST /sales/deals/${DEAL}/recurring`]: (b: Body) => { posts.push(b); recurring = [saved]; return { data: { recurring: saved, sent: null, saved: true } }; },
      'POST /sales/recurring/rec-279/resume': () => { acts.push('resume'); recurring = [{ ...saved, status: 'active', paused_reason: '' }]; return { data: { ...saved, status: 'active', paused_reason: '' } }; },
    } });
    const asked: string[] = [];
    await onAsk(page, (q) => { asked.push(q); return true; });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#setupRecurring').click();
    await page.locator('#recForm [data-rf="title"]').fill('Website care');
    await page.locator('#recForm [data-rf="amt"]').fill('500');
    await page.locator('#recForm [data-rf="on"]').fill('2026-12-01');
    await page.locator('#recForm').getByRole('button', { name: 'Save, start later' }).click();
    await expect.poll(() => posts).toEqual([{ title: 'Website care', amount_cents: 50000, every: 'month', first_on: '2026-12-01', times: null, start: false }]);
    await expect(page.locator('.dds-toast').filter({ hasText: 'Recurring invoice saved, not started.' })).toBeVisible();
    const row = page.locator('[data-rec="rec-279"]');
    await expect(row).toContainText('Saved, not started.');
    await row.getByRole('button', { name: 'Start', exact: true }).click();
    await expect.poll(() => acts).toEqual(['resume']);
    expect(asked[0]).toContain('Start this recurring invoice? The first one goes out Dec 1, 2026.');
  });
});
