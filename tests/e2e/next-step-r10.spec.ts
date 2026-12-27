import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, onAsk } from './helpers/app';
import { pinClock } from './helpers/clock';
import TRUTHS from './helpers/next-step-truths.json';   // sales items 399 to 401: the server's own answers

// Round ten (Dec 19 2026), drawn in Figma (2:2, 2:233, 2:466) and approved by Eric on Dec 15: "i want
// this whole thing to be intuitive and have them not need help as much as possible."
//   builder 812  after the agreement goes out, the client's page says the deposit invoice went with it,
//                never "request the deposit"; a deal with an invoice on it doesn't read $0 or New lead;
//                one client page shows one next step, not three
//   sales 369    after they accept, the next step says Write the agreement, never the Proposal sent tips
//   builder 807  the path, Enquiry to Look after, and one button named for the job, which does it here
//   builder 808  Start building, Convert, Make customer and Add a customer are one box with ticks;
//                nothing is made or sent unless ticked, and no copy claims a welcome email
// The next step comes from the server (lib/next_step.ts, next_job on the deal read); the fixtures below
// are that rule's own answers (tests/presence/next_step_807_test.mjs holds the rule). Every name is made up.

const CLIENT = 'cccccccc-3333-4333-8333-cccccccccccc';
const DEAL = 'dddddddd-4444-4444-8444-dddddddddddd';
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const PROP = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const CON = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const INV = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const CUSTOMER = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee';

const AFTER_SIGN = 'They sign: you get told, and the deposit invoice is waiting for them.';
const AFTER_PAY = 'They pay: you get told, and the button becomes Start building.';
const AFTER_BOX = 'Start building asks what to make: their project, their website, a portal invite. You tick which.';
const NEXT = {
  agreementOut: { step: 'agreement', done: ['enquiry', 'proposal'], state: 'waiting', key: 'agreement:out', title: 'The agreement is with them.', words: 'When they sign, they pay the $1,500 deposit right there. The invoice went out with the agreement.', button: { label: 'See the invoice', act: 'see_invoice', id: INV }, after: [AFTER_SIGN, AFTER_PAY], note_stage: 'contract', value_cents: 300000 },
  accepted: { step: 'agreement', done: ['enquiry', 'proposal'], state: 'todo', key: 'agreement:write', title: 'They said yes. Write the agreement.', words: 'It’s drafted from the proposal they accepted. Check it, then send. The deposit invoice goes with it.', button: { label: 'Check and send', act: 'write_agreement', id: PROP }, after: [AFTER_SIGN, AFTER_PAY], note_stage: null, value_cents: 300000 },
  invoiceOnLead: { step: 'deposit', done: ['enquiry', 'proposal', 'agreement'], state: 'waiting', key: 'deposit:invoice', title: 'An invoice is with them.', words: '$2,600 is waiting to be paid. Reminders go to them on their own.', button: { label: 'See the invoice', act: 'see_invoice', id: INV }, after: [AFTER_PAY], note_stage: null, value_cents: 260000 },
  paidWon: { step: 'build', done: ['enquiry', 'proposal', 'agreement', 'deposit'], state: 'todo', key: 'build:start', title: 'They paid the deposit. Start building.', words: 'Make their project and their website, and invite them to their portal. Only what’s ticked in the box is made or sent.', button: { label: 'Start building', act: 'start_building' }, after: ['Their project gets the usual steps, ready to work through.', 'A website is made only if you tick it, and nothing is published until you press Publish.'], note_stage: 'won', value_cents: 300000 },
};

