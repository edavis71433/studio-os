import { test, expect, type Page } from '@playwright/test';
import { installApp, onAsk, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Sales round five (Dec 7), the page halves. The server halves are in tests/presence:
//   321  Withdraw on a sent proposal (withdraw_proposal_321_test.mjs); its link says it is closed
//   320  the link names its proposal (linked_proposal_320_test.mjs): the page draws what the server picks
//   309  the late fee's amount then days, typed in a row: one save at a time, the last one says 1 day
//   310  the deal's invoice row shows the client's "paid another way", Zelle written as they picked it
//   313  a taken-back agreement's day is the studio's own, not UTC's
//   314  a deposit and an unrelated invoice are two invoices, not a payment plan
//   246  To-dos says when its list stops at the 200 soonest; "Studio OS" inside a client
//   245  I've dealt with it on an enquiry: marked answered, and its follow-ups stop (the email's link opens it)
//   242  the customer record: one last-talked rule, one short row of figures, and Not billed yet
//   243  the Inbox: a conversation as bubbles and thin lines; payment news as one "Money in this week" row
//   318  follow-up: the shared ask boxes sit in the middle on every page; the Add customer box keeps its 8vh
//   315  the agreement's title with no name for the work; Invoices' receipt tick box (the toast is in
//        documents-nov23.spec, the deal's tick box in invoice-payments.spec, Not now in estimates-recurring.spec)
// Every name, address and amount is made up. The clock is pinned.

const DEAL = '22222222-2222-4222-8222-222222222222';
const PROP = '66666666-6666-4666-8666-666666666666';
const at = (d: number) => daysFrom(PINNED_NOW, d);
const LINES = [{ label: 'Set-up, test', qty: 1, unit_cents: 100 }];

function dealApi(proposals: unknown[], more: { contracts?: unknown[]; invoices?: unknown[] } = {}) {
  return {
    '/sales/deals': { data: [{ id: DEAL, title: 'Tester Co website', stage: 'proposal', source: 'manual', expected_value_cents: 0, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: at(-1), next_step: null, next_step_at: null }] },
    [`/sales/deals/${DEAL}`]: { data: {
      deal: { id: DEAL, title: 'Tester Co website', stage: 'proposal', expected_value_cents: 0, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null, lost_reason: '' },
      contact: { id: 'ct-1', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Tester Co', notes: '' },
      proposals, contracts: more.contracts || [], events: [], invoices: more.invoices || [], last_contacted_at: null, timeline: [], estimates: [], recurring: [],
    } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
    '/sales/contacts': { data: [{ id: 'ct-1', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Tester Co', updated_at: at(-1) }] },
    '/sales/templates': { data: [] },
    '/sales/services': { data: [] },
    '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Brightline Studio' } },
  };
}
const sent = { id: PROP, title: 'Website care, test', line_items: LINES, subtotal_cents: 100, total_cents: 100, status: 'sent', version: 1, sent_at: at(-4), expires_at: at(26), first_viewed_at: null };
async function recordWithdraws(page: Page) {
  const writes: string[] = [];
  await page.route((u) => /\/functions\/v1\/presence\/sales\/proposals\/[0-9a-f-]{36}\/withdraw$/.test(u.pathname), async (route) => {
    writes.push(new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: PROP, status: 'withdrawn' } }) });
  });
  return writes;
}
const billing = (page: Page) => page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
const PATIENT = { timeout: 20_000 };

