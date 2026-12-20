import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 235: "Ask a question" in the client portal, answered by AI only from what that
// client's own portal shows them. Eric's limits, as a client and a studio see them: every answer
// marked as AI; a daily limit; off until the studio turns it on, for every client or one; and a
// plain list of what it can never see. "I don't know, ask your studio" offers to send the question
// on to the studio's Inbox. The server's walls (one client never reaches another's rows, even by
// asking for them by name) are proven on the real handlers in tests/presence/portal_ask_235_test.mjs.

const PID = '11111111-1111-4111-8111-111111111111';
const AID = '22222222-2222-4222-8222-222222222222', AID2 = '33333333-3333-4333-8333-333333333333';
const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', S2 = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc' };
// the page's clock is held at Dec 5 2026, so the day it sends and every "when" mean the same on any day
const NOW = '2026-12-05T18:00:00Z';
test.beforeEach(async ({ page }) => { await pinClock(page, NOW); });
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const NEVER = ['Other clients, or anything about them', 'Your studio’s private notes', 'Other people’s messages. It doesn’t read messages at all', 'Anything outside your own account'];
const READS = 'It reads only what this portal shows you: your projects, invoices, papers and files.';
const MARK = 'Answered by AI from your portal. It can be wrong, so check anything important with your studio.';
const DONT_KNOW = 'I don’t know, ask your studio.';
const ASK = (over: Record<string, unknown> = {}) => ({ data: { on: true, ready: true, preview: false, day_limit: 10, left_today: 10, reads: READS, never: NEVER, mark: MARK, dont_know: DONT_KNOW, can_send: true, mine: [], ...over } });
// the pretend server answers a plain '/client/ask' for the POST too (a plain key wins a tie), so one
// answer serves both, told apart by what was sent: the GET sends nothing
const ASKS = (get: unknown, post?: (sent: { question?: string }) => unknown) => (sent: { question?: string } | null) => (sent && post ? post(sent) : get);
const ANSWER = (sent: { question?: string } | null, over: Record<string, unknown> = {}) => ({ data: {
  id: AID, question: sent?.question || '', answer: 'Your next invoice, #1004, is $1,250.00 and is due Dec 15, 2026.', known: true, outcome: 'answered',
  ai: true, mark: MARK, at: NOW, left_today: 9, day_limit: 10, can_send: true, ...over,
} });

// ── the client's portal ──
const CLIENT_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: STUDIO, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
} };
const PREVIEW_CTX = { data: {
  site_role: 'business_owner', capabilities: ['view_all'], studio: STUDIO, client_first_name: 'Maria',
  portal: { off: [], welcome: '', home_off: [] }, edition: 'presence', site_live: true,
  is_agency: false, is_operator: false, is_managed_client: true, sees_full_workspace: true, is_client_portal: false,
  landing: '/client.html', scope: null, attention_count: 0, attention_stale: false, studio_requests: [], businesses: [], business: null, nav: [],
  preview: { site_id: S1, name: 'Harbor Dental', email: 'maria@harbor.example' },
} };
const PORTAL_API = (over: Record<string, unknown> = {}) => ({
  '/portal/context': CLIENT_CTX,
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
  [`/client/projects/${PID}`]: { data: { project: { id: PID, name: 'Website build', status: 'active' }, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } },
  [`/client/projects/${PID}/messages`]: { data: [] },
  '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/support': { data: [] },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: null },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': { data: { published: false, month: null, search: null } },
  '/client/services': { data: [] },
  '/portal/members': { data: [] },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
  ...over,
});
function presenceCalls(page: Page) {
  const seen: Array<{ path: string; method: string; body: unknown }> = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!u.pathname.includes('/functions/v1/presence/')) return;
    let body: unknown = null; try { body = r.postDataJSON(); } catch { body = null; }
    seen.push({ path: u.pathname.replace(/^.*\/functions\/v1\/presence/, ''), method: r.method(), body });
  });
  return seen;
}
const openHelp = async (page: Page) => { await page.locator('#tabnav [data-tab="ask"]').click(); await expect(page.locator('#main header h1')).toHaveText('Ask');   // builder 803: the bar's Ask
 };