const HEADER = { name: 'Juniper Floral Co.', person: 'Ivy Chen', company: 'Juniper Floral Co.', email: 'ivy@juniper.example', phone: '', status: 'lead' };
const record = () => ({ data: {
  identity: { contact_id: CID, deal_id: DEAL, client_id: null, customer_site_id: null, project_id: null },
  header: HEADER, highlights: {},
  sections: { overview: false, messages: true, deal: true, delivery: false, details: true },
  default_tab: 'deal', canonical: { key: 'deal', value: DEAL },
} });
const DEAL_ROW = { id: DEAL, title: 'Website refresh', stage: 'proposal', expected_value_cents: 300000, contact_id: CID, converted_client_id: null, next_step: null, next_step_at: null, expected_close: null, source: 'manual', retainer: null };
const ACCEPTED = { id: PROP, title: 'Website refresh', status: 'accepted', version: 1, total_cents: 300000, subtotal_cents: 300000, line_items: [{ label: 'Website build', qty: 1, unit_cents: 300000 }], decided_at: '2026-12-13T22:58:00Z', expires_at: '2099-01-01T00:00:00Z' };
const SENT_CON = { id: CON, title: 'Service agreement — Ivy Chen', status: 'sent', body: 'The agreement.', created_at: '2026-12-14T10:00:00Z' };
const DEPOSIT = { id: INV, title: 'Deposit', amount_cents: 150000, purpose: 'deposit', status: 'open', stripe_url: 'https://pay.example/d', due_date: null, created_at: '2026-12-14T10:00:01Z', not_sent: false };
const STAGE_NOTES = { lead: 'Reply the same day.', qualified: 'Send the proposal while it is fresh.', proposal: 'Follow up two days after it goes out.\nAsk what they’d change.', contract: 'Check they’ve signed, and nudge them after two days.\nAsk for the deposit as soon as it is signed.', won: 'Send the welcome and the kickoff details.', lost: 'Note why it didn’t fit.' };
const dealRead = (deal: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ data: {
  deal: { ...DEAL_ROW, ...deal }, contact: { id: CID, name: 'Ivy Chen', email: 'ivy@juniper.example', company: 'Juniper Floral Co.' },
  proposals: [], contracts: [], events: [], timeline: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, retainer_paid: { cents: 0, count: 0, last_at: null }, studio_tz: 'America/Los_Angeles', ...over,
} });
const API = (deal: Record<string, unknown>, over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({
  '/crm/record': record(),
  [`/sales/deals/${DEAL}`]: dealRead(deal, over),
  '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
  '/sales/stages': { data: { chances: { lead: 10, qualified: 25, proposal: 50, contract: 75 }, notes: STAGE_NOTES, notes_custom: {} } },
  [`/sales/contacts/${CID}`]: { data: { contact: { id: CID, name: 'Ivy Chen', company: 'Juniper Floral Co.', email: 'ivy@juniper.example', phone: '' }, custom_fields: [], deals: [] } },
  '/identity': { data: { business_name: 'Test Studio' } },
  ...more,
});
/** Every word the page shows a person, minus the composer's own drafts. */
const pageWords = (page: Page) => page.locator('#main').evaluate((m) => (m as HTMLElement).innerText);
const card = (page: Page) => page.locator('#pathwrap .jcard');
// the fixtures hold calendar days (a proposal accepted Dec 13, due days): the page reads the pinned clock
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-19T20:00:00Z', { ticking: true }); });

test.describe('builder 812 and sales 369: one next step, true to what already happened', () => {
  test('812: after the agreement goes out, the page says the deposit invoice went with it, never "request the deposit"', async ({ page }) => {
    await installApp(page, { api: API({ stage: 'contract' }, { proposals: [ACCEPTED], contracts: [SENT_CON], invoices: [DEPOSIT], next_job: NEXT.agreementOut }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await expect(card(page).locator('.nx-t')).toHaveText('The agreement is with them.');
    await expect(card(page).locator('.nx-p')).toContainText('The invoice went out with the agreement.');
    await expect(card(page).locator('#nxGo')).toHaveText('See the invoice');
    const words = await pageWords(page);
    expect(words).not.toMatch(/request the deposit|ask for the deposit/i);
    // and the deposit isn't offered a second time from the action bar
    await page.locator('#act-more').click();
    await expect(page.locator('#act-menu')).not.toContainText('Request deposit');
  });

  test('812: See the invoice opens the deposit invoice on the Invoices tab', async ({ page }) => {
    await installApp(page, { api: API({ stage: 'contract' }, { proposals: [ACCEPTED], contracts: [SENT_CON], invoices: [DEPOSIT], next_job: NEXT.agreementOut }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    await expect(page.locator('#tab-billing')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator(`tr[data-inv-row="${INV}"]`)).toBeVisible();
    await expect(page.locator(`tr[data-inv-row="${INV}"]`)).toBeInViewport();
  });

  // the card says "press Confirm or Not received": the row's long line pushed both out past the table's edge, where nothing shows it can be moved
  for (const [w, h] of [[768, 1024], [1024, 768], [1280, 800], [1920, 1080]]) test(`750: they say they paid: See the invoice shows Confirm and Not received, at ${w} wide`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium' && w !== 768, 'the other widths are a computer’s');
    if (info.project.name === 'desktop-chromium') await page.setViewportSize({ width: w, height: h });
    const said = { step: 'won', done: [], state: 'todo', key: 'x:overdue', title: 'The deposit is overdue.', words: '$1,500 was due Dec 15. They say they paid, so no reminder goes until you press Confirm or Not received.', button: { label: 'See the invoice', act: 'see_invoice', id: INV }, after: ['They pay: you get told.'] };
    await installApp(page, { api: API({ stage: 'won' }, { proposals: [ACCEPTED], contracts: [{ ...SENT_CON, status: 'signed' }], invoices: [{ ...DEPOSIT, number: 13, due_date: '2026-12-15', client_says_paid: { method: 'zelle', on: '2026-12-16' } }], next_job: said }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const inv = page.locator(`tr[data-inv-row="${INV}"]`);
    await expect(inv).toContainText('They say they paid by Zelle on Dec 16');
    for (const name of ['Confirm', 'Not received']) {
      const button = inv.getByRole('button', { name: new RegExp(`^${name}`) }).first();
      await expect(button).toBeInViewport({ ratio: 0.98 });
      expect(await button.evaluate((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && b.contains(e); }), `${name} can be pressed where it is`).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('812: a deal with an invoice on it is worth what it bills, and reads its step, never $0 or New lead', async ({ page }) => {
    const inv = { id: INV, title: 'Website work', amount_cents: 260000, purpose: 'service', status: 'open', stripe_url: 'https://pay.example/w', due_date: '2099-01-01', created_at: '2026-12-10T10:00:00Z', not_sent: false };
    await installApp(page, { api: API({ stage: 'lead', expected_value_cents: 0 }, { invoices: [inv], next_job: NEXT.invoiceOnLead }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await expect(card(page).locator('.nx-t')).toHaveText('An invoice is with them.');
    const deal = page.locator('#sumcards .sc').filter({ has: page.locator('#sc-deal') });
    await expect(deal).toContainText('$2,600');
    await expect(deal).not.toContainText('$0');
    await expect(deal).not.toContainText('New lead');
    await expect(page.locator('#hlpanel')).toContainText('Step 4 of 7: Deposit');
  });

  test('812: one page, one next step: no tile, tips or money panel with a second one', async ({ page }) => {
    await installApp(page, { api: API({ stage: 'contract' }, { proposals: [ACCEPTED], contracts: [SENT_CON], invoices: [DEPOSIT], next_job: NEXT.agreementOut }) });
    await page.goto(`/crm.html?deal=${DEAL}&tab=billing`);
    await expect(card(page)).toHaveCount(1);
    await expect(page.locator('#hlpanel .hl-k', { hasText: /^Next step/ })).toHaveCount(0);
    await expect(page.locator('#pathwrap .stage-note h3', { hasText: 'What to do now' })).toHaveCount(0);
    await expect(page.locator('#moneyPanel')).not.toContainText('What’s next');
    await expect(page.locator('#moneyNext')).toHaveCount(0);
    // the one filled button on the page is the next step's
    await expect(page.locator('#actbar .abtn.primary')).toHaveCount(0);
  });

  test('369: after they accept, the step says Write the agreement, and the Proposal sent tips are gone', async ({ page }) => {
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], next_job: NEXT.accepted }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await expect(card(page).locator('.nx-t')).toHaveText('They said yes. Write the agreement.');
    await expect(card(page).locator('#nxGo')).toHaveText('Check and send');
    expect(await pageWords(page)).not.toMatch(/Follow up two days after it goes out/);
    await expect(card(page).locator('[aria-current="step"]')).toContainText('Agreement');
  });
});

test.describe('builder 807: the path and one button that does the job, here', () => {
  test('the path runs Enquiry to Look after, with the done steps ticked and the current one named', async ({ page }) => {
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], next_job: NEXT.accepted }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    const steps = card(page).locator('.jpath .jp');
    await expect(steps).toHaveText(['✓ Enquiry, done', '✓ Proposal, done', 'Agreement, now', 'Deposit, to come', 'Build, to come', 'Go live, to come', 'Look after, to come']);
    await expect(page.locator('#pathwrap .jafter li')).toHaveText([AFTER_SIGN, AFTER_PAY]);
  });

  test('Check and send drafts the agreement here from the accepted proposal, and nothing goes before the press', async ({ page }) => {
    const made: unknown[] = []; const sent: string[] = [];
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], next_job: NEXT.accepted }, {
      [`POST /sales/deals/${DEAL}/contracts`]: (b: unknown) => { made.push(b); return { data: { id: CON, status: 'draft' } }; },
      [`POST /sales/contracts/${CON}/send`]: () => { sent.push(CON); return { data: { id: CON, status: 'sent' }, url: 'https://app.example/s/x', emailed: true, deposit: { minted: true, amount_cents: 150000 } }; },
    }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const dlg = page.locator('#conDlg');
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('#conText')).toHaveValue(/PROJECT SUMMARY/);
    await expect(dlg.locator('#conText')).toHaveValue(/Client:\s+Juniper Floral Co\./);
    await expect(dlg.locator('#conText')).toHaveValue(/\$1,500/);
    await dlg.locator('#conNo').click();
    expect(made).toEqual([]);
    expect(sent).toEqual([]);
    // again, and send: the same confirm the Pipeline's send asks, naming who it goes to
    await onAsk(page, () => true);
    await card(page).locator('#nxGo').click();
    await dlg.locator('#conSend').click();
    await expect.poll(() => sent).toEqual([CON]);
    expect((made[0] as Record<string, unknown>).proposal_id).toBe(PROP);
    expect(String((made[0] as Record<string, unknown>).body)).toMatch(/PROJECT SUMMARY/);
  });

  // sales item 373: the server's answers, for both proposals and for the new one alone; the page adds nothing up
  const EXTRA = { ...ACCEPTED, id: 'bbbbbbbb-3333-4333-8333-bbbbbbbbbbbb', title: 'Photos', total_cents: 50000, subtotal_cents: 50000, line_items: [{ label: 'Photo day', qty: 1, unit_cents: 50000 }] };
  const BILLED = 'An invoice for $3,000 was made after they accepted this. Tick it only if that was for something else.';
  const agreeFor = (ids: string[], billed = '') => {
    const both = ids.length === 2, cents = both ? 350000 : ids[0] === PROP ? 300000 : 50000;
    return { ids, count: ids.length, total_cents: cents, value_cents: cents, parts: null, plan: null, price: both ? '$3,500' : cents === 50000 ? '$500' : '$3,000',
      choices: [{ id: EXTRA.id, price: '$500', ticked: ids.includes(EXTRA.id), billed: '' }, { id: PROP, price: '$3,000', ticked: ids.includes(PROP), billed }] };
  };
  const depositFor = (ids: string[]) => ({ contract_id: '', corrected: false, mint: true, amount_cents: ids.length === 2 ? 175000 : ids[0] === PROP ? 150000 : 25000 });
  const twoDeal = (made: Record<string, unknown>[], asked: string[][], start: string[], billed = '') => API({ stage: 'proposal', expected_value_cents: 350000 }, { proposals: [EXTRA, ACCEPTED], next_job: NEXT.accepted, to_agree: agreeFor(start, billed), deposit_next: depositFor(start) }, {
    [`POST /sales/deals/${DEAL}/contracts`]: (b: unknown) => {
      const x = b as Record<string, unknown>, ids = x.covers as string[];
      if (x.preview) { asked.push(ids); return { data: { to_agree: agreeFor(ids, billed), deposit_next: depositFor(ids) } }; }
      made.push(x); return { data: { id: CON, status: 'draft' } };
    },
    [`POST /sales/contracts/${CON}/send`]: () => ({ data: { id: CON, status: 'sent' }, url: 'https://app.example/s/x', emailed: true, deposit: { minted: true, amount_cents: 175000 } }),
  });

  test('sales 373: two accepted proposals with no agreement yet: each has a tick, and one agreement covers both', async ({ page }) => {
    const made: Record<string, unknown>[] = [], asked: string[][] = [];
    await installApp(page, { api: twoDeal(made, asked, [EXTRA.id, PROP]) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const dlg = page.locator('#conDlg'), ticks = dlg.getByRole('group', { name: 'What this agreement covers' });
    await expect(dlg.locator('.consub')).toContainText('They accepted 2 proposals with no agreement yet. Tick the ones this agreement is for.');
    await expect(dlg.locator('.consub')).toContainText('A deposit invoice for $1,750 goes with it.');
    await expect(ticks.getByRole('checkbox')).toHaveCount(2);
    await expect(ticks.getByRole('checkbox', { name: /Photos, \$500/ })).toBeChecked();
    await expect(ticks).toContainText('2 of 2 ticked, $3,500 in this agreement.');
    await expect(dlg.locator('#conText')).toHaveValue(/Website build[\s\S]*Photo day|Photo day[\s\S]*Website build/);
    await expect(dlg.locator('#conText')).toHaveValue(/\$3,500/);
    await onAsk(page, () => true);
    await dlg.locator('#conSend').click();
    await expect.poll(() => made.length).toBe(1);
    expect(made[0].covers).toEqual([EXTRA.id, PROP]);
    expect(asked).toEqual([]);
  });

  test('sales 373: work already invoiced starts unticked with the reason; a changed tick writes the words, price and deposit again @touch', async ({ page }) => {
    const made: Record<string, unknown>[] = [], asked: string[][] = [];
    await installApp(page, { api: twoDeal(made, asked, [EXTRA.id], BILLED) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const dlg = page.locator('#conDlg'), ticks = dlg.locator('#conTicks'), text = dlg.locator('#conText');
    const photos = ticks.locator(`input[value="${EXTRA.id}"]`), site = ticks.locator(`input[value="${PROP}"]`);
    await expect(photos).toBeChecked(); await expect(site).not.toBeChecked();
    await expect(ticks).toContainText(BILLED);
    await expect(text).toHaveValue(/Photo day/); await expect(text).not.toHaveValue(/Website build/);
    await expect(dlg.locator('.consub')).toContainText('A deposit invoice for $250 goes with it.');
    // the last one stays ticked
    await photos.click();
    await expect(ticks.getByRole('status')).toHaveText('At least one has to stay ticked.');
    await expect(photos).toBeChecked();
    expect(asked).toEqual([]);
    // ticking the other one asks the server, and the words, price and deposit follow
    await site.click();
    await expect(ticks.getByRole('status')).toHaveText('2 of 2 ticked, $3,500 in this agreement.');
    await expect(text).toHaveValue(/Website build/); await expect(text).toHaveValue(/\$3,500/);
    await expect(dlg.locator('.consub')).toContainText('A deposit invoice for $1,750 goes with it.');
    // words typed here are only lost on a yes
    await text.fill('My own words');
    const seen: string[] = [];
    await onAsk(page, (q) => { seen.push(q); return false; });
    await site.click();
    await expect.poll(() => seen.length).toBe(1);
    await expect(site).toBeChecked(); await expect(text).toHaveValue('My own words');
    expect(asked).toHaveLength(1);
    await dlg.locator('#conSave').click();
    await expect.poll(() => made.length).toBe(1);
    expect(made[0].covers).toEqual([EXTRA.id, PROP]);
  });

  test('sales 373: the price can’t be read after a tick: the tick goes back and it says so', async ({ page }) => {
    await installApp(page, { api: twoDeal([], [], [EXTRA.id], BILLED) });
    await page.route(`**/functions/v1/presence/sales/deals/${DEAL}/contracts`, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable', message: 'We couldn’t read this deal’s proposals just now.' }) }));
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const ticks = page.locator('#conDlg #conTicks'), site = ticks.locator(`input[value="${PROP}"]`);
    await site.click();
    await expect(ticks.getByRole('status')).toContainText('We couldn’t read this deal’s proposals just now.');
    await expect(site).not.toBeChecked();
    await expect(page.locator('#conDlg #conText')).not.toHaveValue(/Website build/);
    await expect(page.locator('#conDlg #conSend')).toBeEnabled();
  });

  test('sales 374: the client’s page says the retainer bills less than they agreed to, and its button opens the place to change it', async ({ page }) => {
    const words = 'They agreed to $200 a month. The retainer bills $150.', fix = 'Nothing changes by itself. To bill it all, change the amount to $200 a month.';
    const short = { step: 'care', done: ['enquiry', 'proposal', 'agreement', 'deposit', 'build'], state: 'todo', key: 'care:planshort', title: 'The retainer bills less than they agreed to.', words: words + ' ' + fix, button: { label: 'Change the amount', act: 'change_retainer' }, after: [] };
    await installApp(page, { api: API({ stage: 'won', retainer: { status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_x' } }, { proposals: [ACCEPTED], next_job: short, plan_short: { words, fix, amount_cents: 20000, every: 'month', status: 'active', agreed: '$200 a month', bills: '$150', key: 'k' } }) });
    await page.goto(`/crm.html?deal=${DEAL}&tab=billing`);
    await expect(page.locator('#planShort')).toContainText(words);
    await expect(card(page)).toContainText('The retainer bills less than they agreed to.');
    await card(page).locator('#nxGo').click();
    await expect(page).toHaveURL(new RegExp(`/pipeline(\\.html)?\\?.*deal=${DEAL}`));
  });

  test('a draft already written is sent as it stands; its words change only by writing it again', async ({ page }) => {
    const DRAFT = { id: CON, title: 'Service agreement — Ivy Chen', status: 'draft', body: 'PROJECT SUMMARY\nThe agreement as drafted.', created_at: '2026-12-15T10:00:00Z' };
    const next = { ...NEXT.accepted, key: 'agreement:send', button: { label: 'Check and send', act: 'send_agreement', id: CON } };
    const calls: string[] = [];
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], contracts: [DRAFT], next_job: next }, {
      [`POST /sales/deals/${DEAL}/contracts`]: () => { calls.push('create'); return { data: { id: 'x' } }; },
      [`POST /sales/contracts/${CON}/send`]: () => { calls.push('send'); return { data: { id: CON, status: 'sent' }, url: 'https://app.example/s/x', emailed: true }; },
    }) });
    await onAsk(page, () => true);
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const dlg = page.locator('#conDlg');
    await expect(dlg.locator('#conText')).toHaveValue('PROJECT SUMMARY\nThe agreement as drafted.');
    await expect(dlg.locator('#conText')).toHaveAttribute('readonly', '');
    await expect(dlg.locator('#conSave')).toHaveCount(0);
    await expect(dlg.locator('#conRemake')).toHaveAttribute('data-needs', 'delete');
    await dlg.locator('#conSend').click();
    await expect.poll(() => calls).toEqual(['send']);
  });

  test('Home’s link opens the page on its next step, through the customer’s own address', async ({ page }) => {
    const rec = record() as { data: Record<string, unknown> };
    rec.data.canonical = { key: 'client', value: CLIENT };
    rec.data.identity = { contact_id: CID, deal_id: DEAL, client_id: null, customer_site_id: CLIENT, project_id: null };
    await installApp(page, { api: { ...API({ stage: 'proposal' }, { proposals: [ACCEPTED], next_job: NEXT.accepted }), '/crm/record': rec } });
    await page.goto(`/crm.html?deal=${DEAL}&next=1`);   // lib/next_step.ts nextHref
    await expect(card(page).locator('#nxGo')).toBeFocused();
    expect(new URL(page.url()).searchParams.get('client')).toBe(CLIENT);
    await expect.poll(() => new URL(page.url()).searchParams.get('next')).toBeNull();   // once: a reload doesn't jump again
  });

  test('review M2: a corrected agreement asks what happens to its deposit before it goes, as the Pipeline does', async ({ page }) => {
    const DRAFT = { id: CON, title: 'Service agreement — Ivy Chen', status: 'draft', body: 'PROJECT SUMMARY\nThe corrected agreement.', created_at: '2026-12-16T10:00:00Z' };
    const next = { ...NEXT.accepted, key: 'agreement:send', button: { label: 'Check and send', act: 'send_agreement', id: CON } };
    const sent: string[] = []; const asked: string[] = [];
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], contracts: [DRAFT, { id: 'k-old', status: 'voided', title: 'Old' }], next_job: next, deposit_next: { contract_id: CON, mint: true, fresh: true, amount_cents: 180000, label: 'Deposit' } }, {
      [`POST /sales/contracts/${CON}/send`]: () => { sent.push(CON); return { data: { id: CON, status: 'sent' }, url: 'https://app.example/s/x', emailed: true }; },
    }) });
    await onAsk(page, (q) => { asked.push(q); return !/fresh one/.test(q); });   // Not now to the deposit question
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    await expect(page.locator('#conDlg .consub')).toContainText('A deposit invoice for $1,800 goes with it.');
    await page.locator('#conDlg #conSend').click();
    await expect(page.locator('#conDlg #conErr')).toHaveText('Not sent. Nothing changed.');
    expect(asked.some((q) => /fresh one for \$1,800, from the new price/.test(q))).toBe(true);
    expect(sent).toEqual([]);
  });

  // sales item 345 (Dec 21 live check): drafted at 4:12 PM Pacific, the text to sign said "accepted on Dec 22, 2026" under
  // "Effective date: December 21, 2026", because the day was cut from the accept's UTC stamp
  for (const [who, tz, at, day, long] of [
    ['a Burbank studio at 4:12 PM', 'America/Los_Angeles', '2026-12-22T00:12:00Z', 'Dec 21, 2026', 'December 21, 2026'],
    ['a Burbank studio at 9 AM', 'America/Los_Angeles', '2026-12-21T17:00:00Z', 'Dec 21, 2026', 'December 21, 2026'],
    ['a New York studio at 1:30 AM', 'America/New_York', '2026-12-22T06:30:00Z', 'Dec 22, 2026', 'December 22, 2026'],
  ]) test(`345: %s: the agreement to sign says one day, ${day}`.replace('%s', who), async ({ page }) => {
    await pinClock(page, at);
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [{ ...ACCEPTED, decided_at: at }], next_job: NEXT.accepted, studio_tz: tz }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const text = page.locator('#conDlg #conText');
    await expect(text).toHaveValue(new RegExp(`chose in the proposal they accepted on ${day};`));
    await expect(text).toHaveValue(new RegExp(`Effective date: ${long}`));
  });

  test('review S1: a plan with no one-time price says no deposit goes with it, whatever its words say', async ({ page }) => {
    const PLAN = { ...ACCEPTED, total_cents: 0, subtotal_cents: 0, line_items: [{ __meta__: { recurring: { label: 'Website care', cents: 15000, every: 'month' } } }] };
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [PLAN], next_job: { ...NEXT.accepted, words: 'It’s drafted from the proposal they accepted. Check it, then send.' } }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    await expect(page.locator('#conDlg #conText')).toHaveValue(/No deposit/);
    await expect(page.locator('#conDlg .consub')).not.toContainText('deposit');
  });

  test('review S2: a draft written before they chose opens as it is, can’t be sent, and is written again', async ({ page }) => {
    const STALE = { id: CON, title: 'Service agreement — Ivy Chen', status: 'draft', body: 'PROJECT SUMMARY\nThe old price.', created_at: '2026-12-10T10:00:00Z', waits: { error: 'agreement_before_choice', message: 'Written before they chose.' } };
    const next = { ...NEXT.accepted, key: 'agreement:remake', button: { label: 'Check and send', act: 'write_agreement', id: CON } };
    const calls: string[] = [];
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], contracts: [STALE], next_job: next }, {
      [`DELETE /sales/contracts/${CON}`]: () => { calls.push('delete'); return { data: { ok: true } }; },
    }) });
    await onAsk(page, () => true);
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const dlg = page.locator('#conDlg');
    await expect(dlg.locator('#conText')).toHaveValue('PROJECT SUMMARY\nThe old price.');
    await expect(dlg.locator('#conSend')).toHaveCount(0);
    await expect(dlg.locator('.consub')).toContainText('can’t be sent');
    await dlg.locator('#conRemake').click();
    await expect.poll(() => calls).toEqual(['delete']);
    await expect(dlg.locator('#conText')).toHaveValue(/Client:\s+Juniper Floral Co\./);   // written again from what they accepted
    await expect(dlg.locator('#conSend')).toBeVisible();
  });

  test('review S3: a draft saved by a send that failed is read back when the box closes', async ({ page }) => {
    let reads = 0;
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], next_job: NEXT.accepted }, {
      [`POST /sales/deals/${DEAL}/contracts`]: () => ({ data: { id: CON, status: 'draft' } }),
    }) });
    await page.route(`**/functions/v1/presence/sales/contracts/${CON}/send`, (route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'send_failed', message: 'That didn’t go through.' }) }));
    page.on('request', (r) => { if (r.method() === 'GET' && new URL(r.url()).pathname.endsWith(`/sales/deals/${DEAL}`)) reads++; });
    await onAsk(page, () => true);
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    await page.locator('#conDlg #conSend').click();
    await expect(page.locator('#conDlg #conErr')).toContainText('didn’t send');
    const before = reads;
    await page.locator('#conDlg #conNo').click();
    await expect.poll(() => reads).toBeGreaterThan(before);
  });

  test('moving the stage by hand is under More, not the page’s button', async ({ page }) => {
    await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], next_job: NEXT.accepted }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await expect(page.locator('#pathwrap')).not.toContainText('Move to');
    await page.locator('#act-more').click();
    await expect(page.locator('#act-menu #act-move')).toHaveText('Move to Agreement out');
  });
});