test.describe('321: Withdraw a sent proposal', () => {
  test('the deal offers Withdraw beside Copy link, asks first, then takes it back', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([sent]) });
    const writes = await recordWithdraws(page);
    const asked: string[] = [];
    await onAsk(page, (q) => { asked.push(q); return true; });
    await billing(page);
    const wd = page.getByRole('button', { name: 'Withdraw', exact: true });
    await expect(wd).toBeVisible(PATIENT);
    await expect(page.getByRole('button', { name: 'Copy link', exact: true })).toBeVisible();
    await wd.click();
    await expect.poll(() => writes, PATIENT).toEqual([`/sales/proposals/${PROP}/withdraw`]);
    expect(asked[0]).toContain('Withdraw this proposal? Its link will tell Sam Lee it’s closed, and it can’t be accepted.');
  });

  test('saying no takes nothing back; an answered proposal has no Withdraw', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([sent, { ...sent, id: '77777777-7777-4777-8777-777777777777', title: 'A new website', status: 'accepted', decided_at: at(-10) }]) });
    const writes = await recordWithdraws(page);
    let n = 0;
    await onAsk(page, () => { n++; return false; });
    await billing(page);
    const wd = page.getByRole('button', { name: 'Withdraw', exact: true });
    await expect(wd).toHaveCount(1, PATIENT);   // the sent one only
    await wd.click();
    await expect.poll(() => n, PATIENT).toBe(1);
    expect(writes).toEqual([]);
  });

  test('a withdrawn one reads Withdrawn, with the day, and offers Revise', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([{ ...sent, status: 'withdrawn', withdrawn_at: at(-1), withdrawn_why: 'studio' }]) });
    await billing(page);
    const row = page.locator('.row2').filter({ hasText: 'Website care, test' }).first();
    await expect(row).toContainText('Withdrawn', PATIENT);
    await expect(row.getByRole('button', { name: 'Withdraw', exact: true })).toHaveCount(0);
    await expect(row.getByRole('button', { name: /Revise/ })).toBeVisible();
    // sales item 328: the deal's money facts say it was withdrawn, not "drafted, not sent"
    await expect(page.locator('#detailInner')).toContainText('Proposal withdrawn');
    await expect(page.locator('#detailInner')).not.toContainText('Proposal drafted, not sent');
  });

  test('329: a monthly-only proposal’s row on the deal reads its monthly price, not $0', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([{ ...sent, line_items: [{ __meta__: { recurring: { label: 'Website care, test', cents: 100, every: 'month' } } }], subtotal_cents: 0, total_cents: 0 }]) });
    await billing(page);
    await expect(page.locator('.row2').filter({ hasText: 'Website care, test' }).first()).toContainText('Website care, test — $1 a month', PATIENT);
  });

  test('its link tells the client it is closed, and whom to ask', async ({ page }) => {
    await pinClock(page);
    await page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
      kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: DEAL },
      proposal: { ...sent, status: 'withdrawn', withdrawn_at: at(-1), expired: false, schedule: null, studio_email: 'hello@brightline.example' },
      proposal_pending: false, contract: null, contract_pending: false, contract_withdrawn: false, deposit: null,
      ask: { email: 's***@example.org', needs_email: false }, client: { name: 'Sam Lee', business: 'Tester Co' },
    } }) }));
    await page.goto('/sign.html?t=Zmxvdw.abc123');
    await expect(page.locator('#main')).toContainText('This proposal is closed. Contact Brightline Studio at hello@brightline.example if you have questions.', PATIENT);
    await expect(page.locator('#main a[href="mailto:hello@brightline.example"]')).toBeVisible();
    await expect(page.locator('#accept')).toHaveCount(0);
  });
});

test.describe('315: small words and drawing', () => {
  const serveFlow = (page: Page, contract: Record<string, unknown>, proposal: Record<string, unknown>) => page.route('**/functions/v1/presence/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
    kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: DEAL }, proposal, proposal_pending: false, contract, contract_pending: false, contract_withdrawn: false, deposit: null,
    studio_signer: null, ask: { email: 's***@example.org', needs_email: false }, client: { name: 'Sam Lee', business: 'Tester Co' },
  } }) }));
  const plain = { id: PROP, title: 'Proposal', line_items: LINES, subtotal_cents: 100, currency: 'usd', terms: '', status: 'accepted', version: 1, sent_at: at(-4), decided_at: at(-3), expires_at: at(26), expired: false, schedule: null };
  const agreement = { id: 'k-315', title: 'Service agreement', body: 'We build the site.', content_hash: 'h315', status: 'sent', signed_at: null, signer_name: null };

  test('the agreement with no name for the work reads "Your agreement from …", signed or not', async ({ page }) => {
    await pinClock(page);
    await serveFlow(page, agreement, plain);
    await page.goto('/sign.html?t=Zmxvdw.abc315');
    await expect(page.locator('h1')).toHaveText('Your agreement from Brightline Studio', PATIENT);
    await page.unroute('**/functions/v1/presence/**');
    await serveFlow(page, { ...agreement, status: 'signed', signed_at: at(-1), signer_name: 'Sam Lee', signer_email: 'sam@example.org', countersigned_name: '', countersigned_title: '', countersigned_at: null }, plain);
    await page.goto('/sign.html?t=Zmxvdw.abc315');
    await expect(page.locator('h1')).toHaveText('Your agreement from Brightline Studio', PATIENT);
    await expect(page.locator('h1')).not.toContainText('proposal');
  });

  test('Invoices: the receipt tick boxes in its dialogs are tick-box sized', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { '/sales/receivables': { data: { items: [], total_cents: 0 } } } as never });
    await page.goto('/invoices.html');
    const sizes = await page.evaluate(() => ['payRcpt', 'editResend'].map((id) => { const el = document.getElementById(id); const cs = el ? getComputedStyle(el) : null; return cs ? [cs.width, cs.height] : null; }));
    expect(sizes).toEqual([['18px', '18px'], ['18px', '18px']]);
  });
});

