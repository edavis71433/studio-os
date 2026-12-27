import { test, expect, type Locator, type Page } from '@playwright/test';
import { installApp, settled, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales items 433 and 442, Dec 2026: a new invoice with Due typed as 01/15 went out with no due date, and the form said nothing.
// A date box answers "no date" until its year is whole, so every form that takes one now asks before it saves: the words
// come beside the box, the keyboard goes back there and nothing is sent. Every date is typed with real keys, on every form
// of Customers, Pipeline, Invoices, Projects, To-dos, Prospects and Domains, and in + Create; typed_dates_433_test.mjs, in
// tests/presence, fails when a date box has no test here. Every name is made up.

type Body = Record<string, any>;
const WHOLE = 'Type the whole date, with the year.';
const DEAL = '43300000-0000-4000-8000-000000000001', CT = '43300000-0000-4000-8000-000000000002', CLIENT = '43300000-0000-4000-8000-000000000003';
const OPEN = '43300000-0000-4000-8000-000000000004', PAID = '43300000-0000-4000-8000-000000000005', SIGNED = '43300000-0000-4000-8000-000000000006';
const at = '2026-11-18T18:00:00Z', json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const PERSON = { id: CT, name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '', updated_at: at };
const DEAL_ROW = { id: DEAL, title: 'Corner Café site', stage: 'qualified', contact_id: CT, expected_value_cents: 600000, expected_close: null, source: 'manual', converted_client_id: null, next_step: null, next_step_at: null, notes: '', retainer: null, last_contacted_at: at, created_at: at, updated_at: at };
const inv = (id: string, number: number, over: Body = {}): Body => ({ id, number, number_label: '#' + String(number).padStart(4, '0'), title: 'Balance at launch', description: '', note: '', amount_cents: 200000, purpose: 'service', status: 'open', state: 'upcoming', stripe_url: 'https://pay.example/b', has_link: true, went_out: true, due_date: '2027-01-15', issued_at: at, sent_at: at, created_at: at, paid_at: null, paid_method: '', paid_note: '', payment_for: null, deal_id: DEAL, business: 'Corner Café', person: 'Sam Lee', first: 'Sam', has_email: true, ...over });
const INVOICES = [inv(OPEN, 13), inv(PAID, 12, { status: 'paid', state: 'paid', paid_at: at, paid_method: 'check' })];
const deal = (over: Body = {}) => ({ data: { deal: DEAL_ROW, contact: PERSON, proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, ...over } });
const PROJECT = { id: 'p1', name: 'Corner Café website', status: 'active', client_visible: true, client_id: 'cl-1', deal_id: null, start_date: null, target_date: null, updated_at: at };
const READS = (over: Body = {}) => ({
  '/sales/deals': { data: [DEAL_ROW] }, [`/sales/deals/${DEAL}`]: deal(over), [`/sales/deals/${DEAL}/tasks`]: { data: [] }, [`/sales/deals/${DEAL}/costs`]: { data: { items: [], unbilled_cents: 0 } },
  '/sales/contacts': { data: [PERSON] }, [`/sales/contacts/${CT}`]: { data: { contact: { ...PERSON, custom: { care: '2027-03-01' } }, custom_fields: [{ key: 'care', label: 'Care plan ends', type: 'date' }], deals: [] } },
  '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 600000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], expected: { value_cents: 0 }, ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
  '/sales/stages': { data: { labels: {}, custom: {}, defaults: {}, chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 } } },
  '/sales/services': { data: [{ name: 'Logo refresh', price_cents: 45000 }] }, '/sales/templates': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/sales/invoices': { data: { today: '2026-11-22', partial: false, items: INVOICES } },
  '/projects': { data: [PROJECT], is_studio_view: true }, '/projects/progress': { data: {} }, '/projects/templates': { data: { builtin: [], saved: [] } }, '/projects/p1': { data: { project: PROJECT, milestones: [], tasks: [], steps: [], step_count: { done: 0, total: 0, pct: 0 }, checklist: [], deliverables: [], approvals: [], events: [], progress: { pct: 0, done: 0, total: 0 }, is_studio_view: true } },
  '/projects/p1/asks': { data: [] }, '/projects/p1/messages': { data: [] }, '/projects/p1/client-messages': { data: [], customer: { name: 'Corner Café' } }, '/support': { data: [] }, '/studio/customers': { data: [] },
  '/sales/tasks': { data: { items: [{ kind: 'deal_task', id: 't1', title: 'Order the sign', due: null, for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null }], done: [], now: 0 } },
  '/identity': { data: { business_name: 'Example Studio' } }, '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/crm/record': { data: { identity: { contact_id: CT, deal_id: DEAL, client_id: 'cl-1', customer_site_id: CLIENT, project_id: null }, header: { name: 'Corner Café', person: 'Sam Lee', company: 'Corner Café', email: 'sam@example.com', phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: true, delivery: false, details: true }, default_tab: 'deal', canonical: { key: 'client', value: CLIENT } } },
});
// the studio itself, signed in: To-dos and + Create are its own
const STUDIO = { '/portal/context': { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} } };
/** A page of the studio's. What it saves under /sales and /projects and as a domain's notes, and the two downloads made for chosen days, is kept in `sent`. */
async function studio(page: Page, where: string, over: Body = {}, api: Body = {}) {
  const sent: Array<{ how: string; body: Body }> = [];
  await installApp(page, { api: { ...READS(over), ...api } as never });
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'crm-notes': 1 })); } catch { /* storage may be denied */ } });
  await page.route('https://storage.example/**', (route) => route.fulfill({ status: 200, body: '' }));   // a shared file goes up here
  await page.route(/\/functions\/v1\/presence\/(sales\/|projects|agency\/domains\/\w+\/notes)/, (route) => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname.split('/presence')[1].replace(/[0-9a-f-]{36}/g, ':id'), download = ['/sales/export/accounting', '/sales/statement'].includes(path);
    if (r.method() === 'GET' && !download) return route.fallback();
    sent.push({ how: `${r.method()} ${path}`, body: download ? Object.fromEntries(u.searchParams) : (r.postDataJSON() || {}) });
    return route.fulfill(json({ data: { ...DEAL_ROW, id: '43300000-0000-4000-8000-000000000099', media_id: 'm1', upload_url: 'https://storage.example/up/1' }, url: 'https://pay.example/n', emailed: false }));
  });
  await page.goto(where);
  return sent;
}
const press = async (page: Page, b: Locator) => { await b.focus(); await page.keyboard.press('Enter'); };
const typed = async (page: Page, digits: string) => { await page.keyboard.type(digits, { delay: 40 }); };
/** Said close under its box, tied to it for a screen reader, and the box marked. */
async function saidBeside(box: Locator) {
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  const note = box.page().locator(`#${(await box.getAttribute('data-why'))!}`);
  await expect(note).toHaveText(WHOLE);
  await expect(note).toBeVisible();
  expect(await box.getAttribute('aria-describedby')).toContain((await note.getAttribute('id'))!);
  const [b, n] = await box.evaluate((e) => [e, document.getElementById(e.getAttribute('data-why')!)!].map((x) => { const r = x.getBoundingClientRect(); return { y: r.y, height: r.height }; }));
  expect(n.y, 'under the box').toBeGreaterThanOrEqual(b.y + b.height - 1);
  expect(n.y - (b.y + b.height), 'close to it').toBeLessThan(24);
}
/** Nothing said, and the box isn't marked. */
async function startsClean(page: Page, box: Locator) {
  await expect(box).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.dds-why').filter({ hasText: WHOLE, visible: true })).toHaveCount(0);
}

