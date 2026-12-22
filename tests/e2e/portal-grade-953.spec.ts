import { test, expect, type Page, type Locator } from '@playwright/test';
import { installApp, settled, animationsDone } from './helpers/app';
import { pinClock, daysFrom } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Builder item 953: what stood out when the live portal was looked at on an iPhone's screen (Dec 22 2026).
//   1. The launch day card's date could hardly be read in light mode (grey on dark, 2.84 to 1) and was 15px, not 28.
//   2. A website that is already live said "Live since …" and "35 days to go" at the first look at Home.
//   3. Pay, Save, Open, the filters, Approve, Send and others took less than a finger's 44px.
//   4. A project's five number tiles left an empty box, a long question dropped its plus sign to a second row,
//      and Messages ran two sentences together when the studio's reply hours were set.

const NOW = '2026-12-22T18:00:00Z', LAUNCH = '2027-01-26';   // 35 days on
const PID = '11111111-1111-4111-8111-111111111111', AW = '22222222-2222-4222-8222-222222222222', AF = '33333333-3333-4333-8333-333333333333';
const FILE = '44444444-4444-4444-8444-444444444444', SUP = '77777777-7777-4777-8777-777777777777', STUDIO_SITE = 'cccccccc-3333-4333-8333-cccccccccccc';
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const day = (n: number) => daysFrom(NOW, n).slice(0, 10);

const NOT_LIVE = { data: { published: false, month: null, search: null } };
const LIVE = { data: { published: true, site: { url: 'https://juniperfloral.example', last_published_at: '2026-11-29T18:00:00Z' }, search: null,
  month: { visitors: 214, pageviews: 520, actions: 11, weekly: [40, 50, 60, 64], top_pages: [{ path: '/', views: 200 }], sources: [{ source: 'Google', share: 60 }], top_source: { source: 'Google', visitors: 120 }, has_data: true } } };

const CTX = (over: { studio?: Record<string, unknown>; portal?: Record<string, unknown> } = {}) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [],
  studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: STUDIO_SITE, cover_url: null, font: 'fraunces', ...(over.studio || {}) },
  client_first_name: 'Maria',
  portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: 'Mon to Fri, 9 to 5' }, ...(over.portal || {}) },
} });
const PROJECT = { id: PID, name: 'juniperfloral.example', status: 'active', target_date: LAUNCH };
const BUNDLE = { data: {
  project: PROJECT,
  milestones: [{ id: 'm1', title: 'Kick-off', status: 'complete', due_date: day(-20), completed_at: daysFrom(NOW, -20) }, { id: 'm2', title: 'Design', status: 'open', due_date: day(5) }, { id: 'm3', title: 'Launch', status: 'open', due_date: LAUNCH }],
  tasks: [{ id: 't1', title: 'Send your logo and photos', status: 'todo', client_action_required: true, source: 'checklist:content' }, { id: 't2', title: 'Write a few words about your shop', status: 'todo', client_action_required: true }],
  events: [{ id: 'e1', kind: 'deliverable_added', created_at: daysFrom(NOW, -2), detail: { title: 'Colours and type.pdf' } }],
  surveys: [{ id: 'sv1', title: 'About your business' }], progress: { total: 4, done: 1, pct: 25 },
  deliverables: [{ id: FILE, title: 'Colours and type.pdf', created_at: daysFrom(NOW, -2) }, { id: '55555555-5555-4555-8555-555555555555', title: 'Logo idea.png', created_at: daysFrom(NOW, -3) }],
  approvals: [
    { id: AW, title: 'Your website draft', subject_type: 'website', status: 'pending', summary: 'Does this feel like your shop?', content_hash: 'h1', created_at: daysFrom(NOW, -1) },
    { id: AF, title: 'Logo idea', subject_type: 'deliverable', subject_id: '55555555-5555-4555-8555-555555555555', status: 'pending', summary: 'Which one do you like?', content_hash: 'h2', created_at: daysFrom(NOW, -1) },
  ],
} };
const INVOICES = [
  { id: 'i1', name: 'Website, first half', number: '1042', amount: 1200, status: 'open', state: 'upcoming', due_date: day(9), created_at: daysFrom(NOW, -4), pay_url: 'https://pay.example/i1', view_url: 'https://papers.example/i1' },
  { id: 'i2', name: 'Logo', number: '1031', amount: 300, status: 'paid', state: 'paid', due_date: day(-30), paid_at: daysFrom(NOW, -31), created_at: daysFrom(NOW, -40), view_url: 'https://papers.example/i2',
    payments: [{ id: 'p1', amount: 100, paid_at: daysFrom(NOW, -35), method: 'Card', view_url: 'https://papers.example/p1' }, { id: 'p2', amount: 100, paid_at: daysFrom(NOW, -33), method: 'Card', view_url: 'https://papers.example/p2' }], paid_so_far: 200, total: 500, parts_cents: 20000 },
];
const RETAINER = { id: 'r1', name: 'Care plan', amount: 90, interval: 'month', status: 'active', next_charge: day(12), can_cancel: true, can_update_card: true, charges: [{ at: daysFrom(NOW, -18), amount: 90, refunded: 0, receipt_url: 'https://papers.example/c1' }] };

