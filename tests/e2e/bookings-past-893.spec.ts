import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, animationsDone, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Builder item 893: Home asked "Did Dana's appointment happen?" and nothing in the app took an answer: Bookings listed
// only what was to come, and the card's one button was Done, which put the question away and left the booking Confirmed
// for good. "Past appointments" is under the upcoming ones now, a page at a time, each with They came and No-show, and
// both Homes have the same two in place of Done. The server's half is held by tests/presence/bookings_past_893_test.mjs;
// the stand-in below answers as it does. Every name and address is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)

type Row = Record<string, unknown> & { id: string; status: string };
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(status < 400 ? { data } : data) });
const idOf = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const SETTINGS = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: true, calendar: { on: false }, review_asks: false, reminder_hours: 24, reminder_text: '' };
const VISIT = { id: 't1', name: 'Yard check-up visit', duration_min: 60, price_cents: 6500, price_text: '$65', active: true, pay_url: '', pay_host: '', deposit_cents: 2000, deposit_refund_hours: 24, deposit_text: '$20', deposit_rule: '' };
const NEXT = { id: 'u1', type_name: 'Yard check-up visit', slot_start: daysFrom(PINNED_NOW, 3), slot_start_local: daysFrom(PINNED_NOW, 3).slice(0, 16), duration_min: 60, timezone: 'America/Los_Angeles', customer_name: 'Lee Park', customer_email: 'lee@customer.example', customer_phone: '', status: 'confirmed', note: '', deposit_text: '' };
/** A booking `days` ago: the nth of them. */
const past = (n: number, days: number, over: Record<string, unknown> = {}): Row => {
  const at = daysFrom(PINNED_NOW, -days);
  return { id: idOf(n), type_name: 'Yard check-up visit', slot_start: at, slot_start_local: at.slice(0, 16), duration_min: 60, timezone: 'America/Los_Angeles', customer_name: `Customer ${n}`, customer_email: `c${n}@customer.example`, customer_phone: '', status: 'confirmed', note: '', deposit_text: '', ...over };
};
const editor = (settings: Record<string, unknown> = {}, upcoming: unknown[] = [NEXT]) => ({
  '/portal/context': CTX,
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Maple Lane Gardens', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/bookings/settings': { data: { ...SETTINGS, ...settings } },
  '/bookings/types': { data: { types: [VISIT] } },
  '/bookings/appointments': { data: { appointments: upcoming, scope: 'upcoming', pending: 0 } },
});

/** What the server answers for past bookings: a page of the list, and how one went (routes/booking.ts handleBookingMark). */
type Sent = { id: string; how: string; was: string; scope: string };
async function bookings(page: Page, rows: Row[], opts: { size?: number; before?: (route: Route, sent: Sent) => Promise<boolean> | boolean; list?: (route: Route) => Promise<boolean> | boolean } = {}) {
  const sent: Sent[] = [], reads: string[] = [];
  await page.route(/\/functions\/v1\/presence\/bookings\/appointments(\/[^?]+)?(\?.*)?$/, async (route: Route) => {
    const url = new URL(route.request().url()), m = /appointments\/([^/]+)\/(complete|no_show)$/.exec(url.pathname);
    if (route.request().method() === 'POST' && m) {
      const one: Sent = { id: m[1], how: m[2], was: String((route.request().postDataJSON() || {}).was || ''), scope: route.request().headers()['x-dds-scope-site'] || '' };
      sent.push(one);
      if (opts.before && await opts.before(route, one)) return;
      const a = rows.find((r) => r.id === one.id), to = one.how === 'complete' ? 'completed' : 'no_show';
      if (!a) return route.fulfill(json({ error: 'not_found', message: 'That booking isn’t on this site.' }, 404));
      if (a.status === 'canceled') return route.fulfill(json({ error: 'canceled', message: 'This booking was canceled, so there is nothing to mark.', data: { appointment: a } }, 409));
      if (a.status !== to && a.status !== one.was && !(/confirmed|pending/.test(a.status) && /confirmed|pending/.test(one.was))) return route.fulfill(json({ error: 'changed', message: `This one is already marked ${a.status === 'no_show' ? 'No-show. Press They came' : 'They came. Press No-show'} again to change it.`, data: { appointment: a } }, 409));
      a.status = to;
      const money = /deposit/.test(String(a.deposit_text));
      if (money) a.deposit_text = to === 'no_show' ? '$20 deposit kept' : '$20 deposit paid';
      return route.fulfill(json({ ok: true, status: to, appointment: { ...a }, message: `Saved: ${a.customer_name} ${to === 'completed' ? 'came' : 'didn’t come'}.${money && to === 'no_show' ? ' Their $20 deposit is kept.' : ''}` }));
    }
    if (route.request().method() !== 'GET' || url.searchParams.get('scope') !== 'past') return route.fallback();
    reads.push(url.searchParams.get('from') || '');
    if (opts.list && await opts.list(route)) return;
    const size = opts.size || 20, from = Number(url.searchParams.get('from') || 0), some = rows.slice(from, from + size);
    return route.fulfill(json({ appointments: some, scope: 'past', next: from + size < rows.length ? String(from + size) : '' }));
  });
  return { sent, reads };
}
const card = (page: Page) => page.locator('#bkPast');
const row = (page: Page, name: string) => card(page).locator('li').filter({ hasText: name });
const came = (page: Page, name: string) => row(page, name).getByRole('button', { name: /^They came: / });
const noShow = (page: Page, name: string) => row(page, name).getByRole('button', { name: /^No-show: / });
const toast = (page: Page) => page.locator('.dds-toast').last();
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const isDesktop = () => test.info().project.name === 'desktop-chromium';