test.describe('item 235 — Ask a question, in the client’s portal', () => {
  test('off until the studio turns it on: Help has no Ask card, and nothing is asked', async ({ page }) => {
    const seen = presenceCalls(page);
    await installApp(page, { api: PORTAL_API({ '/client/ask': { data: { on: false } } }) });
    await page.goto('/client.html');
    await openHelp(page);
    await expect(page.locator('#askCard')).toHaveCount(0);
    await expect(page.getByText('Ask a question', { exact: true })).toHaveCount(0);
    expect(seen.filter((s) => s.path.startsWith('/client/ask') && s.method !== 'GET')).toEqual([]);
  });

  test('on: it says what it reads and lists what it never sees; an answer comes marked as AI', async ({ page }) => {
    const seen = presenceCalls(page);
    await installApp(page, { api: PORTAL_API({ '/client/ask': ASKS(ASK(), (sent) => ANSWER(sent)) }) });
    await page.goto('/client.html');
    await openHelp(page);
    const card = page.locator('#askCard');
    await expect(card.getByRole('heading', { name: 'Ask a question' })).toBeVisible();
    await expect(card).toContainText('About your projects, invoices and files. AI answers at once, from what this portal shows you.');
    // the plain list of what it can never see, always on the card
    await expect(page.locator('#askNever')).toContainText(READS);
    await expect(page.locator('#askNever')).toContainText('It can never see:');
    await expect(page.locator('#askNever li')).toHaveText(NEVER);
    await expect(page.locator('#askLeft')).toHaveText('You can ask 10 more today.');
    const box = page.getByRole('textbox', { name: 'Your question' });
    await box.fill('When is my next invoice due?');
    await box.press('Enter');
    const ans = page.locator('#askOut .askans');
    await expect(ans.locator('.askt')).toHaveText('Your next invoice, #1004, is $1,250.00 and is due Dec 15, 2026.');
    // marked as AI: the mark beside it and the words under it
    await expect(ans.locator('.aimark')).toHaveText('AI');
    await expect(ans.locator('.aimark')).toHaveAttribute('aria-label', 'Answered by AI');
    await expect(ans.locator('.askmark')).toHaveText(MARK);
    await expect(ans.locator('.qaasked')).toHaveText('You asked: When is my next invoice due?');
    await expect(page.locator('#askLeft')).toHaveText('You can ask 9 more today.');
    await expect(box).toHaveValue('');
    await expect(box).toBeEnabled();
    await expect(ans.getByRole('button', { name: 'Not what you needed? Send it to Marlow & Co' })).toBeVisible();
    const asked = seen.filter((s) => s.path === '/client/ask' && s.method === 'POST');
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({ question: 'When is my next invoice due?', today: expect.stringMatching(/^2026-12-0[45]$/) });
    expect(typeof (asked[0].body as { tzo?: unknown }).tzo).toBe('number');
  });

  test('it doesn’t know: “I don’t know, ask your studio.”, and the question goes to the studio’s Inbox', async ({ page }) => {
    const seen = presenceCalls(page);
    await installApp(page, { api: PORTAL_API({
      '/client/ask': ASKS(ASK(), (sent) => ANSWER(sent, { id: AID2, answer: DONT_KNOW, known: false, outcome: 'unknown' })),
      [`POST /client/ask/${AID2}/send`]: { data: { sent: true, request_id: 'r1', appended: false } },
    }) });
    await page.goto('/client.html');
    await openHelp(page);
    await page.getByRole('textbox', { name: 'Your question' }).fill('When does the next phase start?');
    await page.locator('#askCard').getByRole('button', { name: 'Ask', exact: true }).click();
    const ans = page.locator('#askOut .askans');
    await expect(ans.locator('.askt')).toHaveText(DONT_KNOW);
    await expect(ans.locator('.aimark')).toHaveText('AI');
    await ans.getByRole('button', { name: 'Send it to Marlow & Co' }).click();
    const done = ans.locator('.asksent');
    await expect(done).toHaveText('Sent to Marlow & Co. Their reply will come to you in Messages.');
    await expect(done).toBeFocused();
    expect(seen.filter((s) => s.path === `/client/ask/${AID2}/send` && s.method === 'POST')).toHaveLength(1);
    await ans.getByRole('button', { name: 'Open Messages' }).click();
    await expect(page.locator('#tabnav [data-tab="messages"]')).toHaveAttribute('aria-current', 'page');
  });

  test('a send that fails says so and can be pressed again', async ({ page }) => {
    await installApp(page, { api: PORTAL_API({ '/client/ask': ASK({ mine: [{ id: AID2, question: 'When do we launch?', answer: DONT_KNOW, known: false, outcome: 'unknown', sent: false, at: '2026-12-04T17:00:00Z' }] }) }) });
    let tries = 0;
    await page.route(`**/functions/v1/presence/client/ask/${AID2}/send`, (route: Route) => { tries++; return route.fulfill(tries === 1 ? json(502, { error: 'send_failed', message: 'That didn’t go through. Try again, or write to your studio in Messages.' }) : json(200, { data: { sent: true, request_id: 'r1' } })); });
    await page.goto('/client.html');
    await openHelp(page);
    await page.locator('#askPast summary').click();
    const row = page.locator(`#askPast [data-askrow="${AID2}"]`);
    await row.getByRole('button', { name: 'Send it to Marlow & Co' }).click();
    await expect(row.locator('.askerr')).toHaveText('That didn’t go through. Try again, or write to your studio in Messages.');
    await row.getByRole('button', { name: 'Send it to Marlow & Co' }).click();
    await expect(row.locator('.asksent')).toHaveText('Sent to Marlow & Co. Their reply will come to you in Messages.');
    expect(tries).toBe(2);
  });

  test('the day’s limit: said in words, and the box waits for tomorrow', async ({ page }) => {
    await installApp(page, { api: PORTAL_API({ '/client/ask': ASK({ left_today: 3 }) }) });
    await page.route('**/functions/v1/presence/client/ask', (route: Route) => route.request().method() === 'POST'
      ? route.fulfill(json(429, { error: 'day_limit', message: 'That’s 10 questions today, the most for one day. You can ask again tomorrow. You can still write to your studio in Messages.', left_today: 0 }))
      : route.fallback());
    await page.goto('/client.html');
    await openHelp(page);
    await page.getByRole('textbox', { name: 'Your question' }).fill('One more?');
    await page.locator('#askCard').getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.locator('#askOut [role="alert"]')).toHaveText('That’s 10 questions today, the most for one day. You can ask again tomorrow. You can still write to your studio in Messages.');
    await expect(page.locator('#askLeft')).toHaveText('That’s 10 questions today, the most for one day. You can ask again tomorrow.');
    await expect(page.getByRole('textbox', { name: 'Your question' })).toBeDisabled();
    await expect(page.locator('#askCard').getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Your question' })).toHaveValue('One more?');   // what they wrote stays
  });

  test('none left when the page opens: the box is shut from the start', async ({ page }) => {
    await installApp(page, { api: PORTAL_API({ '/client/ask': ASK({ left_today: 0 }) }) });
    await page.goto('/client.html');
    await openHelp(page);
    await expect(page.locator('#askLeft')).toHaveText('That’s 10 questions today, the most for one day. You can ask again tomorrow.');
    await expect(page.getByRole('textbox', { name: 'Your question' })).toBeDisabled();
  });

  test('your questions: the ones you asked before, each marked as AI, and the one sent on says so', async ({ page }) => {
    await installApp(page, { api: PORTAL_API({ '/client/ask': ASK({ mine: [
      { id: AID, question: 'When is my deposit due?', answer: 'Your deposit, #1004, is due Dec 15, 2026.', known: true, outcome: 'answered', sent: true, at: '2026-12-05T16:00:00Z' },
      { id: AID2, question: 'When does the next phase start?', answer: DONT_KNOW, known: false, outcome: 'unknown', sent: false, at: '2026-12-04T17:00:00Z' },
    ] }) }) });
    await page.goto('/client.html');
    await openHelp(page);
    const past = page.locator('#askPast');
    await expect(past.locator('summary')).toHaveText('Your questions (2)');
    await past.locator('summary').click();
    await expect(past.locator('.askans')).toHaveCount(2);
    await expect(past.locator('.askans .aimark')).toHaveText(['AI', 'AI']);
    await expect(past.locator('.askans .askmark')).toHaveText([MARK, MARK]);
    await expect(past.locator(`[data-askrow="${AID}"] .qaasked`)).toHaveText('You asked: When is my deposit due? · 2 hours ago');
    await expect(past.locator(`[data-askrow="${AID}"] .asksent`)).toHaveText('Sent to Marlow & Co. Their reply will come to you in Messages.');
    await expect(past.locator(`[data-askrow="${AID2}"]`).getByRole('button', { name: 'Send it to Marlow & Co' })).toBeVisible();
  });

  test('with Messages off for them, it answers and offers nothing to send', async ({ page }) => {
    await installApp(page, { api: PORTAL_API({ '/client/ask': ASKS(ASK({ can_send: false }), (sent) => ANSWER(sent, { answer: DONT_KNOW, known: false, outcome: 'unknown', can_send: false })) }) });
    await page.goto('/client.html');
    await openHelp(page);
    await page.getByRole('textbox', { name: 'Your question' }).fill('Anything?');
    await page.locator('#askCard').getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.locator('#askOut .askt')).toHaveText(DONT_KNOW);
    await expect(page.locator('#askOut').getByRole('button', { name: /Send it to/ })).toHaveCount(0);
  });

  test('not ready yet: said plainly, and asking is off', async ({ page }) => {
    await installApp(page, { api: PORTAL_API({ '/client/ask': ASK({ ready: false }) }) });
    await page.goto('/client.html');
    await openHelp(page);
    await expect(page.locator('#askLeft')).toHaveText('Ask a question isn’t ready yet. You can still write to your studio in Messages.');
    await expect(page.locator('#askCard').getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();
  });

  test('a studio’s preview shows the card as the client sees it, with asking off', async ({ page }) => {
    const seen = presenceCalls(page);
    await installApp(page, { api: PORTAL_API({ '/portal/context': PREVIEW_CTX, '/client/ask': ASK({ preview: true }) }) });
    await page.goto(`/client.html?preview=${S1}&back=%2Fclient-portal.html`);
    await openHelp(page);
    await expect(page.locator('#askCard')).toBeVisible();
    await expect(page.locator('#askNever li')).toHaveText(NEVER);
    await expect(page.locator('#askLeft')).toHaveText('This is a preview: questions aren’t asked from here.');
    await expect(page.getByRole('textbox', { name: 'Your question' })).toBeDisabled();
    await expect(page.locator('#askCard').getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();
    expect(seen.filter((s) => s.path.startsWith('/client/ask') && s.method !== 'GET')).toEqual([]);
  });
});

// ── the studio's side ──
const AGENCY_CTX = (over: Record<string, unknown> = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, attention_stale: false, scope: null,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 4, nav: STUDIO_NAV, ...over,
} });
const SETTINGS_API = {
  '/identity': { data: { site_id: 'own', business_name: 'Brightline Studio', email: 'hello@brightline.example' } },
  '/settings': { data: { industry_key: 'salon' } },
  '/agency/nav': { data: { hidden: [], choices: [], can_edit: true } },
  '/agency/portal': { data: { off: [], welcome: '', home_off: [], parts: [], cards: [], welcome_max: 500, can_edit: true, clients: [{ site_id: S1, name: 'Bacchus Kitchen', choices: {} }, { site_id: S2, name: 'Harbor Dental', choices: {} }] } },
};
type AskState = { all: boolean; client_day: number; studio_day: number; clients: Record<string, boolean>; can_edit: boolean; month: unknown };
const askSetting = (s: AskState) => {
  const clients = [{ site_id: S1, name: 'Bacchus Kitchen' }, { site_id: S2, name: 'Harbor Dental' }].map((c) => ({ ...c, on: typeof s.clients[c.site_id] === 'boolean' ? s.clients[c.site_id] : s.all, own: typeof s.clients[c.site_id] === 'boolean' }));
  return { data: { all: s.all, client_day: s.client_day, studio_day: s.studio_day, on_at: null, limits: { client: { def: 10, min: 1, max: 50 }, studio: { def: 50, min: 1, max: 500 } }, cents_each: 1,
    clients, on_count: clients.filter((c) => c.on).length, used_today: 0, month: s.month, reads: READS, never: NEVER, ready: true, can_edit: s.can_edit } };
};
async function askRoutes(page: Page, start: Partial<AskState> = {}) {
  const state: AskState = { all: false, client_day: 10, studio_day: 50, clients: {}, can_edit: true, month: { asked: 0, cents: 0, unknown: 0, sent: 0 }, ...start };
  const puts: Array<{ url: string; body: Record<string, unknown> }> = [];
  await page.route(/\/functions\/v1\/presence\/agency\/portal\/ask(\/clients\/[^/?]+)?$/, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill(json(200, askSetting(state)));
    const body = req.postDataJSON(), url = req.url();
    puts.push({ url: url.replace(/^.*\/agency\/portal\/ask/, '/agency/portal/ask'), body });
    const m = url.match(/\/clients\/([^/?]+)$/);
    if (m) {
      const site = decodeURIComponent(m[1]);
      if (body.on === null || body.on === state.all) delete state.clients[site]; else state.clients[site] = body.on;
      return route.fulfill(json(200, { data: { site_id: site, on: typeof state.clients[site] === 'boolean' ? state.clients[site] : state.all, own: typeof state.clients[site] === 'boolean', all: state.all } }));
    }
    Object.assign(state, body);
    return route.fulfill(json(200, { data: { all: state.all, client_day: state.client_day, studio_day: state.studio_day, clients: state.clients } }));
  });
  return puts;
}