/** The words said make no page wider than its screen. */
async function nothingWider(page: Page) {
  const wider = await page.evaluate(() => {
    const whys = [...document.querySelectorAll<HTMLElement>('.dds-why')], over = () => document.documentElement.scrollWidth - document.documentElement.clientWidth, withThem = over();
    whys.forEach((w) => { w.style.display = 'none'; });
    return withThem - over();
  });
  expect(wider, 'the words push nothing off the side').toBe(0);
}

const WITHOUT_DUE = { '/sales/invoices': { data: { today: '2026-11-22', partial: false, items: [...INVOICES, inv('43300000-0000-4000-8000-000000000007', 14, { title: 'Extra page', due_date: null })] } } };
const BILLING = `/pipeline.html?deal=${DEAL}&dtab=billing`, RECORD = `/crm.html?client=${CLIENT}`;
type Form = { box: Locator; go: Locator };
type Case = {
  name: string; where: string; over?: Body; api?: Body; open: (page: Page) => Promise<Form>;
  date: string;   // the whole date, in the order it is typed: 01152027
  how: string; want: Body;
  own?: true;     // a <form> with a submit button: the browser stops a date without its year, with its own words
};
const more = async (page: Page, what: string) => { await page.locator('#sendMore').click(); await page.locator(`#sendMoreMenu [data-bform="${what}"]`).click(); };
const LOGGED = { id: `act:${SIGNED}`, log_id: SIGNED, at, logged_at: at, source: 'activity', kind: 'call', icon: '', who: 'owner@example.com', text: 'Left a voicemail', body: 'Left a voicemail', via: '', backdated: false, edited_at: null, mine: true };
// + Create puts the keyboard in its first box a moment after it is drawn, so nothing is typed before that
const inCreate = async (page: Page, first: string) => { const d = page.locator('dialog#dds-cr'); await expect(d.locator(first)).toBeFocused(); return d; };
const WITH_A_STEP = { '/projects/p1': { data: { ...READS()['/projects/p1'].data, steps: [{ id: 's1', kind: 'task', title: 'Order the sign', owner: 'studio', state: 'todo', status: 'todo', due_date: null, client_visible: false, phase: null }], step_count: { done: 0, total: 1, pct: 0 } } } };
const FILE = { name: 'Menu draft.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') };
const shareAFile = async (page: Page) => { await page.locator('#addFile').click(); const f = page.locator('#dlForm'); await f.locator('#mf-file').setInputFiles(FILE); await f.locator('#mf-ask').check(); return { box: f.locator('#mf-due_date'), go: f.locator('button[type=submit]') }; };
const onRecord = (page: Page, id: string) => page.locator(`#tabbody tr[data-inv-row="${id}"]`);
const invoiceMenu = async (page: Page, n: string, item: string) => { await page.getByRole('button', { name: `More for invoice ${n}` }).locator('visible=true').click(); await page.getByRole('menuitem', { name: item }).click(); };

// Domains and Prospects (builder item 1064, sales item 447)
const DOMAIN = { domain: 'corner.example', site_id: 's1', name: 'Corner Café', own: false, status: 'connected', status_words: 'Connected', tone: 'good', days_left: 200, provider: 'Registrar A', expires_at: '2027-06-19T00:00:00Z', checked_at: at, record: 'ok', padlock_until: null, checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'yes', renews_confirmed_at: null, access: null, hosted: true };
const DOMAINS = { '/agency/domains': { data: { domains: [DOMAIN], builtin: [] }, partial: false }, '/agency/domains/s1': { data: {
  ...DOMAIN, dns_host_full: '', statuses: ['active'], records: [], all_checks: [], history: [], forwards: [], mail: { words: '' }, access_companies: [], access_invite: '',
  where: { registrar: 'Registrar A', dns_host: '', records_at: null, renew_at: null }, notes: { account: '', renews: 'yes', renews_confirmed_at: null, note: '', updated_by: null, updated_at: null } } } };
const PROSPECT = { id: SIGNED, business_name: 'Fresh Fades Barbershop', phone: '(818) 555-0102', website: null, address: '2 Main St, Burbank, CA 91501', industry: 'Barber shop', site_health: 'no_website', score: 95, status: 'New', search_query: 'barbers in Burbank', source: 'Google Maps', notes: null, deal_id: null, created_at: at, updated_at: at, health_word: 'No website' };