test.describe('Past appointments on Bookings (builder item 893)', () => {
  test('the ones that have been are under the upcoming ones, newest first, a page at a time, each saying how it stands', async ({ page }) => {
    await installApp(page, { api: editor() as never });
    const { reads } = await bookings(page, [
      past(1, 1), past(2, 2, { status: 'completed' }), past(3, 3, { status: 'no_show', deposit_text: '$20 deposit kept' }),
      past(4, 4, { status: 'pending', customer_email: '' }), past(5, 5, { status: 'canceled', deposit_text: '$20 deposit refunded' }), past(6, 400, { status: 'completed' }),
    ], { size: 5 });
    await page.goto('/presence.html#bookings');
    await expect(card(page).getByRole('heading', { name: 'Past appointments' })).toBeVisible();
    // under the upcoming ones
    const upcoming = page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' });
    expect((await card(page).boundingBox())!.y).toBeGreaterThan((await upcoming.boundingBox())!.y);
    await expect(card(page).locator('li')).toHaveCount(5);
    await expect(row(page, 'Customer 1')).toContainText('Sat, Nov 21 · 6:00 PM · Yard check-up visit');
    // each has both answers, the one that was given pressed in
    await expect(came(page, 'Customer 1')).toHaveAttribute('aria-pressed', 'false');
    await expect(noShow(page, 'Customer 1')).toHaveAttribute('aria-pressed', 'false');
    await expect(came(page, 'Customer 2')).toHaveAttribute('aria-pressed', 'true');
    await expect(noShow(page, 'Customer 2')).toHaveAttribute('aria-pressed', 'false');
    await expect(noShow(page, 'Customer 3')).toHaveAttribute('aria-pressed', 'true');
    await expect(row(page, 'Customer 3')).toContainText('$20 deposit kept');
    // one nobody confirmed can still be answered, and promises no email; a canceled one asks nothing
    await expect(row(page, 'Customer 4')).toContainText('Never confirmed');
    await expect(came(page, 'Customer 4')).toBeVisible();
    await expect(row(page, 'Customer 4')).not.toContainText('No email address');
    await expect(row(page, 'Customer 5')).toContainText('Canceled');
    await expect(row(page, 'Customer 5')).toContainText('$20 deposit refunded');
    await expect(row(page, 'Customer 5').getByRole('button')).toHaveCount(0);
    // the names say who and when, so one row's buttons aren't another's
    await expect(came(page, 'Customer 1')).toHaveAccessibleName('They came: Customer 1, Yard check-up visit, Sat, Nov 21 · 6:00 PM');
    // older ones come under it, the keyboard on the first of them; another year's says its year
    const more = card(page).getByRole('button', { name: 'Show older' });
    await more.click();
    await expect(card(page).locator('li')).toHaveCount(6);
    await expect(row(page, 'Customer 6')).toBeFocused();
    await expect(row(page, 'Customer 6')).toContainText('Oct 18, 2025');
    await expect(more).toBeHidden();
    expect(reads).toEqual(['', '5']);
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
  });

  test('They came and No-show save in their place: nothing is drawn again, nothing moves, and the keyboard stays', async ({ page }) => {
    await installApp(page, { api: editor() as never });
    const { sent, reads } = await bookings(page, [past(1, 1), past(2, 2, { deposit_text: '$20 deposit paid' }), past(3, 3)]);
    await page.goto('/presence.html#bookings');
    await expect(card(page).locator('li')).toHaveCount(3);
    await animationsDone(page);
    const b = noShow(page, 'Customer 2');
    await b.scrollIntoViewIfNeeded();
    const upcoming = page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' });
    await upcoming.evaluate((e) => e.setAttribute('data-same', '1'));
    const at = await b.boundingBox();
    await b.focus();
    await page.keyboard.press('Enter');
    await expect(toast(page)).toContainText('Saved: Customer 2 didn’t come. Their $20 deposit is kept.');
    await expect(toast(page)).toHaveAttribute('role', 'status');   // read out
    await expect(b).toHaveAttribute('aria-pressed', 'true');
    await expect(b).toBeFocused();
    await expect(row(page, 'Customer 2')).toContainText('$20 deposit kept');
    // pressed by mistake: the other one changes it, and the deposit's words go back
    await came(page, 'Customer 2').focus();
    await page.keyboard.press('Enter');
    await expect(toast(page)).toContainText('Saved: Customer 2 came.');
    await expect(came(page, 'Customer 2')).toHaveAttribute('aria-pressed', 'true');
    await expect(came(page, 'Customer 2')).toBeFocused();
    await expect(b).toHaveAttribute('aria-pressed', 'false');
    await expect(row(page, 'Customer 2')).toContainText('$20 deposit paid');
    // what it says already isn't sent again
    await page.keyboard.press('Enter');
    expect(sent.map((s) => [s.id, s.how, s.was])).toEqual([[idOf(2), 'no_show', 'confirmed'], [idOf(2), 'complete', 'no_show']]);
    // the page is the one that was there: same cards, same place, the list read once
    await expect(upcoming).toHaveAttribute('data-same', '1');
    expect(await b.boundingBox()).toEqual(at);
    expect(reads).toEqual(['']);
  });

  test('a double press is one answer, a lost answer is asked again, and a refusal shows what is true', async ({ page }) => {
    let lose = 1, fail = 0;
    const rows = [past(1, 1), past(2, 2), past(3, 3), past(4, 4)];
    await installApp(page, { api: editor() as never });
    const { sent } = await bookings(page, rows, { before: async (route, one) => {
      if (one.id === idOf(1)) await new Promise((r) => setTimeout(r, 250));
      if (one.id === idOf(2) && lose-- > 0) { rows[1].status = 'no_show'; await route.abort('connectionreset'); return true; }   // it landed; its answer didn't
      if (one.id === idOf(4) && fail++ === 0) { await route.fulfill(json({ error: 'try_again', message: 'That didn’t save, so the booking is as it was. Try again in a moment.' }, 502)); return true; }
      return false;
    } });
    await page.goto('/presence.html#bookings');
    await came(page, 'Customer 1').dblclick();
    await expect(came(page, 'Customer 1')).toHaveAttribute('aria-pressed', 'true');
    expect(sent.filter((s) => s.id === idOf(1))).toHaveLength(1);
    // no answer at all: the same press goes once more, and the row says what is so
    await noShow(page, 'Customer 2').click();
    await expect(noShow(page, 'Customer 2')).toHaveAttribute('aria-pressed', 'true');
    await expect(toast(page)).toContainText('Saved: Customer 2 didn’t come.');
    expect(sent.filter((s) => s.id === idOf(2)).map((s) => s.how)).toEqual(['no_show', 'no_show']);
    // someone else marked it a moment ago: the row says theirs, and the next press is a change on purpose
    rows[2].status = 'no_show';
    await came(page, 'Customer 3').click();
    await expect(toast(page)).toContainText('This one is already marked No-show. Press They came again to change it.');
    await expect(noShow(page, 'Customer 3')).toHaveAttribute('aria-pressed', 'true');
    await came(page, 'Customer 3').click();
    await expect(came(page, 'Customer 3')).toHaveAttribute('aria-pressed', 'true');
    expect(sent.filter((s) => s.id === idOf(3)).map((s) => s.was)).toEqual(['confirmed', 'no_show']);
    // it didn't save: said, and the row is as it was
    await came(page, 'Customer 4').click();
    await expect(toast(page)).toContainText('That didn’t save, so the booking is as it was. Try again in a moment.');
    await expect(came(page, 'Customer 4')).toHaveAttribute('aria-pressed', 'false');
    // canceled meanwhile: the row becomes a canceled one, with the keyboard still on it
    rows[3].status = 'canceled';
    await noShow(page, 'Customer 4').focus();
    await page.keyboard.press('Enter');
    await expect(toast(page)).toContainText('This booking was canceled, so there is nothing to mark.');
    await expect(row(page, 'Customer 4').getByRole('button')).toHaveCount(0);
    await expect(row(page, 'Customer 4')).toContainText('Canceled');
    await expect(row(page, 'Customer 4')).toBeFocused();
  });

  test('a list that can’t be read says so, never that there is nothing, and an empty one says what will be there', async ({ page }) => {
    let down = true;
    await installApp(page, { api: editor() as never });
    await bookings(page, [past(1, 1)], { list: async (route) => { if (!down) return false; await route.fulfill(json({ error: 'try_again', message: 'We couldn’t read your past appointments just now. Try again in a moment.' }, 502)); return true; } });
    await page.goto('/presence.html#bookings');
    await expect(card(page)).toContainText('We couldn’t read your past appointments just now. Try again in a moment.');
    await expect(card(page)).not.toContainText('None yet');
    down = false;
    await card(page).getByRole('button', { name: 'Try again' }).click();
    await expect(card(page).locator('li')).toHaveCount(1);
    await expect(card(page)).not.toContainText('We couldn’t read');
    await expect(row(page, 'Customer 1')).toBeFocused();
    // a server from before this answers the upcoming list whatever is asked: that isn't the past
    await page.unroute(/\/functions\/v1\/presence\/bookings\/appointments(\/[^?]+)?(\?.*)?$/);
    await page.reload();
    await expect(card(page)).toContainText('We couldn’t read your past appointments just now.');
    await expect(card(page).locator('li')).toHaveCount(0);
    await bookings(page, []);
    await page.reload();
    await expect(card(page)).toContainText('None yet. Once a booking’s time has come, say here how it went.');
  });

  test('says when a customer is asked for a review whatever the answer, and follows that switch', async ({ page }) => {
    await installApp(page, { api: { ...editor({ review_asks: true }), 'PUT /bookings/settings': { data: { ok: true } } } as never });
    await bookings(page, [past(1, 1)]);
    await page.goto('/presence.html#bookings');
    const line = card(page).getByText('each customer is asked for a review the day after, unless you press No-show first');
    await expect(line).toBeVisible();
    await expect(card(page)).toContainText('Nothing is sent to the customer');
    await page.getByRole('switch', { name: 'Ask for a review the day after a booking' }).click();
    await expect(line).toBeHidden();
  });

  test('fits a finger, and reads in light and dark', async ({ page }) => {
    await installApp(page, { api: editor({ review_asks: true }) as never });
    await bookings(page, [past(1, 1, { customer_name: 'Alexandria Montgomery-Featherstone' }), past(2, 2, { status: 'completed' }), past(3, 3, { status: 'no_show', deposit_text: '$20 deposit kept' }), past(4, 4, { status: 'canceled' }), past(5, 5, { status: 'pending' })], { size: 4 });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/presence.html#bookings-past');
      await expect(card(page).locator('li')).toHaveCount(4);
      await expect(card(page)).toBeFocused();   // where Home's question goes
      await expect(card(page)).toBeInViewport();
      for (const b of await card(page).getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await noSideways(page)).toBeLessThanOrEqual(0);
      await animationsDone(page);
      if (!isDesktop()) continue;
      const r = await new AxeBuilder({ page }).include('#bkPast').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(r.violations.map((v) => `${scheme}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    }
  });
});

// ── The same two on Home, in place of Done ──
const asks = (n: number, who: string) => ({ id: `cccccccc-0000-4000-8000-${String(n).padStart(12, '0')}`, kind: 'booking_followup', period: `noshow:${idOf(n)}`, dismissible: true, headline: `Did ${who}'s appointment happen?`, body: 'Yard check-up visit on Saturday, Nov 21 at 9:00 AM. Press They came or No-show. Nothing is sent to them.', href: '/presence.html#bookings-past' });
const OTHER = { id: 'dddddddd-0000-4000-8000-000000000001', kind: 'review_reply', period: 'r1', dismissible: true, headline: 'A review is waiting', body: 'It came in on Friday.', href: '/presence.html#reviews' };
const feed = (notices: unknown[]) => ({ '/portal/context': { data: { ...CTX.data, attention_count: notices.length } }, '/portal/feed': { data: { role: 'business_owner', moments: [], pending_approvals: [], last_published: null, notices } }, '/moments': { data: [] } });
const homeRow = (page: Page, who: string) => page.locator('#needs-you .moment.todo').filter({ hasText: `Did ${who}'s appointment happen?` });

test.describe('How it went, on Home (builder item 893)', () => {
  test('the question has its two answers and no Done; the row leaves once it has saved, and the keyboard goes on', async ({ page }) => {
    await installApp(page, { api: feed([asks(1, 'Customer 1'), OTHER, asks(2, 'Customer 2')]) as never });
    const { sent } = await bookings(page, [past(1, 1), past(2, 1)]);
    await page.goto('/today.html');
    const one = homeRow(page, 'Customer 1');
    await expect(one.getByRole('button')).toHaveText(['They came', 'No-show']);
    await expect(one).not.toContainText('Take care of it');
    await expect(one.getByRole('link')).toHaveAttribute('href', '/presence.html#bookings-past');
    await expect(page.locator('#sub')).toContainText('3 things need you');
    for (const b of await one.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
    await one.getByRole('button', { name: 'They came: Did Customer 1\'s appointment happen?' }).focus();
    await page.keyboard.press('Enter');
    await expect(toast(page)).toContainText('Saved: Customer 1 came.');
    await expect(one).toHaveCount(0);
    await expect(page.locator('#sub')).toContainText('2 things need you');
    await expect(page.locator('#needs-you .moment.todo').first().getByRole('link')).toBeFocused();   // the next row's words, so a second Enter answers nothing
    // Done, on the next row, goes on the same way; the last answer leaves Home saying nothing is waiting
    await page.route('**/functions/v1/presence/commerce/notices/dismiss', (route) => route.fulfill(json({ dismissed: true })));
    await page.locator('#needs-you').getByRole('button', { name: /^Done/ }).focus();
    await page.keyboard.press('Enter');
    await expect(homeRow(page, 'Customer 2').getByRole('link')).toBeFocused();
    await homeRow(page, 'Customer 2').getByRole('button', { name: /^No-show/ }).click();
    await expect(toast(page)).toContainText('Saved: Customer 2 didn’t come.');
    await expect(page.locator('#needs-you')).toHaveCount(0);
    await expect(page.locator('#sub')).toContainText('nothing needs you today');
    await expect(page.locator('#sub')).toBeFocused();
    await expect(page.locator('#calm-rest')).toHaveText('Everything looks good.Nothing else is waiting. Anything new lands here first.');
    expect(sent.map((s) => [s.id, s.how, s.was, s.scope])).toEqual([[idOf(1), 'complete', 'confirmed', ''], [idOf(2), 'no_show', 'confirmed', '']]);
  });

  test('someone answered first, the booking was canceled, or it didn’t save: each is said, and the row is right', async ({ page }) => {
    const rows = [past(1, 1, { status: 'no_show' }), past(2, 1, { status: 'canceled' }), past(3, 1)];
    let fail = 1;
    await installApp(page, { api: { ...feed([asks(1, 'Customer 1'), asks(2, 'Customer 2'), asks(3, 'Customer 3')]), '/portal/context': { data: { ...CTX.data, attention_count: 5 } } } as never });
    const { sent } = await bookings(page, rows, { before: async (route, one) => { if (one.id !== idOf(3) || fail-- <= 0) return false; await route.fulfill(json({ error: 'try_again', message: 'That didn’t save, so the booking is as it was. Try again in a moment.' }, 502)); return true; } });
    await page.goto('/today.html');
    await homeRow(page, 'Customer 1').getByRole('button', { name: /^They came/ }).click();
    await expect(toast(page)).toContainText('This one is already marked No-show. Press They came again to change it.');
    await homeRow(page, 'Customer 1').getByRole('button', { name: /^They came/ }).click();
    await expect(homeRow(page, 'Customer 1')).toHaveCount(0);
    expect(sent.map((s) => s.was)).toEqual(['confirmed', 'no_show']);
    await homeRow(page, 'Customer 2').getByRole('button', { name: /^No-show/ }).click();
    await expect(toast(page)).toContainText('This booking was canceled, so there is nothing to mark.');
    await expect(homeRow(page, 'Customer 2')).toHaveCount(0);
    const last = homeRow(page, 'Customer 3').getByRole('button', { name: /^They came/ });
    await last.click();
    await expect(toast(page)).toContainText('That didn’t save, so the booking is as it was. Try again in a moment.');
    await expect(last).toBeVisible();
    await last.click();
    // two things the bell counts have no row here: the list ends with where they are, not with "all clear"
    await expect(page.locator('#needs-you .moment.todo')).toHaveCount(1);
    await expect(page.locator('#needs-you')).toContainText('2 things need you');
    await expect(page.locator('#needs-you').getByRole('link')).toHaveAttribute('href', '/inbox.html');
  });

  test('a studio inside a client’s site answers for that site, and the words keep to it', async ({ page }) => {
    const ctx = { data: { ...CTX.data, is_agency: true, scope: { site_id: SITE, site_name: 'Maple Lane Gardens' }, attention_count: 1 } };
    await installApp(page, { api: { ...feed([asks(1, 'Customer 1')]), '/portal/context': ctx } as never });
    const { sent } = await bookings(page, [past(1, 1)]);
    await page.goto(`/today.html?client=${SITE}`);
    await expect(homeRow(page, 'Customer 1').getByRole('link')).toHaveAttribute('href', `/presence.html?client=${SITE}#bookings-past`);
    await homeRow(page, 'Customer 1').getByRole('button', { name: /^They came/ }).click();
    await expect(homeRow(page, 'Customer 1')).toHaveCount(0);
    expect(sent.map((s) => [s.how, s.scope])).toEqual([['complete', SITE]]);
  });

  const NEEDS = (n: number) => ({ data: { rows: Array.from({ length: n }, (_, i) => ({ key: `notice:cccccccc-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, kind: 'notice', site_id: null, client_id: null, name: `Did Customer ${i + 1}'s appointment happen?`, what: 'yard check-up visit on Saturday, Nov 21 at 9:00 AM', when: '', verb: 'Open', href: '/presence.html#bookings-past', booking: idOf(i + 1) })),
    more: 0, rest: [], total: n, empty_line: 'All quiet.', partial: false, own_site: true, snooze_ready: true, snoozed: [], old: { count: 0, items: [] }, next_by_site: {}, next_by_client: {} } });
  const STUDIO = { '/portal/context': { data: { ...CTX.data, is_agency: true, landing: '/agency.html', nav: STUDIO_LEVEL_NAV } }, '/agency/portfolio': { data: [] }, '/studio/customers': { data: [] }, '/sales/deals': { data: [] }, '/sales/receivables': { data: { items: [], total_cents: 0 } } };
  const need = (page: Page, n: number) => page.locator(`#needs [data-need="notice:cccccccc-0000-4000-8000-${String(n).padStart(12, '0')}"]`);

  test('the studio’s own Home has the same two', async ({ page }) => {
    await installApp(page, { api: { ...STUDIO, '/agency/needs-you': NEEDS(3) } as never });
    const rows = [past(1, 1), past(2, 1, { status: 'completed' }), past(3, 1, { status: 'canceled' })];
    const { sent } = await bookings(page, rows);
    await page.goto('/agency.html');
    const one = need(page, 1);
    await expect(one.locator('[data-went]')).toHaveText(['They came', 'No-show']);
    await expect(one).toContainText('Yard check-up visit on Saturday, Nov 21 at 9:00 AM');
    await expect(one.getByRole('button', { name: /^Done/ })).toHaveCount(0);
    await expect(one.getByRole('link', { name: 'Did Customer 1\'s appointment happen?' })).toHaveAttribute('href', '/presence.html#bookings-past');
    for (const b of await one.locator('[data-went]').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
    await one.getByRole('button', { name: /^They came/ }).focus();
    await page.keyboard.press('Enter');
    await expect(toast(page)).toContainText('Saved: Customer 1 came.');
    await expect(one).toHaveCount(0);
    await expect(need(page, 2).getByRole('link')).toBeFocused();
    await expect(page.locator('#qt-needs')).toHaveText('Needs you 2');
    // answered already by someone else: said, and the next press changes it
    await need(page, 2).getByRole('button', { name: /^No-show/ }).click();
    await expect(toast(page)).toContainText('This one is already marked They came. Press No-show again to change it.');
    await need(page, 2).getByRole('button', { name: /^No-show/ }).click();
    await expect(need(page, 2)).toHaveCount(0);
    await need(page, 3).getByRole('button', { name: /^They came/ }).click();
    await expect(toast(page)).toContainText('This booking was canceled, so there is nothing to mark.');
    await expect(page.locator('#needsEmpty')).toContainText('Nothing needs you');
    expect(sent.map((s) => [s.id, s.how, s.was])).toEqual([[idOf(1), 'complete', 'confirmed'], [idOf(2), 'no_show', 'confirmed'], [idOf(2), 'no_show', 'completed'], [idOf(3), 'complete', 'confirmed']]);
  });

  test('Go through them asks the same, one at a time', async ({ page }) => {
    await installApp(page, { api: { ...STUDIO, '/agency/needs-you': NEEDS(2) } as never });
    const { sent } = await bookings(page, [past(1, 1), past(2, 1)]);
    await page.goto('/agency.html');
    await page.locator('#goThrough').click();
    const f = page.locator('#focusDlg');
    await expect(f.locator('.facts').getByRole('button')).toHaveText(['They came', 'No-show']);
    await expect(f.locator('.facts').getByRole('link')).toHaveCount(0);
    await expect(f.locator('.fswipe')).toHaveText('Swipe left to skip');   // a swipe never answers for a customer
    await f.getByRole('button', { name: 'No-show' }).click();
    await expect(f.locator('#fcount')).toHaveText('Needs you · 1 of 1');
    await f.getByRole('button', { name: 'They came' }).click();
    await expect(f).toContainText('2 things off your plate');
    expect(sent.map((s) => [s.id, s.how])).toEqual([[idOf(1), 'no_show'], [idOf(2), 'complete']]);
  });

  test('both Homes read in light and dark', async ({ page }) => {
    test.skip(!isDesktop(), 'axe once, on a computer');
    await installApp(page, { api: { ...feed([asks(1, 'Customer 1'), asks(2, 'Customer 2')]), '/agency/needs-you': NEEDS(2) } as never });
    await bookings(page, [past(1, 1), past(2, 1)]);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/today.html');
      await expect(homeRow(page, 'Customer 1')).toBeVisible();
      await animationsDone(page);
      const r = await new AxeBuilder({ page }).include('#needs-you').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(r.violations.map((v) => `Home, ${scheme}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    }
    await installApp(page, { api: { ...STUDIO, '/agency/needs-you': NEEDS(2) } as never });
    await bookings(page, [past(1, 1), past(2, 1)]);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/agency.html');
      await expect(need(page, 1)).toBeVisible();
      await animationsDone(page);
      const r = await new AxeBuilder({ page }).include('#needs').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(r.violations.map((v) => `Studio Home, ${scheme}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    }
  });
});
