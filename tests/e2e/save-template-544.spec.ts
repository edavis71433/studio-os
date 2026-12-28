import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { PAGE_ID, DEAL_ID, editorRead } from './helpers/proposal-page-fixture';

// Sales item 544: "Save as template" on a deal shows its words first, with that client's taken out; what nobody can be sure of
// is listed, one place at a time. A saved agreement that names another client is never started from by itself, and a draft that
// names one asks before it goes. Whose words are whose is the server's: tests/presence/templates_clean_544_test.mjs. Every name
// is made up.
const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc', DEAL = 'dddddddd-4444-4444-8444-dddddddddddd', CID = 'ffffffff-6666-4666-8666-ffffffffffff', CON = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee', PROP = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const TCON = 'aaaaaaaa-7777-4777-8777-aaaaaaaaaaaa', TPROP = 'aaaaaaaa-8888-4888-8888-aaaaaaaaaaaa';
const may = { id: CID, name: 'May Reed', email: 'may@juniper.example', phone: '', company: 'Juniper Floral', notes: '' };
const row = { id: DEAL, title: 'Juniper', stage: 'contract', expected_value_cents: 60000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null, notes: '', lost_reason: '' };
const prop = { id: PROP, title: 'Spring shop', status: 'draft', version: 1, total_cents: 60000, subtotal_cents: 60000, line_items: [{ label: 'Website', qty: 1, unit_cents: 60000 }], decided_at: null, created_at: '2026-11-18T12:00:00Z', expires_at: '2099-01-01T00:00:00Z' };
const con = { id: CON, title: 'Service agreement — Juniper Floral', body: 'We build the website for Juniper Floral.', status: 'draft', version: 1, terms_snapshot: {}, created_at: '2026-11-20T12:00:00Z' };
const TEMPLATES = [{ id: TCON, kind: 'contract', name: 'Spa one', title: 'Service agreement', line_items: [], updated_at: '2026-11-01T12:00:00Z' }, { id: TPROP, kind: 'proposal', name: 'Site and photos', title: '', line_items: [{ label: 'Website for {{client_company}}', qty: 1, unit_cents: 50000 }], updated_at: '2026-11-01T12:00:00Z' }];
const api = (docs: { proposals: unknown[]; contracts: unknown[] }) => ({
  '/crm/record': { data: { identity: { contact_id: CID, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Juniper Floral', person: 'May Reed', company: 'Juniper Floral', email: may.email, phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, billing: true, delivery: false, client: true }, related_deals: [], timeline: [], stage_info: null } },
  [`/sales/deals/${DEAL}`]: { data: { deal: row, contact: may, ...docs, events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null } } },
  [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/deals': { data: [{ ...row, updated_at: '2026-11-29T12:00:00Z' }] }, '/sales/contacts': { data: [{ ...may, updated_at: '2026-11-29T12:00:00Z' }] },
  [`/sales/contacts/${CID}`]: { data: { contact: may, custom_fields: [], deals: [] } }, '/sales/templates': { data: TEMPLATES }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
});
const PIPE = `/pipeline.html?deal=${DEAL}&dtab=billing`;
type Call = { path: string; body: Record<string, any> };
type Answer = (body: Record<string, any>) => { status?: number; body: unknown };
/** Each POST in `answers` is noted and answered here; everything else is the deal above. */
async function open(page: Page, url: string, answers: Record<string, Answer>, docs = { proposals: [prop] as unknown[], contracts: [con] as unknown[] }, words?: (q: URLSearchParams) => unknown) {
  await installApp(page, { api: api(docs) });
  const calls: Call[] = [];
  for (const [path, answer] of Object.entries(answers)) await page.route(`**/functions/v1/presence${path}`, (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    const body = r.request().postDataJSON() || {}, a = answer(body); calls.push({ path, body });
    return r.fulfill({ status: a.status || 200, contentType: 'application/json', body: JSON.stringify(a.body) });
  });
  if (words) await page.route('**/functions/v1/presence/sales/templates?with_body=contract*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(words(new URL(r.request().url()).searchParams)) }));
  await page.goto(url);
  return calls;
}
const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true }).first();
const box = (page: Page) => page.locator('#tplDlg');
const question = (page: Page, title: string) => page.locator('dialog.ask-yes[open]').filter({ hasText: title });
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-01T20:00:00Z'); });
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

// ═══ the box ═══
const BODY = 'We build the website for {{client_company}}.\nMay sends the photos by January 9, 2027. May 5 is a holiday.\nThe total is {{deal_value}}.';
const at = (what: string, from = 0) => BODY.indexOf(what, from);
const CHECKED = { data: { title: 'Service agreement — {{client_company}}', body: BODY, lines: [], title_gone: false,
  put: [{ was: 'Juniper Floral', now: '{{client_company}}', times: 2 }, { was: '$600', now: '{{deal_value}}', times: 1 }],
  look: [{ in: 'body', kind: 'name', what: 'May', at: at('May sends'), blank: '{{client_name}}' }, { in: 'body', kind: 'date', what: 'January 9, 2027', at: at('January'), blank: '[DATE]' }, { in: 'body', kind: 'name', what: 'May', at: at('May 5'), blank: '{{client_name}}' }] } };
const saver: Answer = (b) => (b.check ? { body: CHECKED } : { status: 201, body: { data: { id: 'new' } } });

test('@touch the words are shown first; each place nobody can be sure of is one press, and only what was read is kept', async ({ page }) => {
  const calls = await open(page, PIPE, { '/sales/templates': saver });
  await seen(page, `[data-tpl-con="${CON}"]`).click();
  const d = box(page), text = d.getByLabel('Agreement text');
  await expect(d.getByRole('heading', { name: 'Save as a template' })).toBeFocused();
  await expect(text).toHaveValue(BODY);
  await expect(d.getByLabel('Title', { exact: true })).toHaveValue('Service agreement — {{client_company}}');
  await expect(d.getByText('Look at these 3 before you save')).toBeVisible();
  await expect(d.locator('mark')).toHaveText(['May', 'January 9, 2027', 'May']);
  await expect(d.locator('li q').nth(0)).toContainText('May sends the photos');
  await expect(d.getByText('What was taken out (2)')).toBeVisible();
  expect(calls).toEqual([{ path: '/sales/templates', body: { kind: 'contract', check: true, from_contract_id: CON } }]);
  const look = await new AxeBuilder({ page }).include('#tplDlg').analyze();
  expect(look.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
  // a blank longer than the word moves everything after it, and the places after it are still found
  await d.getByRole('button', { name: 'Make it a blank' }).first().click();
  await expect(text).toHaveValue(BODY.replace('May sends', '{{client_name}} sends'));
  await expect(d.getByRole('button', { name: 'Make it a blank' }).first()).toBeFocused();
  await d.getByRole('button', { name: 'Make it a blank' }).first().click();
  await expect(text).toHaveValue(BODY.replace('May sends', '{{client_name}} sends').replace('January 9, 2027', '[DATE]'));
  await expect(d.locator('mark')).toHaveText(['May']);
  await expect(d.locator('li q').first()).toContainText('May 5 is a holiday');
  await d.getByRole('button', { name: 'Leave it' }).click();
  await expect(d.getByText('Everything is looked at')).toBeVisible();
  // a name first
  await d.getByRole('button', { name: 'Save template' }).click();
  await expect(d.getByRole('alert')).toHaveText('Give the template a name.');
  await expect(d.getByLabel('Template name')).toBeFocused();
  expect(calls).toHaveLength(1);
  await d.getByLabel('Template name').fill('Ours');
  await d.getByRole('button', { name: 'Save template' }).click();
  await expect(d).toBeHidden();
  expect(calls[1].body).toEqual({ kind: 'contract', name: 'Ours', from_contract_id: CON, checked: true, title: 'Service agreement — {{client_company}}', body: BODY.replace('May sends', '{{client_name}} sends').replace('January 9, 2027', '[DATE]'), lines: [] });
});

test('words typed in the box: a place typed over is not asked about any more, the others keep their place, and closing asks first', async ({ page }) => {
  const calls = await open(page, PIPE, { '/sales/templates': saver });
  await seen(page, `[data-tpl-con="${CON}"]`).click();
  const d = box(page), text = d.getByLabel('Agreement text');
  await text.fill('Hello. ' + BODY.replace('January 9, 2027', 'the first week'));
  await expect(d.locator('mark')).toHaveText(['May']);   // the first two were typed over; the one after them moved along and is still found
  await expect(d.locator('li q')).toContainText('May 5 is a holiday');
  await d.getByRole('button', { name: 'Cancel' }).click();
  await question(page, 'Close without saving?').getByRole('button', { name: 'Keep editing' }).click();
  await expect(d).toBeVisible();
  await page.keyboard.press('Escape');
  await question(page, 'Close without saving?').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(d).toBeHidden();
  expect(calls).toHaveLength(1);
  // typed before the places: each is still found
  await seen(page, `[data-tpl-con="${CON}"]`).click();
  await expect(d.getByRole('heading', { name: 'Save as a template' })).toBeFocused();   // open again, with its own words
  await text.evaluate((el: HTMLTextAreaElement) => { el.focus(); el.setSelectionRange(0, 0); });
  await page.keyboard.type('OURS ');
  await expect(d.locator('mark')).toHaveText(['May', 'January 9, 2027', 'May']);
  await d.getByRole('button', { name: 'Make it a blank' }).nth(1).click();
  await expect(text).toHaveValue('OURS ' + BODY.replace('January 9, 2027', '[DATE]'));
});

test('a proposal: its lines can be read too, and a title that named them is left out with the reason', async ({ page }) => {
  const calls = await open(page, PIPE, { '/sales/templates': (b) => (b.check ? { body: { data: { title: '', title_gone: true, body: 'We start on {{today}}. Fee $900.', lines: ['Website for {{client_company}}', 'Photo day'], stays: 'Its prices come along, with 20% off. “Send each dated part by itself” stays ticked.', put: [], look: [{ in: 'body', kind: 'sum', what: '$900', at: 27, blank: '' }] } } } : { status: 422, body: { error: 'validation', message: 'Every line needs a name.' } }) });
  await seen(page, `[data-tpl-prop="${PROP}"]`).click();
  const d = box(page);
  await expect(d.getByText('Its title named them, so it was left out.')).toBeVisible();
  await expect(d.getByLabel('Line 1')).toHaveValue('Website for {{client_company}}');
  await expect(d.getByText('Its prices come along, with 20% off. “Send each dated part by itself” stays ticked.')).toBeVisible();
  await d.getByRole('button', { name: 'Take it out' }).click();
  await expect(d.getByLabel('Notes')).toHaveValue('We start on {{today}}. Fee .');
  await d.getByLabel('Line 2').fill('');
  await d.getByLabel('Template name').fill('Site');
  await d.getByRole('button', { name: 'Save template' }).click();
  await expect(d.getByRole('alert')).toHaveText('Every line needs a name.');   // the server's own words, and the box stays
  await expect(d.getByRole('button', { name: 'Save template' })).toBeEnabled();
  expect(calls[1].body).toMatchObject({ from_proposal_id: PROP, checked: true, lines: ['Website for {{client_company}}', ''] });
});

test('while the server is from before this, the box says to wait and nothing is kept', async ({ page }) => {
  await open(page, PIPE, { '/sales/templates': () => ({ status: 422, body: { error: 'validation', message: 'Give the template a name.' } }) });
  await seen(page, `[data-tpl-con="${CON}"]`).click();
  await expect(page.getByText('This is being updated. Try again in a few minutes.').filter({ visible: true }).first()).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await expect(seen(page, `[data-tpl-con="${CON}"]`)).toBeEnabled();
});

// ═══ a saved agreement that names another client ═══
const WILLOW = 'We build the website for Willow Spa.';
const names = (what: string, yes: string, no: string, not: string) => ({ status: 409, body: { error: 'names_another', names: ['Willow Spa'], message: 'old page words', ask: { title: `${what} names another client`, text: 'It says “We build the website for Willow Spa.”.', yes, no, not } } });
test('“+ Agreement” doesn’t start from it, and says why; Use opens its words to be changed', async ({ page }) => {
  const asked: string[] = [];
  const calls = await open(page, PIPE, { [`/sales/deals/${DEAL}/contracts`]: (b) => (b.template_id ? names('“Spa one”', 'Open its words', 'Cancel', 'Nothing was written.') : { status: 201, body: { data: { id: CON } } }) }, { proposals: [], contracts: [] },
    (q) => { asked.push(`${q.get('deal')} ${q.get('id') || ''}`); return { data: q.get('id') ? [{ id: TCON, name: 'Spa one', title: 'Service agreement', body: WILLOW }] : [], named: { template: 'Spa one', names: ['Willow Spa'] } }; });
  await seen(page, '#addCon').click();
  const text = page.locator('#conForm textarea');
  await expect(text).toHaveValue(/SCOPE|Scope of Work/);
  expect(await text.inputValue()).not.toContain('Willow Spa');
  await expect(page.locator('#conNamed')).toHaveText('“Spa one” names Willow Spa, so this starts from a standard agreement.');
  await seen(page, `[data-use-ctpl="${TCON}"]`).click();
  await question(page, '“Spa one” names another client').getByRole('button', { name: 'Cancel' }).click();
  await expect(seen(page, `[data-use-ctpl="${TCON}"]`)).toBeEnabled();
  await seen(page, `[data-use-ctpl="${TCON}"]`).click();
  await question(page, '“Spa one” names another client').getByRole('button', { name: 'Open its words' }).click();
  await expect(text).toHaveValue(WILLOW);
  await expect(page.locator('#conNamed')).toHaveText('“Spa one” names Willow Spa. Change that before you save.');
  expect(asked).toEqual([`${DEAL} `, `${DEAL} ${TCON}`]);
  expect(calls.map((c) => c.body)).toEqual([{ template_id: TCON }, { template_id: TCON }]);   // nothing was written
});

test('words typed there before are kept unless the studio says to replace them', async ({ page }) => {
  await open(page, PIPE, { [`/sales/deals/${DEAL}/contracts`]: () => names('“Spa one”', 'Open its words', 'Cancel', 'Nothing was written.') }, { proposals: [], contracts: [] }, () => ({ data: [{ id: TCON, name: 'Spa one', title: '', body: WILLOW }], named: { template: 'Spa one', names: ['Willow Spa'] } }));
  await seen(page, '#addCon').click();
  const text = page.locator('#conForm textarea');
  await expect(text).not.toHaveValue('');
  await text.fill('My own words'); await text.blur();
  for (const [press, left] of [['Keep mine', 'My own words'], ['Replace them', WILLOW]] as const) {
    await expect(async () => { await seen(page, `[data-use-ctpl="${TCON}"]`).click(); await expect(question(page, '“Spa one” names another client')).toBeVisible({ timeout: 2000 }); }).toPass();
    await question(page, '“Spa one” names another client').getByRole('button', { name: 'Open its words' }).click();
    await question(page, 'Replace the words in the box?').getByRole('button', { name: press }).click();
    await expect(text).toHaveValue(left);
  }
});

test('a saved proposal: a yes drafts it as it stands, and its lines are filled in for this client in the editor', async ({ page }) => {
  const calls = await open(page, PIPE, { [`/sales/deals/${DEAL}/proposals`]: (b) => (b.names_ok ? { status: 201, body: { data: { id: PROP } } } : names('“Site and photos”', 'Use it anyway', 'Don’t use it', 'Nothing was written.')) }, { proposals: [], contracts: [] });
  await seen(page, `[data-use-ptpl="${TPROP}"]`).click();
  await question(page, 'names another client').getByRole('button', { name: 'Don’t use it' }).click();
  await expect(page.getByText('Nothing was written.').filter({ visible: true }).first()).toBeVisible();
  await seen(page, `[data-use-ptpl="${TPROP}"]`).click();
  await question(page, 'names another client').getByRole('button', { name: 'Use it anyway' }).click();
  await expect.poll(() => calls.map((c) => c.body)).toEqual([{ template_id: TPROP }, { template_id: TPROP }, { template_id: TPROP, names_ok: true }]);
});

// ═══ the last look before Send ═══
const both = { proposals: [prop], contracts: [con] }, signed = { proposals: [{ ...prop, status: 'accepted' }], contracts: [con] };
const RECORD = `/crm.html?client=${CLIENT}&tab=billing`;
for (const [name, url, docs, press, path] of [
  ['the deal, a proposal', PIPE, { proposals: [prop], contracts: [] }, `[data-send-proposal="${PROP}"]`, `/sales/proposals/${PROP}/send`],
  ['the deal, an agreement', PIPE, signed, `[data-send-contract="${CON}"]`, `/sales/contracts/${CON}/send`],
  ['the deal, both in one link', PIPE, both, '#sendBothBtn', `/sales/deals/${DEAL}/send`],
  ['the record, a proposal', RECORD, { proposals: [prop], contracts: [] }, `[data-send-prop="${PROP}"]`, `/sales/proposals/${PROP}/send`],
  ['the record, an agreement', RECORD, signed, `.rrow [data-send-con="${CON}"]`, `/sales/contracts/${CON}/send`],
  ['the record, both in one link', RECORD, both, '#sendBothBtn', `/sales/deals/${DEAL}/send`],
] as const) {
  test(`${name}: one that names another client says who, and goes only on a yes`, async ({ page }) => {
    const calls = await open(page, url, { [path]: (b) => (b.names_ok ? { body: { data: {}, url: 'https://sign.example/1', emailed: true, deposit: { minted: false } } } : names('This draft', 'Send it anyway', 'Don’t send it', 'Not sent. Nothing changed.')) }, docs as never);
    for (const answer of ['Don’t send it', 'Send it anyway']) {
      await seen(page, press).click();
      await question(page, may.email).getByRole('button', { name: /^Send/ }).click();
      await expect(question(page, 'names another client')).toContainText('Willow Spa');
      await question(page, 'names another client').getByRole('button', { name: answer }).click();
      if (answer !== 'Send it anyway') { await expect(page.getByText('Not sent. Nothing changed.').filter({ visible: true }).first()).toBeVisible(); await expect(seen(page, press)).toBeEnabled(); }
    }
    await expect.poll(() => calls.map((c) => !!c.body.names_ok)).toEqual([false, false, true]);
  });
}

test('the proposal page: the same question, and a no leaves the draft where it is', async ({ page }) => {
  const sent: Record<string, any>[] = [];
  await installApp(page, { api: { [`GET /sales/proposals/${PAGE_ID}/page`]: editorRead(), [`PUT /sales/proposals/${PAGE_ID}/page`]: (b: Record<string, any>) => ({ data: { id: PAGE_ID, title: b.page.cover.title, status: 'draft' } }) } as never });
  await page.route(`**/functions/v1/presence/sales/proposals/${PAGE_ID}/send`, (r) => { const b = r.request().postDataJSON() || {}; sent.push(b); const a = b.names_ok ? { status: 200, body: { data: {}, emailed: true } } : names('This proposal', 'Send it anyway', 'Don’t send it', 'Not sent. Nothing changed.'); return r.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) }); });
  await page.goto(`/proposal.html?id=${PAGE_ID}&deal=${DEAL_ID}`);
  for (const answer of ['Don’t send it', 'Send it anyway']) {
    await page.locator('#send').click();
    await page.locator('dialog.ask-yes[open]').getByRole('button', { name: /^Send/ }).click();
    await question(page, 'names another client').getByRole('button', { name: answer }).click();
    if (answer !== 'Send it anyway') await expect(page.locator('#send')).toBeEnabled();
  }
  await expect.poll(() => sent).toEqual([{}, {}, { names_ok: true }]);
});
