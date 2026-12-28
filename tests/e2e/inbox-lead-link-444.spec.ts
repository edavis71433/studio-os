import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 444: “Open the enquiry” in the email about a message nobody has marked as answered. A studio's own Inbox
// lists a message from a client's website as that website's row, and those rows join the list a moment after it is drawn.
// The link opens that row now, with the button the email names; a message that isn't on the list opens in that client's
// own Inbox. (What the email says and when it goes: tests/presence/second_reminder_443_test.mjs.) Every name is made up.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-22T21:00:00Z'); });

const S1 = 'aaaaaaaa-4440-4111-8111-aaaaaaaaaaaa', C1 = 'cccccccc-4440-4111-8111-cccccccccccc', E1 = 'eeeeeeee-4440-4111-8111-eeeeeeeeeeee';
const LINK = `/inbox.html#enquiries?sel=lead:${E1}&site=${S1}`, THERE = `/inbox.html?client=${S1}#enquiries?sel=lead:${E1}`;
const ctx = (over: Record<string, unknown> = {}) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null, businesses: [], ...over } });
const message = { id: E1, site_id: S1, client_id: C1, customer_name: 'Oak Street Bakery', form_kind: 'contact', name: 'Priya Nair', email: 'priya@example.com', phone: '', message: 'Do you cater for thirty?', status: 'new', waits: true, created_at: '2026-12-21T20:21:00Z', replies: [], note: null, files: [], converted: false, customer: false };
const other = { ...message, id: 'eeeeeeee-4440-4111-8111-eeeeeeeeeee2', name: 'Gus Vale', email: 'gus@example.com', message: 'Are you open on Sunday?' };
const NEEDS = { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } };
const FEED = { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, client_messages: [], enquiries: [] } };
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
const list = (rows: unknown[]) => ({ enquiries: rows, more: false });