const API = (over: Record<string, unknown> = {}) => ({
  '/portal/context': CTX(),
  '/portal/feed': { data: { role: 'business_owner', moments: [{ id: 'mo1', headline: 'Your photo gallery is ready', summary: 'Twelve photos, in place.', moment_type: 'good_news', created_at: daysFrom(NOW, -1) }], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [PROJECT] },
  [`/client/projects/${PID}`]: BUNDLE,
  [`/client/projects/${PID}/messages`]: { data: [{ id: 'g1', body: 'We’ve started on your home page.', author_kind: 'staff', created_at: daysFrom(NOW, -1) }] },
  [`/client/projects/${PID}/report`]: { data: { summary: null } },
  '/client/documents': { data: { documents: [
    { id: 'd1', kind: 'proposal', title: 'Your new website', amount: 2400, status: 'accepted', created_at: daysFrom(NOW, -45), view_url: 'https://papers.example/d1' },
    { id: 'd2', kind: 'contract', title: 'Website agreement', status: 'signed', signed_at: daysFrom(NOW, -44), created_at: daysFrom(NOW, -45), view_url: 'https://papers.example/d2' },
  ] } },
  '/client/billing': { data: { invoices: INVOICES, retainers: [RETAINER] } },
  '/client/reports': { data: { reports: [{ month: '2026-11' }] } },
  '/client/support': { data: [{ id: SUP, subject: 'New opening hours', status: 'open', created_at: daysFrom(NOW, -3), updated_at: daysFrom(NOW, -2) }] },
  [`/client/support/${SUP}`]: { data: { request: { id: SUP, subject: 'New opening hours', status: 'open', project_id: null, created_at: daysFrom(NOW, -3), body: 'We open at 8 on Saturdays now.' }, messages: [{ id: 's1', body: 'We open at 8 on Saturdays now.', author_kind: 'client', created_at: daysFrom(NOW, -3) }] } },
  '/client/services': { data: [{ id: 'sv', name: 'A photo shoot', description: 'Half a day, your place.', price: '$400', category: 'Photos' }] },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: { contact: { name: 'Marlow & Co', phone: '555 0100', email: 'hello@marlow.example', hours: 'Mon to Fri' }, website: { address: 'https://juniperfloral.example', live_since: '2026-11-29T18:00:00Z' }, guides: [{ title: 'Change your hours', body: 'Open Business info.' }], videos: [{ title: 'A tour of your site', url: 'https://video.example/1' }], files: [{ id: 'k1', name: 'Your logo.svg', url: 'https://papers.example/k1' }] } },
  '/client/portal-pages': { data: { pages: [{ id: 'pg1', title: 'How we work', sub: 'What happens when', words: 'We talk on Mondays.', items: [{ kind: 'file', media_id: FILE, label: 'The plan.pdf' }, { kind: 'link', url: 'https://marlow.example/plan', label: 'The plan online' }] }], links: [{ label: 'Our shop', to: 'https://marlow.example' }, { label: 'Book a visit', to: 'book' }] } },
  '/client/ask': { data: { on: true, ready: true, left_today: 5, day_limit: 10, can_send: true, reads: 'It reads what this portal shows you.', never: ['Other clients'], mine: [{ id: 'q1', question: 'When is my next invoice due?', answer: 'On December 31.', known: true, sent: false, at: daysFrom(NOW, -1) }] } },
  '/client/website-stats': NOT_LIVE,
  '/client/website-thumb': { data: { html: '<html><body><h1>Juniper Floral</h1></body></html>', version: 'draft' } },
  '/client/book': { data: { site_id: STUDIO_SITE, open: true } },
  '/portal/members': { data: [{ id: 'mm1', email: 'sam@juniperfloral.example', role: 'business_owner', status: 'active' }] },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
  ...over,
});

