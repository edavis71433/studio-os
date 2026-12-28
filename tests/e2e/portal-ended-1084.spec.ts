import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock, daysFrom } from './helpers/clock';

// Builder item 1084: after a client's last day their portal said the work had ended, and right under it that the
// website was being built: the days until its launch, a launch day card, to-dos, and buttons (Write to, Message, Ask
// for a call, Ask for a change, Send a file) the server refuses. For those 30 days it shows only what they can still
// do: see and download their files, invoices and agreements, and pay what they owe. The answers below are the
// server's own for a past client (tests/presence/past_client_reads_1084_test.mjs holds them to it).

test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const NOW = '2027-01-10T18:00:00Z', PID = '11111111-1111-4111-8111-111111111111', OLD = '22222222-2222-4222-8222-222222222222';
const FILE = '44444444-4444-4444-8444-444444444444', SUP = '77777777-7777-4777-8777-777777777777', STUDIO_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const ago = (n: number) => daysFrom(NOW, -n), day = (n: number) => daysFrom(NOW, n).slice(0, 10);
const PHASE = { state: 'read_only', ended: '2026-12-31', until: '2027-01-30', studio_name: 'Marlow & Co', studio_email: 'hello@marlow.example' };
const CTX = (phase: unknown = PHASE, email: string | null = 'hello@marlow.example') => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'],
  is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [],
  studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: STUDIO_SITE, cover_url: null, font: 'fraunces' }, client_first_name: 'Maria',
  portal: phase ? { off: ['book', 'services'], welcome: '', home_off: ['updates'], signin: { google: false, password: true }, reply: {} } : { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: '' } },
  portal_phase: phase ? { ...(phase as object), studio_email: email } : null,
} });
const ENDED = { id: PID, name: 'Juniper Floral website', status: 'ended', start_date: null, target_date: null };
const BUNDLE = { data: {
  project: ENDED,
  milestones: [{ id: 'm1', title: 'Kick-off', status: 'complete', due_date: '2026-12-01', completed_at: ago(40) }, { id: 'm2', title: 'Design', status: 'open', due_date: day(5) }, { id: 'm3', title: 'Launch', status: 'open', due_date: day(25) }],
  tasks: [{ id: 't1', title: 'Send your logo and photos', status: 'done', client_action_required: true, source: 'checklist:content' }],
  events: [{ id: 'e1', kind: 'deliverable_added', created_at: ago(20), detail: { title: 'Colours and type.pdf' } }], surveys: [], progress: { total: 4, done: 1, pct: 25 },
  deliverables: [{ id: FILE, title: 'Colours and type.pdf', created_at: ago(20) }],
  approvals: [{ id: '33333333-3333-4333-8333-333333333333', title: 'Colours', subject_type: 'milestone', status: 'approved', summary: '', content_hash: 'h1', created_at: ago(30), decided_at: ago(28) }],
} };
const LIVE = { data: { published: true, site: { url: 'https://juniperfloral.example', last_published_at: '2026-11-29T18:00:00Z' }, search: null,
  month: { visitors: 214, pageviews: 520, actions: 11, weekly: [40, 50, 60, 64], top_pages: [], sources: [], top_source: null, has_data: true } } };
