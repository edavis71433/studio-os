import { test, expect, type Route } from '@playwright/test';
import { installApp, OWNER_SESSION } from './helpers/app';

// Builder item 438 (Nov 29 2026 review): "People on your account" in the portal. The server
// now lets a client add or remove a Co-owner whatever the studio's switch says
// (tests/presence/portal_coowners_438_test.mjs runs the card's calls through the real router).
// Here, the card itself: an Add brings back someone removed earlier, an answer about someone
// already on the account says what to do in the portal's own words, and a Co-owner who signs
// in sees the owner named as the owner and their own row as theirs.

const PID = '11111111-1111-4111-8111-111111111111';
const STUDIO_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: STUDIO_SITE };
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: STUDIO, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
} };
const API = {
  '/portal/context': CTX,
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [{ id: PID, name: 'juniperfloral.com', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'juniperfloral.com', status: 'active' }, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
  '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/support': { data: [] },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: null },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': { data: { published: false, month: null, search: null } },
  '/client/services': { data: [] },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
};
const OWNER = { name: 'Maria Lopez', email: 'owner@example.com', signed_in: true, me: true };
const seat = (id: string, email: string, role = 'business_owner') => ({ id, email, role, status: 'active' });

test('the owner adds a co-owner (bringing back one removed earlier), and is told plainly about someone already here', async ({ page }) => {
  const posted: Record<string, unknown>[] = [];
  const answers = [
    json(409, { error: 'already_member', member: { id: 'm1', email: 'sam@example.com', role: 'business_owner' }, message: 'sam@example.com are already here as Co-owner. Change their role in the list instead.' }),
    json(409, { error: 'already_member', member: { id: 'm9', email: 'lee@example.com', role: 'business_staff' }, message: 'lee@example.com are already here as Staff. Change their role in the list instead.' }),
    json(200, { data: { ok: true, emailed: true, restored: true } }),
  ];
  await installApp(page, { api: API });
  await page.route('**/functions/v1/presence/portal/members', (route: Route) => {
    if (route.request().method() === 'POST') { posted.push(route.request().postDataJSON()); return route.fulfill(answers[posted.length - 1]); }
    return route.fulfill(json(200, { data: [seat('m1', 'sam@example.com')], owner: { ...OWNER, me: true } }));
  });
  await page.goto('/client.html#account');   // builder 803: People on your account is on Account
  const list = page.locator('#sec-people #plist');
  await expect(list.locator('li')).toHaveCount(2);
  await expect(list.locator('li').first()).toContainText('Maria Lopez');
  await expect(list.locator('li').first()).toContainText('owner@example.com · the account’s owner');
  await expect(list.locator('li').nth(1).getByRole('button', { name: 'Remove sam@example.com' })).toBeVisible();

  await page.locator('#pemail').fill('sam@example.com');
  await page.locator('#pinvite').click();
  await expect(page.locator('#pnote')).toHaveText('sam@example.com is already on your account.');

  await page.locator('#pemail').fill('lee@example.com');
  await page.locator('#pinvite').click();
  await expect(page.locator('#pnote')).toHaveText('lee@example.com already works on this website. Ask your studio if they should be a co-owner.');
  await expect(page.locator('#pnote')).not.toContainText('in the list');

  await page.locator('#pemail').fill('pat@example.com');
  await page.locator('#pinvite').click();
  await expect(page.locator('#pnote')).toHaveText('We emailed pat@example.com a way in.');
  expect(posted.map((b) => [b.email, b.role, b.restore])).toEqual([
    ['sam@example.com', 'business_owner', true], ['lee@example.com', 'business_owner', true], ['pat@example.com', 'business_owner', true],
  ]);
});