test.describe('builder 808: one box to bring a client in, nothing made or sent unless ticked', () => {
  const CONVERTED = { data: { converted: true, client_id: CUSTOMER, site_id: null, project_id: 'pppppppp-7777-4777-8777-pppppppppppp', invited: false } };

  test('Start building saves them and asks with ticks; the invite is ticked only because their email is known', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: API({ stage: 'won' }, { proposals: [ACCEPTED], contracts: [{ ...SENT_CON, status: 'signed' }], invoices: [{ ...DEPOSIT, status: 'paid' }], next_job: NEXT.paidWon }, {
      [`POST /sales/deals/${DEAL}/convert`]: () => { calls.push('convert'); return CONVERTED; },
      [`POST /sales/customers/${CUSTOMER}/invite`]: () => { calls.push('invite'); return { data: { invited: true, email: 'ivy@juniper.example' } }; },
    }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const box = page.locator('#startDlg');
    await expect(box).toBeVisible();
    await expect(box.locator('#st-web')).not.toBeChecked();
    await expect(box.locator('#st-inv')).toBeChecked();
    await expect(box.locator('#st-inv-why')).toContainText('ivy@juniper.example');
    await box.locator('#st-inv').uncheck();
    await box.locator('#st-go').click();
    await expect(box.locator('#st-done')).toContainText('Nobody was emailed.');
    await expect(box.locator('#st-done')).toContainText('No website was made.');
    // done: what happened shows, and the ticks and the pressed button are gone
    await expect(box.locator('#st-ticks')).toBeHidden();
    await expect(box.locator('#st-go')).toBeHidden();
    await expect(box.locator('#st-cancel')).toBeHidden();
    expect(calls).toEqual(['convert']);
  });

  test('Start building with both ticked: the invite goes, and New site opens for them next', async ({ page }) => {
    const calls: string[] = [];
    await installApp(page, { api: API({ stage: 'won' }, { contracts: [{ ...SENT_CON, status: 'signed' }], next_job: NEXT.paidWon }, {
      [`POST /sales/deals/${DEAL}/convert`]: () => { calls.push('convert'); return CONVERTED; },
      [`POST /sales/customers/${CUSTOMER}/invite`]: (b: Record<string, unknown>) => { calls.push('invite:' + b.email); return { data: { invited: true, email: 'ivy@juniper.example' } }; },
    }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const box = page.locator('#startDlg');
    await box.locator('#st-web').check();
    await box.locator('#st-go').click();
    await expect(box.locator('#st-done')).toContainText('The invite went to ivy@juniper.example.');
    await expect(box.locator('#st-site')).toHaveAttribute('href', `/sites.html?for=${CUSTOMER}`);
    expect(calls).toEqual(['convert', 'invite:ivy@juniper.example']);
  });

  test('the Inbox’s Make customer is the same box: it saves, and makes no website and emails nobody unticked', async ({ page }) => {
    let saved: Record<string, unknown> | null = null; const invites: unknown[] = [];
    await installApp(page, { api: {
      '/sales/people/check': { data: { matches: [] } },
      'POST /sales/customers': (b: Record<string, unknown>) => { saved = b; return { data: { mode: 'save', saved: true, created: true, client_id: CUSTOMER, email: 'sam@example.com' } }; },
      [`POST /sales/customers/${CUSTOMER}/invite`]: (b: unknown) => { invites.push(b); return { data: { invited: true } }; },
      'POST /sales/contacts': { data: { id: CID } },
      'POST /sales/deals': { data: { id: DEAL } },
    } });
    await page.goto('/inbox.html#enquiries');   // the default enquiry l1, Sam Rivera
    await page.locator('#rows [role=option]').filter({ hasText: 'Sam Rivera' }).click();
    await page.locator('#rpane').getByRole('button', { name: 'Make customer' }).click();
    const box = page.locator('#custDlg');
    await expect(box).toBeVisible();
    await expect(box.locator('#cu-email')).toHaveValue('sam@example.com');
    await expect(box.locator('#cu-web')).not.toBeChecked();
    await expect(box.locator('#cu-inv')).toBeChecked();   // their email is known: the enquiry's
    await box.locator('#cu-inv').uncheck();
    await box.locator('#cu-submit').click();
    await expect(box.locator('#cust-done')).toContainText('Saved to your customers');
    expect(saved).toMatchObject({ mode: 'connect', save: true, email: 'sam@example.com', source_submission_id: 'l1' });
    expect(invites).toEqual([]);
  });
});

test.describe('review S5 to S8: the deposit, the invite and what they have, said truly', () => {
  test('S5: signed with no deposit invoice on the deal: the page says so, and its button opens the deposit request here', async ({ page }) => {
    const missing = { step: 'deposit', done: ['enquiry', 'proposal', 'agreement'], state: 'todo', key: 'deposit:missing', title: 'They signed. No deposit invoice is on this deal.', words: 'Their agreement asks for a deposit. Request it, or start building without one.', button: { label: 'Request a deposit', act: 'request_deposit' }, after: [AFTER_PAY, AFTER_BOX], note_stage: 'won', value_cents: 300000 };
    await installApp(page, { api: API({ stage: 'won' }, { proposals: [ACCEPTED], contracts: [{ ...SENT_CON, status: 'signed', body: 'A deposit of 50% is due when you sign.' }], next_job: missing }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await expect(card(page).locator('.nx-t')).toHaveText('They signed. No deposit invoice is on this deal.');
    await card(page).locator('#nxGo').click();
    await expect(page.locator('#bf-h')).toContainText('Deposit request');
    await expect(page.locator('#bf-go')).toHaveText('Request deposit');   // nothing goes before that press
    // "or start building without one": that is under More, and opens the same Start building box
    await page.locator('#act-more').click();
    await page.locator('#act-menu #act-start').click();
    await expect(page.locator('#startDlg #st-title')).toHaveText('Start building for Juniper Floral Co.');
  });

  test('S7: while the invite is ticked, the box says it goes when you press Start building', async ({ page }) => {
    await installApp(page, { api: API({ stage: 'won' }, { contracts: [{ ...SENT_CON, status: 'signed' }], invoices: [{ ...DEPOSIT, status: 'paid' }], next_job: NEXT.paidWon }) });
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const box = page.locator('#startDlg');
    await expect(box.locator('#st-inv')).toBeChecked();
    await expect(box.locator('#st-when')).toHaveText('The invite email goes to ivy@juniper.example when you press Start building.');
    await box.locator('#st-inv').uncheck();
    await expect(box.locator('#st-when')).toBeHidden();
    await box.locator('#st-inv').check();
    await expect(box.locator('#st-when')).toBeVisible();
  });

  test('S8: a customer whose read failed: the box offers no ticks, since what they have isn’t known', async ({ page }) => {
    const calls: string[] = [];
    const rec = record(); (rec.data.identity as Record<string, unknown>).client_id = CUSTOMER;
    const next = { ...NEXT.paidWon, key: 'build:website', title: 'Make their website when you’re ready.' };
    await installApp(page, { api: { ...API({ stage: 'won', converted_client_id: CUSTOMER }, { contracts: [{ ...SENT_CON, status: 'signed' }], invoices: [{ ...DEPOSIT, status: 'paid' }], next_job: next }), '/crm/record': rec,
      [`POST /sales/customers/${CUSTOMER}/invite`]: () => { calls.push('invite'); return { data: { invited: true } }; } } });
    await page.route(`**/functions/v1/presence/sales/customers/${CUSTOMER}`, (route) => route.request().method() === 'GET'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'That didn’t load.' }) }) : route.fallback());
    await page.goto(`/crm.html?deal=${DEAL}`);
    await card(page).locator('#nxGo').click();
    const box = page.locator('#startDlg');
    await expect(box).toContainText('We couldn’t check what they already have just now, so nothing is offered.');
    await expect(box.locator('#st-ticks')).toBeHidden();
    await expect(box.locator('#st-go')).toBeHidden();
    await box.locator('#st-cancel').click();
    await expect(box).toBeHidden();
    expect(calls).toEqual([]);
  });

  const pipeApi = (over: Record<string, unknown>) => ({
    [`/sales/deals/${DEAL}`]: dealRead({ stage: 'proposal' }, over),
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/deals': { data: [{ ...DEAL_ROW }] },
    '/sales/stages': { data: { notes: STAGE_NOTES, notes_custom: {} } },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 300000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: 0, won: 0, lost: 0 }, by_stage: [], ar: {} } },
    '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Test Studio' } },
  });
  const DRAFTS = { proposals: [{ ...ACCEPTED, status: 'draft', decided_at: null }], contracts: [{ ...SENT_CON, status: 'draft' }] };

  test('S6: on the Pipeline, a deal with its deposit invoice on it offers no second deposit, as on the client’s page', async ({ page }) => {
    await installApp(page, { api: pipeApi({ ...DRAFTS, invoices: [DEPOSIT] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('#sendInvoice')).toBeVisible();
    await expect(page.locator('#sendDeposit')).toHaveCount(0);
    await page.locator('#sendMore').click();
    await expect(page.locator('#sendMoreMenu')).toBeVisible();
    await expect(page.locator('#sendMoreMenu [data-send-contract]')).toBeVisible();
    await expect(page.locator('#moreDeposit')).toHaveCount(0);
  });

  test('S6: …and a voided deposit doesn’t count: Request a deposit is offered', async ({ page }) => {
    await installApp(page, { api: pipeApi({ ...DRAFTS, invoices: [{ ...DEPOSIT, status: 'void' }] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('#sendDeposit')).toBeVisible();
    await page.locator('#sendMore').click();
    await expect(page.locator('#moreDeposit')).toBeVisible();
  });
});

test('807 and 808: a customer saved with no deal: their page’s next step is Start building, for what they lack', async ({ page }) => {
  const CID2 = 'cccccccc-2410-4241-8241-cccccccccccc';
  const calls: string[] = [];
  const next = { step: 'build', done: ['enquiry', 'proposal', 'agreement', 'deposit'], state: 'todo', key: 'build:website', title: 'Make their website when you’re ready.', words: 'Their name and business are filled in. Nothing is published, and nobody is emailed.', button: { label: 'Start building', act: 'start_building' }, after: ['You tick what to make: their website, a portal invite.', 'Nothing is published until you press Publish.'], note_stage: 'won', value_cents: 0 };
  await installApp(page, { api: {
    '/crm/record': { data: { identity: { contact_id: null, deal_id: null, client_id: CID2, customer_site_id: null, project_id: null }, header: { name: 'Willow & Ash Bakery', person: 'Maya Ortiz', company: 'Willow & Ash Bakery', email: 'maya@willowash.example', phone: '', status: 'customer' },
      highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [] } },
    '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } },
    '/sales/stages': { data: { chances: {} } },
    [`/sales/customers/${CID2}`]: { data: { client_id: CID2, next_job: next, business_name: 'Willow & Ash Bakery', person: { name: 'Maya Ortiz', email: 'maya@willowash.example', company: 'Willow & Ash Bakery' },
      website: { state: 'none', site_id: null, address: null, live: false, last_published_at: null, in_trash: false }, portal: { state: 'none', email: 'maya@willowash.example', invited_at: null, seen_at: null },
      offers: { create_website: true, invite: true, invite_again: false, delete: true, can_manage_sites: true } } },
    [`POST /sales/customers/${CID2}/invite`]: () => { calls.push('invite'); return { data: { invited: true, email: 'maya@willowash.example' } }; },
  } });
  await page.goto(`/crm.html?client_id=${CID2}`);
  await expect(card(page).locator('.nx-t')).toHaveText('Make their website when you’re ready.');
  await expect(page.locator('#csCreate')).toHaveCount(0);   // one button for their website: the card's
  await card(page).locator('#nxGo').click();
  const box = page.locator('#startDlg');
  await expect(box.locator('#st-title')).toHaveText('Start building for Willow & Ash Bakery');
  await expect(box.locator('#st-inv')).toBeChecked();
  await expect(box.locator('#st-when')).toHaveText('The invite email goes to maya@willowash.example when you press Do it.');
  await box.locator('#st-inv').uncheck();
  await box.locator('#st-web').check();
  await box.locator('#st-go').click();
  await expect(box.locator('#st-site')).toHaveAttribute('href', `/sites.html?for=${CID2}`);
  expect(calls).toEqual([]);   // nothing was converted, and nobody was emailed
});

test('808: the Pipeline no longer says a welcome email went to a converted customer', async ({ page }) => {
  const converted = { ...DEAL_ROW, stage: 'won', converted_client_id: CUSTOMER, converted_site_id: CLIENT, created_project_id: 'pppppppp-7777-4777-8777-pppppppppppp' };
  await installApp(page, { api: {
    [`/sales/deals/${DEAL}`]: dealRead(converted, { contracts: [{ ...SENT_CON, status: 'signed' }] }),
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/deals': { data: [converted] },
    '/sales/stages': { data: { notes: STAGE_NOTES, notes_custom: {} } },
    '/sales/summary': { data: { total: 1, open: { count: 0, value_cents: 0 }, won_month: { count: 1, value_cents: 300000 }, win_rate: { pct: 100, won: 1, lost: 0 }, by_stage: [], ar: {} } },
    '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Test Studio' } },
  } });
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  await expect(page.locator('#detailInner')).toContainText('They’re your customer');
  await expect(page.locator('#detailInner')).not.toContainText(/welcome email/i);
});

test.describe('builder 810 with the record’s own address: Wrap up’s link opens End our work together', () => {
  // A project's Wrap up card (PR 716) links to /crm.html?client_id=<id>&then=end. A customer with a website is
  // addressed by that website, so the page moves to ?client=<site> first; until Dec 20 the move dropped then=end,
  // and the box never opened. The link opens the box and nothing more: the list starts only on the person's press.
  const CID = 'cccccccc-8100-4810-8810-cccccccccccc';
  const SITE = 'aaaaaaaa-8100-4810-8810-aaaaaaaaaaaa';
  const RECORD = { data: {
    identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: SITE, project_id: null },
    header: { name: 'Harbor Bakery', person: 'Ivy Moss', company: 'Harbor Bakery', email: 'ivy@harbor.example', phone: '', status: 'customer' },
    highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false },
    default_tab: 'details', canonical: { key: 'client', value: SITE }, related_projects: [], related_deals: [],
  } };
  test('the link survives the move to their own address, and opens the box with nothing sent', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/functions/v1/presence/') && !/notifications|threads|page-error/.test(r.url())) sent.push(r.method() + ' ' + new URL(r.url()).pathname); });
    await installApp(page, { api: {
      '/crm/record': RECORD,
      '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } },
      '/sales/stages': { data: { chances: {} } },
      [`/sales/customers/${CID}`]: { data: { client_id: CID, business_name: 'Harbor Bakery', person: { name: 'Ivy Moss', email: 'ivy@harbor.example', company: 'Harbor Bakery' },
        website: { state: 'ours', site_id: SITE, address: null, live: true, last_published_at: '2026-11-01T00:00:00Z', in_trash: false },
        portal: { state: 'joined', email: 'ivy@harbor.example', invited_at: null, seen_at: null },
        offers: { create_website: false, invite: false, invite_again: false, delete: true, can_manage_sites: true } } },
      [`/sales/customers/${CID}/ending`]: { data: { ending: null, status: { key: 'customer', words: 'Customer' }, steps: [], left: 0, today: '2026-12-19' } },
    } });
    await page.goto(`/crm.html?client_id=${CID}&then=end`);
    await expect.poll(() => new URL(page.url()).searchParams.get('client')).toBe(SITE);   // it moved to their own address
    const box = page.locator('#endDlg');
    await expect(box).toBeVisible();
    await expect(box).toContainText('Nothing is sent or cancelled until you do.');
    await expect(box.locator('#endGo')).toBeEnabled();   // the list starts only when the person presses it
    expect(sent).toEqual([]);
  });
});