const NONE = { data: { published: false, no_website: true, month: null, search: null } };
const API = (over: Record<string, unknown> = {}) => ({
  '/portal/context': CTX(),
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [{ id: 'n1', kind: 'deliverable_added', label: 'Your studio shared a file', detail: { title: 'Colours and type.pdf' }, href: `/projects/${PID}#files`, created_at: ago(20), read: false }], unread_count: 1 },
  '/client/projects': { data: [ENDED, { id: OLD, name: 'Logo', status: 'complete', target_date: day(40) }] },
  [`/client/projects/${PID}`]: BUNDLE,
  [`/client/projects/${OLD}`]: { data: { ...BUNDLE.data, project: { id: OLD, name: 'Logo', status: 'complete', target_date: day(40) }, deliverables: [], events: [], approvals: [], tasks: [] } },
  [`/client/projects/${PID}/messages`]: { data: [{ id: 'g1', body: 'Thank you for everything.', author_kind: 'staff', created_at: ago(12) }] },
  [`/client/projects/${OLD}/messages`]: { data: [] },
  [`/client/projects/${PID}/report`]: { data: { summary: null } }, [`/client/projects/${OLD}/report`]: { data: { summary: null } },
  '/client/documents': { data: { documents: [{ id: 'd2', kind: 'contract', title: 'Website agreement', status: 'signed', signed_at: ago(60), created_at: ago(61), view_url: 'https://papers.example/d2' }] } },
  '/client/billing': { data: { invoices: [{ id: 'i1', name: 'Website, last part', number: '1042', amount: 1200, status: 'open', state: 'upcoming', due_date: day(9), created_at: ago(14), pay_url: 'https://pay.example/i1', view_url: 'https://papers.example/i1' }],
    retainers: [{ id: 'r1', name: 'Care plan', amount: 90, interval: 'month', status: 'active', next_charge: day(12), can_cancel: true, can_update_card: true, charges: [] }] } },
  '/client/reports': { data: { reports: [{ month: '2026-12' }] } },
  '/client/support': { data: [{ id: SUP, subject: 'New opening hours', status: 'open', created_at: ago(30), updated_at: ago(29) }] },
  [`/client/support/${SUP}`]: { data: { request: { id: SUP, subject: 'New opening hours', status: 'open', project_id: null, created_at: ago(30), body: 'We open at 8 on Saturdays now.' }, messages: [] } },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: { contact: { name: 'Marlow & Co', phone: '555 0100', email: 'hello@marlow.example', hours: '' }, website: null, guides: [{ title: 'Change your hours', body: 'Open Business info.' }], videos: [], files: [] } },
  '/client/portal-pages': { data: { pages: [{ id: 'pg1', title: 'How we work', sub: '', words: 'We talk on Mondays.', items: [] }], links: [{ label: 'Book a visit', to: 'book' }] } },
  '/client/ask': { data: { on: false } }, '/client/website-stats': NONE, '/client/website-thumb': { status: 404, body: { error: 'not_shared_yet' } }, '/client/domain': { data: { domain: null } },
  '/client/book': { data: { site_id: STUDIO_SITE, open: true } }, '/connections/ask': { data: { providers: [], asked_at: null, asked_by: '' } },
  '/portal/members': { data: [{ id: 'mm1', email: 'sam@juniperfloral.example', role: 'business_owner', status: 'active' }] }, '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
  ...over,
});
/** What the page sent, apart from reading. */
const WRITES = new WeakMap<Page, string[]>();
async function open(page: Page, over: Record<string, unknown> = {}, path = '/client.html'): Promise<void> {
  const sent: string[] = []; WRITES.set(page, sent);
  page.on('request', (r) => { const at = r.url().split('/functions/v1/presence')[1]; if (at && r.method() !== 'GET' && r.method() !== 'OPTIONS') sent.push(`${r.method()} ${at.split('?')[0]}`); });
  await pinClock(page, NOW);
  await installApp(page, { api: API(over) as never });
  await page.goto(path);
}
const tab = (page: Page, t: string) => page.locator(`#tabnav .tab[data-tab="${t}"]`).first().click();
/** The words of every button and field that can be used on the page as it stands. */
const doors = (page: Page) => page.locator('#main').evaluate((m) => [...m.querySelectorAll('button,textarea,input,select')].filter((e) => (e as HTMLElement).offsetParent !== null)
  .map((e) => (e.getAttribute('aria-label') || (e as HTMLInputElement).placeholder || e.textContent || '').replace(/\s+/g, ' ').trim()));
const SENDS = /\b(write|message|send|reply|ask|book|call|share|choose a file|add them|remove|mark done|approve|request)\b/i;
const nothingSends = async (page: Page, where: string) => { const d = await doors(page); expect(d.filter((w) => SENDS.test(w)), `${where}: ${d.join(' | ')}`).toEqual([]); };
const nothingAhead = (page: Page) => expect(page.locator('#main')).not.toContainText(/launch(ing)? (in|day|today|tomorrow)|days to go|on its way|is building it|keeps it running|keeps an eye|your move|’s move|Needs your OK|Say hello|Write starts|we’ll flag|gets? back to you/i);

