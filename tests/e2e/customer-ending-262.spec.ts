import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 262: "End our work together" on a customer's record. The studio picks the last day,
// then works through one list (final invoice, retainer, recurring invoices, report and reminders,
// hand-over pack, website, portal); each step is a button it presses, nothing is sent or cancelled
// by itself, and the chip under their name reads Leaving, then Past client. Customers shows the same.
// Hermetic; every name is made up. The server's side is driven in tests/presence/customer_ending_262_test.mjs.

const CID = 'cccccccc-2620-4262-8262-cccccccccccc';
const DEAL = 'dddddddd-2620-4262-8262-dddddddddddd';
const AT = '2026-12-06T18:00:00Z';
const RECORD = { data: {
  identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null },
  header: { name: 'Oak Street Bakery', person: 'Rosa Diaz', company: 'Oak Street Bakery', email: 'rosa@oak.example', phone: '', status: 'customer' },
  highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false },
  default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [],
} };
const PROFILE = { data: {
  client_id: CID, business_name: 'Oak Street Bakery', person: { name: 'Rosa Diaz', email: 'rosa@oak.example', company: 'Oak Street Bakery' },
  website: { state: 'ours', site_id: 'eeeeeeee-2620-4262-8262-eeeeeeeeeeee', address: 'https://oakbakery.example', live: true, state_words: 'Live', last_published_at: '2026-11-01T00:00:00Z', in_trash: false },
  portal: { state: 'joined', email: 'rosa@oak.example', invited_at: '2026-11-02T00:00:00Z', seen_at: '2026-11-20T00:00:00Z' },
  offers: { create_website: false, invite: false, invite_again: false, delete: true, can_manage_sites: true },
} };
type Step = { key: string; title: string; done: boolean; none: boolean; words: string; buttons: Array<{ how: string; label: string; href?: string; confirm?: string }> };
const STEPS = (done: string[] = []): Step[] => {
  const s = (key: string, title: string, words: string, doneWords: string, buttons: Step['buttons'], none = false): Step => ({ key, title, done: none || done.includes(key), none, words: none || done.includes(key) ? doneWords : words, buttons: none || done.includes(key) ? [] : buttons });
  return [
    s('invoice', 'Final invoice sent', '#0042 · Website final is a draft nobody has sent.', 'You said there’s nothing more to bill.', [{ how: 'link', label: 'Open the draft', href: `/crm.html?deal=${DEAL}&tab=billing` }, { how: 'nothing', label: 'Nothing more to bill' }]),
    s('retainer', 'Retainer cancelled at the period’s end', 'Still running: Oak care plan, $300 a month.', 'Oak care plan ends Jan 5, then nothing more is charged.', [{ how: 'end', label: 'Cancel at the period’s end', confirm: 'It stops at the end of the period they’ve already paid for: nothing more is charged, and nothing is refunded.' }]),
    s('recurring', 'Recurring invoices stopped', '', 'No recurring invoices.', [], true),
    s('report', 'Report and reminders off', 'Their monthly report is on, and reminders about what waits for them are on.', 'Both off. They get no report and no reminders.', [{ how: 'off', label: 'Turn both off' }]),
    s('pack', 'Hand-over pack sent', 'Not sent yet.', 'Emailed Dec 6. They download it from Account in their portal.', [{ how: 'email', label: 'Email them the pack' }, { how: 'by_hand', label: 'I handed it over myself' }]),
    s('site', 'Website up until their last day', 'Sites doesn’t know their last day yet.', 'It stays up until Dec 31.', [{ how: 'keep', label: 'Keep it up until Dec 31' }]),
    s('portal', 'Portal open for the pack for 30 more days', 'Keep it open until Jan 30 so they can download their pack.', 'Open until Jan 30 for their pack.', [{ how: 'keep', label: 'Keep it open until Jan 30' }]),
  ];
};
const LIST = (done: string[] = [], status = { key: 'leaving', words: 'Leaving Dec 31' }, extra: Record<string, unknown> = {}) => {
  const steps = STEPS(done);
  return { data: { ending: { last_day: '2026-12-31', last_day_words: 'Thursday, December 31', portal_until: done.includes('portal') ? '2027-01-30' : null, started_at: AT, started_by: 'owner@example.com' },
    status, steps, left: steps.filter((x) => !x.done).length, today: '2026-12-06', ...extra } };
};
const NONE = { data: { ending: null, status: { key: 'customer', words: 'Customer' }, steps: [], left: 0, today: '2026-12-06' } };
const API = (over: Record<string, unknown> = {}) => ({
  '/crm/record': RECORD,
  '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } },
  '/sales/stages': { data: { chances: {} } },
  [`/sales/customers/${CID}`]: PROFILE,
  [`/sales/customers/${CID}/ending`]: NONE,
  ...over,
});
type Sent = { method: string; path: string; body: Record<string, unknown> | null };
function watch(page: Page): Sent[] {
  const sent: Sent[] = [];
  page.on('request', (r) => {
    if (r.method() === 'GET') return;
    const u = new URL(r.url()); if (!u.pathname.includes('/functions/v1/presence/')) return;
    let body: Record<string, unknown> | null = null; try { body = r.postDataJSON(); } catch { body = null; }
    sent.push({ method: r.method(), path: u.pathname.replace(/^.*\/functions\/v1\/presence/, ''), body });
  });
  return sent;
}
// the list's own address answers its read from the fixtures; a write to it (begin, change the day,
// They're staying) is answered here, since a plain fixture key also answers a write to its exact path
async function answerWrites(page: Page, answers: { POST?: (b: Record<string, unknown>) => unknown; DELETE?: unknown }) {
  await page.route(`**/functions/v1/presence/sales/customers/${CID}/ending`, async (route) => {
    const m = route.request().method();
    if (m === 'GET') return route.fallback();
    let b: Record<string, unknown> = {}; try { b = route.request().postDataJSON() || {}; } catch { b = {}; }
    const body = m === 'POST' && answers.POST ? answers.POST(b) : m === 'DELETE' ? answers.DELETE : null;
    const failed = !!(body && typeof body === 'object' && 'error' in (body as object));
    return route.fulfill({ status: body ? (failed ? 422 : 200) : 501, contentType: 'application/json', body: JSON.stringify(body || { error: 'unplanned_write' }) });
  });
}
const open = async (page: Page) => { await page.goto(`/crm.html?client_id=${CID}`); await expect(page.locator('#custsteps .cs-row')).toBeVisible(); };
const more = async (page: Page) => { await page.locator('#act-more').click(); await expect(page.locator('#act-menu')).toBeVisible(); };
const noWider = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

