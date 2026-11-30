import { test, expect, type Page } from '@playwright/test';
import { installApp, onAsk } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Sales items 221, 228 and 229 (Nov 29 2026 review), the page halves (the server halves are in
// tests/presence/deals_nov29_test.mjs):
//   221  deleting a deal says what it withdrew; Undo says it is out again
//   223  New deal keeps a phone typed on its own, and asks "Is this someone you already have?"
//   228  sending the corrected agreement after Take it back says a fresh deposit goes with it
//   229  Not a fit names every sent invoice and a waiting retainer in one question
// Every name and amount is made up.

const DEAL = '22222222-2222-4222-8222-222222222222';
const CON = '55555555-5555-4555-8555-555555555555', CON2 = '56565656-5656-4565-8565-565656565656';
const DEP = '77777777-7777-4777-8777-777777777777', INV = '78787878-7878-4787-8787-787878787878';
const at = (d: number) => daysFrom(PINNED_NOW, d);

function dealApi(over: { stage?: string; contracts?: unknown[]; invoices?: unknown[]; deposit_next?: unknown } = {}) {
  const stage = over.stage || 'contract';
  return {
    '/sales/deals': { data: [{ id: DEAL, title: 'Juniper Floral shop', stage, source: 'manual', expected_value_cents: 400000, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: at(-1), next_step: null, next_step_at: null }] },
    [`/sales/deals/${DEAL}`]: { data: {
      deal: { id: DEAL, title: 'Juniper Floral shop', stage, expected_value_cents: 400000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null, lost_reason: '' },
      contact: { id: 'ct-1', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Juniper Floral', notes: '' },
      proposals: [], contracts: over.contracts || [], events: [], invoices: over.invoices || [], last_contacted_at: null, timeline: [], estimates: [], recurring: [],
      deposit_next: over.deposit_next ?? null,
    } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 400000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
    '/sales/contacts': { data: [{ id: 'ct-1', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Juniper Floral', updated_at: at(-1) }] },
    '/sales/templates': { data: [] }, '/sales/services': { data: [] },
    '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Example Studio' } },
  };
}
type Write = { method: string; path: string; body: Record<string, unknown> };
async function recordWrites(page: Page, match: RegExp, answer: (w: Write) => unknown) {
  const writes: Write[] = [];
  await page.route((u) => u.pathname.includes('/functions/v1/presence/') && match.test(u.pathname), async (route) => {
    const r = route.request();
    if (r.method() === 'GET') return route.fallback();
    const w = { method: r.method(), path: new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body: JSON.parse(r.postData() || '{}') };
    writes.push(w);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer(w)) });
  });
  return writes;
}
const PATIENT = { timeout: 20_000 };
const agreement = (id: string, status: string, over: Record<string, unknown> = {}) => ({ id, title: 'Service agreement', body: 'We build the shop. A deposit is due when you sign.', status, signer_name: '', signed_at: null, version: 1, terms_snapshot: {}, ...over });

// sales item 223: the New deal dialog, its contact and the duplicate question
async function newDealWorld(page: Page, matches: unknown[]) {
  await installApp(page, { api: { ...dealApi(), 'GET /sales/people/check': { data: { matches } } } });
  const sent: Write[] = [];
  await page.route((u) => /\/functions\/v1\/presence\/sales\/(contacts(\/[a-z0-9-]+)?|deals)$/.test(u.pathname), async (route) => {
    const r = route.request();
    if (r.method() === 'GET') return route.fallback();
    const w = { method: r.method(), path: new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body: JSON.parse(r.postData() || '{}') };
    sent.push(w);
    const body = w.path === '/sales/deals' ? { data: { id: DEAL } } : w.method === 'POST' ? { data: { id: 'ct-new', name: w.body.name, phone: w.body.phone } } : { data: { id: 'ct-1' } };
    return route.fulfill({ status: w.method === 'POST' ? 201 : 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const checks: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/sales/people/check')) checks.push(new URL(r.url()).search); });
  await page.goto('/pipeline.html');
  await page.locator('#newDeal').click();
  return { sent, checks };
}

test.describe('items 221, 223, 228, 229: deals', () => {
  test('223: a phone on its own makes a contact named from the deal, after asking who looks the same', async ({ page }) => {
    await pinClock(page);
    const { sent, checks } = await newDealWorld(page, []);
    await page.locator('#f-title').fill('Kitchen remodel');
    await page.locator('#f-phone').fill('(818) 555-0142');
    await page.locator('#formDlg').getByRole('button', { name: 'Create deal' }).click();
    await expect.poll(() => sent.map((w) => `${w.method} ${w.path}`), PATIENT).toEqual(['POST /sales/contacts', 'POST /sales/deals']);
    expect(checks).toEqual(['?phone=%28818%29+555-0142']);
    expect(sent[0].body).toEqual({ name: 'Kitchen remodel', phone: '(818) 555-0142' });
    expect(sent[1].body).toEqual({ title: 'Kitchen remodel', contact_id: 'ct-new' });
    await expect(page.locator('.dds-toast', { hasText: 'Saved (818) 555-0142 as a contact named “Kitchen remodel”.' })).toBeVisible();
  });

  test('223: someone who looks the same is offered; Use links them and keeps the phone', async ({ page }) => {
    await pinClock(page);
    const { sent } = await newDealWorld(page, [{ id: 'ct-1', name: 'Sam Lee', email: 'sam@example.org', phone: '', reasons: ['same name'] }]);
    await page.locator('#f-title').fill('Shop refresh');
    await page.locator('#f-name').fill('Sam Lee');
    await page.locator('#f-phone').fill('818 555 0199');
    await page.locator('#formDlg').getByRole('button', { name: 'Create deal' }).click();
    const same = page.locator('#f-same');
    await expect(same).toContainText('Is this someone you already have?');
    await expect(same).toContainText('same name');
    expect(sent).toEqual([]);
    await same.getByRole('button', { name: 'Use Sam Lee' }).click();
    await expect.poll(() => sent.map((w) => `${w.method} ${w.path}`), PATIENT).toEqual(['PATCH /sales/contacts/ct-1', 'POST /sales/deals']);
    expect(sent[0].body).toEqual({ phone: '818 555 0199' });
    expect(sent[1].body).toEqual({ title: 'Shop refresh', contact_id: 'ct-1' });
    await expect(page.locator('.dds-toast', { hasText: 'Deal added. Linked to Sam Lee.' })).toBeVisible();
  });

  test('223: Add someone new makes the contact; Go back saves nothing', async ({ page }) => {
    await pinClock(page);
    const { sent } = await newDealWorld(page, [{ id: 'ct-1', name: 'Sam Lee', phone: '8185550199', reasons: ['same phone'] }]);
    await page.locator('#f-title').fill('Shop refresh');
    await page.locator('#f-phone').fill('818 555 0199');
    await page.locator('#formDlg').getByRole('button', { name: 'Create deal' }).click();
    await page.locator('#f-same').getByRole('button', { name: 'Go back' }).click();
    await expect(page.locator('#f-same')).toBeHidden();
    await expect(page.locator('#formDlg')).toBeVisible();
    expect(sent).toEqual([]);
    await page.locator('#formDlg').getByRole('button', { name: 'Create deal' }).click();
    await page.locator('#f-same').getByRole('button', { name: 'Add someone new' }).click();
    await expect.poll(() => sent.map((w) => `${w.method} ${w.path}`), PATIENT).toEqual(['POST /sales/contacts', 'POST /sales/deals']);
    expect(sent[0].body).toEqual({ name: 'Shop refresh', phone: '818 555 0199' });
  });

  test('221: Delete says what it withdrew, and Undo says it is out again', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi() });
    const writes = await recordWrites(page, new RegExp(`/sales/deals/${DEAL}(/restore)?$`), (w) => (w.method === 'DELETE'
      ? { data: { ok: true, deleted: true, withdrawn: { proposals: 1, estimates: 0, agreements: 1 } } }
      : { data: { ok: true, restored: true, id: DEAL, title: 'Juniper Floral shop', put_back: 2 } }));
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=details`);
    const del = page.getByRole('button', { name: 'Delete this deal' });
    await del.scrollIntoViewIfNeeded();
    await del.click();
    await page.getByRole('button', { name: 'Yes, delete it' }).click();
    const toastDel = page.locator('.dds-toast', { hasText: 'Deal deleted. What was still out with the client is withdrawn, so their links no longer open it. It stays in Recently deleted for 30 days.' });
    await expect(toastDel).toBeVisible();
    await toastDel.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => writes.map((w) => `${w.method} ${w.path}`), PATIENT).toEqual([`DELETE /sales/deals/${DEAL}`, `POST /sales/deals/${DEAL}/restore`]);
    await expect(page.locator('.dds-toast', { hasText: 'The deal is back, and what was out with the client is out again.' })).toBeVisible();
  });

  test('228: the corrected agreement\'s Send says a fresh deposit goes with it; Not now sends nothing', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi({
      contracts: [agreement(CON2, 'draft'), agreement(CON, 'voided', { withdrawn_at: at(-2), withdrawn_why: 'studio' })],
      invoices: [{ id: DEP, title: 'Deposit', amount_cents: 150000, purpose: 'deposit', status: 'void', stripe_url: null, due_date: null, paid_at: null, created_at: at(-10), state: 'void' }],
      deposit_next: { contract_id: CON2, mint: true, amount_cents: 200000, label: 'Deposit', fresh: true },
    }) });
    const writes = await recordWrites(page, /\/sales\/contracts\/[0-9a-f-]{36}\/send$/, () => ({ data: { id: CON2, status: 'sent' }, url: 'https://app.example/sign.html?t=x', emailed: true, deposit: { minted: true, fresh: true, amount_cents: 200000 } }));
    const asked: string[] = [];
    let yes = false;
    await onAsk(page, (q) => { asked.push(q); return yes; });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    const send = page.locator(`[data-send-contract="${CON2}"]`).filter({ visible: true }).first();
    await send.click();
    await expect.poll(() => asked.length, PATIENT).toBe(1);
    expect(asked[0]).toContain('The old deposit request was voided, so a fresh one for $2,000, from the new price, goes with it.');
    await expect(page.locator('.dds-toast', { hasText: 'Not sent. Nothing changed.' })).toBeVisible();
    expect(writes).toEqual([]);
    yes = true;
    await send.click();
    await expect.poll(() => writes.map((w) => w.path), PATIENT).toEqual([`/sales/contracts/${CON2}/send`]);
    await expect(page.locator('.dds-toast', { hasText: 'A fresh $2,000 deposit request, from the new price, is ready.' })).toBeVisible();
  });

  test('229: Not a fit names every sent invoice and the waiting retainer, and voids and cancels them on a yes', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi() });
    const writes = await recordWrites(page, new RegExp(`/sales/(deals/${DEAL}/(stage|retainer/cancel)|invoices/[0-9a-f-]{36}/void)$`), (w) => (w.path.endsWith('/stage')
      ? { data: { id: DEAL, stage: 'lost' }, withdrawn: { proposals: 0, estimates: 0, agreements: 0 }, open_deposit: { id: DEP, amount_cents: 150000 },
        open_money: { invoices: [{ id: DEP, number: '', title: 'Deposit', amount_cents: 150000, purpose: 'deposit' }, { id: INV, number: '#0012', title: 'Homepage photos', amount_cents: 80000, purpose: 'service' }], retainer: { amount_cents: 30000, interval: 'month' } } }
      : { data: { ok: true } }));
    const asked: string[] = [];
    await onAsk(page, (q) => { asked.push(q); return true; });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=details`);
    await page.getByRole('button', { name: 'Mark as not a fit' }).click();
    await page.locator('#lostForm').getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => writes.map((w) => `${w.method} ${w.path}`), PATIENT).toEqual([`POST /sales/deals/${DEAL}/stage`, `POST /sales/invoices/${DEP}/void`, `POST /sales/invoices/${INV}/void`, `POST /sales/deals/${DEAL}/retainer/cancel`]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('this is still live with Sam Lee: the deposit request, $1,500; invoice #0012, $800; and the retainer waiting for their approval, $300 a month.');
    await expect(page.locator('.dds-toast', { hasText: 'Voided all 2 invoices and cancelled the retainer. Their links no longer work.' })).toBeVisible();
  });

  test('229: Keep them voids and cancels nothing', async ({ page }) => {
    await pinClock(page);
    await installApp(page, { api: dealApi() });
    const writes = await recordWrites(page, new RegExp(`/sales/(deals/${DEAL}/(stage|retainer/cancel)|invoices/[0-9a-f-]{36}/void)$`), (w) => (w.path.endsWith('/stage')
      ? { data: { id: DEAL, stage: 'lost' }, withdrawn: {}, open_deposit: null, open_money: { invoices: [{ id: INV, number: '#0012', title: 'Homepage photos', amount_cents: 80000, purpose: 'service' }], retainer: null } }
      : { data: { ok: true } }));
    let n = 0;
    await onAsk(page, () => { n++; return false; });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=details`);
    await page.getByRole('button', { name: 'Mark as not a fit' }).click();
    await page.locator('#lostForm').getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => n, PATIENT).toBe(1);
    expect(writes.map((w) => w.path)).toEqual([`/sales/deals/${DEAL}/stage`]);
  });
});