test.describe('item 235 — Ask a question, the studio’s side', () => {
  test('Settings: off for every client to start; the owner turns it on and sets the two limits', async ({ page }) => {
    await installApp(page, { api: { ...SETTINGS_API, '/portal/context': AGENCY_CTX() } });
    const puts = await askRoutes(page);
    await page.goto('/settings.html#portalAsk');
    const card = page.locator('#portalAsk');
    await expect(card).toBeVisible();
    await expect(page.locator('#portalAskHead')).toHaveText('Ask a question');
    const sw = page.getByRole('switch', { name: /^On for every client/ });
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(card).toContainText('Off for every client. About 1¢ a question. Every answer says it’s from AI, and you can read each one on Client portal.');
    await expect(page.locator('#portalAskNever')).toContainText('It reads only what each client’s own portal shows them: their projects, invoices, papers and files. Each client’s card lists what it can never see:');
    await expect(page.locator('#portalAskNever li')).toHaveText(NEVER);
    await expect(page.locator('#portalAskUse')).toContainText('No questions yet this month.');
    await expect(page.locator('#portalAskUse a')).toHaveAttribute('href', '/client-portal.html#asks');
    await sw.click();
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toEqual({ url: '/agency/portal/ask', body: { all: true } });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(card).toContainText('On for every client.');
    await expect(card.locator('.nsaved')).toHaveText('Saved');
    // the limits: a number in bounds saves; one out of bounds is said and nothing is sent
    const each = page.getByRole('spinbutton', { name: 'Each client' });
    await expect(each).toHaveValue('10');
    await expect(page.getByRole('spinbutton', { name: 'All your clients together' })).toHaveValue('50');
    await each.fill('5');
    await each.press('Tab');
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]).toEqual({ url: '/agency/portal/ask', body: { client_day: 5 } });
    await expect(page.getByRole('spinbutton', { name: 'Each client' })).toHaveValue('5');
    const together = page.getByRole('spinbutton', { name: 'All your clients together' });
    await together.fill('900');
    await together.press('Tab');
    await expect(page.getByText('Choose a number from 1 to 500.')).toBeVisible();
    await expect(together).toHaveValue('50');
    expect(puts).toHaveLength(2);
  });

  test('Settings: this month’s questions and their cost, and a role that can’t change it is told who can', async ({ page }) => {
    await installApp(page, { api: { ...SETTINGS_API, '/portal/context': AGENCY_CTX() } });
    await askRoutes(page, { all: true, can_edit: false, month: { asked: 4, cents: 3.6, unknown: 1, sent: 1 } });
    await page.goto('/settings.html#portalAsk');
    await expect(page.locator('#portalAskUse')).toContainText('This month: 4 questions, about 4¢. 1 it couldn’t answer, 1 sent on to your Inbox.');
    await expect(page.getByRole('switch', { name: /^On for every client/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#portalAskNote')).toHaveText('Only your studio’s owner or an admin can change this, as it costs money.');
    await expect(page.getByRole('spinbutton', { name: 'Each client' })).toBeDisabled();
  });

  test('Settings inside one client: their own choice, then back to the studio’s', async ({ page }) => {
    await installApp(page, { api: { ...SETTINGS_API, '/portal/context': AGENCY_CTX({ scope: { site_id: S2, name: 'Harbor Dental' } }) } });
    const puts = await askRoutes(page);
    await page.goto(`/settings.html?client=${S2}#portalAsk`);
    const card = page.locator('#portalAsk');
    await expect(card).toBeVisible();
    await expect(page.locator('#portalAskHint')).toHaveText('For Harbor Dental alone. Starts the same as your studio’s choice.');
    const sw = page.getByRole('switch', { name: /^Ask a question/ });
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(card.locator('.pchip')).toHaveText('Same as your studio');
    await expect(card.getByRole('spinbutton')).toHaveCount(0);   // the limits are the studio's, set at studio level
    await sw.click();
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toEqual({ url: `/agency/portal/ask/clients/${S2}`, body: { on: true } });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(card.locator('.pchip')).toHaveText('On for Harbor Dental');
    await expect(page.locator('#portalAskUse a')).toHaveAttribute('href', `/client-portal.html?asks=${S2}#asks`);
    await page.getByRole('button', { name: 'Back to your studio’s choice' }).click();
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]).toEqual({ url: `/agency/portal/ask/clients/${S2}`, body: { on: null } });
    await expect(card.locator('.pchip')).toHaveText('Same as your studio');
    await expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  test('Client portal: the questions clients asked, with the answers they were shown, newest first', async ({ page }) => {
    const OVERVIEW = { data: { address: 'https://app.example/portal.html?studio=x', slug: '', counts: { active: 2, waiting: 0, expired: 0, recent: 1, joined: 2, none: 0 },
      clients: [{ site_id: S1, name: 'Bacchus Kitchen', state: 'joined', invited_at: '2026-11-01T17:00:00Z', seen_at: '2026-12-04T17:00:00Z', linked: true }, { site_id: S2, name: 'Harbor Dental', state: 'joined', invited_at: '2026-11-02T17:00:00Z', seen_at: '2026-12-05T15:00:00Z', linked: true }],
      setup: [{ key: 'logo', done: true }, { key: 'parts', done: true }, { key: 'welcome', done: true }, { key: 'preview', done: true }, { key: 'invite', done: true }], can_edit: true } };
    const first = [
      { id: AID, client_site_id: S2, client: 'Harbor Dental', question: 'When is my deposit due?', answer: 'Your deposit, #1004, is due Dec 15, 2026.', outcome: 'answered', cost_cents: 0.9, sent: false, sent_at: null, request_id: null, at: '2026-12-05T16:00:00Z' },
      { id: AID2, client_site_id: S1, client: 'Bacchus Kitchen', question: 'When does the next phase start?', answer: DONT_KNOW, outcome: 'unknown', cost_cents: 0.8, sent: true, sent_at: '2026-12-04T17:05:00Z', request_id: 'r1', at: '2026-12-04T17:00:00Z' },
    ];
    const older = [{ id: '44444444-4444-4444-8444-444444444444', client_site_id: S1, client: 'Bacchus Kitchen', question: 'Is my site live?', answer: null, outcome: 'failed', cost_cents: 0.2, sent: false, sent_at: null, request_id: null, at: '2026-12-01T17:00:00Z' }];
    const asked: string[] = [];
    await installApp(page, { api: { '/portal/context': AGENCY_CTX(), '/agency/portal/overview': OVERVIEW } });
    await page.route('**/functions/v1/presence/agency/portal/asks**', (route: Route) => {
      const u = new URL(route.request().url()); asked.push(u.search);
      return route.fulfill(json(200, { data: u.searchParams.get('before') ? { asks: older, more: false, ready: true } : { asks: first, more: true, ready: true } }));
    });
    await page.goto('/client-portal.html#asks');
    const card = page.locator('#asks');
    await expect(card.getByRole('heading', { name: 'Questions clients asked' })).toBeVisible();
    await expect(card.locator('.ask-row')).toHaveCount(2);
    const one = card.locator(`[data-ask="${AID}"]`);
    await expect(one.locator('.ah b')).toHaveText('Harbor Dental');
    await expect(one.locator('.achip')).toHaveText('AI answered');
    await expect(one.locator('.aq')).toHaveText('“When is my deposit due?”');
    await expect(one.locator('.aa .aimark')).toHaveText('AI');
    await expect(one.locator('.aa')).toContainText('Your deposit, #1004, is due Dec 15, 2026.');
    const two = card.locator(`[data-ask="${AID2}"]`);
    await expect(two.locator('.achip')).toHaveText(['It didn’t know', 'Sent to your Inbox']);
    await card.getByRole('button', { name: 'Show older questions' }).click();
    await expect(card.locator('.ask-row')).toHaveCount(3);
    await expect(card.locator('.ask-row').last().locator('.achip')).toHaveText('No answer, the call failed');
    await expect(card.getByRole('button', { name: 'Show older questions' })).toHaveCount(0);
    expect(asked).toEqual(['', `?before=${encodeURIComponent('2026-12-04T17:00:00Z')}`]);
  });

  test('Client portal: one client’s questions, from Settings inside that client', async ({ page }) => {
    const OVERVIEW = { data: { address: 'https://app.example/portal.html?studio=x', slug: '', counts: { active: 1, waiting: 0, expired: 0, recent: 1, joined: 1, none: 0 },
      clients: [{ site_id: S2, name: 'Harbor Dental', state: 'joined', invited_at: '2026-11-02T17:00:00Z', seen_at: '2026-12-05T15:00:00Z', linked: true }], setup: [], can_edit: true } };
    const asked: string[] = [];
    await installApp(page, { api: { '/portal/context': AGENCY_CTX(), '/agency/portal/overview': OVERVIEW } });
    await page.route('**/functions/v1/presence/agency/portal/asks**', (route: Route) => { asked.push(new URL(route.request().url()).search); return route.fulfill(json(200, { data: { asks: [], more: false, ready: true } })); });
    await page.goto(`/client-portal.html?asks=${S2}#asks`);
    await expect(page.locator('#asksList')).toContainText('Only Harbor Dental’s questions.');
    await expect(page.locator('#asksList')).toContainText('No questions yet.');
    await expect(page.locator('#asksList').getByRole('link', { name: 'Show every client' })).toHaveAttribute('href', '/client-portal.html#asks');
    expect(asked).toEqual([`?client=${S2}`]);
  });
});

// ── the studio's Usage numbers: what the AI answers cost ──
test.describe('item 235 — Ask a question, on Usage', () => {
  const USAGE_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }, { key: 'usage', label: 'Usage', href: '/usage.html', hidden: true }] }, ...STUDIO_LEVEL_NAV.slice(1)];
  const SITES = [
    { site_id: S1, name: 'Bacchus Kitchen', edition: 'presence', state: 'live', state_words: 'Live', address: 'https://bacchus.example', domain: null },
    { site_id: S2, name: 'Harbor Dental', edition: 'presence', state: 'live', state_words: 'Live', address: 'https://harbor.example', domain: null },
  ];
  const use = (over: Record<string, unknown>) => ({ publishes: 2, restores: 0, skipped: 0, cost_cents: 20, publishes_why: null, burst: null, storage: { bytes: 1048576, files: 3 }, visits: { value: 10, prior: 10 }, visits_why: null, ...over });
  const usage = (asks: unknown, a1: unknown, a2: unknown) => ({
    data: { [S1]: use(a1 ? { asks: a1 } : {}), [S2]: use(a2 ? { asks: a2 } : {}) },
    totals: { publishes: 4, restores: 0, skipped: 0, cost_cents: 40, bytes: 2097152, files: 6, visits: 20 },
    days: Array.from({ length: 5 }, (_, i) => ({ day: `2026-12-0${i + 1}`, publishes: i === 1 ? 4 : 0 })),
    month: '2026-12', month_label: 'December', visits_month: '2026-11', visits_label: 'November', prior_label: 'October',
    plan: { cost_cents: 10, credits: 15, host: { ok: false, why: 'no_token' } }, storage_limit: 1073741824, asks, partial: false,
  });
  const open = async (page: Page, body: unknown) => {
    await installApp(page, { api: { '/portal/context': AGENCY_CTX({ nav: USAGE_NAV, edition_key: 'agency', edition_name: 'Agency' }), '/agency/sites': { data: SITES, partial: false, can_open: true, can_create: true, trash: [], trash_days: 90 } } as never });
    await page.route(/\/functions\/v1\/presence\/agency\/usage(\?.*)?$/, (route: Route) => route.fulfill(json(200, body)));
    await page.goto('/usage.html');
    await expect(page.locator('.uband')).toBeVisible();
  };

  test('the month’s questions in clients’ portals and what the AI answers cost, and each client’s own', async ({ page }) => {
    await open(page, usage({ count: 3, cost_cents: 2.7 }, { count: 3, cost_cents: 2.7 }, { count: 0, cost_cents: 0 }));
    await expect(page.locator('#askCost')).toHaveText('3 questions in your clients’ portals, about 3¢ for the AI answers');
    await expect(page.locator(`tr[data-site="${S1}"] .ca.ask`)).toHaveText('3 questions to AI · about 3¢');
    await expect(page.locator(`tr[data-site="${S2}"] .ca.ask`)).toHaveCount(0);   // none asked: nothing said
  });

  test('before the database step, or with none asked, Usage says nothing about it', async ({ page }) => {
    await open(page, usage(null, null, null));
    await expect(page.locator('#askCost')).toHaveCount(0);
    await expect(page.locator('.ca.ask')).toHaveCount(0);
  });
});

// ── privacy-r10 (L1): the clients' questions are for the roles that see the studio's whole book ──
test.describe('Questions clients asked, by role (privacy-r10)', () => {
  test('a teammate the server doesn’t show the questions to sees no Questions block, not “couldn’t load”', async ({ page }) => {
    const OVERVIEW = { data: { address: 'https://app.example/portal.html?studio=x', slug: '', counts: { active: 1, waiting: 0, expired: 0, recent: 1, joined: 1, none: 0 },
      clients: [{ site_id: S2, name: 'Harbor Dental', state: 'joined', invited_at: '2026-11-02T17:00:00Z', seen_at: '2026-12-05T15:00:00Z', linked: true }], setup: [], can_edit: false } };
    await installApp(page, { api: { '/portal/context': AGENCY_CTX(), '/agency/portal/overview': OVERVIEW } });
    await page.route('**/functions/v1/presence/agency/portal/asks**', (route: Route) => route.fulfill(json(403, { error: 'forbidden', message: 'Your role doesn’t include this.' })));
    await page.goto('/client-portal.html');
    await expect(page.locator('#asks')).toBeHidden();
    await expect(page.locator('body')).not.toContainText('Your clients’ questions couldn’t load just now');
  });
});
