import { test, expect, type Route, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV, CLIENT_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Builder item 794 (reports/data-requests-2026-12-19.md, option A): a person's data, from their record
// and from Settings. On a person's Details, "Their data" downloads one zip of what is kept about them and
// erases them; the studio inside a client reaches that client's own customer, on the client's site; in
// Settings someone with no record is found by their email, downloaded or erased, and every erase is
// listed, dated, with Erase again after a restore. person_data_794_test.mjs covers the server. Fake names only.

const NOW = '2026-12-20T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const ZIP = { status: 200, contentType: 'application/zip', headers: { 'access-control-expose-headers': 'Content-Disposition, X-DDS-Maybe-Notes, X-DDS-Maybe-Prospects', 'x-dds-maybe-notes': '1', 'x-dds-maybe-prospects': '2', 'content-disposition': 'attachment; filename="what-we-keep-jordan-ellis-2026-12-20.zip"' }, body: 'PK\u0003\u0004 stand-in' };
const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const CLIENT_SITE = 'cccccccc-1111-4111-8111-cccccccccccc';
const TM = '99999999-2121-4121-8121-999999999999';
const RECORD = (personSite?: string) => ({ data: {
  identity: { contact_id: CID, deal_id: null, client_id: null, customer_site_id: null, project_id: null, ...(personSite ? { person_site: personSite } : {}) },
  header: { name: 'Jordan Ellis', company: '', email: 'jordan.ellis@example.com', phone: '', status: 'contact' },
  highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: CID },
} });
const TN = 'dddddddd-2222-4222-8222-dddddddddddd';
const DETAIL = { data: { contact: { id: CID, name: 'Jordan Ellis', email: 'jordan.ellis@example.com', phone: '', custom: {} }, custom_fields: [], deals: [], timeline: [], last_contacted_at: null } };
const PLAN = { data: { name: 'Jordan Ellis', email: 'jordan.ellis@example.com', has_record: true, nothing: false, confirm_with: 'email',
  going_notes: [{ id: 'eeeeeeee-3333-4333-8333-eeeeeeeeeeee', day: '2026-12-01', customer: 'Oak Bakery', note: 'Jordan is <b>late</b> paying again' }], time_maybe: 2, time_words: true,
  goes: ['Jordan Ellis, jordan.ellis@example.com: their record here, with everything written on it', '2 messages they sent, with their files', '1 newsletter sent to them, the record of it', 'The notices in your bell about what they sent'],
  kept: ['If they unsubscribed, their email stays on the do-not-email list, so they are never emailed again', 'Copies in the daily backups go by themselves within 35 days'],
  maybe: { testimonials: [{ id: TM, author: 'Jordan Ellis', quote: 'Great work on the kitchen', shown: true }], google: [], time: [{ id: TN, day: '2026-12-02', customer: 'Pine Cafe', note: 'Call with Mrs. Ellis' }, { id: 'eeeeeeee-2222-4222-8222-eeeeeeeeeeee', day: '2026-12-03', customer: '', note: 'Ellis Street sign' }] } } };