const CASES: Case[] = [
  // ── a customer's record ──
  { name: 'the record: a new invoice’s Due', where: `${RECORD}&tab=billing`, date: '01152027', how: 'POST /sales/deals/:id/invoice', want: { purpose: 'service', amount_cents: 120000, due_date: '2027-01-15' },
    open: async (page) => { await page.locator('#act-invoice').click(); await page.locator('#bf-amt').fill('1,200'); return { box: page.locator('#bf-due'), go: page.locator('#bf-go') }; } },
  { name: 'the record: a deposit’s Due', where: `${RECORD}&tab=billing`, date: '01152027', how: 'POST /sales/deals/:id/invoice', want: { purpose: 'deposit', amount_cents: 50000, due_date: '2027-01-15' },
    open: async (page) => { await more(page, 'deposit'); await page.locator('#bf-amt').fill('500'); return { box: page.locator('#bf-due'), go: page.locator('#bf-go') }; } },
  { name: 'the record: the year taken out of a sent invoice’s Due', where: `${RECORD}&tab=billing`, over: { invoices: [INVOICES[0]] }, date: '02012027', how: 'PATCH /sales/invoices/:id', want: { due_date: '2027-02-01' },
    open: async (page) => { await onRecord(page, OPEN).locator('[data-edit-inv]').click(); return { box: page.locator('#ef-due'), go: page.locator('#ef-go') }; } },
  { name: 'the record: the day a payment came', where: `${RECORD}&tab=billing`, over: { invoices: [INVOICES[0]] }, date: '11202026', how: 'POST /sales/invoices/:id/payment', want: { amount_cents: 200000, paid_on: '2026-11-20' },
    open: async (page) => { await onRecord(page, OPEN).getByRole('button', { name: 'Record payment' }).click(); return { box: page.locator('#pf-on'), go: page.locator('#pf-go') }; } },
  { name: 'the record: the day money was given back', where: `${RECORD}&tab=billing`, over: { invoices: [INVOICES[1]] }, date: '11202026', how: 'POST /sales/invoices/:id/money-back', want: { amount_cents: 10000, on: '2026-11-20' },
    open: async (page) => { await onRecord(page, PAID).getByRole('button', { name: 'Give money back' }).click(); await page.locator('#gb-amt').fill('100'); return { box: page.locator('#gb-on'), go: page.locator('#gb-go') }; } },
  { name: 'the record: the day of a cost', where: `${RECORD}&tab=billing`, date: '11202026', how: 'POST /sales/deals/:id/costs', want: { label: 'Domain renewal', amount_cents: 1800, spent_on: '2026-11-20' },
    open: async (page) => { await more(page, 'cost'); await page.locator('#co-label').fill('Domain renewal'); await page.locator('#co-amt').fill('18'); return { box: page.locator('#co-on'), go: page.locator('#co-go') }; } },
  { name: 'the record: a statement’s first day', where: `${RECORD}&tab=billing`, date: '02012026', how: 'POST /sales/statement/email', want: { from: '2026-02-01', to: '2026-11-22' },
    open: async (page) => { await more(page, 'statement'); return { box: page.locator('#st-from'), go: page.locator('#st-email') }; } },
  { name: 'the record: a statement’s last day', where: `${RECORD}&tab=billing`, date: '11202026', how: 'GET /sales/statement', want: { from: '2026-01-01', to: '2026-11-20' },
    open: async (page) => { await more(page, 'statement'); return { box: page.locator('#st-to'), go: page.locator('#st-dl') }; } },
  { name: 'the record: the day of a call', where: `${RECORD}&tab=activity`, date: '11202026', how: 'POST /sales/deals/:id/activity', want: { kind: 'call', occurred_at: expect.stringContaining('2026-11-20') },
    open: async (page) => { await page.locator('#composer [data-ct="logcall"]').click(); return { box: page.locator('#logDate'), go: page.locator('#logGo') }; } },
  { name: 'the record: the day to follow up', where: `${RECORD}&tab=activity`, date: '12012026', how: 'POST /sales/deals/:id/activity', want: { kind: 'call', follow_up: '2026-12-01' },
    open: async (page) => { await page.locator('#composer [data-ct="logcall"]').click(); return { box: page.locator('#logFollow'), go: page.locator('#logGo') }; } },
  { name: 'the record: a to-do’s Due', where: `${RECORD}&tab=activity`, date: '12012026', how: 'POST /sales/deals/:id/tasks', want: { title: 'Call Sam', due_date: '2026-12-01' },
    open: async (page) => { await page.locator('#composer [data-ct="task"]').click(); await page.locator('#taskTitle').fill('Call Sam'); return { box: page.locator('#taskDue'), go: page.locator('#taskGo') }; } },
  { name: 'the record: a date field of the studio’s own', where: `${RECORD}&tab=details`, date: '04012027', how: 'PATCH /sales/contacts/:id', want: { custom: { care: '2027-04-01' } },
    open: async (page) => { await page.locator('#editContact').click(); return { box: page.locator('[data-cf="care"]'), go: page.locator('#ec-save') }; } },
  { name: 'the record: the day a website stays up until', where: RECORD, date: '01152027', how: 'POST /sales/customers/cl-1/ending/site', want: { how: 'keep', until: '2027-01-15' },
    api: { '/sales/customers/cl-1': { data: { client_id: 'cl-1', business_name: 'Corner Café' } }, '/sales/customers/cl-1/ending': { data: { ending: { last_day: '2026-11-19', last_day_words: 'Thursday, November 19' }, status: { key: 'ended', words: 'Ended Nov 19' }, left: 1,
      steps: [{ key: 'site', title: 'Website up until their last day', done: false, none: false, words: 'Their website is still up.', buttons: [{ how: 'keep', label: 'Keep it up until then', day: true }] }] } } },
    open: async (page) => ({ box: page.locator('#endUntil'), go: page.locator('#ending [data-how="keep"]') }) },
  { name: 'the record: the day of logged time', where: RECORD, api: { '/sales/time': { data: { month: '2026-11', today: '2026-11-22', total_minutes: 0, total_words: '', note_max: 500, entries: [], has_report: false } } }, date: '11202026', how: 'POST /sales/time', want: { minutes: 45, day: '2026-11-20' },
    open: async (page) => { const c = page.getByRole('region', { name: 'Time', exact: true }); await c.getByRole('button', { name: 'Log time' }).click(); await page.locator('#ct-min').fill('45'); return { box: page.locator('#ct-day'), go: c.locator('[data-save]') }; } },

  // ── a deal in Pipeline ──
  { name: 'Pipeline: a deal’s Expected close', where: `/pipeline.html?deal=${DEAL}`, date: '01152027', how: 'PATCH /sales/deals/:id', want: { expected_close: '2027-01-15' },
    open: async (page) => ({ box: page.locator('#ed-close'), go: page.locator('#ed-save') }) },
  { name: 'Pipeline: the day of its next step', where: `/pipeline.html?deal=${DEAL}`, date: '12012026', how: 'PATCH /sales/deals/:id', want: { next_step_at: '2026-12-01' },
    open: async (page) => ({ box: page.locator('#ed-nextat'), go: page.locator('#ed-save') }) },
  { name: 'Pipeline: a to-do’s Due', where: `/pipeline.html?deal=${DEAL}`, date: '12012026', how: 'POST /sales/deals/:id/tasks', want: { title: 'Call Sam', due_date: '2026-12-01' },
    open: async (page) => { await page.locator('#dt-title').fill('Call Sam'); return { box: page.locator('#dt-due'), go: page.locator('#dt-add') }; } },
  { name: 'Pipeline: the day to follow up', where: `/pipeline.html?deal=${DEAL}&dtab=activity`, date: '12012026', how: 'POST /sales/deals/:id/activity', want: { kind: 'call', follow_up: '2026-12-01' },
    open: async (page) => ({ box: page.locator('#qlFollow'), go: page.locator('#qlSave') }) },
  { name: 'Pipeline: the first recurring invoice', where: BILLING, date: '12152026', how: 'POST /sales/deals/:id/recurring', want: { title: 'Website care', amount_cents: 20000, first_on: '2026-12-15' },
    open: async (page) => { const sec = page.locator('#recSec'); await sec.getByRole('button', { name: 'Set up a recurring invoice' }).click(); await sec.getByLabel('What it’s for').fill('Website care'); await sec.getByLabel('Amount (USD)').fill('200'); return { box: sec.getByLabel('First invoice goes out on'), go: sec.getByRole('button', { name: 'Start', exact: true }) }; } },
  { name: 'Pipeline: the next day of a recurring invoice', where: BILLING, date: '01152027', how: 'PATCH /sales/recurring/:id', want: { next_on: '2027-01-15' },
    over: { recurring: [{ id: SIGNED, title: 'Website care', amount_cents: 20000, currency: 'usd', every: 'month', anchor_day: 1, next_on: '2026-12-01', due_days: 14, times: null, sent_count: 2, status: 'active', paused_reason: '', created_at: at, updated_at: at }] },
    open: async (page) => { const sec = page.locator('#recSec'); await sec.locator('[data-rec-change]').click(); return { box: sec.getByLabel('Next invoice goes out on'), go: sec.getByRole('button', { name: 'Save changes' }) }; } },
  { name: 'Pipeline: the day a retainer’s new amount starts', where: BILLING, date: '01312027', how: 'POST /sales/deals/:id/retainer/amount', want: { amount_cents: 35000, starts_on: '2027-01-31' },
    over: { deal: { ...DEAL_ROW, stage: 'won', retainer: { status: 'active', amount_cents: 30000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', created_at: '2026-01-01T00:00:00Z' } } },
    open: async (page) => { await page.locator('#retAmount').click(); await page.locator('#ret-new-amt').fill('350'); return { box: page.locator('#ret-new-day'), go: page.locator('#ret-new-go') }; } },
  { name: 'Pipeline: an agreement’s Renewal date', where: BILLING, date: '02012027', how: 'POST /sales/contracts/:id/term', want: { term_end: '2027-02-01' },
    over: { contracts: [{ id: SIGNED, title: 'Service agreement', status: 'signed', signer_name: 'Sam Lee', signed_at: '2026-07-15T12:00:00Z', version: 1, terms_snapshot: { term_end: '2027-01-01' }, body: 'A 50% deposit is due.' }] },
    open: async (page) => ({ box: page.locator(`#con-term-${SIGNED}`), go: page.locator(`[data-set-term="${SIGNED}"]`) }) },
  { name: 'Pipeline: a payment plan’s first payment', where: BILLING, date: '01152027', how: 'POST /sales/deals/:id/schedule', want: { total_cents: 600000, stages: [{ due_date: '2027-01-15' }, {}, {}] },
    open: async (page) => { await page.locator('#setupPlan').click(); await page.locator('input[name=plkind][value=inst]').check(); return { box: page.locator('#pl-firstdue'), go: page.locator('#pl-create') }; } },
  { name: 'Pipeline: a proposal’s dated part', where: BILLING, date: '01152027', how: 'POST /sales/deals/:id/proposals', want: { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'date', date: '2027-01-15' }] },
    open: async (page) => {
      await page.locator('#addProp').click(); await page.locator('#ppPlain').click(); await page.locator('#propForm [data-svc="0"]').click(); await page.locator('#plPay').selectOption('custom');
      const rows = page.locator('#plParts .pp-row');
      await rows.nth(0).locator('.pp-pct').fill('50'); await rows.nth(1).locator('.pp-when').selectOption('date'); await rows.nth(1).locator('.pp-pct').fill('50');
      return { box: rows.nth(1).locator('.pp-date'), go: page.locator('#plSave') };
    } },
  { name: 'Pipeline: an Expected close changed in the table', where: '/pipeline.html', date: '01152027', how: 'PATCH /sales/deals/:id', want: { expected_close: '2027-01-15' }, own: true,
    open: async (page) => { await page.locator('#viewTable').click(); await page.locator('#table [data-cedit="close"]').first().click(); return { box: page.locator('#table form.ced input').first(), go: page.locator('#table .ced-save') }; } },
  { name: 'Pipeline: a new deal’s Expected close', where: '/pipeline.html', date: '01152027', how: 'POST /sales/deals', want: { title: 'Sunrise Yoga', expected_close: '2027-01-15' }, own: true,
    open: async (page) => { await page.locator('#newDeal').click(); await page.locator('#f-title').fill('Sunrise Yoga'); return { box: page.locator('#f-close'), go: page.locator('#formDlg').getByRole('button', { name: 'Save & New' }) }; } },
  { name: 'Pipeline: a sent invoice’s Due', where: BILLING, over: { invoices: [INVOICES[0]] }, date: '02012027', how: 'PATCH /sales/invoices/:id', want: { due_date: '2027-02-01' }, own: true,
    open: async (page) => { await page.locator('#detailInner [data-edit-inv]').first().click(); const f = page.locator('#invEdit'); return { box: f.getByLabel('Due (blank = on receipt)'), go: f.locator('button[type=submit]') }; } },
  { name: 'Pipeline: the day a payment came', where: BILLING, over: { invoices: [INVOICES[0]] }, date: '11202026', how: 'POST /sales/invoices/:id/payment', want: { amount_cents: 200000, paid_on: '2026-11-20' }, own: true,
    open: async (page) => { await page.locator('#detailInner').getByRole('button', { name: 'Record payment' }).click(); const f = page.locator('form.payform'); return { box: f.getByLabel('Paid on'), go: f.locator('button[type=submit]') }; } },

  { name: 'Pipeline: the day of a logged call', where: `/pipeline.html?deal=${DEAL}&dtab=activity`, over: { timeline: [LOGGED] }, date: '11202026', how: 'PATCH /sales/logs/:id', want: { kind: 'call', body: 'Left a voicemail', occurred_at: '2026-11-20' }, own: true,
    open: async (page) => { await page.locator('#dealTl').getByRole('button', { name: 'Change or remove this call' }).click(); const f = page.locator('form.dds-le'); return { box: f.locator('input[type=date]'), go: f.locator('.le-save') }; } },

  // ── a project ──
  { name: 'Projects: a new project’s Target date', where: '/projects.html', date: '01152027', how: 'POST /projects', want: { name: 'Sunrise Yoga website', target_date: '2027-01-15' }, own: true,
    open: async (page) => { await page.locator('#newProject').click(); await page.locator('#np-name').fill('Sunrise Yoga website'); return { box: page.locator('#np-target'), go: page.locator('#newForm button[type=submit]') }; } },
  { name: 'Projects: a project’s Target date', where: '/projects.html?project=p1', date: '01152027', how: 'PATCH /projects/p1', want: { target_date: '2027-01-15' }, own: true,
    open: async (page) => { await page.locator('#dateBtn').click(); return { box: page.locator('#mf-target_date'), go: page.locator('#tplForm button[type=submit]') }; } },
  { name: 'Projects: a step’s Due', where: '/projects.html?project=p1', date: '01152027', how: 'POST /projects/p1/tasks', want: { title: 'Order the sign', due_date: '2027-01-15' }, own: true,
    open: async (page) => { await page.locator('#addStepBtn').click(); await page.locator('#sf-title').fill('Order the sign'); return { box: page.locator('#sf-due'), go: page.locator('#sfAdd') }; } },
  { name: 'Projects: the day of a step that is changed', where: '/projects.html?project=p1', date: '01152027', how: 'PATCH /projects/p1/tasks/s1', want: { due_date: '2027-01-15' }, own: true, api: WITH_A_STEP,
    open: async (page) => { await page.locator('#sm-s1').click(); await page.locator('#stepList').getByRole('button', { name: 'Change', exact: true }).click(); return { box: page.locator('#mf-due-s1'), go: page.locator('.stepchg button[type=submit]') }; } },
  { name: 'Projects: the day to answer by', where: '/projects.html?project=p1', date: '01152027', how: 'POST /projects/p1/asks', want: { kind: 'ok', title: 'The price for the extra page', due_date: '2027-01-15' },
    open: async (page) => { await page.locator('#askClient').click(); await page.locator('#askDlg [data-kind="ok"]').click(); await page.locator('#ask-title').fill('The price for the extra page'); return { box: page.locator('#ask-due'), go: page.locator('#askSend') }; } },
  { name: 'Projects: the day to answer by, as a file is shared', where: '/projects.html?project=p1', date: '01152027', how: 'POST /projects/p1/asks', want: { kind: 'file', due_date: '2027-01-15' }, own: true, open: shareAFile },

  // ── To-dos ──
  { name: 'To-dos: a new to-do’s Due', where: '/todos.html', api: STUDIO, date: '12012026', how: 'POST /sales/tasks', want: { title: 'Call Sam', due_date: '2026-12-01' },
    open: async (page) => { await page.locator('#addTitle').fill('Call Sam'); return { box: page.locator('#addDue'), go: page.locator('#addGo') }; } },
  { name: 'To-dos: a to-do’s Due', where: '/todos.html', api: STUDIO, date: '12012026', how: 'PATCH /sales/deal-tasks/t1', want: { due_date: '2026-12-01' }, own: true,
    open: async (page) => { await page.getByRole('button', { name: 'Change: Order the sign' }).click(); return { box: page.locator('#te-d'), go: page.locator('.te-save') }; } },

  // ── + Create, on any page ──
  { name: '+ Create: the day of a call', where: '/pipeline.html#create:call', api: STUDIO, date: '11202026', how: 'POST /sales/deals/:id/activity', want: { kind: 'call', occurred_at: '2026-11-20' },
    open: async (page) => { const d = await inCreate(page, '#cr-who'); await d.locator('#cr-who-list [role=option]').first().click(); await expect(d.locator('#cr-picked')).toContainText('Corner Café site'); return { box: d.locator('#cr-when'), go: d.locator('.cr-go') }; } },
  { name: '+ Create: a new project’s Target date', where: '/pipeline.html#create:project', api: STUDIO, date: '01152027', how: 'POST /projects', want: { name: 'Sunrise Yoga website', target_date: '2027-01-15' },
    open: async (page) => { const d = await inCreate(page, '#cr-pjname'); await d.locator('#cr-pjname').fill('Sunrise Yoga website'); return { box: d.locator('#cr-target'), go: d.locator('.cr-go') }; } },

  // ── Start building, on a deal and on their record: one sheet (customer-add.js, builder item 1064) ──
  { name: 'Start building: the target date', where: BILLING, over: { deal: { ...DEAL_ROW, stage: 'won' } }, date: '01152027', how: 'POST /sales/deals/:id/convert', want: { target_date: '2027-01-15' }, own: true,
    open: async (page) => { await page.locator('#convert').click(); return { box: page.locator('#st-date'), go: page.locator('#st-go') }; } },

  // ── the Invoices page: each of its forms is a <form> ──
  { name: 'Invoices: a sent invoice’s Due', where: '/invoices.html', date: '02012027', how: 'PATCH /sales/invoices/:id', want: { due_date: '2027-02-01' }, own: true,
    open: async (page) => { await invoiceMenu(page, '#0013', 'Change it'); return { box: page.locator('#editDue'), go: page.locator('#editGo') }; } },
  { name: 'Invoices: the day a payment came', where: '/invoices.html', date: '11202026', how: 'POST /sales/invoices/:id/payment', want: { amount_cents: 200000, paid_on: '2026-11-20' }, own: true,
    open: async (page) => { await invoiceMenu(page, '#0013', 'Record a payment'); await page.locator('#payHow').selectOption('check'); return { box: page.locator('#payOn'), go: page.locator('#payGo') }; } },
  { name: 'Invoices: the day money was given back', where: '/invoices.html', date: '11202026', how: 'POST /sales/invoices/:id/money-back', want: { amount_cents: 10000, on: '2026-11-20' }, own: true,
    open: async (page) => { await invoiceMenu(page, '#0012', 'Give money back'); await page.locator('#backHow').selectOption('check'); await page.locator('#backAmt').fill('100'); return { box: page.locator('#backOn'), go: page.locator('#backGo') }; } },
  { name: 'Invoices: the bookkeeper’s own days', where: '/invoices.html', date: '02012026', how: 'GET /sales/export/accounting', want: { from: '2026-02-01', to: '2026-11-22' },
    open: async (page) => { await page.getByRole('button', { name: /bookkeeper|Export/ }).locator('visible=true').first().click(); await page.locator('#expDlg [data-per="pick"]').click(); return { box: page.locator('#expFrom'), go: page.locator('#expGo') }; } },

  // ── a domain's notes ──
  { name: 'Domains: the day its renewal was confirmed', where: '/domains.html', api: { ...STUDIO, ...DOMAINS }, date: '11202026', how: 'PUT /agency/domains/s1/notes', want: { renews: 'yes', renews_confirmed_at: '2026-11-20' }, own: true,
    open: async (page) => { await page.getByRole('button', { name: 'Details for corner.example' }).click(); return { box: page.locator('#dpConf'), go: page.getByRole('button', { name: 'Save notes' }) }; } },
];

// many of these end on the save they look for, while the page reads its record again
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* a page that never quiets is the test's own failure */ }); });

test.describe('a date without its whole year is said, and nothing is saved (sales items 433 and 442)', () => {
  test.beforeEach(async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    await pinClock(page);
  });
  for (const c of CASES) test(c.name, async ({ page }) => {
    const sent = await studio(page, c.where, c.over, c.api), { box, go } = await c.open(page);
    // no year at all: the box answers "no date"
    await expect(box).toBeVisible();
    await box.focus();
    if (await box.inputValue()) for (const key of ['ArrowRight', 'ArrowRight', 'Backspace']) await page.keyboard.press(key);
    else await typed(page, c.date.slice(0, 4));
    expect(await box.evaluate((e: HTMLInputElement) => [e.value, e.validity.badInput]), 'half a date is no date to the page').toEqual(['', true]);
    await press(page, go);
    if (!c.own) await saidBeside(box);
    await expect(box).toBeFocused();
    expect(sent, 'without its year').toEqual([]);
    // a year of three digits: the box puts itself back as it is left
    await typed(page, c.date.slice(0, 7));
    await press(page, go);
    await saidBeside(box);
    await expect(box).toBeFocused();
    expect(sent, 'with 202 for its year').toEqual([]);
    // the whole date goes, and the words with it
    await typed(page, c.date);
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    await press(page, go);
    await expect.poll(() => sent.map((s) => s.how)).toContain(c.how);
    expect(sent.find((s) => s.how === c.how)!.body).toMatchObject(c.want);
  });

  // This box has no button: a day is put on the To-dos as it is typed, so half of one is said as the box is left
  test('Prospects: the day to call back', async ({ page }) => {
    const sent = await studio(page, '/prospects.html', {}, { ...STUDIO, '/sales/prospects': { data: [PROSPECT] } });
    const box = page.locator('[data-pcb]'), note = page.getByLabel('Notes on Fresh Fades Barbershop');
    await expect(box).toBeVisible();
    for (const [digits, what] of [['0115', 'without its year'], ['0115202', 'with 202 for its year']]) {
      await box.focus();
      await typed(page, digits);
      await note.click();
      await saidBeside(box);
      await expect(note, 'the keyboard goes on').toBeFocused();
      await settled(page);
      expect(sent, what).toEqual([]);
    }
    await box.focus();
    await typed(page, '01152027');
    await expect.poll(() => sent.map((s) => s.how)).toContain('POST /sales/tasks');
    expect(sent[0].body).toMatchObject({ title: 'Call back Fresh Fades Barbershop on (818) 555-0102', due_date: '2027-01-15' });
    await expect(page.locator('.dds-toast').filter({ hasText: 'On your To-dos for Fri, Jan 15' }).first()).toBeVisible();
    await expect(page.locator('.dds-why:visible')).toHaveCount(0);
  });

  test('a Due left empty is no date on purpose: the invoice goes as before', async ({ page }) => {
    const sent = await studio(page, `${RECORD}&tab=billing`);
    await page.locator('#act-invoice').click();
    await page.locator('#bf-amt').fill('1,200');
    const box = page.locator('#bf-due'), go = page.locator('#bf-go');
    await box.focus();
    await typed(page, '0115');
    await press(page, go);
    await saidBeside(box);
    for (const key of ['Backspace', 'ArrowRight', 'Backspace']) await page.keyboard.press(key);   // the month and the day taken out again
    await press(page, go);
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toMatchObject({ purpose: 'service', amount_cents: 120000 });
    expect(sent[0].body.due_date).toBeUndefined();
  });

  test('Projects: half a date put away with its tick doesn’t hold the file back', async ({ page }) => {
    const sent = await studio(page, '/projects.html?project=p1'), { box, go } = await shareAFile(page);
    await box.focus();
    await typed(page, '0115');
    await page.locator('#mf-ask').uncheck();
    await expect(box).toBeHidden();
    await press(page, go);
    await expect.poll(() => sent.map((s) => s.how)).toContain('POST /projects/p1/deliverables');
    await expect(page.locator('.dds-toast').filter({ hasText: 'Shared' }).first()).toBeVisible();
    expect(sent.map((s) => s.how), 'and asks for nothing').not.toContain('POST /projects/p1/asks');
  });

  test('Invoices: half a day put away with its chip doesn’t hold the bookkeeper’s download back', async ({ page }) => {
    const c = CASES.find((x) => x.name === 'Invoices: the bookkeeper’s own days')!, sent = await studio(page, c.where), { box, go } = await c.open(page);
    await box.focus();
    for (const key of ['ArrowRight', 'ArrowRight', 'Backspace']) await page.keyboard.press(key);
    await page.locator('#expDlg [data-per="month"]').click();
    await expect(box).toBeHidden();
    await press(page, go);
    await expect.poll(() => sent.map((s) => [s.how, s.body.from])).toEqual([['GET /sales/export/accounting', '2026-11-01']]);
  });

  for (const [name, chip] of [['the record: the day to follow up', '#composer [data-fu="1"]'], ['Pipeline: the day to follow up', '#detailInner [data-fu="1"]']]) test(`${name}, filled in by Tomorrow: the words go`, async ({ page }) => {
    const c = CASES.find((x) => x.name === name)!, sent = await studio(page, c.where, c.over, c.api), { box, go } = await c.open(page);
    await box.focus();
    await typed(page, '1201');
    await press(page, go);
    await saidBeside(box);
    await page.locator(chip).click();
    await expect(box).toHaveValue('2026-11-23');
    await startsClean(page, box);
    await press(page, go);
    await expect.poll(() => sent.map((s) => s.body.follow_up)).toEqual(['2026-11-23']);
  });

  test('To-dos: a day in the words fills Due in, and what was said of it goes', async ({ page }) => {
    const c = CASES.find((x) => x.name === 'To-dos: a new to-do’s Due')!, sent = await studio(page, c.where, c.over, c.api), { box, go } = await c.open(page);
    await box.focus();
    await typed(page, '1201');
    await press(page, go);
    await saidBeside(box);
    await page.locator('#addTitle').fill('Call Sam tomorrow');
    await expect(box).toHaveValue('2026-11-23');
    await startsClean(page, box);
    await press(page, go);
    await expect.poll(() => sent.map((s) => s.body.due_date)).toEqual(['2026-11-23']);
  });

  test('Invoices: Change says nothing of the invoice it was open for before', async ({ page }) => {
    const sent = await studio(page, '/invoices.html', {}, WITHOUT_DUE), box = page.locator('#editDue'), go = page.locator('#editGo');
    for (const said of [true, false]) {   // a year of three digits, said and then cancelled; and cancelled at once
      await invoiceMenu(page, '#0013', 'Change it');
      await box.focus();
      await typed(page, '0201202');
      if (said) { await press(page, go); await saidBeside(box); }
      await page.locator('#editCancel').click();
      await invoiceMenu(page, '#0014', 'Change it');
      await expect(box).toHaveValue('');
      await startsClean(page, box);
      if (said) await page.locator('#editCancel').click();
    }
    await page.locator('#editTitle').fill('Extra page, with photos');
    await press(page, go);
    await expect.poll(() => sent.map((s) => s.body.title), 'the first press saves').toEqual(['Extra page, with photos']);
  });

  for (const [name, no, day] of [['Pipeline: a new deal’s Expected close', '#f-cancel', ''], ['Projects: a new project’s Target date', '#np-cancel', ''],
    ['Invoices: the day a payment came', '#payCancel', '2026-11-22'], ['Invoices: the day money was given back', '#backCancel', '2026-11-22']]) test(`${name}: the form starts clean when it opens again`, async ({ page }) => {
    const c = CASES.find((x) => x.name === name)!;
    await studio(page, c.where);
    let { box, go } = await c.open(page);
    await box.focus();
    await typed(page, '0115202');
    await press(page, go);
    await saidBeside(box);
    await page.locator(no).click();
    ({ box, go } = await c.open(page));
    await expect(box).toHaveValue(day);
    await startsClean(page, box);
  });
});