test.describe('309, 310, 314: money on the deal and in Settings', () => {
  const INV = (n: number, over: Record<string, unknown>) => ({ id: `aaaaaaaa-000${n}-4000-8000-00000000000${n}`, number: 12 + n, title: 'Invoice', amount_cents: 100, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/' + n, due_date: null, sent_at: at(-2), created_at: at(-3), paid_at: null, ...over });

  test('314: a deposit and an unrelated $1 invoice are two invoices, not a payment plan', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([], { invoices: [INV(1, { title: 'Deposit', purpose: 'deposit', amount_cents: 60000 }), INV(2, { amount_cents: 100 })] }) });
    await billing(page);
    await expect(page.locator('#detailInner')).toContainText('2 invoices · $601 total', PATIENT);
    await expect(page.locator('#detailInner')).not.toContainText('Payment plan');
  });

  test('314: a proposal paid in parts still reads as its payment plan', async ({ page }) => {
    await pinClock(page);
    const plan = { ...sent, status: 'accepted', decided_at: at(-3), created_at: at(-5), line_items: [{ label: 'Website', qty: 1, unit_cents: 120000 }, { __meta__: { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] } }] };
    await installApp(page, { api: dealApi([plan], { invoices: [INV(1, { title: 'Part 1 of 2', purpose: 'deposit', amount_cents: 60000 }), INV(2, { title: 'Part 2 of 2', amount_cents: 60000 })] }) });
    await billing(page);
    await expect(page.locator('#detailInner')).toContainText('Payment plan: 2 stages · $1,200 total', PATIENT);
  });

  test('328: a schedule made from the deal’s value reads as a payment plan', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([], { invoices: [INV(1, { title: 'Payment 1 of 2', amount_cents: 100 }), INV(2, { title: 'Payment 2 of 2', amount_cents: 100 })] }) });
    await billing(page);
    await expect(page.locator('#detailInner')).toContainText('Payment plan: 2 stages · $2 total', PATIENT);
  });

  test('328: a deposit and a balance made together are a plan too, with a stray invoice counted beside it', async ({ page }) => {
    await pinClock(page);
    const api = dealApi([], { invoices: [INV(1, { title: 'Deposit', amount_cents: 3300 }), INV(2, { title: 'Balance', amount_cents: 6700 })] }) as Record<string, { data: Record<string, unknown> }>;
    api[`/sales/deals/${DEAL}`].data.payment_plan = { count: 2 };
    await installApp(page, { api });
    await billing(page);
    await expect(page.locator('#detailInner')).toContainText('Payment plan: 2 stages · $100 total', PATIENT);
    await expect(page.locator('#detailInner')).not.toContainText('2 invoices ·');
    (api[`/sales/deals/${DEAL}`].data.invoices as unknown[]).push(INV(3, { title: 'Extra page', amount_cents: 1000 }));
    await page.reload();
    await expect(page.locator('#detailInner')).toContainText('Payment plan: 2 stages, and 1 more invoice · $110 total', PATIENT);
  });

  test('374: the retainer says it bills less than they agreed to, and Change the amount starts at what they agreed', async ({ page }) => {
    await pinClock(page);
    const api = dealApi([{ ...sent, status: 'accepted', decided_at: at(-2) }]) as Record<string, { data: Record<string, unknown> }>;
    const d = api[`/sales/deals/${DEAL}`].data;
    (d.deal as Record<string, unknown>).retainer = { status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_x' };
    d.plan_short = { words: 'They agreed to $200 a month. The retainer bills $150.', fix: 'Nothing changes by itself. To bill it all, change the amount to $200 a month.', amount_cents: 20000, every: 'month', status: 'active', agreed: '$200 a month', bills: '$150', key: '20000m0y15000month' };
    await installApp(page, { api });
    await billing(page);
    await expect(page.locator('#planShort')).toContainText('They agreed to $200 a month. The retainer bills $150.', PATIENT);
    await expect(page.locator('#planShort')).toContainText('Nothing changes by itself.');
    await page.locator('#retAmount').click();
    await expect(page.locator('#ret-new-amt')).toHaveValue('200.00');
  });

  test('310: the deal’s invoice row shows their "paid another way", with Zelle as they picked it', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi([], { invoices: [INV(1, { client_says_paid: { method: 'zelle', on: at(-1).slice(0, 10), at: at(-1) } })] }) });
    await billing(page);
    await expect(page.locator('#detailInner')).toContainText(`They say they paid by Zelle on`, PATIENT);
    await expect(page.locator('#detailInner')).toContainText('Record payment confirms it');
    await expect(page.locator('#detailInner')).not.toContainText('by zelle');
  });

  test('309: the late fee typed amount-then-days saves one at a time, and the last save says 1 day', async ({ page }) => {
    const puts: Array<Record<string, unknown>> = [];
    let flying = 0, most = 0;
    const SETTINGS = { industry_key: 'generic', stage_stale_days: { lead: 7, qualified: 10, proposal: 14, contract: 7 }, late_fee_mode: 'flat', late_fee_value: 500, late_fee_days: 7 };
    await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Brightline Studio' } }, '/settings': { data: SETTINGS }, '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: {} } } } as never });
    await page.route((u) => u.pathname.endsWith('/presence/settings'), async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const body = route.request().postDataJSON();
      puts.push(body); flying++; most = Math.max(most, flying);
      if (puts.length === 1) await new Promise((r) => setTimeout(r, 1500));   // the first answer comes late
      flying--;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...SETTINGS, ...body } }) });
    });
    await page.goto('/settings.html');
    const value = page.locator('#f-latevalue'), days = page.locator('#f-latedays');
    await expect(value).toBeEnabled(PATIENT);
    await value.fill('10');
    await days.fill('1');   // leaving the amount for the days sends the amount's save
    await days.press('Tab');
    await expect.poll(() => puts.length, PATIENT).toBe(2);
    expect(most).toBe(1);   // one save at a time
    expect(puts[1]).toMatchObject({ late_fee_mode: 'flat', late_fee_value: 1000, late_fee_days: 1 });
    await expect(days).toHaveValue('1');
  });
});

