import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, pressButton, touchScreen } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 321 (Figma "Studio OS design directions, Dec 2026", file gLRFwXuM1IgNlTNIWeeEZL,
// direction A, node 6:17; Eric: "Yes, build the A's", Dec 12): Versions is one list of moments,
// newest first by day, with what waits to publish on top: published, saved by you, saved
// automatically and waiting to publish. Pressing one draws the site as it was then beside the
// list, with the same four buttons for every moment: Look, Compare, Bring back to draft, Publish
// again. Show older brings the next 30; Go to a date finds the version live on a day. A phone shows
// the list first, and a moment opens full screen with the four buttons at its foot.
// The server's half is tests/presence/versions_list_321_test.mjs.
const NOW = new Date('2026-12-12T20:00:00Z');   // a Saturday
const SITE = { id: 's1', edition: 'presence', status: 'live', template_slug: 'business-classic', template_version: 1, netlify_site_id: 'n1', last_published_at: '2026-12-12T16:00:00Z' };
const page$ = (title: string) => '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:Georgia}section{padding:48px 24px;min-height:320px}</style></head><body>'
  + `<main id="main"><section class="hero" data-dds-core="hero"><h1>${title}</h1></section></main></body></html>`;
const PUBS1 = [
  { id: 'p-now', kind: 'publish', status: 'live', summary: 'Changed the page sections, and more', label: '', at: '2026-12-12T16:00:00Z', restorable: true, by_kind: 'operator' },
  { id: 'p-old', kind: 'publish', status: 'live', summary: 'The new lunch page and photos', label: 'Spring menu', at: '2026-12-07T15:23:00Z', restorable: true, by_kind: 'client' },
  { id: 'p-fail', kind: 'publish', status: 'failed', summary: 'Published your site', label: '', at: '2026-12-07T15:10:00Z', restorable: false, by_kind: 'operator' },
];
const PUBS2 = [
  { id: 'p-nov', kind: 'publish', status: 'live', summary: 'Changed a service, and more', label: '', at: '2026-11-18T17:00:00Z', restorable: true, by_kind: 'system' },
  { id: 'p-first', kind: 'publish', status: 'live', summary: 'First publish', label: '', at: '2026-11-02T09:00:00Z', restorable: true, by_kind: 'operator' },
];
const CPS = [
  { id: 'cp1', name: 'Before the new photos', at: '2026-12-10T10:31:00Z', auto: false },
  { id: 'cp-auto', name: 'Before removing “Spring offer”', at: '2026-12-12T15:12:00Z', auto: true },
];
const CPS_OLD = [{ id: 'cp-old', name: 'Before the autumn menu', at: '2026-10-20T10:00:00Z', auto: false }];
const SCHED = [{ id: 'sch1', kind: 'publish', scheduled_for: '2026-12-15T16:00:00Z', summary: 'Spring prices go live', created_at: '2026-12-11T10:00:00Z' }];
const LAUNCHES = [
  { id: 'l-ok', name: 'Summer look', status: 'approved', status_label: 'Approved, ready to launch', scheduled_for: null, created_at: '2026-12-09T10:00:00Z' },
  { id: 'l-draft', name: 'Holiday hours', status: 'draft', status_label: 'Waiting for approval', scheduled_for: null, created_at: '2026-12-11T12:00:00Z' },
  { id: 'l-gone', name: 'Old idea', status: 'canceled', status_label: 'Canceled', scheduled_for: null, created_at: '2026-12-01T12:00:00Z' },
];
const ctx = (studio: boolean) => ({ data: {
  site_role: studio ? 'agency_owner' : 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: studio, is_operator: false, scope: studio ? { site_id: 's1', name: 'Greenway Landscaping' } : null,
  sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} });
// builder item 880: each version names its own pages. What waits still has a page today's draft has dropped, and not the one added since
const PAGES_OF: Record<string, Array<[string, string]>> = {
  'scheduled_id=sch1': [['/', 'Home'], ['/services/', 'What we do'], ['/about/', 'About'], ['/contact/', 'Contact'], ['/dates/', 'Dates (test)']],
  'launch_id=cp1': [['/', 'Home'], ['/services/', 'Services'], ['/faq/', 'FAQ'], ['/contact/', 'Contact']],
};
type Opts = { studio?: boolean; locked?: boolean; morePubs?: boolean; moreCps?: boolean; sched?: unknown[]; pages?: unknown[]; hold?: Promise<void>; listFails?: () => boolean };
async function mount(page: Page, o: Opts = {}) {
  await pinClock(page, NOW);
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity: { business_name: 'Greenway Landscaping' }, location: {} } },
    '/settings': { data: { blocks: [{ type: 'title', title: 'Lawn care' }], ...(o.pages ? { pages: o.pages } : {}), section_meta: { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} } } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'site', sentence: 'Your opening hours changed.' }], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: o.sched || SCHED } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/launches': { data: LAUNCHES },
    '/preview/status': { data: { draft: { unpublished_changes: 1 }, preview: { exists: false }, live: { published: true, last_published_at: '2026-12-12T16:00:00Z' } } },
    '/publishes/compare': { data: { from: { ref: 'x', label: '', at: null }, to: { ref: 'draft', label: 'Your working draft', at: null }, count: 1, identical: false, changes: [{ section: 'site', sentence: 'Your opening hours changed.' }] } },
    '/site/publish-lock': { data: { on: !!o.locked, at: o.locked ? '2026-12-11T09:00:00Z' : null, by_kind: o.locked ? 'operator' : null, words: '', can_change: true } },
    '/pages/deleted': { data: [] },
    '/portal/context': ctx(o.studio !== false),
  } });
  const reads: string[] = [], writes: Array<{ method: string; path: string; body: any }> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request(), url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (req.method() === 'GET' && (path === '/publishes' || path === '/publishes/checkpoints')) {
      reads.push(path + url.search);
      const before = url.searchParams.get('before');
      if (path === '/publishes') {
        const body = before ? { data: PUBS2, stars: ['p-old'], more: false } : { data: PUBS1, stars: ['p-old'], more: o.morePubs !== false };
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(before ? { data: o.moreCps ? CPS_OLD : [], more: false } : { data: CPS, more: !!o.moreCps }) });
    }
    if (req.method() === 'GET') return route.fallback();
    const body = req.postData() ? req.postDataJSON() : null;
    writes.push({ method: req.method(), path, body });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { status: 'deploying', message: 'Done.', ...(body || {}) } }) });
  });
  const pictures: string[] = [], lists: string[] = [];
  await page.route('**/functions/v1/presence/preview?**', async (route: Route) => {
    const q = new URL(route.request().url()).searchParams;
    const door = q.get('publish_id') ? 'publish_id=' + q.get('publish_id') : q.get('launch_id') ? 'launch_id=' + q.get('launch_id') : q.get('scheduled_id') ? 'scheduled_id=' + q.get('scheduled_id') : 'version=' + q.get('version');
    if (q.get('list') === '1') {
      lists.push(door);
      if (o.listFails?.()) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'no' }) });
      const pages = (PAGES_OF[door] || [['/', 'Home']]).map(([path, name]) => ({ path, name, kind: 'page' })).concat([{ path: '/privacy/', name: 'Privacy', kind: 'small' }]);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { pages } }) });
    }
    pictures.push(door);
    const at = q.get('page') || '/';
    if (o.hold && await page.locator('#stage.on').count()) await o.hold;
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: page$('Greenway at ' + door + (at === '/' ? '' : ' ' + at)) });
  });
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); localStorage.setItem('dds-toured:agency_owner', '1'); } catch { /* storage may be denied */ } });
  await page.goto((o.studio !== false ? '/presence.html?client=s1' : '/presence.html') + '#history');
  await expect(page.locator('#pubList .ver-moment').first()).toBeVisible();
  return { reads, writes, pictures, lists };
}
const moments = (page: Page) => page.locator('#pubList .ver-moment');
const moment = (page: Page, words: string) => page.locator('#pubList .ver-moment', { hasText: words });
const btn = (page: Page, name: string) => page.locator('#verActs').getByRole('button', { name, exact: true });
const phone = () => test.info().project.name === 'mobile';
// a phone, and an iPad's column beside the sidebar, show the list first and open a moment over it
const listFirst = () => ['mobile', 'tablet'].includes(test.info().project.name);
// a moment opens: a computer shows it beside the list, a phone over it
async function open(page: Page, words: string) {
  if (await page.locator('#verPic.sheet').count()) await pressButton(page.locator('#verPicBack'));   // a phone: back to the list first
  await pressButton(moment(page, words));
  if (listFirst()) await expect(page.locator('#verPic')).toHaveAttribute('role', 'dialog');
  await expect(page.locator('#verPicTitle')).toContainText(words.replace(/^“|”$/g, ''));
}