test('adding asks for the emailed code in the sheet and sends it with the same add; Remove sends the seat’s revoke', async ({ page }) => {
  const sent: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  let members = [seat('m1', 'sam@example.com')];
  await installApp(page, { api: API });
  await page.route('**/functions/v1/presence/portal/members**', (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/presence/, '');
    if (req.method() === 'GET') return route.fulfill(json(200, { data: members, owner: OWNER }));
    const body = req.postDataJSON() || {};
    sent.push({ method: req.method(), path, body });
    if (path === '/portal/members' && !body.fresh_code) return route.fulfill(json(403, { error: 'fresh_code_needed', way: 'email', to: 'o***@example.com', action: 'invite_coowner', what: 'pat@example.com as Co-owner of Juniper Floral', go: 'Confirm and send the invite', minutes: 10, message: 'We emailed a 6-digit code to o***@example.com. It works for 10 minutes.' }));
    if (path === '/portal/members') { members = [...members, seat('m2', 'pat@example.com')]; return route.fulfill(json(200, { data: { ok: true, emailed: true } })); }
    if (path === '/portal/members/m1/revoke') { members = members.filter((m) => m.id !== 'm1'); return route.fulfill(json(200, { data: { ok: true, message: 'Access removed.' } })); }
    return route.fulfill(json(404, { error: 'not_found' }));
  });
  await page.goto('/client.html#account');   // builder 803: People on your account is on Account
  await page.locator('#pemail').fill('pat@example.com');
  await page.locator('#pinvite').click();
  const sheet = page.getByRole('dialog', { name: 'Confirm it’s you.' });
  await expect(sheet.locator('.ddsf-how')).toHaveText('We emailed a 6-digit code to o***@example.com. It works for 10 minutes.');
  await sheet.locator('.ddsf-code input').click();
  await sheet.locator('.ddsf-code input').pressSequentially('482913', { delay: 20 });
  await expect(sheet).toBeHidden();
  await expect(page.locator('#pnote')).toHaveText('We emailed pat@example.com a way in.');
  expect(sent.map((s) => [s.path, s.body.email, s.body.role, s.body.restore, s.body.fresh_code])).toEqual([
    ['/portal/members', 'pat@example.com', 'business_owner', true, undefined],
    ['/portal/members', 'pat@example.com', 'business_owner', true, '482913'],
  ]);
  const list = page.locator('#sec-people #plist');
  await expect(list.locator('li')).toHaveCount(3);
  page.once('dialog', (d) => d.accept());
  await list.getByRole('button', { name: 'Remove sam@example.com' }).click();
  await expect(list.locator('li')).toHaveCount(2);
  expect(sent[2]).toEqual({ method: 'POST', path: '/portal/members/m1/revoke', body: {} });
  await expect(list).not.toContainText('sam@example.com');
});

test('a co-owner signed in sees the owner as the owner, and their own row as theirs with no Remove', async ({ page }) => {
  await installApp(page, { api: API, session: { ...OWNER_SESSION, user: { ...OWNER_SESSION.user, id: 'e2e-partner', email: 'sam@example.com' } } });
  await page.route('**/functions/v1/presence/portal/members', (route: Route) =>
    route.fulfill(json(200, { data: [seat('m1', 'sam@example.com'), seat('m2', 'lee@example.com')], owner: { ...OWNER, me: false } })));
  await page.goto('/client.html#account');   // builder 803: People on your account is on Account
  const rows = page.locator('#sec-people #plist li');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('Maria Lopez');
  await expect(rows.first()).toContainText('owner@example.com · the account’s owner');
  await expect(rows.first()).not.toContainText('sam@example.com');
  await expect(rows.nth(1)).toContainText('sam@example.com');
  await expect(rows.nth(1)).toContainText('You · Can see and approve everything');
  await expect(rows.nth(1).getByRole('button')).toHaveCount(0);
  await expect(rows.nth(2).getByRole('button', { name: 'Remove lee@example.com' })).toBeVisible();
});

// Follow-up to item 438 (Nov 29): the server keeps the People list out of a studio's preview, so the
// card said "We couldn't check who is on your account just now" there. It now says the list isn't
// shown in a preview, and doesn't ask for it.
test('in a studio’s preview, the card says its list isn’t shown there, and never asks for it', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (/\/functions\/v1\/presence\/portal\/members/.test(r.url())) asked.push(r.method()); });
  const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  await installApp(page, { api: { ...API, '/portal/context': { data: { ...CTX.data, preview: { site_id: SITE, name: 'Harbor Dental', email: 'maria@harbor.example' } } } } });
  await page.goto(`/client.html?preview=${SITE}&back=%2Fclient-portal.html#account`);   // builder 803: People on your account is on Account
  await expect(page.locator('#pvbar')).toContainText('You’re seeing Harbor Dental’s portal');
  const people = page.locator('#sec-people');
  await expect(people.getByRole('heading', { name: 'People on your account' })).toBeVisible();
  await expect(people.locator('#plist')).toHaveText('Who is on their account isn’t shown in a preview.');
  await expect(people).not.toContainText('We couldn’t check');
  expect(asked).toEqual([]);
});