test.describe('End our work together (sales item 262)', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, AT); });

  test('a customer: End our work together picks the last day, and the list says nothing is sent or cancelled', async ({ page }) => {
    await installApp(page, { api: API() });
    await answerWrites(page, { POST: (b) => (b.last_day === '2026-12-31' ? LIST() : { error: 'validation', message: 'Pick their last day.' }) });
    const sent = watch(page);
    await open(page);
    await expect(page.locator('.rec-sub .statuschip')).toHaveText('Customer');
    await expect(page.locator('#ending')).toBeEmpty();
    await more(page);
    await page.locator('#act-end').click();
    const dlg = page.locator('#endDlg');
    await expect(dlg.getByRole('heading', { name: 'End our work together with Oak Street Bakery' })).toBeFocused();
    await expect(dlg).toContainText('Nothing is sent or cancelled until you do.');
    await expect(dlg.locator('#endDate')).toHaveAttribute('min', '2026-12-06');
    await dlg.locator('#endDate').fill('2026-12-31');
    await dlg.getByRole('button', { name: 'Start the list' }).click();
    await expect(dlg).toBeHidden();
    expect(sent.filter((x) => x.method !== 'GET').map((x) => `${x.method} ${x.path}`)).toEqual([`POST /sales/customers/${CID}/ending`]);
    expect(sent[0].body).toMatchObject({ last_day: '2026-12-31', today: '2026-12-06' });
    const card = page.locator('#ending');
    await expect(card.getByRole('heading', { name: 'Last day: Thursday, December 31' })).toBeVisible();
    await expect(card).toContainText('Each step is a button you press. Nothing is sent or cancelled by itself.');
    await expect(card.locator('.end-step')).toHaveCount(7);
    await expect(card.locator('#endCount')).toHaveText('1 of 7 done');   // recurring: nothing to do
    await expect(card.locator('.end-step b')).toContainText(['Final invoice sent', 'Retainer cancelled at the period’s end', 'Recurring invoices stopped', 'Report and reminders off', 'Hand-over pack sent', 'Website up until their last day', 'Portal open for the pack for 30 more days']);
    await expect(card.locator('.end-step[data-step="recurring"]')).toHaveClass(/done/);
    await expect(card.locator('.end-step[data-step="invoice"] a')).toHaveAttribute('href', `/crm.html?deal=${DEAL}&tab=billing`);
    await expect(page.locator('.rec-sub .statuschip')).toHaveText('Leaving Dec 31');
    await expect(page.locator('#act-end')).toHaveCount(0);   // begun: the list is the place now
    await noWider(page);
  });

  test('each step is a press: the retainer asks first, then the list says what was done', async ({ page }) => {
    await installApp(page, { api: API({
      [`/sales/customers/${CID}/ending`]: LIST(),
      [`POST /sales/customers/${CID}/ending/retainer`]: LIST(['retainer'], undefined, { said: 'Done for Oak care plan. Nothing more is charged after the period they’ve paid for.' }),
      [`POST /sales/customers/${CID}/ending/report`]: { error: 'write_failed', message: 'Their monthly report didn’t switch off just now. Try again.' },
    }) });
    await page.route(`**/functions/v1/presence/sales/customers/${CID}/ending/report`, (r) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'Their monthly report didn’t switch off just now. Try again.' }) }));
    const sent = watch(page);
    await open(page);
    const step = page.locator('#ending .end-step[data-step="retainer"]');
    await step.getByRole('button', { name: 'Cancel at the period’s end' }).click();
    const ask = page.locator('dialog[open]');
    await expect(ask).toContainText('nothing more is charged, and nothing is refunded');
    await ask.getByRole('button', { name: 'Not now' }).click();
    expect(sent.filter((x) => x.path.endsWith('/ending/retainer'))).toHaveLength(0);   // Not now: nothing went
    await step.getByRole('button', { name: 'Cancel at the period’s end' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Cancel at the period’s end' }).click();
    await expect(page.locator('#ending .end-step[data-step="retainer"]')).toHaveClass(/done/);
    await expect(page.locator('#ending .end-step[data-step="retainer"]')).toContainText('Oak care plan ends Jan 5, then nothing more is charged.');
    await expect(page.locator('#ending #endCount')).toHaveText('2 of 7 done');
    expect(sent.filter((x) => x.path.endsWith('/ending/retainer'))[0].body).toMatchObject({ how: 'end', today: '2026-12-06' });
    // a refusal stays on its own step, in its words
    const report = page.locator('#ending .end-step[data-step="report"]');
    await report.getByRole('button', { name: 'Turn both off' }).click();
    await expect(report.locator('.end-err')).toHaveText('Their monthly report didn’t switch off just now. Try again.');
    await expect(report.getByRole('button', { name: 'Turn both off' })).toBeEnabled();
    await noWider(page);
  });

  test('every step done and the day passed: they read Past client', async ({ page }) => {
    await installApp(page, { api: API({ [`/sales/customers/${CID}/ending`]: LIST(['invoice', 'retainer', 'report', 'pack', 'site', 'portal'], { key: 'past', words: 'Past client' }) }) });
    await open(page);
    await expect(page.locator('.rec-sub .statuschip')).toHaveText('Past client');
    await expect(page.locator('#ending')).toContainText('Every step is done, and their last day has passed.');
    await expect(page.locator('#ending #endCount')).toHaveText('7 of 7 done');
    await expect(page.locator('#ending .end-step .cs-go[data-end-step]')).toHaveCount(0);
  });

  test('They’re staying calls it off, after asking, and they read as a customer again', async ({ page }) => {
    await installApp(page, { api: API({ [`/sales/customers/${CID}/ending`]: LIST(['retainer']) }) });
    await answerWrites(page, { DELETE: { data: { stopped: true, notes: ['A retainer set to end still ends. Set one up again on their deal if they keep paying you every month.'], status: { key: 'customer', words: 'Customer' } } } });
    const sent = watch(page);
    await open(page);
    await page.locator('#endStay').click();
    const ask = page.locator('dialog[open]');
    await expect(ask).toContainText('a retainer set to end still ends');
    await ask.getByRole('button', { name: 'They’re staying' }).click();
    await expect(page.locator('#ending')).toBeEmpty();
    await expect(page.locator('.rec-sub .statuschip')).toHaveText('Customer');
    await expect(page.getByText(/Called off\. They read as a customer again\. A retainer set to end still ends/).first()).toBeVisible();
    expect(sent.filter((x) => x.method === 'DELETE').map((x) => x.path)).toEqual([`/sales/customers/${CID}/ending`]);
  });

  test('Change the day opens the picker with the day it has', async ({ page }) => {
    await installApp(page, { api: API({ [`/sales/customers/${CID}/ending`]: LIST() }) });
    await answerWrites(page, { POST: (b) => (b.last_day === '2027-01-15' ? LIST([], { key: 'leaving', words: 'Leaving Jan 15' }) : { error: 'validation', message: 'Pick their last day.' }) });
    await open(page);
    await page.locator('#endDay').click();
    const dlg = page.locator('#endDlg');
    await expect(dlg.getByRole('heading', { name: 'Change their last day' })).toBeFocused();
    await expect(dlg.locator('#endDate')).toHaveValue('2026-12-31');
    await dlg.locator('#endDate').fill('2027-01-15');
    await dlg.getByRole('button', { name: 'Save the day' }).click();
    await expect(dlg).toBeHidden();
    await expect(page.locator('.rec-sub .statuschip')).toHaveText('Leaving Jan 15');
  });

  // sales item 433: the box takes a year of three digits back as it is left, so Save sent the day it had, as if that was typed
  test('a new last day typed with a short year is said beside its box, and nothing is saved', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    await installApp(page, { api: API({ [`/sales/customers/${CID}/ending`]: LIST() }) });
    await answerWrites(page, { POST: () => LIST([], { key: 'leaving', words: 'Leaving Jan 15' }) });
    const sent = watch(page);
    await open(page);
    await page.locator('#endDay').click();
    const dlg = page.locator('#endDlg'), box = dlg.locator('#endDate'), save = dlg.getByRole('button', { name: 'Save the day' });
    const type = async (digits: string) => { await box.focus(); await page.keyboard.type(digits, { delay: 40 }); await save.focus(); await page.keyboard.press('Enter'); };
    await type('0115202');
    await expect(dlg.getByText('Type the whole date, with the year.')).toBeVisible();
    await expect(box).toBeFocused();
    await expect(box).toHaveValue('2026-12-31');
    expect(sent).toEqual([]);
    await type('01152027');
    await expect(dlg).toBeHidden();
    expect(sent.map((x) => x.body?.last_day)).toEqual(['2027-01-15']);
  });

  test('Customers: a customer whose work is ending says so', async ({ page }) => {
    await installApp(page, { api: {
      '/studio/customers': { data: [
        { client_id: CID, name: 'Oak Street Bakery', business_name: 'Oak Street Bakery', person_name: 'Rosa Diaz', email: 'rosa@oak.example', project_id: null, project_name: 'Oak Street Bakery', status: 'active', customer_site_id: null, open_support: 0, project_count: 1, ending: { key: 'past', words: 'Past client', last_day: '2026-12-01' } },
        { client_id: 'cccccccc-2621-4262-8262-cccccccccccc', name: 'Pine Florist', business_name: 'Pine Florist', person_name: '', email: 'pine@florist.example', project_id: null, project_name: 'Pine Florist', status: 'active', customer_site_id: null, open_support: 0, project_count: 1, ending: { key: 'leaving', words: 'Leaving Dec 31', last_day: '2026-12-31' } },
        { client_id: 'cccccccc-2622-4262-8262-cccccccccccc', name: 'Fern Tutors', business_name: 'Fern Tutors', person_name: '', email: 'fern@tutors.example', project_id: null, project_name: 'Fern Tutors', status: 'active', customer_site_id: null, open_support: 0, project_count: 1 },
      ] },
    } });
    await page.goto('/customers.html');
    await expect(page.locator(`[data-row="${CID}"] .fact.end`)).toHaveText('Past client');
    await expect(page.locator('[data-row="cccccccc-2621-4262-8262-cccccccccccc"] .fact.end')).toHaveText('Leaving Dec 31');
    await expect(page.locator('[data-row="cccccccc-2622-4262-8262-cccccccccccc"] .fact.end')).toHaveCount(0);
  });
});