test.describe('one list of moments', () => {
  test('what waits is on top, then each day, newest first; the kind of each is said in words', async ({ page }) => {
    await mount(page);
    await expect(page.locator('#pubList .ver-day')).toHaveText(['Waiting to publish', 'Today', 'Thursday, Dec 10', 'Monday, Dec 7']);
    await expect(moments(page)).toHaveCount(8);
    const names = await moments(page).evaluateAll((ns) => ns.map((n) => (n.textContent || '').replace(/ /g, ' ')));
    expect(names[0]).toMatch(/^Waiting to publish: “Summer look”/);
    expect(names.slice(0, 3).every((n) => n.startsWith('Waiting to publish: '))).toBe(true);
    expect(names[3]).toMatch(/^Published: Changed the page sections, and more4:00 PM · by your teamLive now/);
    expect(names[4]).toMatch(/^Saved automatically: Before removing “Spring offer”3:12 PM · saved automatically/);
    expect(names[5]).toMatch(/^Saved by you: “Before the new photos”/);
    expect(names[6]).toMatch(/^Published: “Spring menu”3:23 PM · by the client/);   // a named version leads with its name; starred
    expect(names[7]).toMatch(/^Not published: A publish didn’t go through/);
    await expect(moments(page).nth(6).locator('.ver-starred')).toHaveCount(1);
    await expect(page.locator('#pubList')).not.toContainText('Old idea');   // a launch called off isn't waiting
  });

  test('the filters show one kind at a time, and the starred ones', async ({ page }) => {
    await mount(page);
    await expect(page.locator('#verFilters button')).toHaveText(['All', 'Published', 'Saved by you', 'Saved automatically', 'Waiting to publish', 'Starred (1)']);
    await pressButton(page.locator('#verFilters').getByRole('button', { name: 'Saved automatically' }));
    await expect(page.locator('#verFilters').getByRole('button', { name: 'Saved automatically' })).toHaveAttribute('aria-pressed', 'true');
    await expect(moments(page)).toHaveCount(1);
    await expect(moments(page)).toContainText('Before removing “Spring offer”');
    await pressButton(page.locator('#verFilters').getByRole('button', { name: 'Waiting to publish' }));
    await expect(moments(page)).toHaveCount(3);
    await pressButton(page.locator('#verFilters').getByRole('button', { name: 'Starred (1)' }));
    await expect(moments(page)).toHaveCount(1);
    await expect(moments(page)).toContainText('Spring menu');
    await pressButton(page.locator('#verFilters').getByRole('button', { name: 'Published' }));
    await expect(moments(page)).toHaveCount(3);
  });
});