test.describe('333: the late fee can be $0', () => {
  test('a $0 amount saves, with no "Enter the fee amount"', async ({ page }) => {
    await pinClock(page);
    const puts: Array<Record<string, unknown>> = [];
    const SETTINGS = { industry_key: 'generic', stage_stale_days: { lead: 7, qualified: 10, proposal: 14, contract: 7 }, late_fee_mode: 'flat', late_fee_value: 500, late_fee_days: 7 };
    await installApp(page, { api: { '/identity': { data: { site_id: 's1', business_name: 'Brightline Studio' } }, '/settings': { data: SETTINGS }, '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: {} } } } as never });
    await page.route((u) => u.pathname.endsWith('/presence/settings'), async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const body = route.request().postDataJSON(); puts.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...SETTINGS, ...body } }) });
    });
    await page.goto('/settings.html');
    const value = page.locator('#f-latevalue');
    await expect(value).toBeEnabled(PATIENT);
    await value.fill('0');
    await value.press('Tab');
    await expect.poll(() => puts.length, PATIENT).toBe(1);
    expect(puts[0]).toMatchObject({ late_fee_mode: 'flat', late_fee_value: 0 });
    await expect(page.locator('#fs-f-latevalue')).not.toContainText('Enter the fee amount');
    await expect(value).toHaveValue('0.00');   // the 0 just saved stays in the box, not an empty one
    // an empty box is still not a fee: it says so and saves nothing
    await value.fill('');
    await value.press('Tab');
    await expect(page.locator('#fs-f-latevalue')).toContainText('Enter the fee amount', PATIENT);
    expect(puts.length).toBe(1);
  });
});