async function open(page: Page, path = '/client.html', over: Record<string, unknown> = {}, opts: { theme?: 'light' | 'dark'; welcomed?: boolean } = {}): Promise<void> {
  await pinClock(page, NOW);
  await installApp(page, { api: API(over) as never });
  await page.addInitScript(([theme, welcomed]) => { try { if (theme) localStorage.setItem('dds-client-theme', theme); if (welcomed) localStorage.setItem('dds-portal-welcomed', '1'); } catch (_) { /* */ } }, [opts.theme || '', opts.welcomed === false ? '' : '1'] as const);
  await page.goto(path);
}
/** GET /client/website-stats, held until the test says so. */
async function heldNumbers(page: Page, status: number, body: unknown): Promise<() => void> {
  let go!: () => void; const wait = new Promise<void>((r) => { go = r; });
  await page.route('**/functions/v1/presence/client/website-stats*', async (route) => { await wait; await route.fulfill(json(status, body)); });
  return go;
}
/** How far words stand out from the box they sit on (WCAG's sum): 4.5 to 1 is the least. */
const contrast = (page: Page, words: string, box: string) => page.evaluate(([w, b]) => {
  const light = (c: string) => { const [r, g, bl] = (c.match(/[\d.]+/g) || []).slice(0, 3).map((v) => { const n = Number(v) / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const one = light(getComputedStyle(document.querySelector(w)!).color), two = light(getComputedStyle(document.querySelector(b)!).backgroundColor);
  return Math.round(((Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05)) * 100) / 100;
}, [words, box] as const);

test.describe('the launch day card', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const accent of ['#8c3b2e', '']) {
      test(`its date is 28px and stands out, ${theme}, ${accent ? 'in the studio’s colour' : 'in the portal’s own'}`, { tag: '@layout' }, async ({ page }) => {
        await open(page, '/client.html', { '/portal/context': CTX({ studio: { accent } }) }, { theme });
        const card = page.locator('#home-studio .launchcard');
        await expect(card.locator('.lv')).toHaveText('Tuesday, Jan 26');
        await expect(card.locator('.ls')).toHaveText('35 days to go.');
        expect(await card.locator('.lv').evaluate((e) => getComputedStyle(e).fontSize)).toBe('28px');
        for (const words of ['.lk', '.lv', '.ls']) expect(await contrast(page, `.launchcard ${words}`, '.launchcard'), `${words} on the card`).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  test('a website that is already live never shows a countdown, not at the first look either', async ({ page }) => {
    await open(page, 'about:blank');
    const answer = await heldNumbers(page, 200, LIVE);
    await page.goto('/client.html');
    await expect(page.locator('#home-studio .studcard')).toBeVisible();   // Home is drawn, the website's numbers still on their way
    await expect(page.locator('.launchcard')).toHaveCount(0);
    answer();
    await expect(page.locator('#hero-site .hline')).toHaveText('Live since November 29.');
    await expect(page.locator('.launchcard')).toHaveCount(0);
  });

  test('a website not live yet has it once the numbers are in, and again at the next visit', async ({ page }) => {
    await open(page, 'about:blank');
    const answer = await heldNumbers(page, 200, NOT_LIVE);
    await page.goto('/client.html');
    await expect(page.locator('#home-studio .studcard')).toBeVisible();
    await expect(page.locator('.launchcard')).toHaveCount(0);
    answer();
    await expect(page.locator('#home-studio .launchcard .ls')).toHaveText('35 days to go.');
    // the studio's card keeps its place under it, and the Home kept for next time (item 228) holds both
    expect(await page.locator('#home-studio').evaluate((e) => [...e.querySelectorAll('.card')].map((c) => (c.classList.contains('launchcard') ? 'launch' : 'studio')))).toEqual(['launch', 'studio']);
    await expect.poll(() => page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('dds-portal-home:')); return k ? /35 days to go/.test(localStorage.getItem(k) || '') : null; })).toBe(true);
    // another tab and back: the numbers are known now, so it is there at once
    await page.locator('#tabnav .tab[data-tab="messages"]').click();
    await page.locator('#tabnav .tab[data-tab="home"]').click();
    await expect(page.locator('#home-studio .launchcard .ls')).toHaveText('35 days to go.');
  });

  test('when the numbers can’t be read nobody can tell, so there is no countdown', async ({ page }) => {
    await open(page, 'about:blank');
    const answer = await heldNumbers(page, 500, { error: 'unavailable' });
    await page.goto('/client.html');
    answer();
    await expect(page.locator('#home-website')).toBeHidden();   // the read has failed
    await expect(page.locator('#home-studio .studcard')).toBeVisible();
    await expect(page.locator('.launchcard')).toHaveCount(0);
  });

  test('with the website card turned off by the studio, it still follows the numbers', async ({ page }) => {
    const off = CTX({ portal: { home_off: ['website'] } });
    await open(page, '/client.html', { '/portal/context': off, '/client/website-stats': LIVE });
    await expect(page.locator('#home-studio .studcard')).toBeVisible();
    await settled(page);
    await expect(page.locator('.launchcard')).toHaveCount(0);
    await open(page, '/client.html', { '/portal/context': off });
    await expect(page.locator('#home-studio .launchcard .ls')).toHaveText('35 days to go.');
  });

  test('a Home kept by the page before this one, with both on it, is not shown again', async ({ page }) => {
    await open(page, 'about:blank');
    const answer = await heldNumbers(page, 200, LIVE);
    // whether the old one was ever on the page, however briefly
    await page.addInitScript(() => { new MutationObserver(() => { if (document.getElementById('old-home')) (window as any).__oldHome = true; }).observe(document, { childList: true, subtree: true }); });
    await page.addInitScript(() => { try { localStorage.setItem('dds-portal-home:e2e-owner', JSON.stringify({ v: 3, at: Date.now(), main: '<header id="home-hero"><h1></h1></header><p id="old-home">Live since November 29. 35 days to go.</p>', nav: '', first: 'Maria', title: '' })); } catch (_) { /* */ } });
    await page.goto('/client.html');
    await expect(page.locator('#home-studio .studcard')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__oldHome === true)).toBe(false);
    answer();
    await expect(page.locator('#hero-site .hline')).toHaveText('Live since November 29.');
  });
});

