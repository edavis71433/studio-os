import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { installApp, animationsDone, pressButton, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';
import FX from './helpers/drafts-210.json';

// Sales item 210: "Drafts for your OK", one row on Home and the list it opens. Every answer the page gets here is
// the route's own (helpers/drafts-210.json, written by tests/presence/drafts_210_test.mjs), and that suite holds the
// rules. These hold the screen: one press sends one message, nothing says "nothing to send" when a read failed, and
// no press lands on the next message by accident. Every name is made up. Runs at all three sizes.
type Answer = { status: number; body: unknown; wait?: Promise<void>; drop?: boolean };
type Asked = { path: string; body: Record<string, unknown> };
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all', 'delete', 'export'],
  landing: '/agency.html', attention_count: 1, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const TASK = { key: 'support:s1', kind: 'support', site_id: null, client_id: null, name: 'Maple Street Studio', what: 'support request: can you update our hours', when: 'Opened Nov 18', verb: 'Reply', href: '/inbox.html#support?sel=sup:s1' };
const needs = (rows: unknown[]) => ({ data: { rows, more: 0, rest: [], total: rows.length, empty_line: 'Everything is paid and published.', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, snoozed: [], snooze_ready: true, reach: 'full' } });
const HOME_API = {
  '/portal/context': STUDIO_CTX, '/agency/me': { data: { agency: 'Pine Studio', role: 'owner', plan: 'agency', branding: {} } }, '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] },
  '/studio/customers': { data: [] }, '/sales/deals': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/sales/summary': { data: { total: 1, open: { count: 0, value_cents: 0 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: 0, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
};
const [PRO, INV, ENQ] = FX.list.body.data.drafts, WOKEN: Answer = { status: 200, body: { data: { key: 'x', until: null } } };
const presence = (path: string) => (u: URL) => u.pathname.endsWith('/functions/v1/presence' + path);

/** Home with the row on it. `lists` answers each read of the list in turn, `sends` each press of Send, `wakes` each one brought back; the last repeats. */
async function home(page: Page, o: { lists?: Answer[]; sends?: Answer[]; skips?: Answer[]; wakes?: Answer[] } = {}) {
  const posts: Asked[] = [], reads: string[] = [];
  await pinClock(page, FX.now);
  await installApp(page, { api: HOME_API });
  const say = async (route: Route, a: Answer) => { if (a.wait) await a.wait; return a.drop ? route.abort() : route.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) }).catch(() => {}); };
  const turn = (list: Answer[]) => { let n = 0; return () => list[Math.min(n++, list.length - 1)]; };
  const [nextList, nextSend, nextSkip, nextWake] = [turn(o.lists || [FX.list]), turn(o.sends || [FX.sent.proposal]), turn(o.skips || [FX.skip]), turn(o.wakes || [WOKEN])];
  await page.route(presence('/agency/needs-you'), (r) => { reads.push(new URL(r.request().url()).search); return say(r, { status: 200, body: needs([FX.home, TASK]) }); });
  await page.route(presence('/sales/drafts'), (r) => { reads.push('list'); return say(r, nextList()); });
  const post = (path: string, next: () => Answer) => page.route(presence(path), (r) => { posts.push({ path, body: r.request().postDataJSON() }); return say(r, next()); });
  await post('/sales/drafts/send', nextSend);
  await post('/agency/needs-you/snooze', nextSkip);
  await post('/agency/needs-you/wake', nextWake);
  await page.goto('/agency.html');
  const row = page.locator('[data-need="drafts:own"]');
  await expect(row).toContainText('Drafts for your OK');
  return { posts, reads, row, dlg: page.getByRole('dialog', { name: 'Drafts for your OK' }) };
}
async function open(page: Page, o: Parameters<typeof home>[1] = {}) {
  const h = await home(page, o);
  await pressButton(h.row.getByRole('link', { name: 'Read them' }));
  await expect(h.dlg).toBeVisible();
  return { ...h, card: (who: string) => h.dlg.getByRole('article', { name: who }) };
}
const btn = (card: Locator, name: string) => card.getByRole('button', { name });
const focused = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? `${a.id || a.className} ${a.textContent || ''}`.trim() : ''; });
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && [...document.querySelectorAll('#draftsDlg, #draftsDlg .dr-in, #draftsDlg .dr-card')].every((e) => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
const words = (t: string) => t.replace(/\s+/g, ' ').trim();
/** The serious accessibility faults in the list as it stands, once anything moving has stopped. */
const axeFaults = async (page: Page) => { await animationsDone(page); return (await new AxeBuilder({ page }).include('#draftsDlg').withTags(['wcag2a', 'wcag2aa']).analyze()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`); };

test.describe('sales item 210: Drafts for your OK', () => {
  test('Home’s one row says how many; it opens each message whole, with who and why, and what was left out', async ({ page }) => {
    const { row, dlg, card, posts } = await open(page);
    await expect(row).toContainText('3 messages are written and ready to send · 1 proposal running out, 1 overdue invoice and 1 quiet enquiry');
    await expect(dlg).toContainText('3 messages, written from your records. Each one goes only when you press its Send.');
    await expect(dlg.getByRole('article')).toHaveCount(3);
    for (const d of [PRO, INV, ENQ]) {
      const c = card(d.to.name);
      await expect(c).toContainText(d.to.email); await expect(c).toContainText(d.why); await expect(c).toContainText(d.subject);
      expect(words(await c.locator('.dr-body').innerText())).toBe(words(d.body));
      expect(words(await c.locator('.dr-subj').innerText())).toBe(`From Pine Studio Subject ${words(d.subject)}`);
      for (const name of ['Send', 'Edit', 'Skip']) await expect(btn(c, name)).toBeVisible();
    }
    await expect(card('Ana Ruiz')).toContainText('With it goes a “Pay $650.00 securely” button with their own link, and “View the invoice” under it.');
    await expect(card('Lena Ortiz')).toContainText(ENQ.quote!);
    await expect(card('Ana Ruiz').getByRole('link', { name: 'See the invoice: Ana Ruiz' })).toHaveAttribute('href', INV.href);
    await dlg.getByText('2 left out today, and why').click();
    await expect(dlg.getByRole('listitem').filter({ hasText: 'Cy Park' })).toContainText('They say they’ve paid this one.');
    await expect(dlg.getByRole('listitem').filter({ hasText: 'Dee Fox' })).toContainText('This one was skipped. It comes back December 3, or sooner if something changes.');
    await expect(dlg.getByRole('button', { name: /send all|send them/i })).toHaveCount(0);
    await noOverflow(page);
    expect(new URL(page.url()).hash).toBe('');   // so Back or a reload never opens it again
    expect(posts).toEqual([]);
  });

  test('a business with no name yet is told whose name its messages go out under, and an invoice with no due date is unpaid, never overdue', async ({ page }) => {
    const { card } = await open(page, { lists: [FX.unnamed] });
    for (const d of FX.unnamed.body.data.drafts) await expect(card(d.to.name)).toContainText('From Davis Digital Studio, because your business has no name in Settings yet');
    await expect(card('Ana Ruiz')).toContainText('Unpaid invoice'); await expect(card('Ana Ruiz')).not.toContainText(/overdue/i);
    await noOverflow(page);
  });

  test('Send sends that one message once, a second click lands on nothing, and Home’s list is read again after', async ({ page }) => {
    let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
    const { dlg, card, posts, reads } = await open(page, { sends: [{ ...FX.sent.proposal, wait }] });
    await expect.poll(() => focused(page)).toContain('Drafts for your OK');   // the heading: Enter on it sends nothing
    await page.keyboard.press('Enter');
    const ben = card('Ben Cole'), send = btn(ben, 'Send'), ana = btn(card('Ana Ruiz'), 'Send');
    await send.scrollIntoViewIfNeeded();
    const at = (await send.boundingBox())!, was = await ana.evaluate((e) => (e as HTMLElement).closest('article')!.offsetTop);
    await send.dblclick();
    await expect(send).toBeDisabled();
    go();
    await expect(ben).toContainText('Sent to ben@cole.example. It’s on their record.');
    await expect(btn(ben, 'Send')).toHaveCount(0);
    expect(posts).toEqual([{ path: '/sales/drafts/send', body: { key: PRO.key, body: PRO.body, to: PRO.to.email, subject: PRO.subject } }]);
    expect(await focused(page)).toContain('Sent to ben@cole.example');
    await page.keyboard.press('Enter');
    // an impatient click where Send was: the next message never moved up under it
    expect(await ana.evaluate((e) => (e as HTMLElement).closest('article')!.offsetTop)).toBeGreaterThanOrEqual(was - 1);
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(dlg).toContainText('2 messages, written from your records.');
    expect(posts).toHaveLength(1);
    const before = reads.filter((r) => r.includes('fresh=1')).length;
    await pressButton(dlg.locator('.dr-x'));
    await expect(dlg).toBeHidden();
    await expect.poll(() => reads.filter((r) => r.includes('fresh=1')).length).toBe(before + 1);
    await expect.poll(() => focused(page)).toContain('Read them');   // back on the row
    expect(posts).toHaveLength(1);
  });

  test('Edit changes the words that go, keeps them if the list is closed, and can put the first draft back', async ({ page }) => {
    const { dlg, card, posts, row } = await open(page, { sends: [FX.sent.enquiry] });
    let c = card('Lena Ortiz');
    await btn(c, 'Edit').click();
    const box = c.getByRole('textbox', { name: 'The words to Lena Ortiz', exact: true });
    await expect(box).toHaveValue(ENQ.body);
    await expect(box).toBeFocused();
    await box.fill('Hi Lena,\n\nIs Tuesday any good for a call?\n\nPine Studio');
    await expect(c).toContainText('You changed the words.');
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await pressButton(row.getByRole('link', { name: 'Read them' }));
    c = card('Lena Ortiz');
    await expect(c.locator('.dr-body')).toContainText('Is Tuesday any good for a call?');
    // a tap on “See the enquiry” and back, or a phone that dropped the page, loses nothing either
    await page.reload();
    await pressButton(row.getByRole('link', { name: 'Read them' }));
    c = card('Lena Ortiz');
    await expect(c.locator('.dr-body')).toContainText('Is Tuesday any good for a call?');
    await btn(c, 'Edit').click();
    await c.getByRole('button', { name: 'Put the first draft back' }).click();
    await expect(c.getByRole('textbox')).toHaveValue(ENQ.body);
    await c.getByRole('textbox').fill('   ');
    await btn(c, 'Send').click();
    await expect(c).toContainText('The message is empty. Write something first, or press Skip.');
    expect(posts).toEqual([]);
    await c.getByRole('textbox').fill('Is Tuesday any good?');
    await btn(c, 'Done editing').click();
    await expect(c.locator('.dr-body')).toHaveText('Is Tuesday any good?');
    await noOverflow(page);
    await btn(c, 'Send').click();
    await expect(c).toContainText('Sent to lena@ortiz.example.');
    expect(posts).toEqual([{ path: '/sales/drafts/send', body: { key: ENQ.key, body: 'Is Tuesday any good?', to: ENQ.to.email, subject: ENQ.subject } }]);
  });

  test('Write it warmer fills the box and sends nothing; Send waits for it, Undo puts the words back, and a refusal leaves them alone', async ({ page }) => {
    const { card, posts, dlg } = await open(page, { sends: [FX.sent.invoice] });
    const asks: Array<Record<string, unknown>> = [];
    let done = () => {};
    const wait = new Promise<void>((r) => { done = r; });
    const WARM = INV.body.replace('Your invoice', 'Just a friendly note: your invoice');
    const answers: Answer[] = [
      { status: 200, body: { data: { text: WARM, from: 'your words', cost_cents: 0.4, used_today: 1, day_limit: 50 } }, wait },
      { status: 502, body: { error: 'ai_failed', message: 'The warmer version said something your words don’t: “10%”. Your words are as you left them.' } },
      { status: 409, body: { error: 'ai_off', can_switch: true, message: 'AI help is off. Switch it on in Settings, under Goal and AI help. It costs about 1¢ each time you press Draft or Sum up.' } },
    ];
    await page.route(presence('/sales/ai/draft'), async (r) => { asks.push(r.request().postDataJSON()); const a = answers[Math.min(asks.length, answers.length) - 1]; if (a.wait) await a.wait; return r.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) }); });
    const c = card('Ana Ruiz');
    expect(asks).toEqual([]);   // no AI runs by itself
    await btn(c, 'Edit').click();
    const box = c.getByRole('textbox', { name: 'The words' }), warm = btn(c, 'Write it warmer');
    await expect(warm).toBeVisible();
    await expect(c).toContainText('AI help · about 1¢');
    expect(asks).toEqual([]);   // nor when the box opens
    await warm.click();
    await expect(c).toContainText('Writing it warmer, from the words in the box…');
    for (const b of ['Send', 'Done editing', 'Skip']) await expect(btn(c, b)).toBeDisabled();
    await expect(btn(card('Ben Cole'), 'Send')).toBeEnabled();   // only this message waits
    done();
    await expect(box).toHaveValue(WARM);
    await expect(c).toContainText('Drafted by AI from your words. Read it and change anything. Nothing is sent until you press Send.');
    for (const b of ['Send', 'Done editing', 'Skip']) await expect(btn(c, b)).toBeEnabled();
    expect(asks).toEqual([{ kind: 'warmer', draft: 'invoice', typed: INV.body, tzo: expect.any(Number) }]);
    expect(await axeFaults(page)).toEqual([]);
    await btn(c, 'Undo').click();
    await expect(box).toHaveValue(INV.body);
    await warm.click();
    await expect(c).toContainText('The warmer version said something your words don’t: “10%”. Your words are as you left them.');
    await expect(box).toHaveValue(INV.body);
    await warm.click();
    await expect(c.getByRole('link', { name: 'Open Settings' })).toBeVisible();
    await expect(box).toHaveValue(INV.body);
    expect(posts).toEqual([]);   // three presses of it, and nothing was sent or skipped
    await noOverflow(page);
    // and what goes is what the box says: the warmer words, once Send is pressed
    answers.push({ status: 200, body: { data: { text: WARM, from: 'your words' } } });
    await warm.click();
    await expect(box).toHaveValue(WARM);
    await btn(c, 'Send').click();
    await expect(c).toContainText('Sent to ana@juniper.example.');
    expect(posts).toEqual([{ path: '/sales/drafts/send', body: { key: INV.key, body: WARM, to: INV.to.email, subject: INV.subject } }]);
    await expect(dlg.getByRole('button', { name: 'Write it warmer' })).toHaveCount(0);
  });

  test('Skip says when it comes back, Undo brings it back, and a skipped one can be brought back from the foot', async ({ page }) => {
    const { dlg, card, posts, reads } = await open(page);
    const c = card('Ben Cole');
    await btn(c, 'Skip').click();
    await expect(c).toContainText('Skipped. It comes back on Friday, December 4, or sooner if something changes.');
    expect(posts).toEqual([{ path: '/agency/needs-you/snooze', body: { key: PRO.key, days: 14 } }]);
    await btn(c, 'Undo').click();
    await expect(btn(c, 'Send')).toBeVisible();
    expect(posts[1]).toEqual({ path: '/agency/needs-you/wake', body: { key: PRO.key } });
    await expect(dlg).toContainText('3 messages');
    await dlg.getByText('2 left out today, and why').click();
    const lists = reads.filter((r) => r === 'list').length;
    await dlg.getByRole('button', { name: 'Bring it back: Dee Fox' }).click();
    await expect.poll(() => reads.filter((r) => r === 'list').length).toBe(lists + 1);
    expect(posts[2].path).toBe('/agency/needs-you/wake');
    expect(posts.some((p) => p.path.includes('send'))).toBe(false);
  });

  test('a skip that didn’t save says so and stays', async ({ page }) => {
    const { card } = await open(page, { skips: [{ status: 502, body: { error: 'write_failed', message: 'That didn’t save — please try again.' } }] });
    await btn(card('Ben Cole'), 'Skip').click();
    await expect(card('Ben Cole').getByRole('alert')).toContainText('That didn’t save');
    await expect(btn(card('Ben Cole'), 'Send')).toBeEnabled();
  });

  test('a record that moved on is not chased, and says why; one that may have gone is not offered again', async ({ page }) => {
    const { card, dlg } = await open(page, { sends: [FX.stopped.accepted, FX.stopped.paid, FX.may_have_gone] });
    for (const [who, text] of [['Ben Cole', FX.stopped.accepted.body.message], ['Ana Ruiz', FX.stopped.paid.body.message], ['Lena Ortiz', FX.may_have_gone.body.message]]) {
      await btn(card(who), 'Send').click();
      await expect(card(who)).toContainText(text);
      await expect(btn(card(who), 'Send')).toHaveCount(0);
    }
    await expect(dlg).toContainText('That’s all of them. Nothing else is waiting for your OK.');
  });

  test('an amount that changed sends nothing: the new words come up, and yours are kept to copy from', async ({ page }) => {
    const { card, posts } = await open(page, { sends: [FX.changed, FX.sent.invoice] });
    const c = card('Ana Ruiz');
    await btn(c, 'Edit').click();
    await c.getByRole('textbox').fill('Hi Ana, a nudge about the $650.00.');
    await btn(c, 'Send').click();
    await expect(c.getByRole('alert')).toContainText('This changed since you opened it, so nothing was sent.');
    await expect(c.locator('.dr-body')).toContainText('$800.00');
    await expect(c).toContainText('What you had written, to copy from:');
    await expect(c).toContainText('a nudge about the $650.00.');
    await btn(c, 'Send').click();
    await expect(c).toContainText('Sent to ana@juniper.example.');
    expect(posts[1].body).toEqual({ key: FX.changed.body.draft.key, body: FX.changed.body.draft.body, to: INV.to.email, subject: FX.changed.body.draft.subject });
  });

  test('someone else is the deal’s contact when the list opens again: words written for the first person are not in their message', async ({ page }) => {
    const { dlg, card, posts, row } = await open(page, { lists: [FX.list, FX.list_someone_else], sends: [FX.someone_else, FX.sent.invoice] });
    const ana = card('Ana Ruiz'), kim = card('Kim Park');
    await btn(ana, 'Edit').click();
    await ana.getByRole('textbox').fill('Hi Ana, a nudge about the homepage.');
    // the list is closed and opened again, and by then the contact has changed
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await pressButton(row.getByRole('link', { name: 'Read them' }));
    await expect(kim).toContainText('kim@juniper.example');
    await expect(kim.locator('.dr-body')).toContainText('Hi Kim,');
    await expect(dlg).not.toContainText('a nudge about the homepage');
    expect(posts).toEqual([]);
  });

  test('a press on a card whose person changed since: nothing goes, it becomes the new person’s card, and words written for the first one are only there to copy', async ({ page }) => {
    const { card, posts } = await open(page, { sends: [FX.someone_else, FX.sent.invoice] });
    const ana = card('Ana Ruiz'), kim = card('Kim Park'), mine = 'Hi Ana, a nudge about the homepage.';
    await btn(ana, 'Edit').click();
    await ana.getByRole('textbox').fill(mine);
    await btn(ana, 'Send').click();
    await expect(kim.getByRole('alert')).toContainText('This changed since you opened it, so nothing was sent.');
    await expect(kim.locator('.dr-body')).toContainText('Hi Kim,');
    await expect(kim.locator('.dr-body')).not.toContainText(mine);
    await expect(kim).toContainText(`What you had written, to copy from:${mine}`);
    await expect(ana).toHaveCount(0);
    expect(posts[0].body).toEqual({ key: INV.key, body: mine, to: 'ana@juniper.example', subject: INV.subject });
    await btn(kim, 'Send').click();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1].body).toEqual({ key: INV.key, body: FX.someone_else.body.draft.body, to: 'kim@juniper.example', subject: FX.someone_else.body.draft.subject });
  });

  test('a send that failed, or never answered, says which, and can be pressed again', async ({ page }) => {
    const { card, posts } = await open(page, { sends: [FX.not_sent, { status: 0, body: {}, drop: true }, FX.sent.invoice] });
    const c = card('Ana Ruiz');
    await btn(c, 'Send').click();
    await expect(c.getByRole('alert')).toContainText('That didn’t go out, and nothing changed.');
    expect(await focused(page)).toContain('That didn’t go out');   // read out, and Enter doesn't send it again
    await btn(c, 'Send').click();
    await expect(c.getByRole('alert')).toContainText('We didn’t hear back, so we can’t tell if it went. Press Send again: if it did go, it won’t go twice.');
    await btn(c, 'Send').click();
    await expect(c).toContainText('Sent to ana@juniper.example.');
    expect(posts).toHaveLength(3);
  });

  // the server's own host, or a hotel's Wi-Fi, can answer in the app's place. The email may be on its way by then
  test('an answer that isn’t the app’s own is never read as sent, nor as not sent, and never shown', async ({ page }) => {
    const host = (status: number, body: unknown) => ({ status, body }), said = 'Function failed due to not having enough compute resources';
    const { dlg, card, posts, reads } = await open(page, { sends: [host(502, {}), host(504, { code: 'IDLE_TIMEOUT', message: said }), host(546, { code: 'WORKER_LIMIT', message: said }), host(200, {}), host(200, { ok: true, message: 'Welcome to our Wi-Fi' }), host(413, { message: said }), FX.sent.invoice] });
    const c = card('Ana Ruiz'), alert = c.getByRole('alert');
    for (let n = 1; n <= 5; n++) {
      await btn(c, 'Send').click();
      await expect.poll(() => posts.length).toBe(n);
      await expect(btn(c, 'Send')).toBeEnabled();
      await expect(alert, `answer ${n}`).toHaveText('We didn’t hear back, so we can’t tell if it went. Press Send again: if it did go, it won’t go twice.');
    }
    await btn(c, 'Send').click();
    await expect.poll(() => posts.length).toBe(6);
    await expect(alert).toHaveText('That didn’t go out. Try again in a moment.');   // refused, in someone else's words
    // it may have gone, so Home counts again once the list is closed
    const before = reads.filter((r) => r.includes('fresh=1')).length;
    await pressButton(dlg.locator('.dr-x'));
    await expect.poll(() => reads.filter((r) => r.includes('fresh=1')).length).toBe(before + 1);
  });

  // reading the list again draws every card again, and the one that was going out had nowhere left to say how it went
  test('a list read again while a message is going out waits for it, and says how it went', async ({ page }) => {
    let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
    const without = { ...FX.list, body: { data: { ...FX.list.body.data, drafts: FX.list.body.data.drafts.filter((d) => d.id !== PRO.id) } } };
    const { dlg, card, reads, posts } = await open(page, { lists: [FX.list, without], sends: [{ ...FX.sent.proposal, wait }] });
    await btn(card('Ben Cole'), 'Send').click();
    await expect(btn(card('Ben Cole'), 'Send')).toBeDisabled();
    await dlg.getByText('2 left out today, and why').click();
    await dlg.getByRole('button', { name: 'Bring it back: Dee Fox' }).click();
    await expect(dlg).toContainText('A message is still going out. The list is read again right after.');
    await expect(dlg.getByRole('article')).toHaveCount(0);   // so no press lands on another one's Send when it is drawn again
    expect(posts).toHaveLength(2); expect(reads.filter((r) => r === 'list')).toHaveLength(1);
    go();
    await expect(dlg.getByRole('article')).toHaveCount(2);
    await expect(dlg.getByRole('status')).toHaveText('Ben Cole: Sent to ben@cole.example. It’s on their record.');
    await expect(dlg.getByRole('status')).toBeInViewport();
    expect(await focused(page)).toContain('Sent to ben@cole.example');   // read out
    expect(reads.filter((r) => r === 'list')).toHaveLength(2);
    expect(posts.filter((p) => p.path.endsWith('/send'))).toHaveLength(1);
    expect(await axeFaults(page)).toEqual([]);
    await noOverflow(page);
  });

  test('how it went stays inside the list when all we have is a long address', async ({ page }) => {
    let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
    const email = 'bookings.and.enquiries.for.the.whole.family@onesmallstudio.example', long = { ...PRO, to: { ...PRO.to, name: '', email } }, sent = FX.sent.proposal;
    const list = (drafts: unknown[]) => ({ ...FX.list, body: { data: { ...FX.list.body.data, drafts } } });
    const { dlg, card } = await open(page, { lists: [list([long, INV, ENQ]), list([INV, ENQ])], sends: [{ ...sent, body: { data: { ...sent.body.data, to: email } }, wait }] });
    await btn(card(email), 'Send').click();
    await dlg.getByText('2 left out today, and why').click();
    await dlg.getByRole('button', { name: 'Bring it back: Dee Fox' }).click();
    await expect(dlg).toContainText('A message is still going out.');   // the list is being read again, so how it went is told above it
    go();
    await expect(dlg.getByRole('status')).toHaveText(`${email}: Sent to ${email}. It’s on their record.`);
    await noOverflow(page);
  });

  test('words written for one that changed are still there to copy when the list is read again', async ({ page }) => {
    const now = { ...FX.list, body: { data: { ...FX.list.body.data, drafts: [PRO, FX.changed.body.draft, ENQ] } } };
    const { dlg, card } = await open(page, { lists: [FX.list, now], sends: [FX.changed] });
    const c = card('Ana Ruiz');
    await btn(c, 'Edit').click();
    await c.getByRole('textbox').fill('Hi Ana, a nudge about the $650.00.');
    await btn(c, 'Send').click();
    await expect(c).toContainText('What you had written, to copy from:');
    await dlg.getByText('2 left out today, and why').click();
    await dlg.getByRole('button', { name: 'Bring it back: Dee Fox' }).click();
    await expect(c.getByRole('alert')).toBeHidden();
    await expect(c.locator('.dr-body')).toContainText('$800.00');
    await expect(c).toContainText('What you had written, to copy from:Hi Ana, a nudge about the $650.00.');
  });

  test('a list that couldn’t be read never says there is nothing; a part that couldn’t is named; Try again reads it again', async ({ page }) => {
    const { dlg } = await open(page, { lists: [FX.list_failed, { status: 0, body: {}, drop: true }, FX.some_failed, FX.list] });
    await expect(dlg.getByRole('alert')).toContainText('Your drafts couldn’t be read just now. That doesn’t mean there are none.');
    await expect(dlg).not.toContainText('Nothing is waiting');
    await btn(dlg, 'Try again').click();
    await expect(dlg.getByRole('alert')).toContainText('Check your connection');
    await btn(dlg, 'Try again').click();
    await expect(dlg.getByRole('alert')).toContainText('Your proposals about to run out couldn’t be read just now, so there may be more than you see here.');
    await expect(dlg.getByRole('article')).toHaveCount(2);
    await btn(dlg, 'Try again').click();
    await expect(dlg.getByRole('article')).toHaveCount(3);
    await expect(dlg.getByRole('alert')).toHaveCount(0);
  });

  test('nothing to OK says so, and someone who may not see them is told that', async ({ page }) => {
    const { dlg, row } = await open(page, { lists: [FX.none, FX.designer] });
    await expect(dlg).toContainText('Nothing is waiting for your OK.');
    await btn(dlg.locator('.dr-foot'), 'Close').click();
    await expect(dlg).toBeHidden();
    await pressButton(row.getByRole('link', { name: 'Read them' }));
    await expect(dlg.getByRole('alert')).toContainText(FX.designer.body.message);
    await expect(btn(dlg, 'Try again')).toHaveCount(0);
  });

  test('closing the list while one is going out still says how it went', async ({ page }) => {
    let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
    const { dlg, card } = await open(page, { sends: [{ ...FX.stopped.paid, wait }] });
    await btn(card('Ana Ruiz'), 'Send').click();
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    go();
    await expect(page.locator('.dds-toast')).toContainText('Ana Ruiz: This invoice has been paid. Nothing was sent.');
  });

  test('closing the list while one is going out, and no answer comes: it can’t tell, says so, and Home counts again', async ({ page }) => {
    let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
    const { dlg, card, reads } = await open(page, { sends: [{ status: 546, body: { code: 'WORKER_LIMIT', message: 'Function failed' }, wait }] });
    await btn(card('Ana Ruiz'), 'Send').click();
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    const before = reads.filter((r) => r.includes('fresh=1')).length;
    go();
    await expect(page.locator('.dds-toast')).toContainText('Ana Ruiz: We didn’t hear back, so we can’t tell if it went. If it’s still in the list, press Send again: it won’t go twice.');
    await expect.poll(() => reads.filter((r) => r.includes('fresh=1')).length).toBe(before + 1);
  });

  for (const where of ['from the foot', 'right after Skip']) test(`one brought back ${where} as the list is closed: Home counts again once that has saved`, async ({ page }) => {
    let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
    const { dlg, card, reads, posts } = await open(page, { wakes: [{ ...WOKEN, wait }] }), fresh = () => reads.filter((r) => r.includes('fresh=1')).length;
    if (where === 'from the foot') { await dlg.getByText('2 left out today, and why').click(); await dlg.getByRole('button', { name: 'Bring it back: Dee Fox' }).click(); }
    else { await btn(card('Ben Cole'), 'Skip').click(); await btn(card('Ben Cole'), 'Undo').click(); }
    await expect.poll(() => posts.filter((p) => p.path.endsWith('/wake')).length).toBe(1);
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    if (where !== 'from the foot') await expect.poll(fresh).toBe(1);   // for the Skip, which had saved
    const before = fresh();
    go();
    await expect.poll(fresh).toBe(before + 1);
  });

  test('the bell’s link opens it from another page, and “Go through them” steps aside for it', async ({ page }) => {
    const { dlg } = await home(page);
    await page.goto('/agency.html#drafts');
    await expect(dlg.getByRole('article')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await pressButton(page.locator('#goThrough'));
    await page.locator('#focusDlg a.fgo').click();
    await expect(dlg.getByRole('article')).toHaveCount(3);
    await expect(page.locator('#focusDlg')).toBeHidden();
  });

  // held up or on its side. The words are long enough that the card is taller than the screen
  test('on a phone the list fills the screen, and Send stays at the foot of it however long the message is', { tag: '@layout' }, async ({ page }) => {
    test.skip((page.viewportSize()?.width || 0) > 640, 'a phone');
    const { dlg, card, posts } = await open(page, { sends: [FX.not_sent, FX.sent.enquiry] });
    const c = card('Lena Ortiz'), long = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of what we could do for you.`).join('\n');
    await btn(c, 'Edit').click();
    await c.getByRole('textbox', { name: 'The words' }).fill(long);
    await btn(c, 'Done editing').click();
    const inView = (l: Locator) => l.evaluate((e) => { const b = e.getBoundingClientRect(), on = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return b.top >= 0 && b.bottom <= window.innerHeight + 1 && !!on && e.contains(on); });
    const to = (where: 'who' | 'start' | 'middle') => c.evaluate((e, at) => {
      const box = e.closest('.dr-in')!, r = e.getBoundingClientRect(), b = box.getBoundingClientRect(), who = e.querySelector('.dr-who')!.getBoundingClientRect();
      box.scrollTop += at === 'who' ? who.bottom - b.bottom : at === 'start' ? r.top - b.top : r.top - b.top + 500;
    }, where);
    for (const size of [page.viewportSize()!, { width: 844, height: 390 }]) {
      await page.setViewportSize(size);
      expect(await dlg.evaluate((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, Math.round(b.width - window.innerWidth), Math.round(b.height - window.innerHeight)]; })).toEqual([0, 0, 0, 0]);
      for (const where of ['start', 'middle'] as const) {
        await to(where);
        for (const name of ['Send', 'Done editing', 'Edit', 'Skip']) if (await btn(c, name).count()) expect(await inView(btn(c, name)), `${name}, ${where}, ${size.width} wide`).toBe(true);
        expect((await btn(c, 'Send').boundingBox())!.y, `Send is by the thumb, ${where}, ${size.width} wide`).toBeGreaterThan(size.height - 90);
      }
      // coming up from below, the message says who it is to before there is a Send to press
      await to('who');
      expect(await inView(c.locator('.dr-who'))).toBe(true);
      expect(await inView(btn(c, 'Send'))).toBe(false);
      await noOverflow(page);
    }
    // what went wrong, and then that it went, are said where they are looking
    await to('middle');
    await btn(c, 'Send').click();
    await expect(c.getByRole('alert')).not.toBeEmpty();
    expect(await inView(c.getByRole('alert'))).toBe(true);
    await btn(c, 'Send').click();
    await expect(c.locator('.dr-done')).toContainText('Sent to lena@ortiz.example.');
    expect(await inView(c.locator('.dr-done'))).toBe(true);
    expect(posts).toHaveLength(2);
  });

  // from the middle of a long message, the box comes to where they are looking
  test('Edit from the middle of a long message brings the box into view', async ({ page }) => {
    const { card } = await open(page);
    const c = card('Lena Ortiz');
    await btn(c, 'Edit').click();
    await c.getByRole('textbox', { name: 'The words' }).fill(Array.from({ length: 90 }, (_, i) => `Line ${i + 1}`).join('\n'));
    await btn(c, 'Done editing').click();
    await btn(c, 'Edit').scrollIntoViewIfNeeded();
    await btn(c, 'Edit').click();
    await expect(c.getByRole('textbox', { name: 'The words' })).toBeInViewport({ ratio: .5 });
  });

  // A test can't raise a real keyboard, so visualViewport is given one's shape, in the numbers an iPhone 17 gave on Dec 22:
  // 330 points gone, then 100 of them back once Safari's address slides under the keyboard, where its bar with the tick
  // still lies over them. With the phone on its side it leaves a line or two of the page, or nothing at all
  const keyboard = async (page: Page) => {
    const { row, dlg, card } = await open(page);
    const c = card('Ana Ruiz'), ta = c.getByRole('textbox', { name: 'The words' }), size = page.viewportSize()!, phone = size.width <= 640;
    const at = (l: Locator) => l.evaluate((e) => { const b = e.getBoundingClientRect(); return { top: Math.round(b.top), foot: Math.round(b.bottom), high: Math.round(b.height) }; });
    const seen = (height: number | null, offsetTop = 0, scale = 1) => page.evaluate((part) => {
      const vv = window.visualViewport as VisualViewport & Record<string, unknown>;
      for (const [k, v] of Object.entries(part)) if (part.height === null) delete vv[k]; else Object.defineProperty(vv, k, { configurable: true, get: () => v });
      vv.dispatchEvent(new Event('resize'));
    }, { height, offsetTop, scale });
    const list = await at(dlg);
    await btn(c, 'Edit').click();
    await expect(ta).toBeFocused();
    expect(await ta.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.scrollTop]), 'the cursor is at the first words').toEqual([0, 0]);
    const tall = (await at(ta)).high;
    const above = async (height: number, top = 0) => {
      const [l, w, send, room] = [await at(dlg), await at(ta), await at(btn(c, 'Send')), await at(dlg.locator('.dr-in'))];
      expect(l, 'the list is what is seen of the screen').toEqual({ top, foot: top + height, high: height });
      expect(w.top, 'the first words are in it, under its title').toBeGreaterThanOrEqual(room.top);
      expect(w.foot, 'and the last line of the box').toBeLessThanOrEqual(phone ? send.top : l.foot);
      if (phone) expect(send.foot, 'and Send').toBeLessThanOrEqual(l.foot);
      expect(w.high, 'with room for a few lines').toBeGreaterThan(90);
    };
    const whole = async (say: string) => expect.poll(async () => [await at(dlg), (await at(ta)).high], say).toEqual([list, tall]);
    return { row, dlg, c, ta, size, phone, list, tall, at, seen, above, whole };
  };
  test('with a keyboard up, the words being changed and Send are both above it, and the list fills the screen again after', { tag: '@layout' }, async ({ page }) => {
    await page.addInitScript(() => {
      const vv = window.visualViewport!, w = window as unknown as { __heard: number }, [on, off] = [vv.addEventListener.bind(vv), vv.removeEventListener.bind(vv)];
      w.__heard = 0;
      vv.addEventListener = ((...a: Parameters<typeof on>) => { w.__heard++; on(...a); }) as typeof vv.addEventListener;
      vv.removeEventListener = ((...a: Parameters<typeof off>) => { w.__heard--; off(...a); }) as typeof vv.removeEventListener;
    });
    const { row, dlg, ta, size: { height: full }, list, tall, at, seen, above, whole } = await keyboard(page);
    await seen(full / 2, 30, 2);
    expect(await at(dlg), 'two fingers to look closer is no keyboard').toEqual(list);
    await seen(full - 330);
    await above(full - 330);
    await seen(full - 230);   // no lower than it was: the foot of what Safari adds is under its own bar
    await above(full - 330);
    await seen(full - 330, 40);
    await above(full - 330, 40);
    await seen(null);
    await whole('the keyboard went');
    // a tap on a low line, and then the keyboard: that line is still in sight
    const low = tall - 30;
    await ta.click({ position: { x: 60, y: low } });
    await seen(full - 330);
    await above(full - 330);
    expect(await ta.evaluate((e: HTMLTextAreaElement) => e.scrollTop + e.clientHeight), 'the line they tapped').toBeGreaterThan(low + 12);
    const heard = () => page.evaluate(() => (window as unknown as { __heard: number }).__heard), during = await heard();
    await dlg.getByRole('button', { name: 'Close' }).first().click();
    await expect(dlg).toBeHidden();
    await expect.poll(async () => during - await heard(), 'and nothing listens once it is closed').toBe(2);   // the browser says it closed a moment after it is gone
    await expect(row).toBeVisible();
  });
  test('a small phone, and one on its side: the words have what room there is, and nothing is over them', { tag: '@layout' }, async ({ page }) => {
    test.skip((page.viewportSize()?.width || 0) > 640, 'a phone');
    const { dlg, c, ta, size, at, seen, above, whole } = await keyboard(page), side = { width: 844, height: 292 };
    await seen(285);   // a small phone
    await above(285);
    await seen(null);
    await page.setViewportSize(side);
    await seen(56);
    const w = await at(ta);
    expect([(await at(dlg)).foot, w.top >= 0, w.foot <= 56], 'on its side').toEqual([56, true, true]);
    expect(await ta.evaluate((e) => { const b = e.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === e; }), 'with nothing over them').toBe(true);
    await expect(dlg.locator('#drH')).toBeHidden();
    await seen(0);
    await page.setViewportSize(size);   // turned back with the keyboard still up
    await seen(size.height - 330);
    await above(size.height - 330);
    await seen(null);
    await whole('held up again, and the keyboard gone');
    await btn(c, 'Done editing').click();
    await page.setViewportSize(side);
    await btn(c, 'Edit').click();
    expect((await at(ta)).high, 'opened on its side').toBeLessThan(200);
    await page.setViewportSize(size);
    await whole('and then held up');
  });

  // the shared AI control is 44px where a finger presses it
  test('taps are 44px and on screen', { tag: '@touch' }, async ({ page }) => {
    const { dlg, card } = await open(page);
    await btn(card('Ana Ruiz'), 'Edit').click();
    await dlg.getByText('2 left out today, and why').click();
    const small = await dlg.locator('button:visible, a:visible, summary:visible').evaluateAll((all) => all.filter((e) => !e.closest('.ai-slot, .dr-mine') && (matchMedia('(pointer:coarse)').matches || !e.matches('.ai-pill'))).map((e) => { const b = e.getBoundingClientRect(); return { t: (e.textContent || e.getAttribute('aria-label') || '').trim(), h: Math.round(b.height), x: b.left, r: b.right }; }).filter((b) => b.h < 44 || b.x < 0 || b.r > window.innerWidth));
    expect(small).toEqual([]);
    await noOverflow(page);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious axe violations, in every state a card can be in (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const { card, dlg } = await open(page, { lists: [FX.some_failed, FX.list], sends: [FX.sent.proposal, FX.not_sent] });
      await expect(dlg.getByRole('article')).toHaveCount(2);
      expect(await axeFaults(page)).toEqual([]);
      await btn(dlg, 'Try again').click();
      await btn(card('Ben Cole'), 'Send').click();
      await expect(card('Ben Cole')).toContainText('Sent to');
      await btn(card('Ana Ruiz'), 'Send').click();
      await expect(card('Ana Ruiz').getByRole('alert')).toBeVisible();
      await btn(card('Lena Ortiz'), 'Edit').click();
      await dlg.getByText('2 left out today, and why').click();
      expect(await axeFaults(page)).toEqual([]);
    });
  }
});