test.describe('after a client’s last day', () => {
  test('Home says what is there for them: no launch day, no to-dos, no button that would be refused', { tag: '@touch' }, async ({ page }) => {
    await open(page);
    await expect(page.locator('#endedBar')).toContainText('Your work with Marlow & Co has ended.');
    await expect(page.locator('#home-hero .sub')).toHaveText('Your files, invoices and agreements are all here.');
    // on a phone the greeting pulls itself up to the top edge: it lay over the last line of what is said here
    const at = (id: string, side: 'top' | 'bottom') => page.locator(id).evaluate((e, k) => e.getBoundingClientRect()[k], side);
    const foot = await at('#endedBar', 'bottom'), head = await at('#home-hero', 'top');
    expect(head, 'the greeting starts under the words').toBeGreaterThanOrEqual(foot);
    await expect(page.locator('#needs-h')).toHaveText('Needs you · 1');   // what they owe, and nothing else
    await expect(page.locator('#needs-body').getByRole('link', { name: 'Pay — Website, last part' })).toHaveAttribute('href', 'https://pay.example/i1');
    await settled(page);
    await expect(page.locator('#hero-site')).toBeHidden();
    await expect(page.locator('.launchcard')).toHaveCount(0);
    await expect(page.locator(`[data-proj="${PID}"] .pstatus`)).toHaveText('Ended');
    await expect(page.locator(`[data-proj="${OLD}"] p`).first()).toHaveText('Status: Done');   // it read “Done · target Feb 19”: a day ahead of a job that is over
    await expect(page.locator(`#glance-${PID}`)).toBeEmpty();
    await expect(page.locator('#home-do .dobtn')).toHaveText(['Get your files', 'Pay a bill']);
    await expect(page.locator('#home-studio').getByRole('link', { name: 'hello@marlow.example' })).toHaveAttribute('href', 'mailto:hello@marlow.example');
    await nothingSends(page, 'Home'); await nothingAhead(page);
    await page.locator('#do-files').click();
    await expect(page.locator('#main h1')).toHaveText('Documents');
  });

  test('a website that is live is said to be live, and no more than that', async ({ page }) => {
    await open(page, { '/client/website-stats': LIVE });
    await expect(page.locator('#hero-site .hline')).toHaveText('Live since November 29.');
    await expect(page.locator('#hero-site .hsub')).toHaveText('214 people visited this month.');
    await expect(page.locator('#hero-site').getByRole('link', { name: 'See your site' })).toBeVisible();
    await settled(page);
    await nothingSends(page, 'Home, live'); await nothingAhead(page);
  });

  for (const [name, stats, line, sub] of [
    ['isn’t answering', { data: { ...LIVE.data, down: true, told: true } }, 'Your website isn’t answering right now.', 'Marlow & Co has been told. We look again every 15 minutes, so open this page later to see if it’s back.'],
    ['is offline', { data: { ...LIVE.data, offline: true } }, 'Your website is offline right now.', 'Visitors can’t see it.'],
    ['is hosted elsewhere', { data: { ...LIVE.data, elsewhere: true, month: null } }, 'Live since November 29.', ''],
  ] as const) {
    test(`a website that ${name}: told plainly, with no button to write`, async ({ page }) => {
      await open(page, { '/client/website-stats': stats });
      await expect(page.locator('#hero-site .hline')).toHaveText(line);
      await expect(page.locator('#hero-site .hsub')).toHaveText(sub);
      await settled(page);
      await nothingSends(page, name); await nothingAhead(page);
    });
  }

  test('nothing owed: the list says so and promises nothing', async ({ page }) => {
    await open(page, { '/client/billing': { data: { invoices: [], retainers: [] } } });
    await expect(page.locator('#needs-body')).toContainText('Nothing needs you right now.');
    await settled(page);
    await nothingAhead(page);
  });

  test('Messages can be read and not written, on every conversation', { tag: '@touch' }, async ({ page }) => {
    await open(page);
    await tab(page, 'messages');
    await expect(page.locator('#mrows .mrow')).toHaveCount(2);   // the empty one has nothing to read
    await expect(page.locator('.mlsub')).toHaveText('What you and Marlow & Co wrote.');
    await nothingSends(page, 'Messages');
    await page.locator('#mrows .mrow').filter({ hasText: 'Juniper Floral website' }).click();
    await expect(page.locator('#mpbody')).toContainText('Thank you for everything.');
    await settled(page);
    await nothingSends(page, 'a project’s conversation');
    const back = page.locator('#mback'); if (await back.isVisible()) await back.click();
    await page.locator('#mrows .mrow').filter({ hasText: 'New opening hours' }).click();
    await expect(page.locator('#mpbody')).toContainText('We open at 8 on Saturdays now.');
    await settled(page);
    await nothingSends(page, 'a request'); await nothingAhead(page);
  });

  test('Documents: Pay, Save and Download stay, a retainer can be stopped, and nothing is sent in', async ({ page }) => {
    await open(page, { 'POST /client/retainers/r1/cancel': { data: { ok: true } } });
    await tab(page, 'documents');
    await expect(page.locator('#shelf')).toContainText('Website agreement');
    await expect(page.locator('#shelf').getByRole('link', { name: /Pay/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save — Colours and type.pdf' })).toBeVisible();
    await nothingSends(page, 'Documents');
    await page.getByRole('button', { name: 'Cancel retainer' }).click();
    await page.getByRole('button', { name: 'Yes, cancel it' }).click();
    await expect.poll(() => WRITES.get(page)).toContain('POST /client/retainers/r1/cancel');
  });

  test('a project: what was done, its files and what was said, and nobody’s next move', async ({ page }) => {
    await open(page);
    await page.locator(`[data-proj="${PID}"]`).click();
    await expect(page.locator('.statuschip')).toHaveText('Ended');
    await expect(page.locator('#sec-overview .track li')).toHaveCount(1);
    await expect(page.locator('#sec-overview')).toContainText('Kick-off');
    await expect(page.locator('#sec-overview')).not.toContainText(/Every step|Waiting on you|Planned for|Up next/);
    await expect(page.locator('#sec-overview .hl')).toHaveText(['Milestones1 done', 'Files shared1']);   // “Progress 25%” and “1 of 3” spoke of work that isn’t coming
    await expect(page.locator('#sec-files')).toContainText('Colours and type.pdf');
    await expect(page.locator('#ptl')).toContainText('Thank you for everything.');
    await settled(page);
    await nothingSends(page, 'a project'); await nothingAhead(page);
  });

  test('a project that was finished before they left names no day ahead either', async ({ page }) => {
    await open(page);
    await page.locator(`[data-proj="${OLD}"]`).click();
    await expect(page.locator('.statuschip')).toHaveText('Done');
    await expect(page.locator('#sec-overview')).not.toContainText(/target/i);
  });

  test('Help holds what the studio left, and Account the sign-in and the hand-over pack', async ({ page }) => {
    await open(page);
    await expect(page.locator('#tabnav .tab[data-tab="ask"] .tl').first()).toHaveText('Help');
    await tab(page, 'ask');
    await expect(page.locator('#main h1')).toHaveText('Help');
    await expect(page.locator('#main')).toContainText('How we work');
    await expect(page.locator('#main')).not.toContainText(/How do I send my studio a file|Book a visit|Still need help/);
    await nothingSends(page, 'Help');
    await tab(page, 'account');
    await expect(page.locator('#packGet')).toBeVisible();
    await expect(page.locator('#signout2')).toBeVisible();
    await expect(page.locator('#sec-people, #sec-phone')).toHaveCount(0);
    await nothingSends(page, 'Account');
  });

  test('every button on Home and in Help and Account can be pressed without one refusal', async ({ page }) => {
    await open(page, { '/client/website-stats': LIVE });
    for (const t of ['home', 'ask']) {
      await tab(page, t); await settled(page);
      const n = await page.locator('#main button:visible').count();
      for (let i = 0; i < n; i++) {
        await tab(page, t); await settled(page);
        const b = page.locator('#main button:visible').nth(i);
        if (await b.count()) await b.click();
        await settled(page);
      }
    }
    expect((WRITES.get(page) || []).filter((w) => w !== 'POST /client/notifications/read')).toEqual([]);
  });

  test('an old email’s link to a request opens it to be read', async ({ page }) => {
    await open(page, { '/client/support': { data: [] } }, `/client.html?support=${SUP}`);
    await expect(page.locator('#sthread')).toContainText('We open at 8 on Saturdays now.');
    await nothingSends(page, 'an older request');
  });

  test('they stay after all: at the next load the portal is as it was', async ({ page }) => {
    await open(page);
    await expect(page.locator('#endedBar')).toBeVisible();
    await page.route('**/functions/v1/presence/portal/context*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CTX(null)) }));
    await page.evaluate(() => (window as unknown as { load: () => Promise<void> }).load());
    await expect(page.locator('#endedBar')).toBeHidden();
    await expect(page.locator('#do-change')).toBeVisible();
    await expect(page.locator('#stud-write')).toBeVisible();
    await expect(page.locator('#tabnav .tab[data-tab="ask"] .tl').first()).toHaveText('Ask');
    await tab(page, 'messages');
    await expect(page.locator('#mnew')).toBeVisible();
  });
});