test.describe('a finger’s 44px, on every page of the portal', { tag: '@touch' }, () => {
  test.beforeEach(() => { test.skip(!test.info().project.use.hasTouch, 'touch screens only: a mouse keeps the compact sizes'); });
  // the walk scrolls each control to the middle and presses round it, so the page mustn't still be gliding there
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));
  const roomy = async (page: Page, within = 'body') => {
    await settled(page); await animationsDone(page);
    const small = await smallTargets(page, within);
    expect.soft(small, say(small)).toEqual([]);
  };
  const DRAFT = { data: { approval: { id: AW, status: 'pending' }, page: '', pages: [{ slug: '', title: 'Home' }, { slug: 'menu', title: 'Menu' }], sections: [{ id: 's1', name: 'The top' }], notes: [], html: '<html><body><h1>Fresh flowers daily</h1></body></html>' } };

  test('Home, before the website is live, with the welcome tour', async ({ page }) => {
    await open(page, '/client.html', {}, { welcomed: false });
    await expect(page.locator('#welcome')).toBeVisible();
    await expect(page.locator('#needs-body .qrow').first()).toBeVisible();
    await roomy(page);
  });
  test('Home, with a live website, and its full picture', async ({ page }) => {
    await open(page, '/client.html', { '/client/website-stats': LIVE });
    await page.locator('#wsmore').click();
    await expect(page.locator('#wsfull')).toBeVisible();
    await roomy(page);
  });
  test('Documents: Pay, Save, Open, the filters, the retainer and the receipts', async ({ page }) => {
    await open(page, '/client.html#documents');
    await expect(page.locator('#shelf .srow').first()).toBeVisible();
    await roomy(page);
    await page.locator('[data-ret-ask]').click();
    await expect(page.locator('[data-ret-yes]')).toBeVisible();
    await roomy(page, '.retwrap');
  });
  test('Messages: the list, a request and a project’s conversation', async ({ page }) => {
    await open(page, '/client.html#messages');
    await expect(page.locator('#mrows .mrow').first()).toBeVisible();
    await roomy(page);
    await page.locator('#mrows .mrow', { hasText: 'New opening hours' }).click();
    await expect(page.locator('#mpane .mpcomposer textarea')).toBeVisible();
    await roomy(page);
    if (await page.locator('#mback').isVisible()) await page.locator('#mback').click();
    await page.locator('#mrows .mrow', { hasText: 'Your new website' }).click();
    await expect(page.locator('#mmsg')).toBeVisible();
    await roomy(page);
  });
  test('Write, Ask for a service and Book a call', async ({ page }) => {
    await open(page, '/client.html#messages', { [`/book/${STUDIO_SITE}/types`]: { data: { enabled: true, types: [{ id: 'ty1', name: 'A short call', duration_min: 20 }], today: day(0), timezone: 'America/Los_Angeles', max_days_ahead: 30 } }, [`/book/${STUDIO_SITE}/days`]: { data: { today: day(0), last: day(30), open: [day(1), day(2)], next: `${day(1)}T10:00` } }, [`/book/${STUDIO_SITE}/slots`]: { data: { slots: [`${day(1)}T10:00`, `${day(1)}T10:30`] } } });
    await page.locator('#mnew').click();
    await expect(page.locator('#mpane textarea')).toBeVisible();
    await roomy(page);
    if (await page.locator('#mback').isVisible()) await page.locator('#mback').click();
    await page.locator('#msvc').click();
    await expect(page.getByRole('button', { name: /Ask for this/ })).toBeVisible();
    await roomy(page);
    await page.getByRole('button', { name: /Ask for this/ }).click();
    await expect(page.locator('#sr-need')).toBeVisible();
    await roomy(page);
    await page.locator('#back').click();
    await page.locator('#sheetBack').click();
    await page.locator('#mbook').click();
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.locator('[data-slot]').first()).toBeVisible();
    await roomy(page);
    await page.locator('[data-slot]').first().click();
    await expect(page.locator('#bk-go')).toBeVisible();
    await roomy(page);
  });
  test('Ask, and a page the studio wrote', async ({ page }) => {
    await open(page, '/client.html#ask');
    await expect(page.locator('#faqBody .faq-item').first()).toBeVisible();
    await page.locator('#askPast summary').click();
    await roomy(page);
    await page.locator('#sec-pages [data-page]').click();
    await expect(page.locator('.ppage .pfile')).toBeVisible();
    await roomy(page);
  });
  test('Account', async ({ page }) => {
    await open(page, '/client.html#account');
    await expect(page.locator('#plist [data-premove]')).toBeVisible();
    await roomy(page);
  });
  test('the project page: the jumps, Approve, Request changes, Mark done, Open and Send', async ({ page }) => {
    await open(page, `/client.html?project=${PID}`);
    await expect(page.locator('#send')).toBeVisible();
    await roomy(page);
    await page.locator('[data-areq]').first().click();
    await expect(page.locator('[data-asend]').first()).toBeVisible();
    await roomy(page, '#sec-approvals');
  });
  test('the draft to approve, with its pages and its notes, and full screen', async ({ page }) => {
    await open(page, `/client.html?project=${PID}&approval=${AW}`, { [`/client/approvals/${AW}/draft`]: DRAFT });
    await expect(page.locator('#dfullopen')).toBeVisible();
    await roomy(page);
    await page.locator('#apchg').click();
    await expect(page.locator('#apchgsend')).toBeVisible();
    await roomy(page, '#apchgbox');
    await page.locator('#dfullopen').click();
    await expect(page.locator('#dfullclose')).toBeVisible();
    await roomy(page, '.dfullbar');
  });
  test('a to-do, and the studio’s questions one by one', async ({ page }) => {
    await open(page, '/client.html', { '/client/surveys/sv1': { data: { survey: { id: 'sv1', title: 'About your business', questions: [{ key: 'best', label: 'What do you do best?', type: 'text' }, { key: 'who', label: 'Who comes in?', type: 'text' }] }, my_response: null } } });
    for (const id of ['t1', 't2']) {
      await page.locator(`[data-open-todo="${id}"]`).click();
      await expect(page.locator('#sheetBack')).toBeVisible();
      await roomy(page);
      await page.locator('#sheetBack').click();
    }
    await page.locator('[data-open-survey]').click();
    await expect(page.locator('#qnext')).toBeVisible();
    await roomy(page);
    await page.locator('#qnext').click();
    await expect(page.locator('#qback')).toBeVisible();
    await roomy(page);
  });
  test('Ask for a change, and Send a file', async ({ page }) => {
    await open(page);
    await page.locator('#ffile').setInputFiles({ name: 'hours.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(page.locator('#fsend button').first()).toBeVisible();
    await roomy(page, '#home-do');
    await page.locator('#do-change').click();
    await expect(page.locator('#chg-send')).toBeVisible();
    await roomy(page);
  });
});