// Safari goes on taking a date box for a wrong one after the page emptied it with value='', and holds the whole form back without
// a word: Save changes and Create project did nothing. The phone and the tablet here run Safari's engine.
test.describe('a day left over from the time before holds nothing back', () => {
  test('Invoices: Change on an invoice with no Due, after one that has it', async ({ page }) => {
    await pinClock(page);
    const sent = await studio(page, '/invoices.html', {}, WITHOUT_DUE);
    await invoiceMenu(page, '#0013', 'Change it');
    await expect(page.locator('#editDue')).toHaveValue('2027-01-15');
    await page.locator('#editCancel').click();
    await invoiceMenu(page, '#0014', 'Change it');
    await page.locator('#editTitle').fill('Extra page, with photos');
    await press(page, page.locator('#editGo'));
    await expect.poll(() => sent.map((s) => s.body.title)).toEqual(['Extra page, with photos']);
  });
  test('Projects: a new project with only a name, after one with a Target date was cancelled', async ({ page }) => {
    await pinClock(page);
    const c = CASES.find((x) => x.name === 'Projects: a new project’s Target date')!, sent = await studio(page, c.where), first = await c.open(page);
    await first.box.fill('2027-01-15');
    await page.locator('#np-cancel').click();
    const { go } = await c.open(page);
    await press(page, go);
    await expect.poll(() => sent.map((s) => [s.how, s.body.name, s.body.target_date])).toEqual([['POST /projects', 'Sunrise Yoga website', undefined]]);
  });
  // …and the date rule (shell-kit.js) empties a box that way itself, when its year has three digits
  for (const name of ['Pipeline: a new deal’s Expected close', 'Projects: a new project’s Target date', 'Projects: a step’s Due', 'Invoices: a sent invoice’s Due']) test(`${name}: a year of three digits is said, and the second press goes on without a date`, async ({ page }) => {
    await pinClock(page);
    const c = CASES.find((x) => x.name === name)!, sent = await studio(page, c.where, c.over, c.api), { box, go } = await c.open(page);
    await box.fill('0202-01-15');
    await press(page, go);
    await saidBeside(box);
    await expect(box).toHaveValue('');
    expect(sent).toEqual([]);
    await press(page, go);
    await expect.poll(() => sent.map((s) => s.how)).toEqual([c.how]);
  });
});