const STUDIO_IN_CLIENT = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all', 'delete', 'export'],
  landing: '/agency.html', attention_count: 0, nav: CLIENT_NAV, plan_key: 'presence', upsell: null, scope: { site_id: CLIENT_SITE, name: 'Larkspur Kitchen' },
} };
const STAFF_CTX = { data: {
  site_role: 'business_staff', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['view_all', 'edit', 'approve', 'publish', 'connect', 'export', 'comment'],
  landing: '/today.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const presence = (path: string) => new RegExp(`/functions/v1/presence${path.replace(/[?]/g, '\\?')}`);
const scopeOf = (route: Route) => route.request().headers()['x-dds-scope-site'] || '';

test.describe('Their data, on a person’s record (builder item 794)', () => {
  test('Download what we keep saves one zip; Erase this person says what goes, offers the ticks and erases with their email', async ({ page }, testInfo) => {
    const posts: unknown[] = [];
    const copies: string[] = [], again: unknown[] = [], OLD_DINER = '99999999-8711-4871-8871-999999999999';
    await installApp(page, { api: { '/crm/record': RECORD(), ['/sales/contacts/' + CID]: DETAIL } as never });
    await page.route(presence('/people/find$'), (route: Route) => route.fulfill(json(200, { data: { ...PLAN.data, maybe: { ...PLAN.data.maybe, prospects: [{ id: OLD_DINER, name: 'Old Diner', phone: '(818) 555-0101', why: 'its website matches their email address' }, { id: TN, name: 'Harbor Fish', phone: '', why: 'its notes have their address' }] } } })));
    await page.route(presence('/people/data$'), (route: Route) => { again.push(route.request().postDataJSON()); return route.fulfill({ ...ZIP, headers: { ...ZIP.headers, 'x-dds-maybe-prospects': '0' } }); });
    await page.route(presence(`/people/data?contact=${CID}$`), (route: Route) => { copies.push(scopeOf(route)); return route.fulfill(ZIP); });
    await page.route(presence(`/sales/contacts/${CID}/erase$`), (route: Route) => {
      if (route.request().method() === 'GET') return route.fulfill(json(200, PLAN));
      posts.push(route.request().postDataJSON());
      return route.fulfill(json(200, { data: { ok: true, erased: true, counts: { enquiries: 2 }, publish: true } }));
    });
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    const card = page.locator('#theirData');
    await expect(card.getByRole('heading', { name: 'Their data' })).toBeVisible();
    await expect(card).toContainText('If they ask what you keep about them, download it all in one file.');
    const wantsFile = testInfo.project.name === 'desktop-chromium' ? page.waitForEvent('download') : null;
    await card.getByRole('button', { name: 'Download what we keep' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Downloaded. The zip is in your Downloads folder' }).first()).toBeVisible();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: '1 note on time logged may be about them and isn’t in it. Erase this person lists it before anything goes. 2 businesses on your Prospects list may be theirs and aren’t in it. Tick the ones that are and download again.' }).first()).toBeVisible();   // sales item 199, builder item 871
    // review 2 of Prospects, 2: they are offered to tick here, and the ticked one is in the next download
    const theirs = page.getByRole('dialog', { name: 'Is one of these theirs too?' });
    await expect(theirs.getByRole('checkbox')).toHaveCount(2);
    const at = (await theirs.boundingBox())!, wide = page.viewportSize()!.width;
    expect(Math.abs(at.x + at.width / 2 - wide / 2)).toBeLessThan(12);   // in the middle, not the corner
    for (const b of await theirs.getByRole('checkbox').all()) await expect(b).not.toBeChecked();
    await theirs.getByRole('button', { name: 'Download again' }).click();
    await expect(theirs).toContainText('Tick the ones that are theirs first.');
    await theirs.getByRole('checkbox', { name: 'Old Diner, (818) 555-0101: its website matches their email address' }).check();
    await theirs.getByRole('button', { name: 'Download again' }).click();
    await expect(theirs).toHaveCount(0);
    await expect.poll(() => again).toEqual([{ contact: CID, also: [`p:${OLD_DINER}`] }]);
    if (wantsFile) expect((await wantsFile).suggestedFilename()).toBe('what-we-keep-jordan-ellis-2026-12-20.zip');
    expect(copies).toEqual(['']);   // the studio's own book: no client named
    await card.getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Erase Jordan Ellis for good?' });
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('ul').first().locator('li')).toHaveText(PLAN.data.goes);
    // the second read of sales item 199: nobody wipes a note they haven't read
    await expect(dlg.getByRole('list', { name: 'Notes on time logged that go' }).getByRole('listitem')).toHaveText(['Dec 1, 2026, Oak Bakery: “Jordan is <b>late</b> paying again”']);
    await expect(dlg.locator('ul').nth(2).locator('li')).toHaveText(PLAN.data.kept);
    const tick = dlg.getByRole('checkbox', { name: /Testimonial by Jordan Ellis: “Great work on the kitchen”, shown on your website/ });
    await expect(tick).not.toBeChecked();
    await tick.check();
    // sales item 199: a note on time logged that may be about them is shown whole, unticked, for a person to choose
    const mayBe = dlg.getByRole('group', { name: /Notes on time logged that may be about them/ });
    await expect(mayBe.getByRole('checkbox')).toHaveCount(2);
    for (const b of await mayBe.getByRole('checkbox').all()) await expect(b).not.toBeChecked();
    await mayBe.getByRole('checkbox', { name: 'Dec 2, 2026, Pine Cafe: “Call with Mrs. Ellis”' }).check();
    await dlg.getByLabel('Type their email address to confirm').fill('jordan.ellis@example.com');
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Jordan Ellis is erased. Their review stays on your live website until you publish it again.' }).first()).toBeVisible();
    expect(posts).toEqual([{ confirm: 'jordan.ellis@example.com', also: [`t:${TM}`, `n:${TN}`] }]);
    await page.waitForURL(/\/contacts\.html$/);
  });

  test('inside a client, that client’s own customer opens on the client’s site: details, download and erase all go there', async ({ page }) => {
    const seen: Record<string, string[]> = { detail: [], copy: [], erase: [] };
    await installApp(page, { api: { '/portal/context': STUDIO_IN_CLIENT, '/crm/record': RECORD('client') } as never });
    await page.route(presence(`/sales/contacts/${CID}$`), (route: Route) => { seen.detail.push(scopeOf(route)); return route.fulfill(json(200, DETAIL)); });
    await page.route(presence(`/people/data?contact=${CID}$`), (route: Route) => { seen.copy.push(scopeOf(route)); return route.fulfill({ ...ZIP, headers: { ...ZIP.headers, 'x-dds-maybe-prospects': '0' } }); });
    await page.route(presence(`/sales/contacts/${CID}/erase$`), (route: Route) => {
      seen.erase.push(`${route.request().method()} ${scopeOf(route)}`);
      return route.request().method() === 'GET' ? route.fulfill(json(200, { data: { ...PLAN.data, maybe: { testimonials: [], google: [] } } })) : route.fulfill(json(200, { data: { ok: true, erased: true, counts: {} } }));
    });
    await page.goto(`/crm.html?contact=${CID}&tab=details&client=${CLIENT_SITE}`);
    await expect(page.locator('#theirData')).toBeVisible();
    await expect(page.locator('.tabs [data-tab="activity"]')).toHaveCount(0);   // their history lives on the client's site, not the studio's
    await expect(page.locator('#tabbody')).toContainText('jordan.ellis@example.com');
    await page.locator('#theirData').getByRole('button', { name: 'Download what we keep' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Downloaded.' }).first()).toBeVisible();
    await page.locator('#theirData').getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Erase Jordan Ellis for good?' });
    await dlg.getByLabel('Type their email address to confirm').fill('jordan.ellis@example.com');
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await page.waitForURL(new RegExp(`/contacts\\.html\\?client=${CLIENT_SITE}$`));
    expect(seen.detail.every((s) => s === CLIENT_SITE) && seen.detail.length > 0).toBe(true);
    expect(seen.copy).toEqual([CLIENT_SITE]);
    expect(seen.erase).toEqual([`GET ${CLIENT_SITE}`, `POST ${CLIENT_SITE}`]);
  });

  test('a staff seat may download but not erase: the button isn’t there', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': STAFF_CTX, '/crm/record': RECORD(), ['/sales/contacts/' + CID]: DETAIL } as never });
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    await expect(page.locator('#theirData').getByRole('button', { name: 'Download what we keep' })).toBeVisible();
    await expect(page.locator('#theirData').getByRole('button', { name: 'Erase this person' })).toBeHidden();
  });

  test('on a phone both buttons are big enough to tap and fit the screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installApp(page, { api: { '/crm/record': RECORD(), ['/sales/contacts/' + CID]: DETAIL } as never });
    await page.goto(`/crm.html?contact=${CID}&tab=details`);
    for (const name of ['Download what we keep', 'Erase this person']) {
      const b = await page.locator('#theirData').getByRole('button', { name }).boundingBox();
      expect(b && b.height >= 44 && b.x >= 0 && b.x + b.width <= 375, `${name}: a tap target 44px tall, on screen`).toBe(true);
    }
  });
});

// ── Settings: someone asks about their data ──
const WALKIN = 'walkin@example.com';
const ER1 = 'eeeeeeee-7777-4777-8777-eeeeeeeeeeee', ER2 = 'eeeeeeee-7777-4777-8777-eeeeeeeeeee2';
const WALKIN_PLAN = { data: { name: WALKIN, email: WALKIN, has_record: false, nothing: false, confirm_with: 'email',
  stays: ['Acme Office, office@acme.example, shares an address with them. If that record is theirs too, erase it from its own page.'],
  goes: [`Everything kept here under ${WALKIN}`, '1 message they sent, with its files'], kept: ['Copies in the daily backups go by themselves within 35 days'], maybe: { testimonials: [], google: [] } } };
const ERASED = (more = false) => ({ data: { may_erase: true, erasures: [
  ...(more ? [{ id: ER2, at: '2026-12-20T18:00:00Z', by: 'owner@business.example', what: '1 message.', can_again: true, again_of: null }] : []),
  { id: ER1, at: '2026-12-18T10:00:00Z', by: 'owner@business.example', what: 'Their record, 2 messages and 1 booking.', can_again: true, again_of: null },
] } });
// review of 794a (M2, L7): the stand-in answers as the server does: a look and a download go by POST with the
// address in the body, whoever may download may look, and only the owner or the studio erases or erases again
const AGAIN_PEOPLE = { data: { found: 2, what: '2 people found again', people: [{ id: 'c:dddddddd-1111-4111-8111-dddddddddddd', how: 'email', who: 'Pat Lee, pat@example.com', what: 'Their record and 1 message.' },
  { id: 'c:eeeeeeee-1111-4111-8111-eeeeeeeeeeee', how: 'address', who: 'Acme Office, office@acme.example', what: 'Their record.' }] } };
// builder item 867: a number one person has, one a household shares (two of them called Jo Lee), and one nobody left
const DANA = '818-555-0142', HOUSE = '555 010 4410', PAT_ID = 'dddddddd-1111-4111-8111-dddddddddddd';
const plan = (name: string, email: string) => ({ data: { name, email, has_record: true, nothing: false, confirm_with: email ? 'email' : 'word', stays: [],
  goes: [`${name}${email ? `, ${email}` : ''}, and everything written about them here`, '1 message they sent, with its files'], kept: ['Copies in the daily backups go by themselves within 35 days'], maybe: { testimonials: [], google: [] } } });
const SEVERAL = { data: { number: '(555) 010-4410', several: [{ contact: 'dddddddd-2222-4222-8222-dddddddddddd', label: 'Jo Lee', added: '2026-11-01T18:00:00Z' }, { contact: 'dddddddd-3333-4333-8333-dddddddddddd', label: 'Jo Lee', added: '2026-12-03T20:00:00Z' }, { contact: PAT_ID, label: 'Pat Lee, pat@example.com' }] } };
const byNumber = (typed: string) => ({ 8185550142: plan('Dana Reyes', ''), 5550104410: SEVERAL } as Record<string, unknown>)[typed.replace(/\D/g, '')] || { data: { ...WALKIN_PLAN.data, name: typed, email: '', nothing: true, goes: [], stays: [] } };
async function settingsWith(page: Page, ctx?: unknown) {
  const sent: Array<{ method: string; url: string; body: unknown; scope: string }> = [];
  let erased = false;
  const staff = !!ctx && (ctx as { data?: { site_role?: string } }).data?.site_role === 'business_staff';
  const refused = () => route403;
  const route403 = json(403, { error: 'forbidden', message: 'Only the business’s owner or its studio can erase a person.' });
  await installApp(page, { api: ctx ? { '/portal/context': ctx } as never : undefined });
  await page.route(/\/functions\/v1\/presence\/people\//, (route: Route) => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname.replace(/^.*\/presence/, '') + u.search;
    const b = r.method() === 'POST' ? r.postDataJSON() : null;
    sent.push({ method: r.method(), url: path, body: b, scope: scopeOf(route) });
    if (path === '/people/find' && b && b.phone) return route.fulfill(json(200, byNumber(String(b.phone))));
    if (path === '/people/find' && b && b.contact === PAT_ID) return route.fulfill(json(200, plan('Pat Lee', 'pat@example.com')));
    if (u.searchParams.has('email')) return route.fulfill(json(400, { error: 'bad_request', message: 'Send the address in the request’s body, so it stays out of the logs.' }));
    if (path === '/people/erasures') return route.fulfill(json(200, { data: { ...ERASED(erased).data, may_erase: !staff } }));
    if (path === '/people/find' && b && b.email === WALKIN) return route.fulfill(json(200, WALKIN_PLAN));
    // sales item 199: nothing surely theirs, but notes on time logged that may be: for the team to tick, or only counted
    if (path === '/people/find' && b && b.email === 'tom@example.com') return route.fulfill(json(200, { data: { ...WALKIN_PLAN.data, name: 'tom@example.com', email: 'tom@example.com', stays: [], goes: [], time_maybe: 1, time_words: true, maybe: { testimonials: [], google: [], time: [{ id: TN, day: '2026-12-02', customer: 'Pine Cafe', note: 'Tom is owed money' }] } } }));
    if (path === '/people/find' && b && b.email === 'ann@example.com') return route.fulfill(json(200, { data: { ...WALKIN_PLAN.data, name: 'ann@example.com', email: 'ann@example.com', stays: [], goes: [], time_maybe: 2, time_words: false } }));
    if (path === '/people/find' && b && b.email === 'nobody@example.com') return route.fulfill(json(200, { data: { ...WALKIN_PLAN.data, nothing: true, goes: [], stays: [] } }));
    // builder item 1026: all there is of this address hangs on somebody else's record
    if (path === '/people/find' && b && b.email === 'old@example.com') return route.fulfill(json(200, { data: { ...WALKIN_PLAN.data, name: 'old@example.com', email: 'old@example.com', nothing: true, goes: [], stays: ['1 booking left with an address of theirs is on the record of Bob Bell, bob@example.com, and stays there'] } }));
    if (path === '/people/erase' && r.method() === 'POST') { if (staff) return route.fulfill(refused()); erased = true; return route.fulfill(json(200, { data: { ok: true, erased: true, counts: { enquiries: 1, record: 0 } } })); }
    if (path === '/people/data' && r.method() === 'POST') return route.fulfill({ ...ZIP, headers: { 'access-control-expose-headers': 'Content-Disposition', 'content-disposition': 'attachment; filename="what-we-keep-walkin-example-com-2026-12-20.zip"' } });
    if (path === `/people/erasures/${ER1}/again`) return staff ? route.fulfill(refused()) : r.method() === 'GET' ? route.fulfill(json(200, AGAIN_PEOPLE)) : route.fulfill(json(200, { data: { ok: true, erased: true, found: 1 } }));
    return route.fulfill(json(404, { error: 'not_found' }));
  });
  return sent;
}

test.describe('Settings: someone asks about their data (builder item 794)', () => {
  test('nothing surely theirs, but a note that may be: offered to tick, or only counted for whoever can’t read it', async ({ page }) => {
    const sent = await settingsWith(page);
    await page.goto('/settings.html#personData');
    const card = page.locator('#personData');
    await card.getByLabel('Their email address').fill('ann@example.com');
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdFound')).toContainText('2 notes on time logged may be about them. Only the studio’s team can read them.');
    await expect(card.locator('#pdFound')).not.toContainText('Their record');
    await expect(card.locator('#pdFound').getByRole('button')).toHaveCount(0);
    await card.getByLabel('Their email address').fill('tom@example.com');
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdFound')).toContainText('1 note on time logged may be about them. Erase this person shows it to tick.');
    await expect(card.getByRole('button', { name: 'Download what we keep' })).toHaveCount(0);
    await card.getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Erase tom@example.com for good?' });
    await expect(dlg.getByRole('heading', { name: 'Goes for good' })).toHaveCount(0);
    await dlg.getByRole('checkbox', { name: 'Dec 2, 2026, Pine Cafe: “Tom is owed money”' }).check();
    await dlg.getByLabel('Type their email address to confirm').fill('tom@example.com');
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect.poll(() => sent.filter((x) => x.url === '/people/erase').map((x) => x.body)).toEqual([{ email: 'tom@example.com', confirm: 'tom@example.com', also: [`n:${TN}`] }]);
  });
  test('found by email with no record: what is kept, the download, and the erase confirmed by their address', async ({ page }, testInfo) => {
    const sent = await settingsWith(page);
    await page.goto('/settings.html#personData');
    const card = page.locator('#personData');
    await expect(card.getByRole('heading', { name: 'Someone asks about their data' })).toBeVisible();
    await card.getByLabel('Their email address').fill('nobody@example.com');
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdSaid')).toHaveText('Nothing is kept about nobody@example.com here.');
    await card.getByLabel('Their email address').fill('old@example.com');
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdSaid')).toHaveText('Nothing is kept about old@example.com here by itself. 1 booking left with an address of theirs is on the record of Bob Bell, bob@example.com, and stays there.');
    await expect(card.locator('#pdFound')).toBeHidden();
    await card.getByLabel('Their email address').fill(' WalkIn@Example.com ');
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdFound')).toContainText(`${WALKIN} · no record here, only what they sent or were sent`);
    await expect(card.locator('#pdFound li')).toHaveText(['1 message they sent, with its files', WALKIN_PLAN.data.stays[0]]);
    await expect(card.locator('#pdFound')).toContainText('Stays');
    const wantsFile = testInfo.project.name === 'desktop-chromium' ? page.waitForEvent('download') : null;
    await card.getByRole('button', { name: 'Download what we keep' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Downloaded.' }).first()).toBeVisible();
    if (wantsFile) expect((await wantsFile).suggestedFilename()).toBe('what-we-keep-walkin-example-com-2026-12-20.zip');
    await card.getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog', { name: `Erase ${WALKIN} for good?` });
    await expect(dlg.locator('ul').first().locator('li')).toHaveText(WALKIN_PLAN.data.goes);
    await dlg.getByLabel('Type their email address to confirm').fill(WALKIN);
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: `${WALKIN} is erased.` }).first()).toBeVisible();
    await expect(card.locator('#pdFound')).toBeHidden();
    await expect(card.locator('.pdlog li')).toHaveCount(2);
    expect(sent.find((s) => s.method === 'POST' && s.url === '/people/erase')).toEqual({ method: 'POST', url: '/people/erase', body: { email: WALKIN, confirm: WALKIN }, scope: '' });
    expect(sent.filter((s) => s.url.includes('@') || s.url.includes('%40'))).toEqual([]);   // review of 794a (L7): the address never in a request's address
    expect(sent.filter((s) => s.url === '/people/find').map((s) => s.body)).toEqual([{ email: 'nobody@example.com' }, { email: 'old@example.com' }, { email: WALKIN }, { email: WALKIN }]);   // the three looks, then the erase's own
  });

  // builder item 867 (night checks, Dec 21): the box took an email address only, so someone who had only ever rung couldn't be looked up
  test('found by a phone number: who has it, the download, and the erase confirmed with the word', async ({ page }) => {
    const sent = await settingsWith(page);
    await page.goto('/settings.html#personData');
    const card = page.locator('#personData');
    await card.getByLabel('Their email address or phone number').fill(` ${DANA} `);
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdFound p').first()).toHaveText('Dana Reyes · (818) 555-0142 · has a record here');
    await expect(card.locator('#pdFound li')).toHaveText(['1 message they sent, with its files']);
    await card.getByRole('button', { name: 'Download what we keep' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Downloaded.' }).first()).toBeVisible();
    await card.getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog', { name: 'Erase Dana Reyes for good?' });
    await dlg.getByLabel('Type the word erase to confirm').fill('erase');
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect(card.locator('#pdFound')).toBeHidden();
    expect(sent.filter((s) => s.method === 'POST').map((s) => [s.url, s.body])).toEqual([['/people/find', { phone: DANA }], ['/people/data', { phone: DANA }], ['/people/find', { phone: DANA }], ['/people/erase', { phone: DANA, confirm: 'erase' }]]);
  });

  test('a number several people share lists them to pick from, by keyboard too', async ({ page }) => {
    const sent = await settingsWith(page);
    await page.goto('/settings.html#personData');
    const card = page.locator('#personData'), box = card.getByLabel('Their email address or phone number');
    await box.fill(HOUSE);
    await box.press('Enter');
    await expect(card.locator('#pdSaid')).toHaveText('More than one person here has (555) 010-4410. Pick who is asking.');
    await expect(card.locator('#pdFound button')).toHaveText(['Jo Lee, added Nov 1', 'Jo Lee, added Dec 3', 'Pat Lee, pat@example.com']);
    if (page.viewportSize()!.width < 768) for (const b of await card.locator('#pdFound button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const pat = card.getByRole('button', { name: 'Pat Lee, pat@example.com' });
    await pat.focus();
    await page.keyboard.press('Enter');
    await expect(card.locator('#pdFound p').first()).toHaveText('Pat Lee · pat@example.com · has a record here');
    await expect(card.locator('#pdFound')).toBeFocused();   // the button that was pressed is gone: a keyboard goes on from the answer
    await expect(card.locator('#pdSaid')).toHaveText('');
    await card.getByRole('button', { name: 'Download what we keep' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Downloaded.' }).first()).toBeVisible();
    expect(sent.filter((s) => s.method === 'POST').map((s) => [s.url, s.body])).toEqual([['/people/find', { phone: HOUSE }], ['/people/find', { contact: PAT_ID }], ['/people/data', { contact: PAT_ID }]]);
  });

  test('neither an address nor a number is asked for again; a number nothing was left with says so', async ({ page }) => {
    const sent = await settingsWith(page);
    await page.goto('/settings.html#personData');
    const card = page.locator('#personData'), box = card.getByLabel('Their email address or phone number'), said = card.locator('#pdSaid'), look = card.getByRole('button', { name: 'Look them up' });
    for (const typed of ['', 'Dana', '555-01', 'dana@']) {
      await box.fill(typed); await look.click();
      await expect(said).toHaveText('Type the email address or phone number they use, like name@example.com or (818) 555-0142.');
      await expect(box).toHaveAttribute('aria-invalid', 'true');
    }
    expect(sent.filter((s) => s.method === 'POST')).toEqual([]);
    await box.fill('+1 626 555 0199'); await look.click();
    await expect(said).toHaveText('Nothing is kept about (626) 555-0199 here.');
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    await box.fill('555-0199'); await look.click();
    await expect(said).toHaveText('Nothing is kept about 555-0199 here. Try the whole number, with its area code.');
  });

  test('builder item 871: a business on the Prospects list that may be theirs is named with why, and goes only when it is ticked', async ({ page }) => {
    const sent = await settingsWith(page);
    const OLD = '99999999-8711-4871-8871-999999999999', PACK = '99999999-8712-4871-8871-999999999999', why = 'its website matches their email address';
    await page.route(/\/people\/find$/, (route: Route) => route.fulfill(json(200, { data: { name: 'info@old-diner.example', email: 'info@old-diner.example', has_record: false, nothing: false, confirm_with: 'email', stays: [], goes: [],
      kept: ['1 business on your Prospects list may be theirs. Tick it below if it is, or it stays'], maybe: { testimonials: [], google: [], time: [], prospects: [{ id: OLD, name: 'Old Diner', phone: '(818) 555-0101', why }], packs: [{ id: PACK, prospect_id: PACK, for: 'Rival Grill', names: 'Old Diner' }] } } })));
    await page.goto('/settings.html#personData');
    const card = page.locator('#personData');
    await card.getByLabel('Their email address').fill('info@old-diner.example');
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdFound')).toContainText('On your Prospects list, and maybe theirs');
    const mine = card.getByRole('checkbox', { name: `Old Diner: ${why}` });
    await expect(mine).not.toBeChecked();
    await card.getByRole('button', { name: 'Download what we keep' }).click();   // nothing surely theirs to put in it yet
    await expect(card.locator('#pdSaid')).toHaveText('Tick the business that is theirs first.');
    expect(sent.filter((s) => s.url === '/people/data')).toHaveLength(0);
    await mine.check();
    await expect(card.locator('#pdSaid')).toHaveText('');
    await card.getByRole('button', { name: 'Download what we keep' }).click();
    await expect.poll(() => sent.find((s) => s.url === '/people/data')?.body).toEqual({ email: 'info@old-diner.example', also: [`p:${OLD}`] });
    await expect(card.locator('#pdSaid')).toHaveText('');
    await card.getByRole('button', { name: 'Erase this person' }).click();
    const box = page.getByRole('dialog').getByRole('checkbox', { name: `Old Diner, (818) 555-0101: ${why}` });
    await expect(box).not.toBeChecked();
    await box.check();
    // review 2 of Prospects, 8: a pack for another business that names theirs is offered to delete
    const pack = page.getByRole('dialog').getByRole('checkbox', { name: 'The pack for Rival Grill, which names Old Diner' });
    await expect(pack).not.toBeChecked();
    await pack.check();
    await page.getByLabel('Type their email address to confirm').fill('info@old-diner.example');
    await page.getByRole('button', { name: 'Erase for good' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'is erased.' }).first()).toBeVisible();
    expect(sent.find((s) => s.url === '/people/erase')?.body).toEqual({ email: 'info@old-diner.example', confirm: 'info@old-diner.example', also: [`p:${OLD}`, `k:${PACK}`] });
  });

  test('every erase is listed, dated, by whom, never who; Erase again shows each person found, ticked, and asks for the word erase', async ({ page }) => {
    const sent = await settingsWith(page);
    await page.goto('/settings.html#personData');
    const rows = page.locator('#personData .pdlog li');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Their record, 2 messages and 1 booking.');
    await expect(rows.first()).toContainText('By owner@business.example');
    await rows.first().getByRole('button', { name: /^Erase again/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Erase again what came back?' });
    await expect(dlg.getByRole('group')).toContainText('2 people found again');
    // a record found only through one of their other addresses may be a company's: left for the owner to tick
    await expect(dlg.getByRole('checkbox', { name: 'Acme Office, office@acme.example: Their record. It has one of their addresses. Tick only if it is them.' })).not.toBeChecked();
    const who = dlg.getByRole('checkbox', { name: 'Pat Lee, pat@example.com: Their record and 1 message.' });
    await expect(who).toBeChecked();
    await expect(dlg).toContainText('Only what is dated before this erase: anything they gave since stays');
    await who.uncheck();
    await dlg.getByLabel('Type the word erase to confirm').fill('erase');
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect(dlg.locator('#eraseMsg')).toHaveText('Tick who to erase first.');
    await who.check();
    await dlg.getByRole('button', { name: 'Erase for good' }).click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Erased again.' }).first()).toBeVisible();
    expect(sent.filter((s) => s.url.endsWith('/again')).map((s) => `${s.method} ${JSON.stringify(s.body)}`)).toEqual(['GET null', 'POST {"confirm":"erase","people":["c:dddddddd-1111-4111-8111-dddddddddddd"]}']);
  });

  test('inside a client it answers for the client’s own customers', async ({ page }) => {
    const sent = await settingsWith(page, STUDIO_IN_CLIENT);
    await page.goto(`/settings.html?client=${CLIENT_SITE}#personData`);
    await page.locator('#personData').getByLabel('Their email address').fill(WALKIN);
    await page.locator('#personData').getByRole('button', { name: 'Look them up' }).click();
    await expect(page.locator('#pdFound')).toBeVisible();
    expect(sent.length > 0 && sent.every((s) => s.scope === CLIENT_SITE)).toBe(true);
  });

  test('a staff seat looks up and downloads, and can’t erase or erase again', async ({ page }) => {
    await settingsWith(page, STAFF_CTX);
    await page.goto('/settings.html#personData');
    await expect(page.locator('#personData .pdlog li')).toHaveCount(1);
    await expect(page.locator('#personData').getByRole('button', { name: /^Erase again/ })).toBeHidden();
    await page.locator('#personData').getByLabel('Their email address').fill(WALKIN);
    await page.locator('#personData').getByRole('button', { name: 'Look them up' }).click();
    await expect(page.locator('#personData').getByRole('button', { name: 'Download what we keep' })).toBeVisible();
    await expect(page.locator('#personData').getByRole('button', { name: 'Erase this person' })).toBeHidden();
  });

  test('on a phone the card and its dialog fit, and every control is big enough to tap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await settingsWith(page);
    await page.goto('/settings.html#personData');
    const card = page.locator('#personData');
    await card.getByLabel('Their email address').fill(WALKIN);
    await card.getByRole('button', { name: 'Look them up' }).click();
    await expect(card.locator('#pdFound')).toBeVisible();
    for (const el of [card.getByLabel('Their email address'), card.getByRole('button', { name: 'Look them up' }), card.getByRole('button', { name: 'Download what we keep' }), card.getByRole('button', { name: 'Erase this person' }), card.getByRole('button', { name: /^Erase again/ })]) {
      const b = await el.boundingBox();
      expect(b && b.height >= 44 && b.x >= 0 && b.x + b.width <= 375, 'a tap target 44px tall, on screen').toBe(true);
    }
    await card.getByRole('button', { name: 'Erase this person' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    const box = await dlg.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
    for (const el of [dlg.getByRole('textbox'), dlg.getByRole('button', { name: 'Erase for good' }), dlg.getByRole('button', { name: 'Cancel' })]) {
      const b = await el.boundingBox();
      expect(b && b.height >= 44, 'a tap target 44px tall').toBe(true);
    }
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`no serious/critical axe violations in the card and its dialog (${scheme})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
      await page.emulateMedia({ colorScheme: scheme });
      await settingsWith(page);
      await page.goto('/settings.html#personData');
      await page.locator('#personData').getByLabel('Their email address').fill(WALKIN);
      await page.locator('#personData').getByRole('button', { name: 'Look them up' }).click();
      await expect(page.locator('#pdFound')).toBeVisible();
      await expect(page.locator('#personData .pdlog li')).toHaveCount(1);
      const bad = (r: { violations: Array<{ id: string; impact?: string | null; nodes: Array<{ target: unknown[] }> }> }) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
      expect(bad(await new AxeBuilder({ page }).include('#personData').withTags(['wcag2a', 'wcag2aa']).analyze())).toEqual([]);
      await page.locator('#personData').getByRole('button', { name: 'Erase this person' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(bad(await new AxeBuilder({ page }).include('#eraseDlg').withTags(['wcag2a', 'wcag2aa']).analyze())).toEqual([]);
    });
  }
});
