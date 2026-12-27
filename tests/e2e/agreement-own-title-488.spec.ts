import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 488: an agreement saved before its Project line took the client's name for the work still says the deal's own
// title there, which the client would read and sign. Every Send of it asks first, showing the line and the words it would
// have now. Nothing in it changes without a press. The rule and the server: tests/presence/agreement_work_name_488_test.mjs.
// Every name is made up.
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc', DEAL = 'dddddddd-4444-4444-8444-dddddddddddd', CID = 'ffffffff-6666-4666-8666-ffffffffffff', CON = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee', PROP = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const OWN = 'Ivy, slow payer, call first', THEIRS = 'A new website for Juniper Floral';
const bodyOf = (work: string) => `SERVICE AGREEMENT\n\nClient:         Juniper Floral Co.\nProject:        ${work}\n\nWe build the website, and they pay for it.`;
const row = { id: DEAL, title: OWN, stage: 'contract', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '', lost_reason: '' };
const ivy = { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', phone: '', company: 'Juniper Floral Co.', notes: '' };
const draft = { id: CON, title: `Service agreement — ${OWN}`, body: bodyOf(OWN), status: 'draft', version: 1, terms_snapshot: {}, created_at: '2026-11-20T12:00:00Z' };
const prop = (status: string) => ({ id: PROP, title: THEIRS, status, version: 1, total_cents: 60000, subtotal_cents: 60000, line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], decided_at: status === 'accepted' ? '2026-11-19T17:00:00Z' : null, created_at: '2026-11-18T12:00:00Z', expires_at: '2099-01-01T00:00:00Z' });
const step = { step: 'agreement', done: ['enquiry', 'proposal'], state: 'todo', key: 'agreement:send', title: 'The agreement is ready.', words: 'Check it, then send it.', button: { label: 'Check and send', act: 'send_agreement', id: CON }, after: [], note_stage: null, value_cents: 60000 };
const api = (p: string, con: Record<string, unknown> | null) => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: ivy.email, phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, billing: true, delivery: false, client: true }, related_deals: [], timeline: [], stage_info: null } },
  [`/sales/deals/${DEAL}`]: { data: { deal: row, contact: ivy, proposals: [prop(p)], contracts: con ? [con] : [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, next_job: step, retainer_paid: { cents: 0, count: 0, last_at: null } } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/deals': { data: [{ ...row, updated_at: '2026-11-29T12:00:00Z' }] }, '/sales/contacts': { data: [{ ...ivy, updated_at: '2026-11-29T12:00:00Z' }] },
  [`/sales/contacts/${CID}`]: { data: { contact: ivy, custom_fields: [], deals: [] } }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
});
const RECORD = `/crm.html?client=${CLIENT}&tab=billing`, PIPE = `/pipeline.html?deal=${DEAL}&dtab=billing`;
const ONE = `/sales/contracts/${CON}/send`, BOTH = `/sales/deals/${DEAL}/send`, WRITE = `/sales/deals/${DEAL}/contracts`;
const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true }).first();
type Door = { name: string; url: string; prop: string; send: string; press: (page: Page) => Promise<void> };
const DOORS: Door[] = [
  { name: 'the record, Send for signature', url: RECORD, prop: 'accepted', send: ONE, press: (page) => seen(page, `.rrow [data-send-con="${CON}"]`).click() },
  { name: 'the record, both in one link', url: RECORD, prop: 'draft', send: BOTH, press: (page) => seen(page, '#sendBothBtn').click() },
  { name: 'the record, Check and send', url: `/crm.html?deal=${DEAL}`, prop: 'accepted', send: ONE, press: async (page) => { if (!(await page.locator('#conDlg[open]').count())) await seen(page, '#nxGo').click(); await page.locator('#conDlg #conSend').click(); } },
  { name: 'the deal', url: PIPE, prop: 'accepted', send: ONE, press: (page) => seen(page, `[data-send-contract="${CON}"]`).click() },
  { name: 'the deal, both in one link', url: PIPE, prop: 'draft', send: BOTH, press: (page) => seen(page, '#sendBothBtn').click() },
];
const asked = (page: Page) => page.locator('dialog.ask-yes[open]').filter({ hasText: 'Your own title for this deal' });
const who = (page: Page) => page.locator('dialog.ask-yes[open]').filter({ hasText: ivy.email });
async function open(page: Page, d: Pick<Door, 'url' | 'prop' | 'send'>, con: Record<string, unknown> | null = draft, write: { status: number; body: unknown } = { status: 200, body: { data: { id: CON, status: 'draft' } } }) {
  await installApp(page, { api: api(d.prop, con) });
  const calls: { what: string; body: Record<string, unknown> }[] = [];
  const note = (path: string, what: string, status: number, body: unknown) => page.route(`**/functions/v1/presence${path}`, (r) => { if (r.request().method() !== 'POST') return r.fallback(); calls.push({ what, body: r.request().postDataJSON() || {} }); return r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }); });
  await note(WRITE, 'write', write.status, write.body);
  await note(d.send, 'send', 200, { data: { id: CON }, url: 'https://sign.example/1', emailed: true, deposit: { minted: false } });
  await page.goto(d.url);
  return calls;
}
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-01T20:00:00Z'); });
// the pages read on after the last press: a read still on its way when the test's own answers go would ask the live address
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