// On a phone and a tablet a date is picked from a wheel, which has no half years. The words themselves are drawn here as
// the date rule leaves the box (shell-kit.js), to see that they fit on every device.
test.describe('the words fit', () => {
  for (const name of ['the record: a new invoice’s Due', 'the record: the day a website stays up until', 'Projects: the day of a step that is changed', 'the record: the day to follow up', 'the record: the day of logged time', 'Pipeline: the day of its next step', 'Pipeline: a proposal’s dated part', 'Pipeline: the day of a logged call', 'Invoices: a sent invoice’s Due', 'Projects: a new project’s Target date', 'Projects: a step’s Due', 'Projects: the day to answer by', 'To-dos: a new to-do’s Due', 'To-dos: a to-do’s Due', '+ Create: the day of a call', 'Domains: the day its renewal was confirmed']) test(name, async ({ page }) => {
    await pinClock(page);
    const c = CASES.find((x) => x.name === name)!, sent = await studio(page, c.where, c.over, c.api), { box, go } = await c.open(page);
    await expect(box).toBeVisible();
    await box.evaluate((e: HTMLInputElement & { ddsHalf?: string }) => { e.ddsHalf = e.value; });
    await press(page, go);
    await saidBeside(box);
    expect(sent).toEqual([]);
    await nothingWider(page);
  });
  test('Prospects: a day to call back', async ({ page }) => {
    await pinClock(page);
    const sent = await studio(page, '/prospects.html', {}, { ...STUDIO, '/sales/prospects': { data: [PROSPECT] } }), box = page.locator('[data-pcb]');
    await expect(box).toBeVisible();
    await box.evaluate((e: HTMLInputElement & { ddsHalf?: string }) => { e.focus(); e.ddsHalf = e.value; e.blur(); });
    await saidBeside(box);
    expect(sent).toEqual([]);
    await nothingWider(page);
  });
});

