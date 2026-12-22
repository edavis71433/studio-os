import { test, expect, type Locator, type Page } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 905: two notices reach their reader now (tests/presence/notice_kinds_905_test.mjs drives the server's
// half, and pins these words and links): an update that didn't go out, and emails about to-dos that couldn't be sent.
// Each line has a picture, and a press on it lands on the very box it talks about, in view, with nothing over it and
// ready to type in: from Home and from the bell, on Settings itself too. Fake names only.
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-21T20:00:00Z'); });

const n = (i: number, kind: string, headline: string, body: string, href: string) => ({ id: `aaaaaaaa-0905-4111-8111-aaaaaaaaaaa${i}`, kind, period: `x:${i}`, tier: 'needs_you', dismissible: true, headline, body, href, created_at: '2026-12-21T19:00:00Z' });
const HELD = n(1, 'update_held', '“Spring hours” didn’t go out', 'It needs a mailing address at its foot: the law asks every update for one. Add it in Settings, then send the update again.', '/settings.html#mailing');
const UNSENT = n(2, 'reminder_email_failed', 'Your to-do reminders couldn’t be emailed', 'Check the email address in Settings. The to-dos themselves are on your To-dos page.', '/settings.html#email');
const PAT = n(3, 'reminder_email_failed', 'Pat Reed’s to-do reminders couldn’t be emailed', 'Check their email address in Settings, Team. The to-dos themselves are on the To-dos page.', '/settings.html#team');
const LATE = n(4, 'update_held', '“Summer hours” didn’t go out on time', 'It’s back in your drafts, so nothing old goes out by surprise. Read it over, then send it again.', '/broadcasts.html');
const LEAD = n(5, 'lead_followup', 'A quote request is waiting for a reply', 'Sam reached out about a day ago.', '/inbox.html#enquiries');

const FEED = (...notices: unknown[]) => ({ data: { role: 'business_owner', moments: [], pending_approvals: [], client_messages: [], enquiries: [], notices } });
const SETTINGS = {
  '/identity': { data: { site_id: 's1', business_name: 'Bright Studio', email: 'hello@example.com', phone: '', service_area: 'Testville, CA' } },
  '/settings': { data: { industry_key: 'generic', mailing_address: null } },
};
const CAFE = 'cccccccc-0905-4111-8111-cccccccccccc', CAFE_LINK = `/settings.html?client=${CAFE}#mailing`;
const STUDIO = {
  ...SETTINGS,
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
    is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
    landing: '/agency.html', attention_count: 3, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null } },
  '/portal/feed': FEED(),
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
  '/agency/members': { data: [{ id: 'm1', email: 'owner@example.com', name: 'Dana Hill', role: 'owner', status: 'active' }, { id: 'm2', email: 'pat@example.com', name: 'Pat Reed', role: 'admin', status: 'active' }] },
  '/agency/portfolio': { data: [] }, '/agency/kits': { data: [] }, '/studio/customers': { data: [] },
  // as the server writes them (agency/needs_you.ts): the headline is the name, the body's first sentence what it needs
  '/agency/needs-you': { data: { rows: [
    { key: 'notice:1', kind: 'notice', name: HELD.headline, what: 'it needs a mailing address at its foot: the law asks every update for one', when: 'Today', verb: 'Open', href: HELD.href },
    { key: 'notice:2', kind: 'notice', name: UNSENT.headline, what: 'check the email address in Settings', when: 'Today', verb: 'Open', href: UNSENT.href },
    { key: 'notice:3', kind: 'notice', name: PAT.headline, what: 'check their email address in Settings, Team', when: 'Today', verb: 'Open', href: PAT.href },
  ], rest: [], more: 0, total: 3, empty_line: '', partial: false, own_site: true, snooze_ready: true, next_by_site: {}, next_by_client: {}, snoozed: [], update_notices: [],
    news: [{ id: 'n9', site_id: CAFE, name: 'Corner Cafe', kind: 'update_held', title: 'Corner Cafe: “Spring hours” didn’t go out', sub: HELD.body, link: 'Add the address', count: 1, at: '2026-12-21T19:00:00Z', tier: 'needs_you', href: CAFE_LINK }] } },
};