for (const d of DOORS) {
  test(`${d.name}: shows the line with the deal’s own title, and one press puts their words there before it goes`, async ({ page }) => {
    const calls = await open(page, d);
    await d.press(page);
    const ask = asked(page);
    await expect(ask).toContainText(`“Project: ${OWN}” and “Service agreement — ${OWN}”`);
    await expect(ask).toContainText(`“Project: ${THEIRS}” and “Service agreement — Ivy Chen”`);
    expect(calls).toEqual([]);
    await ask.getByRole('button', { name: 'Change it', exact: true }).click();
    await expect(who(page)).toBeVisible();   // then who it goes to, as before
    expect(calls).toEqual([{ what: 'write', body: { draft: { id: CON, title: 'Service agreement — Ivy Chen', body: bodyOf(THEIRS) } } }]);
    await who(page).getByRole('button', { name: /^Send/ }).click();
    await expect.poll(() => calls.map((c) => c.what)).toEqual(['write', 'send']);
  });

  test(`${d.name}: left as it is, nothing in it changes, and it still asks who it goes to`, async ({ page }) => {
    const calls = await open(page, d);
    await d.press(page);
    await asked(page).getByRole('button', { name: 'Leave it as it is' }).click();
    await expect(who(page)).toBeVisible();
    expect(calls).toEqual([]);
    await who(page).getByRole('button', { name: /^Send/ }).click();
    await expect.poll(() => calls.map((c) => c.what)).toEqual(['send']);
  });

  test(`${d.name}: when the change doesn’t save, nothing goes out and it says why`, async ({ page }) => {
    const calls = await open(page, d, draft, { status: 502, body: { error: 'write_failed', message: 'That didn’t save just now, so nothing was sent. Try again in a moment.' } });
    await d.press(page);
    await asked(page).getByRole('button', { name: 'Change it', exact: true }).click();
    await expect(page.getByText('That didn’t save just now, so nothing was sent.').filter({ visible: true }).first()).toBeVisible();
    await expect(who(page)).toHaveCount(0);
    expect(calls.map((c) => c.what)).toEqual(['write']);
    // and the next press asks again: the draft still has the old words
    await d.press(page);
    await expect(asked(page)).toBeVisible();
  });

  test(`${d.name}: an agreement that names the work as they know it goes with no such question`, async ({ page }) => {
    const calls = await open(page, d, { ...draft, title: 'Service agreement — Ivy Chen', body: bodyOf(THEIRS) });
    await d.press(page);
    await expect(who(page)).toBeVisible();
    await expect(asked(page)).toHaveCount(0);
    await who(page).getByRole('button', { name: /^Send/ }).click();
    await expect.poll(() => calls.map((c) => c.what)).toEqual(['send']);
  });
}

test('changed but then not sent, the page shows the draft’s new words', async ({ page }) => {
  for (const d of [DOORS[0], DOORS[3]]) {
    await open(page, d);
    let reads = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && r.url().endsWith(`/sales/deals/${DEAL}`)) reads++; });
    await d.press(page);
    await asked(page).getByRole('button', { name: 'Change it', exact: true }).click();
    await expect(who(page)).toBeVisible();
    const before = reads;
    await who(page).getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => reads, d.name).toBeGreaterThan(before);
  }
});

test('an agreement still in its box: the words change in the box, and that is what is saved and sent', async ({ page }) => {
  const calls = await open(page, { url: PIPE, prop: 'accepted', send: ONE }, null, { status: 201, body: { data: { id: CON, status: 'draft' } } });
  await seen(page, '#addCon').click();
  const box = page.locator('#conForm textarea').first();
  await expect(box).not.toHaveValue('');
  await box.fill(bodyOf(OWN));
  const go = page.locator('#conForm').getByRole('button', { name: /Save & send for signature/ });
  await go.click();
  await expect(asked(page)).toContainText(`“Project: ${OWN}”`);
  await expect(asked(page)).not.toContainText('Service agreement — ');   // its title is right already
  await asked(page).getByRole('button', { name: 'Change it', exact: true }).click();
  await expect(who(page)).toBeVisible();
  await expect(box).toHaveValue(bodyOf(THEIRS));
  expect(calls).toEqual([]);
  await who(page).getByRole('button', { name: /^Send/ }).click();
  await expect.poll(() => calls.map((c) => c.what)).toEqual(['write', 'send']);
  expect(calls[0].body.body).toBe(bodyOf(THEIRS));
});

test('the question reads well and is within reach', async ({ page }) => {
  await open(page, DOORS[3]);
  await DOORS[3].press(page);
  const ask = asked(page);
  await expect(ask).toBeVisible();
  const box = await ask.boundingBox(), size = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
  const axe = await new AxeBuilder({ page }).include('dialog.ask-yes[open]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});