// ── the editor's two cards that save themselves (builder item 1033) ──
// The announcement bar's Until and the pop-up's From and Until have no button beside them: a day is saved as its box is
// left. Half a date was saved as no day at all, so a bar meant to come down on Dec 24 would have stayed up for good. Now it
// is said beside its box, the keyboard goes on to where the person went, and the day stays as it was.
const BAR = { announcement_text: 'Closed for the holidays', announcement_url: '', announcement_expires_at: null };
const POP = { on: true, heading: '10% off your first visit', text: '', action: 'signup', buttons: [], after: 'seconds', seconds: 8, scroll: 50, pages: 'all', picked: [], again: 'week', phones: true, from: '', until: '' };
const EDITOR = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/portal/context': { data: { ...STUDIO['/portal/context'].data, is_agency: false, landing: '/presence.html', nav: undefined } },
};
/** The Updates page of the editor: `puts` is what it saves, `kept` the settings as they then stand. */
async function cards(page: Page, over: Body = {}) {
  let now: Body = { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [], ...BAR, popup: { ...POP }, ...over };
  const puts: Body[] = [];
  await installApp(page, { api: { ...EDITOR, '/settings': { data: now } } as never });
  const how = { slow: 0, out: 0, no: (_b: Body): boolean => false };   // `out`: saves that wait for their answer
  await page.route('**/functions/v1/presence/settings', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON() as Body;
    if (how.no(body)) return route.fulfill(json({ error: 'oops', message: 'That didn’t save.' }, 500));
    puts.push(body); now = { ...now, ...body };
    const answer = json({ data: now });
    how.out++;
    if (how.slow) await new Promise((r) => setTimeout(r, how.slow));
    await route.fulfill(answer);
    how.out--;
  });
  await page.goto('/presence.html#updates');
  return { puts, kept: () => now, how };
}
const CARDS: Array<{ name: string; box: string; words: string; day: (kept: Body) => string; with: (day: string) => Body }> = [
  { name: 'the announcement bar: its last day', box: '#ann-until', words: '#ann-text', day: (s) => (s.announcement_expires_at || '').slice(0, 10), with: (day) => ({ announcement_expires_at: `${day}T23:59:59Z` }) },
  { name: 'the pop-up: its first day', box: '#pop-from', words: '#pop-heading', day: (s) => s.popup.from, with: (day) => ({ popup: { ...POP, from: day } }) },
  { name: 'the pop-up: its last day', box: '#pop-until', words: '#pop-heading', day: (s) => s.popup.until, with: (day) => ({ popup: { ...POP, until: day } }) },
];
test.describe('a card that saves itself says half a date too, and keeps the day it had (builder item 1033)', () => {
  test.beforeEach(async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    await pinClock(page);
  });
  for (const c of CARDS) test(c.name, async ({ page }) => {
    const { puts, kept } = await cards(page), box = page.locator(c.box), words = page.locator(c.words);
    await expect(box).toBeVisible();
    for (const [digits, what] of [['1224', 'without its year'], ['1224202', 'with 202 for its year']]) {
      await box.focus();
      await typed(page, digits);
      await words.click();
      await saidBeside(box);
      await expect(words, 'the keyboard goes on').toBeFocused();
      await settled(page);
      expect(puts, what).toEqual([]);
    }
    // the whole date is saved, once, and the words go
    await box.focus();
    await typed(page, '12242026');
    await words.click();
    await expect.poll(() => c.day(kept())).toBe('2026-12-24');
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    await settled(page);
    expect(puts).toHaveLength(1);
    // its year taken out again: said, and the day stays; other words of the card are still saved, with that day
    await box.focus();
    for (const key of ['ArrowRight', 'ArrowRight', 'Backspace']) await page.keyboard.press(key);
    await words.click();
    await saidBeside(box);
    await settled(page);
    expect(puts, 'with its year taken out').toHaveLength(1);
    await words.fill('Back on Monday');
    await words.blur();
    await expect.poll(() => puts.length).toBe(2);
    expect(JSON.stringify(puts[1])).toContain('Back on Monday');
    expect(c.day(kept())).toBe('2026-12-24');
    await saidBeside(box);
  });
  for (const c of CARDS) test(`${c.name}, taken out on purpose, a part at a time`, async ({ page }) => {
    const { puts, kept } = await cards(page, c.with('2026-12-24')), box = page.locator(c.box);
    await expect(box).toHaveValue('2026-12-24');
    await box.focus();
    for (const key of ['Backspace', 'ArrowRight', 'Backspace', 'ArrowRight', 'Backspace']) { await page.keyboard.press(key); await settled(page); }
    await page.locator(c.words).click();
    await expect.poll(() => c.day(kept())).toBe('');
    await settled(page);
    expect(puts).toHaveLength(1);
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
  });
});
test('Undo puts both cards back as they are saved, and the same words typed again are saved again', async ({ page }) => {
  await pinClock(page);
  const { puts, kept } = await cards(page, { announcement_expires_at: '2026-12-24T23:59:59Z' }), undo = page.locator('#btnUndoTop');
  const says = async (box: Locator, words: string, saves: number) => { await box.fill(words); await box.blur(); await expect.poll(() => puts.length).toBe(saves); await settled(page); };
  const bar = page.locator('#ann-text'), until = page.locator('#ann-until'), heading = page.locator('#pop-heading');
  await says(bar, 'Open again on Monday', 1);
  await until.evaluate((e: HTMLInputElement & { ddsHalf?: string }) => { e.focus(); e.ddsHalf = e.value; e.blur(); });
  await saidBeside(until);
  await undo.click();
  await expect(bar).toHaveValue(BAR.announcement_text);
  await expect(until).toHaveValue('2026-12-24');
  await expect(page.getByText(WHOLE), 'the box is whole again').toHaveCount(0);
  await settled(page);
  await says(bar, 'Open again on Monday', 3);
  expect(kept().announcement_text).toBe('Open again on Monday');
  await says(heading, '20% off your first visit', 4);
  await undo.click();
  await expect(heading).toHaveValue(POP.heading);
  await expect.poll(() => kept().popup.heading).toBe(POP.heading);
});
/** What the two cards say is what is saved, whatever was pressed. */
const saysWhatIsSaved = (page: Page, kept: () => Body) => expect.poll(async () => {
  const shown = await page.evaluate(() => Object.fromEntries(['ann-text', 'ann-until', 'pop-heading', 'pop-text', 'pop-phones'].map((id) => { const e = document.getElementById(id) as HTMLInputElement | null; return [id, e && (e.type === 'checkbox' ? e.checked : e.value)]; })));
  const s = kept(), saved: Body = { 'ann-text': s.announcement_text, 'ann-until': (s.announcement_expires_at || '').slice(0, 10), 'pop-heading': s.popup.heading, 'pop-text': s.popup.text, 'pop-phones': s.popup.phones };
  return Object.keys(saved).filter((k) => shown[k] !== saved[k]).map((k) => `${k} says ${shown[k]}, saved is ${saved[k]}`);
}).toEqual([]);
for (const [what, box, words, before] of [['the bar’s last day', '#ann-until', '2027-01-31', '#pop-heading'], ['the pop-up’s words', '#pop-text', 'Join our list', '#ann-text']]) test(`Undo after a save that failed: ${what} never go out behind the card`, async ({ page }) => {
  await pinClock(page);
  await page.addInitScript(() => { (window as unknown as { DDS_AUTO_RETRY_MS: number }).DDS_AUTO_RETRY_MS = 1200; });   // the page sends what failed again by itself
  const { puts, kept, how } = await cards(page, { announcement_expires_at: '2026-12-24T23:59:59Z' });
  await page.locator(before).fill('Another line'); await page.locator(before).blur();
  await expect.poll(() => puts.length).toBe(1);
  await settled(page);
  how.no = () => true;
  await page.locator(box).fill(words); await page.locator(box).blur();
  await expect(page.locator('#topWhisper')).toContainText('Not saved');
  how.no = () => false;
  await page.locator('#btnUndoTop').click();
  await expect(page.locator(before)).not.toHaveValue('Another line');
  // nothing is left to send again: let go of with the Undo, or sent by now
  await expect.poll(() => page.evaluate(() => (window as unknown as { unsavedLeft: () => boolean }).unsavedLeft())).toBe(false);
  await settled(page);
  await saysWhatIsSaved(page, kept);
});
// Words that didn't save stay in their boxes and still go out when what is taken back is something else (builder item 442)
for (const [what, box, words, before] of [['the pop-up’s words', '#pop-text', 'Join our list', '#ann-text'], ['the bar’s words', '#ann-text', 'Open again on Monday', '#pop-heading']]) test(`Undo of something else keeps what didn’t save: ${what}`, async ({ page }) => {
  await pinClock(page);
  await page.addInitScript(() => { (window as unknown as { DDS_AUTO_RETRY_MS: number }).DDS_AUTO_RETRY_MS = 1200; });
  const { puts, kept, how } = await cards(page);
  await page.locator(before).fill('Another line'); await page.locator(before).blur();
  await expect.poll(() => puts.length).toBe(1);
  await settled(page);
  how.no = () => true;
  await page.locator(box).fill(words); await page.locator(box).blur();
  await expect(page.locator('#topWhisper')).toContainText('Not saved');
  how.no = () => false;
  await page.locator('#btnUndoTop').click();
  await expect(page.locator(before)).not.toHaveValue('Another line');
  await expect(page.locator(box), 'what they typed is still there').toHaveValue(words);
  await expect.poll(() => JSON.stringify(kept()), { message: 'and it is saved' }).toContain(words);
  await settled(page);
  await saysWhatIsSaved(page, kept);
});
test('typed or ticked in those cards while an Undo is on its way: each says what is saved', async ({ page }) => {
  await pinClock(page);
  const { puts, kept, how } = await cards(page, { announcement_expires_at: '2026-12-24T23:59:59Z' }), undo = page.locator('#btnUndoTop');
  const goOn: Array<() => Promise<void>> = [
    async () => { await page.locator('#ann-text').click(); await page.keyboard.type(' and Tuesday'); },
    async () => { await page.locator('#ann-until').fill('2027-01-15'); await page.locator('#ann-until').blur(); },
    async () => { await page.locator('#pop-phones').click(); await page.locator('#pop-phones').blur(); },
  ];
  for (const go of goOn) {
    how.slow = 0;
    const n = puts.length;
    await page.locator('#ann-text').fill(`Open again on Monday, ${n}`); await page.locator('#ann-text').blur();
    await expect.poll(() => puts.length).toBe(n + 1);
    await settled(page);
    how.slow = 900;
    await undo.click();
    await expect.poll(() => puts.length).toBe(n + 2);
    await go();
    await expect.poll(() => how.out).toBe(0);
    await settled(page);
    await saysWhatIsSaved(page, kept);
  }
});
// Each card saves all its boxes together. One drawn again by an Undo while a save of its was on its way showed what was saved
// before that, and sent it back with the next change
for (const [what, first, one, two, said] of [
  ['the bar', '#pop-heading', async (page: Page) => { await page.locator('#ann-until').fill('2027-01-15'); await page.locator('#ann-until').blur(); }, async (page: Page) => { await page.locator('#ann-text').fill('Back soon'); await page.locator('#ann-text').blur(); }, (s: Body) => (s.announcement_expires_at || '').slice(0, 10) === '2027-01-15' && s.announcement_text === 'Back soon'],
  ['the pop-up', '#ann-text', async (page: Page) => { await page.locator('#pop-text').fill('Join our list'); await page.locator('#pop-text').blur(); }, async (page: Page) => { await page.locator('#pop-phones').click(); await page.locator('#pop-phones').blur(); }, (s: Body) => s.popup.text === 'Join our list' && s.popup.phones === false],
] as Array<[string, string, (page: Page) => Promise<void>, (page: Page) => Promise<void>, (s: Body) => boolean]>) test(`two changes in a card, the first during an Undo: ${what} keeps both`, async ({ page }) => {
  await pinClock(page);
  const { puts, kept, how } = await cards(page, { announcement_expires_at: '2026-12-24T23:59:59Z' });
  await page.locator(first).fill('Another line'); await page.locator(first).blur();
  await expect.poll(() => puts.length).toBe(1);
  await settled(page);
  how.slow = 900;
  await page.locator('#btnUndoTop').click();
  await expect.poll(() => puts.length).toBe(2);
  how.slow = 4000;
  await one(page);
  await expect.poll(() => puts.length).toBe(3);   // the Undo has landed: the first change goes out after it
  await two(page);
  expect(how.out, 'and its answer is still to come').toBe(1);
  how.slow = 0;
  await expect.poll(() => puts.length).toBe(4);
  await expect.poll(() => how.out).toBe(0);
  expect(said(kept()), JSON.stringify(kept())).toBe(true);
  await saysWhatIsSaved(page, kept);
});
for (const [what, box, words, first] of [['the bar', '#ann-text', 'Back soon', '#pop-heading'], ['the pop-up', '#pop-text', 'Join our list', '#ann-text']]) test(`a change made during an Undo that then doesn’t save: ${what} keeps its words, and sends them again`, async ({ page }) => {
  await pinClock(page);
  await page.addInitScript(() => { (window as unknown as { DDS_AUTO_RETRY_MS: number }).DDS_AUTO_RETRY_MS = 1200; });
  const { puts, kept, how } = await cards(page);
  await page.locator(first).fill('Another line'); await page.locator(first).blur();
  await expect.poll(() => puts.length).toBe(1);
  await settled(page);
  how.slow = 900;
  await page.locator('#btnUndoTop').click();
  await expect.poll(() => puts.length).toBe(2);
  how.no = () => true;
  await page.locator(box).fill(words); await page.locator(box).blur();
  await expect(page.locator('#topWhisper')).toContainText('Not saved');
  await expect(page.locator(box), 'what they typed is still there').toHaveValue(words);
  how.no = () => false; how.slow = 0;
  await expect.poll(() => JSON.stringify(kept()), { message: 'and it is saved' }).toContain(words);
  await saysWhatIsSaved(page, kept);
});
test.describe('the words fit in those cards', () => {
  for (const c of CARDS) test(c.name, async ({ page }) => {
    await pinClock(page);
    const { puts } = await cards(page), box = page.locator(c.box);
    await expect(box).toBeVisible();
    await box.evaluate((e: HTMLInputElement & { ddsHalf?: string }) => { e.focus(); e.ddsHalf = e.value; e.blur(); });
    await saidBeside(box);
    await settled(page);
    expect(puts).toEqual([]);
    await nothingWider(page);
  });
});