// ── axe, light and dark (desktop once): the card, What happens after, both boxes and the Pipeline's card ──
const axeBad = async (page: Page, ...within: string[]) => {
  let b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
  for (const w of within) b = b.include(w);
  const r = await b.analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ') + ' ' + String(n.any[0]?.message || '').slice(0, 160)).join(' | ')}`);
};
for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe (${scheme})`, () => {
    test.beforeEach(async ({ page }, info) => { test.skip(info.project.name !== 'desktop-chromium', 'axe once, on desktop'); await page.emulateMedia({ colorScheme: scheme }); });
    test('the client page: the path, the next step and What happens after; then Check and send', async ({ page }) => {
      await installApp(page, { api: API({ stage: 'proposal' }, { proposals: [ACCEPTED], next_job: NEXT.accepted }) });
      await page.goto(`/crm.html?deal=${DEAL}`);
      await expect(card(page).locator('.nx-t')).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await axeBad(page, '#pathwrap')).toEqual([]);
      await card(page).locator('#nxGo').click();
      await expect(page.locator('#conDlg #conText')).toHaveValue(/PROJECT SUMMARY/);
      expect(await axeBad(page, '#conDlg')).toEqual([]);
    });
    test('the Start building box', async ({ page }) => {
      await installApp(page, { api: API({ stage: 'won' }, { contracts: [{ ...SENT_CON, status: 'signed' }], next_job: NEXT.paidWon }) });
      await page.goto(`/crm.html?deal=${DEAL}`);
      await card(page).locator('#nxGo').click();
      await expect(page.locator('#startDlg #st-go')).toBeVisible();
      expect(await axeBad(page, '#startDlg')).toEqual([]);
    });
    test('the Pipeline’s deal, with the same next step', async ({ page }) => {
      await installApp(page, { api: {
        [`/sales/deals/${DEAL}`]: dealRead({ stage: 'contract' }, { proposals: [ACCEPTED], contracts: [SENT_CON], invoices: [DEPOSIT], next_job: NEXT.agreementOut }),
        [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/deals': { data: [{ ...DEAL_ROW, stage: 'contract' }] },
        '/sales/stages': { data: { notes: STAGE_NOTES, notes_custom: {} } },
        '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 300000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: {} } },
        '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
        '/identity': { data: { business_name: 'Test Studio' } },
      } });
      await page.goto(`/pipeline.html?deal=${DEAL}`);
      const pc = page.locator('#pathHost .jcard');
      await expect(pc.locator('.nx-t')).toHaveText('The agreement is with them.');
      await expect(pc.locator('#nxGo')).toHaveAttribute('href', new RegExp(`/crm\\.html\\?deal=${DEAL}&next=go`));
      await page.waitForLoadState('networkidle');
      expect(await axeBad(page, '#pathHost')).toEqual([]);
    });
    test('the Inbox’s Make customer box', async ({ page }) => {
      await installApp(page, { api: { '/sales/people/check': { data: { matches: [] } } } });
      await page.goto('/inbox.html#enquiries');
      await page.locator('#rows [role=option]').filter({ hasText: 'Sam Rivera' }).click();
      await page.locator('#rpane').getByRole('button', { name: 'Make customer' }).click();
      await expect(page.locator('#custDlg #cu-submit')).toBeVisible();
      expect(await axeBad(page, '#custDlg')).toEqual([]);
    });
  });
}

// ── Sales items 400 and 401 (the live checks of Dec 22): the path ticks what happened, and a payment nobody sent isn't due ──
test.describe('sales 401: a step is ticked when it happened, never by its place', () => {
  const GO = { step: 'golive', state: 'todo', key: 'golive:site', title: 'Finish their website and publish it.', words: 'It shows what’s left before it can go live.', button: { label: 'Open their website', act: 'finish_site', id: null }, after: [], note_stage: 'won', value_cents: 10000 };
  const UNSIGNED = TRUTHS.path;   // the live check's own customer, as the deal's own read answers
  const OWN_WAY = { ...GO, done: ['enquiry', 'proposal', 'build'], skipped: { agreement: 'Not used', deposit: 'Not used' } };
  const ALL = { ...GO, done: ['enquiry', 'proposal', 'agreement', 'deposit', 'build'] };
  const open = async (page: Page, next: Record<string, unknown>) => { await installApp(page, { api: API({ stage: 'won', converted_client_id: CUSTOMER }, { next_job: next }) }); await page.goto(`/crm.html?deal=${DEAL}`); await expect(card(page).locator('.nx-t')).toHaveText('Finish their website and publish it.'); };

  test('nobody signed and nobody paid: no tick on either, and it says so where the person can read it @layout', async ({ page }, info) => {
    await open(page, UNSIGNED);
    await expect(card(page).locator('.jpath .jp')).toHaveText(['✓ Enquiry, done', '✓ Proposal, done', 'Agreement: Not signed', 'Deposit: Not paid', '✓ Build, done', 'Go live, now', 'Look after, to come']);
    const phone = info.project.name === 'mobile', line = card(page).locator('.jpath-no'), words = card(page).locator('.jpath .jp-no');
    await expect(line).toHaveText('Agreement: not signed. Deposit: not paid.');
    if (phone) await expect(line).toBeVisible();   // the step names are for a screen reader there, so the line says it
    else {
      await expect(line).toBeHidden();
      for (const i of [0, 1]) await expect(words.nth(i)).toBeInViewport();
      // each under its own step's name, whole: nothing cut, nothing over its neighbour
      expect(await words.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(), t = e.parentElement!.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth && r.bottom <= t.bottom + 0.5 && r.left >= t.left - 0.5; }))).toEqual([true, true]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('a studio with no agreement and no deposit: “Not used”, in the same quiet grey as a step still to come', async ({ page }, info) => {
    await open(page, OWN_WAY);
    await expect(card(page).locator('.jpath-no')).toHaveText('Agreement and Deposit: not used.');
    if (info.project.name === 'mobile') return;
    const look = (sel: string) => card(page).locator(sel).first().evaluate((e) => getComputedStyle(e).color);
    expect(await look('.jp:nth-child(3) .jp-no')).toBe(await look('.jp:nth-child(7) .jp-t'));
    expect(await card(page).locator('.jp-bar').evaluateAll((b) => [2, 3, 6].map((i) => getComputedStyle(b[i]).backgroundColor)).then((c) => new Set(c).size)).toBe(1);
  });

  test('signed and paid: every step behind them ticked, and nothing more is said', async ({ page }) => {
    await open(page, ALL);
    await expect(card(page).locator('.jpath .jp')).toHaveText(['✓ Enquiry, done', '✓ Proposal, done', '✓ Agreement, done', '✓ Deposit, done', '✓ Build, done', 'Go live, now', 'Look after, to come']);
    await expect(card(page).locator('.jp-no, .jpath-no')).toHaveCount(0);
  });

  for (const scheme of ['light', 'dark'] as const) test(`axe on the path with steps that never happened (${scheme})`, async ({ page }, info) => {
    test.skip(info.project.name === 'tablet', 'a computer and a phone draw it the two ways there are');
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, UNSIGNED);
    await page.waitForLoadState('networkidle');
    expect(await axeBad(page, '#pathwrap')).toEqual([]);
  });
});

test('sales 400: on the Billing tab a payment nobody has sent isn’t “due now”; the one they have is', async ({ page }) => {
  const rest = { ...DEPOSIT, id: 'aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa', title: 'Balance', purpose: 'service', stripe_url: null, not_sent: true, created_by: 'owner@studio.example', send_on_due: false };
  await installApp(page, { api: {
    [`/sales/deals/${DEAL}`]: dealRead({ stage: 'contract' }, { proposals: [ACCEPTED], contracts: [SENT_CON], invoices: [DEPOSIT, rest], next_job: NEXT.agreementOut }),
    [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/deals': { data: [{ ...DEAL_ROW, stage: 'contract' }] }, '/sales/stages': { data: { notes: STAGE_NOTES, notes_custom: {} } },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 300000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: {} } },
    '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/identity': { data: { business_name: 'Test Studio' } },
  } });
  await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
  const row = (name: string) => page.locator('.row2.lr').filter({ hasText: name });
  await expect(row('Balance — $1,500')).toContainText('Not sent yet');
  await expect(row('Balance — $1,500')).not.toContainText('due now');
  await expect(row('Deposit — $1,500')).toContainText('due now');
});