test.describe('the picture beside the list', () => {
  test('a computer opens on the version live now, drawn small through the same door as Look', async ({ page }) => {
    test.skip(listFirst(), 'a phone and an iPad show the list first');
    const { pictures } = await mount(page);
    await expect(moment(page, 'Changed the page sections')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#verPicTitle')).toHaveText('Changed the page sections, and more');
    await expect(page.locator('#verPicHead .ver-tag')).toHaveText('Published');
    await expect(page.locator('#verPicHead .ver-live')).toHaveText('Live now');
    await expect.poll(() => pictures).toContain('publish_id=p-now');
    await expect(page.frameLocator('#verFrameDoc').locator('h1')).toHaveText('Greenway at publish_id=p-now');
    // the picture is a picture: nothing in it runs or takes a press
    await expect(page.locator('#verFrameDoc')).toHaveAttribute('sandbox', 'allow-same-origin');
    await expect(page.locator('#verFrameDoc')).toHaveAttribute('inert', '');   // a picture: nothing in it takes a press or a Tab
    expect(await page.locator('#verFrameDoc').evaluate((f) => getComputedStyle(f).pointerEvents)).toBe('none');
    // it fits the space: a computer's width, shrunk
    const box = (await page.locator('#verFrame').boundingBox())!, frame = (await page.locator('#verFrameDoc').boundingBox())!;
    expect(Math.abs(frame.width - box.width)).toBeLessThan(4);
  });

  test('the same four buttons for every moment; one that can’t act says why', async ({ page }) => {
    await mount(page);
    const four = async () => page.locator('#verActs button').evaluateAll((ns) => ns.map((n) => (n.textContent || '').trim() + ((n as HTMLButtonElement).disabled ? ' (off)' : '')));
    await open(page, 'Changed the page sections');
    expect(await four()).toEqual(['Look', 'Compare', 'Bring back to draft', 'Publish again (off)']);
    await expect(page.locator('#verWhy')).toHaveText('This version is live now. Publish again is for an earlier one.');
    if (listFirst()) await pressButton(page.locator('#verPicBack'));
    await open(page, 'Spring menu');
    expect(await four()).toEqual(['Look', 'Compare', 'Bring back to draft', 'Publish again']);
    await expect(page.locator('#verWhy')).toBeHidden();
    if (listFirst()) await pressButton(page.locator('#verPicBack'));
    await open(page, 'Before the new photos');
    expect(await four()).toEqual(['Look', 'Compare', 'Bring back to draft', 'Publish again (off)']);
    await expect(page.locator('#verWhy')).toHaveText('Saved, never live. Bring it back to your draft, then publish.');
    if (listFirst()) await pressButton(page.locator('#verPicBack'));
    await open(page, 'Spring prices go live');
    expect(await four()).toEqual(['Look', 'Compare', 'Bring back to draft (off)', 'Publish my draft now']);   // review Dec 13 (01 #2): it publishes today's draft, and says so
    // calling a scheduled publish off needs publish rights on the server, so a seat without them never sees it
    const callOff = page.locator('#verExtra').getByRole('button', { name: 'Call it off' });
    await expect(callOff).toHaveAttribute('data-needs', 'publish');
    await page.evaluate(() => document.documentElement.setAttribute('data-dds-lacks', 'owner delete configure publish'));
    await expect(callOff).toBeHidden();
    await page.evaluate(() => document.documentElement.removeAttribute('data-dds-lacks'));
    await expect(callOff).toBeVisible();
    if (listFirst()) await pressButton(page.locator('#verPicBack'));
    await open(page, 'Holiday hours');
    expect(await four()).toEqual(['Look', 'Compare', 'Bring back to draft (off)', 'Publish now (off)']);
    await expect(page.locator('#verWhy')).toHaveText('A staged launch stays apart from your draft. Approve it, then it can go live.');
    await expect(page.locator('#verExtra').getByRole('button', { name: 'Approve' })).toBeVisible();
    if (listFirst()) await pressButton(page.locator('#verPicBack'));
    await open(page, 'A publish didn’t go through');
    expect(await four()).toEqual(['Look (off)', 'Compare (off)', 'Bring back to draft (off)', 'Publish again (off)']);
    await expect(page.locator('#verFrameNote')).toHaveText('Nothing to show: this publish didn’t go through.');
  });

  test('Look opens the moment full size through its own door', async ({ page }) => {
    const { pictures } = await mount(page);
    await open(page, 'Before the new photos');
    await pressButton(btn(page, 'Look'));
    await expect(page.locator('#stage')).toHaveClass(/\bon\b/);
    await expect.poll(() => pictures.filter((d) => d === 'launch_id=cp1').length).toBeGreaterThanOrEqual(2);   // the picture, then Look
    await pressButton(page.locator('#btnStageClose'));
    if (listFirst()) await pressButton(page.locator('#verPicBack'));
    await open(page, 'Spring prices go live');
    await pressButton(btn(page, 'Look'));
    // review Dec 13 (01 #2): what goes live is the copy kept when it was set, not today's draft
    await expect.poll(() => pictures.filter((d) => d === 'scheduled_id=sch1').length).toBeGreaterThanOrEqual(2);
    expect(pictures).not.toContain('version=draft');
  });

  // Builder item 880 (live check, Dec 21): Look on a waiting or an earlier version showed today's draft's row of pages
  // (one the version still has couldn't be opened, one added since led nowhere), and "On my phone" opened the draft
  test.describe('Look is about the version it opened (builder item 880)', () => {
    const DRAFT = { pages: [{ slug: 'prices', title: 'Prices', blocks: [] }] };
    const row = (page: Page) => page.locator('#pageWords button');
    const h1 = (page: Page) => page.frameLocator('#previewFrame').locator('h1');
    async function look(page: Page, words: string) {
      if (await page.locator('#stage.on').count()) await pressButton(page.locator('#btnStageClose'));
      await open(page, words);
      await pressButton(btn(page, 'Look'));
      await expect(page.locator('#stage')).toHaveClass(/\bon\b/);
    }
    test('its row of pages is that version’s own, in its menu’s words, and each opens there', async ({ page }) => {
      const { lists } = await mount(page, DRAFT);
      await look(page, 'Spring prices go live');
      await expect(row(page)).toHaveText(['Home', 'What we do', 'About', 'Contact', 'Dates (test)']);
      await expect(h1(page)).toHaveText('Greenway at scheduled_id=sch1');
      if (!phone()) {   // a phone has no row: pages are opened by the links on the page itself
        await row(page).filter({ hasText: 'Dates (test)' }).click();
        await expect(h1(page)).toHaveText('Greenway at scheduled_id=sch1 /dates/');
        await expect(page.locator('#pageWords button.on')).toHaveText('Dates (test)');
      }
      // another version: its own pages, from its own Home, not the page the last one was left on
      await look(page, 'Before the new photos');
      await expect(row(page)).toHaveText(['Home', 'Services', 'FAQ', 'Contact']);
      await expect(h1(page)).toHaveText('Greenway at launch_id=cp1');
      await expect(page.locator('#pageWords button.on')).toHaveText('Home');
      expect(lists).toEqual(['scheduled_id=sch1', 'launch_id=cp1']);   // asked once for each, not at every page
    });
    test('the draft keeps its own row: today’s pages, without one that has nothing on it yet', async ({ page }) => {
      const { lists } = await mount(page, DRAFT);
      await look(page, 'Before the new photos');
      await expect(row(page)).toHaveText(['Home', 'Services', 'FAQ', 'Contact']);
      await pressButton(page.locator('#btnStageClose'));
      await page.evaluate(() => (window as any).openPreview('draft'));
      await expect(row(page)).toHaveText(['Home', 'Services', 'About', 'Contact', 'Prices']);   // no questions and no updates: those two pages aren't drawn
      expect(lists).toEqual(['launch_id=cp1']);
    });
    test('it covers the version under it down to the foot: no Publish again to press by mistake', async ({ page }) => {
      const foot = () => page.evaluate(() => [0.5, 0.8].map((x) => { const e = document.elementFromPoint(innerWidth * x, innerHeight - 40); return e && e.closest('#stage') ? 'Look' : e && e.closest('#dock') ? 'the bar' : (e && (e.textContent || '').trim()) || 'nothing'; }));
      await mount(page, DRAFT);
      await look(page, 'Before the new photos');
      expect(await foot()).toEqual(['Look', 'Look']);
      // the draft's preview, with no version open under it, still leaves a phone its bar
      await pressButton(page.locator('#btnStageClose'));
      if (listFirst()) await pressButton(page.locator('#verPicBack'));
      await page.evaluate(() => (window as any).openPreview('draft'));
      await expect(page.locator('#stage')).toHaveClass(/\bon\b/);
      expect(await foot()).toEqual(phone() ? ['the bar', 'the bar'] : ['Look', 'Look']);
    });
    test('On my phone is offered for the draft alone: its link opens the draft', async ({ page }) => {
      await mount(page, DRAFT);
      const b = page.locator('#btnOnPhone');
      await look(page, 'Spring prices go live');
      await expect(b).toBeHidden();
      await look(page, 'Before the new photos');
      await expect(b).toBeHidden();
      await pressButton(page.locator('#btnStageClose'));
      await page.evaluate(() => (window as any).openPreview('draft'));
      await expect(b).toBeVisible();
      await pressButton(page.locator('#verSeg [data-ver="live"]'));
      await expect(b).toBeHidden();
      await pressButton(page.locator('#verSeg [data-ver="draft"]'));
      await expect(b).toBeVisible();
    });
    test('while it loads it says a saved version, not your draft', async ({ page }) => {
      let go = () => {}; const hold = new Promise<void>((r) => { go = r; });
      await mount(page, { ...DRAFT, hold });
      await look(page, 'Before the new photos');
      await expect(page.frameLocator('#previewFrame').getByText('Loading your saved version…')).toBeVisible();
      go();
      await expect(h1(page)).toHaveText('Greenway at launch_id=cp1');
    });
    test('when its pages can’t be read, Home alone is offered, and the next press asks again', async ({ page }) => {
      let fails = true;
      const { lists } = await mount(page, { ...DRAFT, listFails: () => fails });
      await look(page, 'Spring prices go live');
      await expect.poll(() => lists.length).toBe(1);
      await expect(row(page)).toHaveText(['Home']);
      fails = false;
      await row(page).first().evaluate((b) => (b as HTMLElement).click());
      await expect(row(page)).toHaveText(['Home', 'What we do', 'About', 'Contact', 'Dates (test)']);
    });
  });

  test('Compare says what changed, against the draft or another moment', async ({ page }) => {
    await mount(page);
    const asked: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/publishes/compare')) asked.push(new URL(r.url()).search); });
    await open(page, 'Before the new photos');
    await pressButton(btn(page, 'Compare'));
    await expect(btn(page, 'Compare')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#verCmp')).toContainText('Your opening hours changed.');
    await expect(page.locator('#verCmp label')).toHaveText('Compare this with');
    expect(asked).toContain('?a=cp1&b=draft');
    await page.locator('#verCmpWith').selectOption('live');
    await expect.poll(() => asked).toContain('?a=cp1&b=live');
    if (listFirst()) await pressButton(page.locator('#verPicBack'));
    await open(page, 'Summer look');
    await pressButton(btn(page, 'Compare'));
    await expect(page.locator('#verCmp label')).toHaveText('What changes on your live site');
    await expect.poll(() => asked).toContain('?a=live&b=l-ok');
  });

  test('Bring back to draft asks once and brings a checkpoint or a publish back by its own route', async ({ page }) => {
    const { writes } = await mount(page);
    await open(page, 'Before the new photos');
    await pressButton(btn(page, 'Bring back to draft'));
    await expect(page.locator('#resSheetTitle')).toHaveText('Bring this back to your draft?');
    await expect(page.locator('#resSheetSub')).toHaveText('“Before the new photos”, saved Dec 10, 2026.');
    await pressButton(page.locator('#btnRestoreGo'));
    await expect.poll(() => writes.map((w) => w.method + ' ' + w.path)).toContain('POST /publishes/checkpoints/cp1/restore');
    await expect(page.locator('#view-today')).toHaveClass(/\bon\b/);   // a restore ends on the site's overview
    await page.evaluate(() => (window as any).go('history'));   // back to Versions, read again
    await open(page, 'Spring menu');
    await pressButton(btn(page, 'Bring back to draft'));
    await expect(page.locator('#resSheetSub')).toHaveText('“Spring menu”, published Dec 7, 2026.');
    await pressButton(page.locator('#btnRestoreGo'));
    await expect.poll(() => writes.filter((w) => w.path === '/restore-to-draft').map((w) => w.body)).toEqual([{ publish_id: 'p-old' }]);
  });

  test('Publish again goes through its one question; Publish now sends a staged launch after one', async ({ page }) => {
    const { writes } = await mount(page);
    await open(page, 'Spring menu');
    await pressButton(btn(page, 'Publish again'));
    await expect(page.locator('#againSub')).toHaveText('“Spring menu”, published Dec 7, goes on your live site again now, all at once, in place of today’s version.');
    await pressButton(page.locator('#btnAgainGo'));
    await expect.poll(() => writes.filter((w) => w.path === '/restore').map((w) => w.body)).toEqual([{ publish_id: 'p-old' }]);
    await page.evaluate(() => (window as any).go('history'));   // back to Versions, read again
    await open(page, 'Summer look');
    await pressButton(btn(page, 'Publish now'));
    await expect(page.getByRole('dialog').filter({ hasText: 'Launch “Summer look” now?' })).toBeVisible();
    await pressButton(page.getByRole('button', { name: 'Launch it' }));
    await expect.poll(() => writes.map((w) => w.method + ' ' + w.path)).toContain('POST /launches/l-ok/promote');
  });

  test('while publishing is locked, nothing offers to go live, and says why', async ({ page }) => {
    await mount(page, { locked: true });
    await open(page, 'Spring menu');
    await expect(btn(page, 'Publish again')).toBeDisabled();
    await expect(page.locator('#verWhy')).toHaveText('Publishing is locked, so nothing goes live until it’s unlocked.');
  });
});

// ── The sixth full review, Dec 13 2026: a publish set for later, told true (report 01 #2, #4) ──
// It goes live as the draft was when it was set, not as the draft is then; its picture, Look and
// Compare showed today's draft. One a newer version went live over is set aside at its time. And
// the draft a restore sets aside is offered back in one press. The server's half is
// tests/presence/versions_held_dec_13_test.mjs.
test.describe('review Dec 13: what a publish set for later really does', () => {
  test('its picture, Look and Compare are the copy kept when it was set, and the words say so', async ({ page }) => {
    const { pictures, writes } = await mount(page);
    const asked: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/publishes/compare')) asked.push(new URL(r.url()).search); });
    await open(page, 'Spring prices go live');
    await expect.poll(() => pictures).toContain('scheduled_id=sch1');
    await expect(page.frameLocator('#verFrameDoc').locator('h1')).toHaveText('Greenway at scheduled_id=sch1');
    await expect(page.locator('#verWhy')).toHaveText('It goes live as your draft was when you set it, on Dec 11. Changes you made since then are not in it.');
    await pressButton(btn(page, 'Compare'));
    await expect(page.locator('#verCmp label')).toHaveText('What changes on your live site');
    await expect.poll(() => asked).toContain('?a=live&b=' + encodeURIComponent('scheduled:sch1'));
    expect(pictures).not.toContain('version=draft');
    // today's draft in its place, for the same time: the new one first, then the old one called off
    await pressButton(page.locator('#verExtra').getByRole('button', { name: 'Update it to today’s draft' }));
    await expect.poll(() => writes.map((w) => w.method + ' ' + w.path)).toEqual(['POST /schedule', 'POST /schedule/sch1/cancel']);
    expect(writes[0].body).toEqual({ scheduled_for: '2026-12-15T16:00:00Z', kind: 'publish', note: 'Spring prices go live' });
  });

  test('one a newer version went live over says it will be set aside, in the list and beside the picture', async ({ page }) => {
    await mount(page, { sched: [{ ...SCHED[0], set_aside: true }] });
    await expect(moment(page, 'Spring prices go live')).toContainText('will be set aside');
    await open(page, 'Spring prices go live');
    await expect(page.locator('#verWhy')).toHaveText('A newer version went live after it was set, so at that time it will be set aside, not published. Update it to today’s draft to keep it.');
    await expect(page.locator('#verExtra').getByRole('button', { name: 'Update it to today’s draft' })).toBeVisible();
  });

  test('a waiting list that can’t be read says so, rather than showing nothing waiting', async ({ page }) => {
    await mount(page);
    await expect(page.locator('#pubList .ver-wait-err')).toHaveCount(0);
    await page.route('**/functions/v1/presence/schedule', (route: Route) => route.request().method() === 'GET'
      ? route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'What’s waiting to publish couldn’t be read just now. Try again in a moment.' }) })
      : route.fallback());
    await page.evaluate(() => (0, eval)('loadHistory()'));   // Versions read again, as on each return to it
    await expect(page.locator('#pubList .ver-wait-err')).toHaveText('What’s waiting to publish couldn’t all be read just now, so some may not show. Open Versions again in a moment.');
  });

  test('after Bring back to draft, the draft it set aside is one press away, and the words say where it is kept', async ({ page }) => {
    const { writes } = await mount(page);
    await page.route('**/functions/v1/presence/restore-to-draft', (route: Route) => {
      writes.push({ method: 'POST', path: '/restore-to-draft', body: route.request().postDataJSON() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, message: 'The version from Dec 7 is now in your draft. Look it over, then publish when you’re happy.', set_aside: 'Your draft from before is kept as a safety copy in Versions, under Saved automatically.', safety_snapshot_id: 'snap-before', safety_checkpoint_id: 'cp-before', put_back: 'Put my draft back' } }) });
    });
    await open(page, 'Spring menu');
    await pressButton(btn(page, 'Bring back to draft'));
    await expect(page.locator('#restoreScrim')).toContainText('Today’s draft is kept in Versions, under Saved automatically');
    await pressButton(page.locator('#btnRestoreGo'));
    const toast = page.locator('.dds-toast', { hasText: 'kept as a safety copy in Versions' }).last();
    await expect(toast).toContainText('The version from Dec 7 is now in your draft.');
    await pressButton(toast.getByRole('button', { name: 'Put my draft back' }));
    await expect.poll(() => writes.filter((w) => w.path === '/restore-to-draft').map((w) => w.body)).toEqual([{ publish_id: 'p-old' }, { snapshot_id: 'snap-before' }]);
  });
});