/** In view, with nothing drawn over it: what is drawn at its left, its middle and its right is the thing itself. */
async function clear(it: Locator) {
  await expect(it).toBeInViewport();
  await expect.poll(() => it.evaluate((el) => { const r = el.getBoundingClientRect(); return [r.x + 8, r.x + r.width / 2, r.right - 8].map((x) => el.contains(document.elementFromPoint(x, r.y + r.height / 2))); })).toEqual([true, true, true]);
}
/** And the next key typed goes in it. */
const ready = async (box: Locator) => { await expect(box).toBeFocused(); await clear(box); };
const openBell = async (page: Page) => { await page.locator('#dds-bell').click(); return page.locator('.dds-bell-pop'); };

test('Home shows both with a picture of an email, and a press lands on the box each talks about', async ({ page }) => {
  const back = { id: 'bbbbbbbb-0905-4111-8111-bbbbbbbbbbbb', subject: 'Summer hours', audience: 'contacts', status: 'draft', scheduled_at: null, sent_at: null, recipient_count: null, sent_count: 0, created_at: '2026-12-18T19:00:00Z' };
  await installApp(page, { api: { ...SETTINGS, '/portal/feed': FEED(LEAD, HELD, UNSENT, LATE), '/broadcasts': { data: { broadcasts: [back] } },
    '/broadcasts/segments': { data: { segments: [{ key: 'contacts', label: 'All contacts', description: 'Everyone saved in your contacts.', count: 3 }] } } } });
  const line = (x: { headline: string }) => page.locator('.moment.todo', { has: page.getByRole('heading', { name: x.headline, exact: true }) });
  const pictures = () => Promise.all([LEAD, HELD, UNSENT, LATE].map((x) => line(x).locator('.fico').innerHTML()));
  await page.goto('/today.html');
  await expect(line(HELD)).toContainText('It needs a mailing address at its foot');
  const [email, ...ours] = await pictures();
  expect(email).toContain('<svg');
  expect(ours).toEqual([email, email, email]);

  await line(HELD).getByRole('link').click();
  await expect(page).toHaveURL(/\/settings\.html#mailing$/);
  await ready(page.locator('#f-mail'));

  await page.goto('/today.html');
  await line(UNSENT).getByRole('link').click();
  await expect(page).toHaveURL(/\/settings\.html#email$/);
  await ready(page.locator('#f-email'));

  await page.goto('/today.html');
  await line(LATE).getByRole('link').click();
  await expect(page).toHaveURL(/\/broadcasts\.html$/);
  const draft = page.locator('.bc', { hasText: 'Summer hours' });
  await expect(draft).toContainText('Draft — not sent');
  await expect(draft.getByRole('button', { name: 'Edit draft' })).toBeVisible();
});

test('the studio’s Home and bell say them, a teammate’s opens Team, a client’s opens that client’s address', async ({ page }) => {
  await installApp(page, { api: STUDIO });
  await page.goto('/agency.html');
  const needs = page.locator('#needs');
  const held = needs.locator('.row', { hasText: '“Spring hours” didn’t go out' });
  await expect(held.locator('.av')).toHaveText('SH');   // not “H: a quoted name's first letter comes after its mark
  await expect(needs).toContainText('Your to-do reminders couldn’t be emailed');
  await needs.locator(`a[href="${PAT.href}"]`).first().click();
  await expect(page).toHaveURL(/\/settings\.html#team$/);
  await expect(page.locator('#people')).toContainText('pat@example.com');
  await clear(page.locator('#teamHead'));   // a phone's top bar covered the heading of any card a link opened

  const pop = await openBell(page);
  await expect(pop.locator('a.row', { hasText: 'Corner Cafe: “Spring hours” didn’t go out' })).toHaveAttribute('href', CAFE_LINK);
  await expect(pop.locator('a.row', { hasText: 'Corner Cafe' })).toContainText('Add the address');
  // pressed from the bell while Settings is already open: the same page, so nothing loads again, and the bell gets out of the way
  await pop.locator(`a.row[href="${HELD.href}"]`).click();
  await expect(page).toHaveURL(/\/settings\.html#mailing$/);
  await expect(pop).toBeHidden();
  await ready(page.locator('#f-mail'));
});

test('a client’s line lands on that client’s own address, in their Settings', async ({ page }) => {
  await installApp(page, { api: { ...STUDIO, '/portal/context': { data: { ...STUDIO['/portal/context'].data, scope: { site_id: CAFE, name: 'Corner Cafe' } } } } });
  await page.goto(CAFE_LINK);
  await ready(page.locator('#f-mail'));
});