test.describe('313: a taken-back agreement says the studio’s own day', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('taken back at 9:30 PM Pacific reads that day, not the next one (UTC’s)', async ({ page }) => {
    await pinClock(page);
    const back = '2026-11-21T05:30:00Z';   // Nov 20, 9:30 PM in Burbank
    await installApp(page, { api: dealApi([], { contracts: [{ id: 'k-313', title: 'Service agreement', body: 'x', status: 'voided', signer_name: '', signed_at: null, version: 1, terms_snapshot: {}, withdrawn_at: back, withdrawn_why: 'studio' }] }) });
    await billing(page);
    await expect(page.locator('#detailInner')).toContainText('taken back Nov 20, 2026', PATIENT);
    await expect(page.locator('#detailInner')).not.toContainText('taken back Nov 21');
  });
});

test.describe('246: small words and a silent limit', () => {
  test('To-dos says when the list stops at the 200 soonest', async ({ page }) => {
    await pinClock(page);
    const items = [{ id: 't1', kind: 'todo', title: 'Call the printer', for: 'me', context: 'Your own to-do', href: '/todos.html', due: null }];
    await installApp(page, { api: { '/sales/tasks': { data: { items, total: 1, done: [], done_days: 14, partial: false, cut: true } } } as never });
    await page.goto('/todos.html');
    await expect(page.getByText('This list shows the 200 soonest to-dos, so some aren’t here. Mark some done and the rest come up.')).toBeVisible(PATIENT);
  });
  test('a list that wasn’t cut says nothing of it', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { '/sales/tasks': { data: { items: [], total: 0, done: [], done_days: 14, partial: false, cut: false } } } as never });
    await page.goto('/todos.html');
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.getByText('200 soonest')).toHaveCount(0);
  });
});

test.describe('245: an enquiry answered off the Inbox', () => {
  test('the day-later email’s link opens it; I’ve dealt with it marks it answered and stops the follow-ups', async ({ page }) => {
    await pinClock(page);
    const row = { id: 'l-7', form_kind: 'contact', name: 'Sam Lee', email: 'sam@example.com', phone: '', message: 'Do you cater for forty people?', source_page: '/contact/', status: 'new', created_at: at(-2), followups: { sent: [], off: false, next: { n: 1, at: at(1) } } };
    await installApp(page, { api: {
      '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], last_published: null, pending_approvals: [], client_messages: [], enquiries: [] } },
      '/forms/inbox': { data: { submissions: [row], unread: 1, followups_on: true } },
      '/notifications': { data: [], unread_count: 0 },
    } as never });
    let posted: unknown = null;
    await page.route('**/functions/v1/presence/forms/inbox/l-7', (route) => { if (route.request().method() !== 'POST') return route.fallback(); posted = route.request().postDataJSON(); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"ok":true}}' }); });
    await page.goto('/inbox.html#enquiries?sel=lead:l-7');
    const pane = page.locator('#rpane');
    await expect(pane.locator('.pname')).toContainText('Sam Lee', PATIENT);
    await expect(pane.locator('.lfu')).toContainText('Follow-up 1 goes');
    await pane.getByRole('button', { name: 'I’ve dealt with it' }).click();
    await expect.poll(() => posted).toEqual({ status: 'replied' });
    await expect(page.locator('.dds-toast', { hasText: 'Marked as dealt with. It’s off Needs reply.' })).toBeVisible();
    await expect(pane.locator('.lfu').last()).toHaveText('Follow-ups stopped: you answered them.');
    await expect(pane.getByRole('button', { name: 'I’ve dealt with it' })).toHaveCount(0);
  });
});