// the client websites' messages, answered when the test says so
function hold(page: Page) {
  let answer: ((rows: unknown) => void) | null = null;
  const asked = new Promise<void>((seen) => {
    page.route('**/functions/v1/presence/agency/site-enquiries**', async (route: Route) => {
      seen();
      const rows = await new Promise<unknown>((r) => { answer = r; });
      await route.fulfill(json(rows)).catch(() => { /* the page moved on */ });
    });
  });
  return { asked, land: (rows: unknown[]) => answer!(list(rows)) };
}
async function open(page: Page, at: string, context: { data: { is_agency?: boolean } }, own: unknown[] = []) {
  await installApp(page, { api: { '/portal/context': context, '/portal/feed': FEED, '/forms/inbox': { data: { submissions: own, unread: 0 } }, '/agency/needs-you': NEEDS, '/agency/site-enquiries': { data: list([message, other]) } } as never });
  // somebody without a studio is refused what a studio's Inbox reads, as the server does (index.ts)
  if (!context.data.is_agency) await page.route('**/functions/v1/presence/agency/**', (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden', message: 'This account isn’t part of an agency.' }) }));
  return { go: () => page.goto(at) };
}
const row = (page: Page, who: string) => page.locator('#rows .row', { hasText: who });
const pane = (page: Page) => page.locator('#rpane');

test.describe('the link in the email about an unanswered message (sales item 444)', () => {
  test('it opens the client’s message in the studio’s Inbox, with the button the email names @layout', async ({ page }) => {
    const { go } = await open(page, LINK, ctx());
    const sites = hold(page);
    const sent: Array<{ path: string; body: unknown; scope: string | null }> = [];
    await page.route('**/functions/v1/presence/forms/inbox/**', (route) => {
      const r = route.request();
      if (r.method() !== 'POST') return route.fallback();
      sent.push({ path: new URL(r.url()).pathname.replace(/^.*\/presence/, ''), body: r.postDataJSON(), scope: r.headers()['x-dds-scope-site'] || null });
      return route.fulfill(json({ ok: true }));
    });
    await go();
    await sites.asked;
    // until the websites' messages are in, nothing says there is nothing
    await expect(page.locator('#rows .lempty')).toHaveText('Looking at your customers’ websites too…');
    await expect(pane(page)).not.toContainText('Nothing in this view');
    sites.land([other, message]);
    await expect(pane(page).getByLabel('Reply to Priya Nair')).toHaveValue(/^Hi Priya,/);
    await expect(page.locator('#rows .row[aria-selected="true"]')).toHaveCount(1);
    await expect(page.locator('#rows .row[aria-selected="true"]')).toContainText('Priya Nair');
    await expect(pane(page)).toContainText('Do you cater for thirty?');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await pane(page).getByRole('button', { name: 'I’ve dealt with it' }).click();
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: 'Marked as dealt with. It’s off Needs reply.' }).first()).toBeVisible();
    expect(sent).toEqual([{ path: `/forms/inbox/${E1}`, body: { status: 'replied' }, scope: S1 }]);
    await expect(pane(page)).toContainText('It has been answered.');
    await expect(pane(page).getByRole('button', { name: 'I’ve dealt with it' })).toHaveCount(0);
    await expect(page.locator('#vseg [data-vchip="needs"] .n')).toHaveText('1');   // the other one still waits
  });

  // builder item 1228: nobody answered it, and the card said somebody had
  test('one marked Not a fit says it no longer waits, never that it was answered', async ({ page }) => {
    const { go } = await open(page, LINK, ctx());
    await page.route('**/functions/v1/presence/forms/inbox/**', (route) => (route.request().method() === 'POST' ? route.fulfill(json({ ok: true })) : route.fallback()));
    await go();
    await expect(pane(page).locator('#siteEnqWaits')).toHaveText('It waits for a reply until someone answers it.');
    await pane(page).getByRole('button', { name: 'Not a fit' }).click();
    await expect(pane(page).locator('.stchip')).toHaveText('Not a fit');
    await expect(pane(page).locator('#siteEnqWaits')).toHaveText('It no longer waits for a reply.');
  });

  test('a message that isn’t on the studio’s list opens in that client’s own Inbox', async ({ page }) => {
    const { go } = await open(page, LINK, ctx());
    await page.route('**/functions/v1/presence/agency/site-enquiries**', (route) => route.fulfill(json(list([other]))));
    await page.route('**/functions/v1/presence/forms/inbox', (route) => route.fulfill(json({ submissions: route.request().headers()['x-dds-scope-site'] === S1 ? [message] : [], unread: 0 })));
    await go();
    await expect.poll(() => { const u = new URL(page.url()); return u.pathname + u.search + u.hash; }).toBe(THERE);
    await expect(pane(page).getByLabel('Reply to Priya Nair')).toHaveValue(/^Hi Priya,/);
  });

  test('what the person opened meanwhile stays open', async ({ page }) => {
    const mine = { ...other, id: 'l-own', site_id: undefined, name: 'Hana Ito', email: 'hana@example.com', message: 'A logo and a site?' };
    const { go } = await open(page, LINK, ctx(), [mine]);
    const sites = hold(page);
    await go();
    await sites.asked;
    await row(page, 'Hana Ito').click();
    await expect(pane(page).getByLabel('Reply to Hana Ito')).toBeVisible();
    sites.land([message]);
    await expect(row(page, 'Priya Nair')).toBeAttached();
    await expect(pane(page).getByLabel('Reply to Hana Ito')).toBeVisible();
    await expect(page.locator('#rows .row[aria-selected="true"]')).toContainText('Hana Ito');
  });

  test('…and so does a sheet they opened: the message never opens behind it, or takes them somewhere else', async ({ page }) => {
    const { go } = await open(page, LINK, ctx());
    const sites = hold(page);
    await go();
    await sites.asked;
    const dots = page.locator('header.dds-ph .dds-ph-dots');   // the header's other actions, behind ⋯ on a phone
    if (await dots.isVisible()) await dots.click();
    await page.locator('#ovfSaved').click();
    const sheet = page.locator('#sheet-host [role="dialog"]');
    await expect(sheet).toBeVisible();
    await sheet.locator('.sheet-intro').click();   // nothing on the sheet is being typed in
    sites.land([message]);
    await expect(row(page, 'Priya Nair')).toBeAttached();
    await expect(sheet).toBeVisible();
    await expect(page.locator('#rows .row[aria-selected="true"]')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('client')).toBeNull();
  });

  test('…nor when they open it while the page is still asking who they are', async ({ page }) => {
    const { go } = await open(page, LINK, ctx());
    // the shell's own answer is kept back once the page is up, as on a slow line
    await page.addInitScript(() => {
      const w = window as unknown as { __hold?: Promise<void>; __let?: () => void; __asks?: number; ddsContext?: () => Promise<unknown> };
      let real: (() => Promise<unknown>) | undefined; w.__asks = 0;
      Object.defineProperty(w, 'ddsContext', { configurable: true, get: () => real && (() => { if (!w.__hold) return real!(); w.__asks!++; return w.__hold.then(() => real!()); }), set: (f) => { real = f; } });
    });
    const sites = hold(page);
    await go();
    await sites.asked;
    const dots = page.locator('header.dds-ph .dds-ph-dots');
    await expect(row(page, 'Priya Nair')).toHaveCount(0);
    await page.evaluate(() => { const w = window as unknown as { __hold: Promise<void>; __let: () => void }; w.__hold = new Promise((go) => { w.__let = go; }); });
    sites.land([other]);   // the message isn't on the list
    await expect(row(page, 'Gus Vale')).toBeAttached();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __asks: number }).__asks)).toBeGreaterThan(0);   // it is asking, to take them to the client's Inbox
    if (await dots.isVisible()) await dots.click();
    await page.locator('#ovfSaved').click();
    const sheet = page.locator('#sheet-host [role="dialog"]');
    await expect(sheet).toBeVisible();
    await sheet.locator('.sheet-intro').click();
    await page.evaluate(() => (window as unknown as { __let: () => void }).__let());
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(sheet).toBeVisible();
    expect(new URL(page.url()).searchParams.get('client')).toBeNull();
  });

  test('the business itself opens it in its own Inbox, and is never sent anywhere else', async ({ page }) => {
    const owner = ctx({ is_agency: false, edition_key: 'client', landing: '/today.html' });
    const { go } = await open(page, LINK, owner, [message]);
    await go();
    await expect(pane(page).getByLabel('Reply to Priya Nair')).toHaveValue(/^Hi Priya,/);
    // …also when the message is gone: the list, and nothing invented
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await open(page, LINK, owner, [other]);
    await page.reload();
    await expect(row(page, 'Gus Vale')).toBeVisible();
    await expect(page.locator('#rows .row[aria-selected="true"]')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');
  });

  test('somebody with two businesses is taken to the one the message was sent to', async ({ page }) => {
    const here = 'aaaaaaaa-4440-4111-8111-aaaaaaaaaaa2', biz = (site_id: string, name: string, current: boolean) => ({ site_id, name, role: 'business_owner', role_words: 'Owner', current });
    const two = [biz(here, 'Oak Street Catering', true), biz(S1, 'Oak Street Bakery', false)];
    const { go } = await open(page, LINK, ctx({ is_agency: false, edition_key: 'client', landing: '/today.html', businesses: two, business: two[0] }), [other]);
    await go();
    await expect.poll(() => { const u = new URL(page.url()); return u.pathname + u.search + u.hash; }).toBe(THERE);
  });

  test('a business owner is never told about customers’ websites, however late the answers are', async ({ page }) => {
    const { go } = await open(page, '/inbox.html#enquiries', ctx({ is_agency: false, edition_key: 'client', landing: '/today.html' }));
    // the page asks before it knows whose seat it is; the refusal comes last here
    let refuse = () => { /* set below */ };
    const last = new Promise<void>((r) => { refuse = r; });
    await page.route('**/functions/v1/presence/agency/**', async (route) => { await last; await route.fallback().catch(() => { /* the page moved on */ }); });
    const said: string[] = [];
    await page.exposeFunction('__said', (t: string) => { said.push(t); });
    await page.addInitScript(() => {
      const w = window as unknown as { __said: (t: string) => void };
      new MutationObserver(() => { const t = document.querySelector('#rows .lempty')?.textContent; if (t) w.__said(t); }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await go();
    await expect(page.locator('#rows .lempty')).toContainText('Nothing yet. When someone fills in your website’s contact form');
    await expect(pane(page)).toContainText('Nothing needs you right now');
    refuse();
    await expect(page.locator('#rows .lempty')).toContainText('Nothing yet. When someone fills in your website’s contact form');
    expect(said.filter((t) => t.includes('customers’ websites'))).toEqual([]);
  });

  test('messages from the clients’ websites that land late are offered, not called nothing', async ({ page }) => {
    const { go } = await open(page, '/inbox.html#enquiries', ctx());
    const sites = hold(page);
    await go();
    await sites.asked;
    await expect(page.locator('#rows .lempty')).toHaveText('Looking at your customers’ websites too…');
    sites.land([message]);
    await expect(row(page, 'Priya Nair')).toBeVisible();
    await expect(pane(page)).toContainText('Pick a conversation');
    await expect(pane(page)).not.toContainText('Nothing in this view');
  });
});