test('a project’s number tiles fill their box at every width: no empty one after the last', { tag: '@layout' }, async ({ page }) => {
  await open(page, `/client.html?project=${PID}`);
  const tiles = page.locator('.hl-panel .hl');
  await expect(tiles).toHaveCount(5);
  await expect(tiles.locator('.hl-k')).toHaveText(['Progress', 'Waiting on you', 'Milestones', 'Files shared', 'Target date']);
  const size = page.viewportSize()!;
  for (const width of [320, 390, 520, 700, 820, 1024, 1280]) {
    await page.setViewportSize({ width, height: size.height });
    // how much of the box is left over at the end of each row of tiles
    const left = await page.locator('.hl-panel').evaluate((box) => {
      const b = box.getBoundingClientRect(), edge = b.right - parseFloat(getComputedStyle(box).borderRightWidth);
      const rows = new Map<number, number>();
      for (const t of Array.from(box.querySelectorAll('.hl'))) { const r = t.getBoundingClientRect(), y = Math.round(r.top); rows.set(y, Math.max(rows.get(y) || 0, r.right)); }
      return [...rows.values()].map((right) => Math.abs(Math.round(edge - right)));
    });
    expect(left, `left over at ${width}px`).toEqual(left.map(() => 0));
  }
});

test('a question keeps its plus sign beside its first line, however long it is', { tag: '@layout' }, async ({ page }) => {
  await open(page, '/client.html#ask');
  const question = page.locator('#faqBody .faq-item summary').first();
  await expect(question).toBeVisible();
  // the same words at every length: at some, the sign used to have no room left and made a row of its own
  const bad = await question.evaluate((s) => {
    const words = 'How do I ask for a change to the words, the photos and the opening hours on my website when I am out of the shop all week and only have my phone with me?';
    const cs = getComputedStyle(s), line = parseFloat(cs.lineHeight), out: string[] = [];
    for (let n = 10; n <= words.length; n++) {
      s.textContent = words.slice(0, n).trim();
      const all = document.createRange(); all.selectNodeContents(s);
      const rects = [...all.getClientRects()], rows = new Set(rects.map((r) => Math.round(r.top))).size;
      const room = Math.round((s.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / line);
      if (room !== rows) out.push(`${n} letters: ${rows} of words, ${room} of room`);
      if (Math.max(...rects.map((r) => r.right)) > s.getBoundingClientRect().right - 32) out.push(`${n} letters: the words run under the sign`);
    }
    return out;
  });
  expect(bad).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`a retainer’s receipt reads like every other on the page, ${theme}`, { tag: '@layout' }, async ({ page }) => {
    await open(page, '/client.html#documents', {}, { theme });
    const receipt = page.locator('.retcharges a').first(), colour = (l: Locator) => l.evaluate((e) => getComputedStyle(e).color);
    await expect(receipt).toHaveText('Receipt');
    expect(await contrast(page, '.retcharges a', '.retcard'), 'on its card').toBeGreaterThanOrEqual(4.5);
    expect(await colour(receipt)).toBe(await colour(page.locator('.fparts a').first()));
    // the day and the amount sit on one line
    const [when, amount] = await page.locator('.retcharges li').first().locator('> span').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }));
    expect(Math.abs(when - amount)).toBeLessThanOrEqual(1);
  });
}