// ── Review Dec 13 (report 11 #9): the picture was drawn with the site's phone menu hanging open ──
test.describe('review Dec 13: the picture is the page as a visitor sees it', () => {
  test('the site’s rules for scripts off are left out, so its menu stays closed', async ({ page }) => {
    await mount(page);
    await page.route('**/functions/v1/presence/preview?**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><head><style>.site-menu{display:none}</style><noscript><style>.site-menu{display:block}</style></noscript></head><body><header class="site"><a class="brand">Greenway</a><button class="menu-btn">Menu</button><ul class="site-menu"><li class="menu-call">Call (818) 555-0142</li><li>Home</li><li>Services</li></ul></header><main><h1>Lawn care</h1></main></body></html>' }));
    await open(page, 'Spring menu');
    const frame = page.frameLocator('#verFrameDoc');
    await expect(frame.locator('h1')).toHaveText('Lawn care');
    await expect(frame.locator('.site-menu')).toBeHidden();
    await expect(frame.locator('noscript')).toHaveCount(0);
  });
});

test.describe('older moments', () => {
  test('Show older brings the next 30 of the list still holding more, in order', async ({ page }) => {
    const { reads } = await mount(page);
    await expect(moments(page)).toHaveCount(8);
    await pressButton(page.getByRole('button', { name: 'Show older moments' }));
    await expect(moments(page)).toHaveCount(10);
    expect(reads).toContain('/publishes?before=' + encodeURIComponent('2026-12-07T15:10:00Z'));
    expect(reads.filter((r) => r.startsWith('/publishes/checkpoints?before'))).toEqual([]);   // that list had no more
    await expect(page.locator('#pubList .ver-day')).toHaveText(['Waiting to publish', 'Today', 'Thursday, Dec 10', 'Monday, Dec 7', 'Wednesday, Nov 18', 'Monday, Nov 2']);
    await expect(page.getByRole('button', { name: 'Show older moments' })).toHaveCount(0);
    await expect(page.locator('#pubList .ver-end')).toHaveText('That’s every version we keep.');
    await expect(moment(page, 'Changed a service')).toContainText('on schedule');
  });

  test('a checkpoint saved after Show older keeps the older moments it brought', async ({ page }) => {
    const { reads, writes } = await mount(page, { moreCps: true });
    // both lists hold more: Show older brings the checkpoints' next page, then the publishes'
    await pressButton(page.getByRole('button', { name: 'Show older moments' }));
    await pressButton(page.getByRole('button', { name: 'Show older moments' }));
    await expect(moment(page, 'Before the autumn menu')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show older moments' })).toHaveCount(0);
    const held = await moments(page).count();
    await pressButton(page.getByRole('button', { name: 'Save a checkpoint' }));
    const ask = page.locator('dialog.dds-ask[open]');
    await ask.getByRole('textbox').fill('Before the winter menu');
    await pressButton(ask.getByRole('button', { name: 'Save' }));
    await expect.poll(() => writes.filter((w) => w.method === 'POST' && w.path === '/publishes/checkpoints').length).toBe(1);
    await expect.poll(() => reads.filter((r) => r === '/publishes/checkpoints').length).toBeGreaterThanOrEqual(2);   // the newest page, read again
    await expect(moment(page, 'Before the autumn menu')).toBeVisible();   // what Show older brought stays in view
    await expect(moments(page)).toHaveCount(held);
    await expect(page.getByRole('button', { name: 'Show older moments' })).toHaveCount(0);
  });

  test('Go to a date pressed while Show older is loading waits for that load, then opens the day', async ({ page }) => {
    const { reads } = await mount(page);
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/publishes?before=**', async (route: Route) => { await slow; await route.fallback(); });
    await pressButton(page.getByRole('button', { name: 'Show older moments' }));
    await expect(page.getByRole('button', { name: 'Loading older moments…' })).toBeDisabled();
    await pressButton(page.getByRole('button', { name: 'Go to a date' }));
    await page.locator('#verGotoDate').fill('2026-11-20');
    await pressButton(page.locator('#btnGoToDateGo'));
    await page.waitForTimeout(400);   // it waits: no answer yet, and nothing said about how far back versions go
    await expect(page.locator('.dds-toast', { hasText: 'far back' })).toHaveCount(0);
    release();
    await expect(page.locator('#verPicTitle')).toHaveText('Changed a service, and more');
    expect(reads.filter((r) => r.startsWith('/publishes?before='))).toHaveLength(1);   // the one load, waited for, not a second of its own
    await expect(page.locator('.dds-toast', { hasText: 'far back' })).toHaveCount(0);
  });

  test('Go to a date reads back until it reaches that day, then opens the version live then', async ({ page }) => {
    const { reads } = await mount(page);
    await pressButton(page.getByRole('button', { name: 'Go to a date' }));
    await expect(page.getByRole('button', { name: 'Go to a date' })).toHaveAttribute('aria-expanded', 'true');
    await page.locator('#verGotoDate').fill('2026-11-20');
    await pressButton(page.locator('#btnGoToDateGo'));
    await expect(page.locator('#verPicTitle')).toHaveText('Changed a service, and more');
    expect(reads.some((r) => r.startsWith('/publishes?before='))).toBe(true);
    await expect(moment(page, 'Changed a service')).toHaveAttribute('aria-pressed', 'true');
    if (listFirst()) {   // a phone or an iPad: the moment opened over the list, and Back returns to its row, not the closed date box
      await expect(page.locator('#verPic')).toHaveClass(/\bsheet\b/);
      await pressButton(page.locator('#verPicBack'));
      await expect(moment(page, 'Changed a service')).toBeFocused();
    }
  });

  test('Go to a date: typed with a year of two digits, Enter opens that day in this century (builder 992)', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    await mount(page);
    await pressButton(page.getByRole('button', { name: 'Go to a date' }));
    await expect(page.locator('#verGotoDate')).toBeFocused();
    await page.keyboard.type('112026', { delay: 40 });   // Nov 20, 26: it was read as 1926
    await page.keyboard.press('Enter');
    await expect(page.locator('#verPicTitle')).toHaveText('Changed a service, and more');
    await expect(page.locator('.dds-toast', { hasText: 'far back' })).toHaveCount(0);
  });
});