test.describe('242: the customer record', () => {
  const CLIENT = 'cccccccc-1111-4111-8111-cccccccccccc', CID = 'cccccccc-2222-4222-8222-cccccccccccc', CUST = 'cccccccc-3333-4333-8333-cccccccccccc', RDEAL = 'cccccccc-4444-4444-8444-cccccccccccc';
  const record = { data: {
    identity: { contact_id: CID, deal_id: RDEAL, client_id: CUST, customer_site_id: CLIENT, project_id: null },
    header: { name: 'Harbor Lane Bakery', person: 'Ana Ruiz', company: 'Harbor Lane Bakery', email: 'ana@harbor.example', phone: '', status: 'customer' }, highlights: {},
    sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT },
  } };
  const deal = (over: Record<string, unknown> = {}) => ({ data: {
    deal: { id: RDEAL, title: 'Website rebuild', stage: 'won', expected_value_cents: 50000, contact_id: CID, converted_client_id: CUST, next_step: 'Send the corrected agreement and ask for the deposit before the launch', next_step_at: null, expected_close: null, source: 'manual', retainer: null },
    contact: { id: CID, name: 'Ana Ruiz', email: 'ana@harbor.example' },
    proposals: [], contracts: [], events: [], timeline: [], estimates: [], recurring: [], last_contacted_at: at(-120),
    invoices: [{ id: 'aaaaaaaa-9999-4999-8999-aaaaaaaaaaaa', number: 13, title: 'Test invoice', amount_cents: 100, purpose: 'service', status: 'paid', paid_at: at(-3), stripe_url: null, created_at: at(-4) }], ...over,
  } });
  const api = (over: Record<string, unknown> = {}) => ({
    '/crm/record': record, [`/sales/deals/${RDEAL}`]: deal(),
    '/crm/activity': { data: { items: [{ id: 'm1', kind: 'message', type: 'message', title: 'The client sent a message', body: 'Can we add a menu page?', at: at(-21), meta: null, href: null }], upcoming: [], reply_to: null, reply_support_to: null } },
    '/sales/stages': { data: { chances: {} } },
    [`/sales/customers/${CUST}`]: { data: { website: { state: 'ours', site_id: CLIENT, address: 'https://harbor.example', live: true, last_published_at: at(-10), in_trash: false }, portal: { state: 'joined' }, offers: [] } },
    [`/sales/contacts/${CID}`]: { data: { contact: { id: CID, name: 'Ana Ruiz', company: 'Harbor Lane Bakery', email: 'ana@harbor.example', phone: '' }, custom_fields: [], deals: [] } },
    ...over,
  });
  const tile = (page: Page, k: string) => page.locator('#hlpanel .hl').filter({ has: page.locator('.hl-k', { hasText: new RegExp('^' + k + '$') }) });

  test('the Deal tab’s Last talked is the top tile’s, never "4 months ago" under "3 weeks ago"', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api() as never });
    await page.goto(`/crm.html?client=${CLIENT}`);
    await expect(tile(page, 'Last talked')).toContainText('3 weeks ago', PATIENT);
    await page.goto(`/crm.html?client=${CLIENT}&tab=deal`);
    const kv = page.locator('#tabbody .kv');
    await expect(kv).toContainText('Last talked', PATIENT);
    await expect(kv).toContainText('3 weeks ago · they wrote last');
    await expect(kv).not.toContainText('4 months');
    await expect(kv).not.toContainText('Last contacted');
    // sales item 328: What now names what isn't billed, as the Invoices tab does
    await expect(page.locator('#tabbody')).toContainText('$499 of the agreed $500 isn’t billed yet.');
    await expect(tile(page, 'Outstanding')).toContainText('$499 not billed yet');
    await expect(tile(page, 'Outstanding')).not.toContainText('All paid up');
  });

  test('the five figures are one short row, on a computer and on a phone', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api() as never });
    await page.goto(`/crm.html?client=${CLIENT}`);
    await expect(page.locator('#hlpanel .hl')).toHaveCount(5, PATIENT);
    const tops = await page.locator('#hlpanel .hl').evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))]);
    expect(tops.length, 'one row').toBe(1);
    const h = await page.locator('#hlpanel .hl-panel').evaluate((el) => el.getBoundingClientRect().height);
    expect(h).toBeLessThanOrEqual(130);   // it was about 270: two or three rows, and 122px of the page's .wrap padding on the next step
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);   // the row scrolls, the page doesn't
  });

  test('a won deal with $499 of $500 never billed says so, and the next step bills it', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api() as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    const panel = page.locator('#moneyPanel');
    await expect(panel.locator('#mpUnbilled')).toContainText('Not billed yet', PATIENT);
    await expect(panel.locator('#mpUnbilled')).toContainText('$499');
    await expect(panel.locator('#mpUnbilled')).toContainText('of $500 agreed');
    await expect(panel).toContainText('$499 of the agreed $500 isn’t billed yet.');
    await expect(panel).not.toContainText('Nothing is owed');
    await panel.locator('#moneyNext').click();
    await expect(page.locator('#bf-amt')).toHaveValue('499.00');
    await expect(page.locator('#bf-hint')).toContainText('isn’t billed yet, so it’s filled in.');
  });

  test('a deal not yet agreed shows no Not billed yet', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api({ [`/sales/deals/${RDEAL}`]: deal({ deal: { id: RDEAL, title: 'Website rebuild', stage: 'proposal', expected_value_cents: 50000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null }, invoices: [] }) }) as never });
    await page.goto(`/crm.html?client=${CLIENT}&tab=billing`);
    await expect(page.locator('#moneyPanel')).toBeVisible(PATIENT);
    await expect(page.locator('#mpUnbilled')).toHaveCount(0);
  });
});