test('the bell sits clear of the Messages card on a phone', { tag: '@layout' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page, '/client.html#messages');
  await expect(page.locator('#mrows .mrow').first()).toBeVisible();
  const bell = (await page.locator('#navbell').boundingBox())!, card = (await page.locator('.mconsole').boundingBox())!;
  expect(card.y - (bell.y + bell.height)).toBeGreaterThanOrEqual(2);
});

test('on the project page the line about reply hours isn’t pulled apart by its link', { tag: '@layout' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page, `/client.html?project=${PID}`);
  const line = page.locator('#sec-messages > p').first();
  await expect(line).toContainText('Mon to Fri, 9 to 5. All your conversations');
  const gaps = await line.evaluate((p) => {
    const words = document.createRange(); words.selectNodeContents(p.firstChild!);
    const tops = [...new Set([...words.getClientRects()].map((r) => Math.round(r.top)))].sort((x, y) => x - y);
    return tops.slice(1).map((t, i) => t - tops[i]);
  });
  expect(gaps.length, 'the sentence takes two rows here').toBeGreaterThan(0);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(26);
});

test.describe('the studio’s reply hours read as a sentence of their own', () => {
  test('beside "Talk to …", in Messages', async ({ page }) => {
    await open(page, '/client.html#messages');
    await expect(page.locator('.mlsub')).toHaveText('Talk to Marlow & Co. Marlow & Co replies within one business day · Mon to Fri, 9 to 5.');
  });
  test('and never with two full stops, when the studio’s name and hours end in one', async ({ page }) => {
    await open(page, '/client.html#messages', { '/portal/context': CTX({ studio: { name: 'Marlow & Co.' }, portal: { reply: { within: 'within one business day', hours: 'Mon to Fri, 9 to 5.' } } }) });
    await expect(page.locator('.mlsub')).toHaveText('Talk to Marlow & Co. Marlow & Co. replies within one business day · Mon to Fri, 9 to 5.');
  });
  test('and with no hours set, the one sentence', async ({ page }) => {
    await open(page, '/client.html#messages', { '/portal/context': CTX({ studio: { name: 'Marlow & Co.' }, portal: { reply: { within: '', hours: '' } } }) });
    await expect(page.locator('.mlsub')).toHaveText('Talk to Marlow & Co.');
  });
});