test.describe('keyboard and names', () => {
  test('Up and Down walk the list, Enter opens a moment, and every button says what it does', async ({ page }) => {
    test.skip(touchScreen(), 'a keyboard test');
    await mount(page);
    await moments(page).first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(moments(page).nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(moments(page).last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(moments(page).first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(moments(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#verPicTitle')).toHaveText('“Holiday hours”');
    for (const name of ['Look', 'Compare', 'Bring back to draft', 'Publish now']) await expect(btn(page, name)).toHaveCount(1);
    await expect(page.locator('#verFilters')).toHaveAttribute('role', 'group');
    await expect(page.locator('#pubList ul').first()).toHaveAttribute('aria-label', 'Waiting to publish');
  });
});

test.describe('a phone', () => {
  test('shows the list first; a moment opens full screen with the four buttons at its foot, and Back returns to it', async ({ page }) => {
    test.skip(!phone(), 'the phone’s own layout');
    await mount(page);
    await expect(page.locator('#verPic')).toBeHidden();
    const vp = page.viewportSize()!;
    for (const b of await page.locator('#verFilters button').all()) { const r = (await b.boundingBox())!; expect(r.height).toBeGreaterThanOrEqual(44); expect(r.x + r.width).toBeLessThanOrEqual(vp.width + 0.5); }
    await pressButton(moment(page, 'Spring menu'));
    const pane = page.locator('#verPic');
    await expect(pane).toBeVisible();
    await expect(pane).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('#verPicBack')).toBeFocused();
    const r = (await pane.boundingBox())!;
    expect(r.x).toBe(0); expect(Math.round(r.width)).toBe(vp.width);
    // the app's own bars stay on top; the moment's first line starts below them, never under them
    const bars = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('#dds-shell, #dds-ctxbar')].map((e) => e.getBoundingClientRect().bottom)));
    expect((await page.locator('#verPicBack').boundingBox())!.y).toBeGreaterThanOrEqual(bars - 0.5);
    const acts = (await page.locator('#verActs').boundingBox())!;
    expect(acts.y + acts.height).toBeGreaterThan(vp.height - 6);   // pinned to the foot
    // to the pixel: this Mac's WebKit lays a 44 px button out at 43.99997 (main fails it locally too; GitHub's machines don't)
    for (const name of ['Look', 'Compare', 'Bring back to draft', 'Publish again']) { const b = (await btn(page, name).boundingBox())!; expect(Math.round(b.height)).toBeGreaterThanOrEqual(44); }
    await expect(page.frameLocator('#verFrameDoc').locator('h1')).toHaveText('Greenway at publish_id=p-old');
    await pressButton(page.locator('#verPicBack'));
    await expect(pane).toBeHidden();
    await expect(moment(page, 'Spring menu')).toBeFocused();
  });
});

test.describe('an iPad', () => {
  test('beside the sidebar: the list first, and a moment opens next to the sidebar with the four buttons at its foot', { tag: '@layout' }, async ({ page }) => {
    test.skip(test.info().project.name !== 'tablet', 'the iPad’s own layout');
    await mount(page);
    await expect(page.locator('#verPanes')).toHaveClass(/\bnarrow\b/);
    await expect(page.locator('#verPic')).toBeHidden();
    await pressButton(moment(page, 'Spring menu'));
    const pane = page.locator('#verPic');
    await expect(pane).toBeVisible();
    await expect(page.locator('#verPicBack')).toBeFocused();
    const vp = page.viewportSize()!;
    // --page-left is the sidebar's card and a gap either side, a calc(): measured through a probe
    const left = await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;width:var(--page-left,0px);height:0'; document.body.appendChild(d); const w = d.getBoundingClientRect().width; d.remove(); return w; });
    expect(left).toBeGreaterThan(0);   // the floating sidebar is there
    const r = (await pane.boundingBox())!;
    expect(Math.abs(r.x - left)).toBeLessThan(1);   // beside the sidebar, never under it
    expect(Math.round(r.x + r.width)).toBe(vp.width);
    const acts = (await page.locator('#verActs').boundingBox())!;
    expect(acts.x).toBeGreaterThanOrEqual(left - 1);
    expect(acts.y + acts.height).toBeGreaterThan(vp.height - 6);   // pinned to the foot
    for (const name of ['Look', 'Compare', 'Bring back to draft', 'Publish again']) await expect(btn(page, name)).toBeVisible();
    await pressButton(page.locator('#verPicBack'));
    await expect(pane).toBeHidden();
    await expect(moment(page, 'Spring menu')).toBeFocused();
  });
});

// Review Dec 13 (01 #8): Versions kept losing what the owner was doing. A return to the tab (and Publish again,
// Launch it) read the newest page again and dropped what Show older brought; the lock's answer redrew the
// whole pane, closing an open Compare box and asking for the picture again; a scheduled take-offline, which
// changes the live site by itself, wasn't listed with what waits.
test.describe('what the owner was doing stays (review Dec 13, 01 #8)', () => {
  test('a return to Versions keeps the older moments Show older brought, and the one picked', async ({ page }) => {
    const { reads } = await mount(page);
    await pressButton(page.getByRole('button', { name: 'Show older moments' }));
    await expect(moment(page, 'Changed a service')).toBeVisible();
    await open(page, 'Changed a service');
    const before = reads.filter((r) => r === '/publishes').length;
    await page.evaluate(() => (window as unknown as { loadHistory: () => Promise<void> }).loadHistory());
    await expect.poll(() => reads.filter((r) => r === '/publishes').length).toBe(before + 1);   // the newest page was read again
    await expect(moment(page, 'Changed a service')).toBeVisible();
    await expect(moment(page, 'First publish')).toBeVisible();
    await expect(page.locator('#verPicTitle')).toContainText('Changed a service');
  });

  test('the lock\'s answer leaves an open Compare as it is and doesn\'t draw the picture again', async ({ page }) => {
    test.skip(listFirst(), 'the computer\'s side-by-side pane');
    const { pictures } = await mount(page);
    await open(page, 'Spring menu');
    await expect.poll(() => pictures.filter((d) => d === 'publish_id=p-old').length).toBe(1);
    await pressButton(btn(page, 'Compare'));
    await expect(page.locator('#verCmp')).toBeVisible();
    await page.evaluate(() => (window as unknown as { readPublishLock: () => Promise<unknown> }).readPublishLock());
    await page.waitForTimeout(300);
    await expect(page.locator('#verCmp')).toBeVisible();
    expect(pictures.filter((d) => d === 'publish_id=p-old').length).toBe(1);
  });

  test('a scheduled take-offline waits with the rest, says what it does, and can be called off', async ({ page }) => {
    const OFF = { id: 'sch-off', kind: 'offline', scheduled_for: '2026-12-20T08:00:00Z', summary: '', created_at: '2026-12-11T10:00:00Z' };
    await mount(page, { sched: [...SCHED, OFF] });
    await expect(moment(page, 'Your site goes offline')).toBeVisible();
    await open(page, 'Your site goes offline');
    await expect(page.locator('#verWhy')).toContainText('Your site goes offline at that time, and a holding page takes its place.');
    await expect(page.locator('#verFrameNote')).toHaveText('Visitors will see a holding page from then until you bring the site back.');
    await expect(page.locator('#verExtra').getByRole('button', { name: 'Call it off' })).toBeVisible();
    await expect(page.locator('#verExtra').getByRole('button', { name: 'Update it to today’s draft' })).toHaveCount(0);
  });
});