test.describe('243: the Inbox reads as a conversation, and payment news is one row', () => {
  const PROJ = 'aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa';
  const feed = (notices: unknown[]) => ({ data: {
    role: 'business_owner', moments: [], notices, pending_approvals: [], last_published: null, enquiries: [],
    client_messages: [{ type: 'message', project: 'Site build', project_id: PROJ, client_id: 'c-1', client: 'Marlow’s Kitchen', created_at: at(-1), needs_reply: true, count: 3, thread_key: 'client:c-1', unread: true, href: `/crm.html?project=${PROJ}` }],
  } });
  const api = (notices: unknown[] = []) => ({
    '/portal/feed': feed(notices),
    '/forms/inbox': { data: { submissions: [], unread: 0 } },
    '/notifications': { data: [], unread_count: 0 },
    '/crm/activity': { data: { upcoming: [], reply_to: `/projects/${PROJ}/messages`, reply_support_to: null, items: [
      { id: 'i3', kind: 'message', type: 'message', title: 'The client sent a message', body: 'Perfect, thank you!', at: at(-1), meta: null, href: null },
      { id: 'i2', kind: 'message', type: 'message', title: 'You sent a message', body: 'Here is the first draft of the menu page.', at: at(-2), meta: null, href: null },
      { id: 'i1', kind: 'activity', type: 'call', title: 'You logged a call', body: 'Talked through the menu page', at: at(-3), meta: 'Logged call', href: null },
    ] } },
  });

  test('their words and yours in bubbles, what else happened as a thin line, oldest first', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api() as never });
    await page.goto('/inbox.html');
    await page.locator('#rows [role=option]').filter({ hasText: 'Marlow’s Kitchen' }).first().click();
    const pane = page.locator('#rpane');
    await expect(pane.locator('.bub')).toHaveCount(2, PATIENT);
    await expect(pane.locator('.convo > .bub, .convo > .cv-ev')).toHaveText([/Talked through the menu page/, /Here is the first draft of the menu page\./, /Perfect, thank you!/]);
    await expect(pane.locator('.bub.mine .bub-w')).toHaveText('Here is the first draft of the menu page.');
    await expect(pane.locator('.bub.theirs .bub-w')).toHaveText('Perfect, thank you!');
    await expect(pane.locator('.bub.theirs .bub-m')).toContainText('Them · ');
    const sides = await pane.locator('.bub').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(), p = (e.parentElement as HTMLElement).getBoundingClientRect(); return Math.round(r.left - p.left) <= 2 ? 'left' : Math.round(p.right - r.right) <= 2 ? 'right' : 'middle'; }));
    expect(sides).toEqual(['right', 'left']);   // yours on the right, theirs on the left
    await expect(pane).not.toContainText('The client sent a message');
  });

  test('332: a week with only a payment recorded by hand still says Money in this week', async ({ page }) => {
    await pinClock(page);
    const base = api() as Record<string, unknown>;
    const fd = feed([]) as { data: Record<string, unknown> };
    await installApp(page, { api: { ...base, '/portal/feed': { data: { ...fd.data, money_week: { cents: 5000, count: 1, at: at(-1) } } } } as never });
    await page.goto('/inbox.html');
    await expect(page.locator('#rows [role=option]').filter({ hasText: 'Money in this week: $50 from 1 payment' })).toHaveCount(1, PATIENT);
  });

  test('payment news is one “Money in this week” row, in one money format; a refund stays its own row', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: api([
      { id: 'n1', kind: 'invoice_paid', period: 'paid:i-1', headline: 'Paid — Balance at launch ($1,000.00) from Ana Ruiz', body: '', created_at: at(-1) },
      { id: 'n2', kind: 'invoice_paid', period: 'paid:i-2', headline: 'Deposit — Deposit ($600.00) from Sam Lee', body: '', created_at: at(-3) },
      { id: 'n3', kind: 'invoice_paid', period: 'paid:i-3', headline: 'Paid — Old invoice ($250.00) from Ivy Chen', body: '', created_at: at(-12) },
      { id: 'n4', kind: 'invoice_paid', period: 'refund:d-1:re_1', headline: 'Refunded $40.00 to Ana Ruiz', body: '', created_at: at(-2) },
    ]) as never });
    await page.goto('/inbox.html');
    const rows = page.locator('#rows [role=option]');
    await expect(rows.filter({ hasText: 'Money in this week: $1,600 from 2 payments' })).toHaveCount(1, PATIENT);
    await expect(rows.filter({ hasText: /^Paid —|Deposit — Deposit/ })).toHaveCount(0);
    await expect(rows.filter({ hasText: 'Old invoice' })).toHaveCount(0);
    await expect(rows.filter({ hasText: 'Refunded $40.00 to Ana Ruiz' })).toHaveCount(1);
  });
});

test.describe('318 follow-up: the ask boxes are centred on every page', () => {
  const box = (page: Page, sel: string) => page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return { dx: Math.abs((r.left + r.right) / 2 - window.innerWidth / 2), dy: Math.abs((r.top + r.bottom) / 2 - window.innerHeight / 2), top: r.top, vh: window.innerHeight }; });
  for (const path of ['/crm.html', '/customers.html']) {
    test(`an ask box on ${path} sits in the middle, not top-left`, async ({ page }) => {
      await pinClock(page);
      await installApp(page, { api: {} as never });
      await page.goto(path);
      await page.waitForFunction(() => typeof (window as unknown as { ddsConfirm?: unknown }).ddsConfirm === 'function');
      await page.evaluate(() => { void (window as unknown as { ddsConfirm: (q: string) => Promise<boolean> }).ddsConfirm('Take this agreement back?'); });
      await expect(page.locator('dialog.dds-dlg[open]')).toBeVisible(PATIENT);
      const b = await box(page, 'dialog.dds-dlg[open]');
      expect(b.dx, 'side to side').toBeLessThanOrEqual(2);
      expect(b.dy, 'top to bottom').toBeLessThanOrEqual(2);
    });
  }
  test('the Add customer box keeps its place: centred side to side, 8vh from the top', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: { '/studio/customers': { data: [] } } as never });
    await page.goto('/customers.html');
    await page.waitForFunction(() => !!(window as unknown as { ddsAddCustomer?: unknown }).ddsAddCustomer);
    await page.evaluate(() => { const a = (window as unknown as { ddsAddCustomer: { mount: (o: unknown) => { open: () => void } } }).ddsAddCustomer.mount({ request: async () => ({ ok: true, body: { data: {} } }), toast: () => {}, done: () => {} }); a.open(); });
    await expect(page.locator('#custDlg[open]')).toBeVisible(PATIENT);
    const b = await box(page, '#custDlg[open]');
    expect(b.dx).toBeLessThanOrEqual(2);
    expect(Math.abs(b.top - b.vh * 0.08)).toBeLessThanOrEqual(2);
  });
});

test.describe('325: the side menu’s to-dos count follows a Done', () => {
  test('after Done on To-dos, the menu stops saying 1 late without a reload', async ({ page }) => {
    await pinClock(page);
    const late = { id: 't-late', kind: 'deal_task', title: 'Call the printer', for: 'me', context: 'Your own to-do', href: '/todos.html', due: at(-2).slice(0, 10) };
    let done = false;
    const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
      capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: [...STUDIO_LEVEL_NAV.slice(0, 2), { key: 'todos', label: 'To-dos', items: [{ key: 'todos', label: 'To-dos', href: '/todos.html' }] }, ...STUDIO_LEVEL_NAV.slice(2)], plan_key: 'presence', upsell: null, scope: null } };   // a menu with To-dos, so the shell shows its count
    await installApp(page, { api: {
      '/portal/context': ctx,
      '/sales/tasks': () => ({ data: { items: done ? [] : [late], total: done ? 0 : 1, done: [], done_days: 14, partial: false, cut: false } }),
      '/sales/my-tasks': () => ({ data: { items: done ? [] : [late], total: done ? 0 : 1, now: done ? 0 : 1, partial: false } }),
      'PATCH /sales/deal-tasks/t-late': () => { done = true; return { data: { id: 't-late', status: 'done' } }; },
    } as never });
    await page.goto('/todos.html');
    const badge = page.locator('#dds-due');
    await expect(badge).toContainText('1 late', PATIENT);
    await page.getByRole('button', { name: 'Done: Call the printer' }).click();
    await expect(badge).toBeHidden(PATIENT);
  });
});
