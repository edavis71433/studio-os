import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 482, the editor's half: Add a page > Book a visit arrived saying "A service, Another service, One more"
// under What you can book, though the site had a real booking service. Its cards are now the site's booking services,
// each with its length and price; with none yet, the services the site lists, each with its own price if it has one;
// with neither, or where the list is a menu or a shop's products, the section is left out (live check, Dec 21: a card
// never keeps the layout's own "How long it takes, and the price.").
// The ready-made Book a visit page as GET /pages/ready serves it (lib/page_layouts.ts, whose own words the server suite
// checks). A copy, so this spec doesn't reach the server's section code: the E2E workflow decides what runs from what
// the specs import (tests/workflows/e2e_scope_test.mjs).
const BOOK = { key: 'book_a_visit', name: 'Book a visit', group: 'sell', title: 'Book a visit', slug: 'book-a-visit', description: 'Times people can book, with your services beside them.', blocks: [
  { type: 'title', title: 'Book a visit', subtitle: 'Pick a time that suits you.' },
  { type: 'booking', title: 'Choose a time', intro: 'Pick a service, then a time.' },
  { type: 'cards', id: 'bookable', title: 'What you can book', cards: [
    { heading: 'A service', text: 'How long it takes, and the price.' },
    { heading: 'Another service', text: 'How long it takes, and the price.' },
    { heading: 'One more', text: 'How long it takes, and the price.' },
  ] },
  { type: 'accordion', title: 'Before you come', items: [
    { summary: 'Changing or cancelling', body: 'Say how much notice you need.' },
    { summary: 'Running late', body: 'Say what happens if someone is late.' },
  ] },
] as Array<{ type: string; id?: string; cards?: Array<{ heading: string; text: string }> } & Record<string, unknown>> };
const BLOCKS = [{ type: 'title', title: 'Your heading', subtitle: 'A quiet sub line' }];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"><style>section{padding:48px 24px}.block{min-height:300px}</style></head><body>'
  + '<header><b>Marlow’s Kitchen</b></header><main id="main"><section class="hero" data-dds-core="hero"><h1>Marlow’s Kitchen</h1></section>'
  + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section></main></body></html>';
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const READY = {
  groups: [
    { key: 'introduce', name: 'Introduce', line: 'Pages that tell people who you are.' },
    { key: 'sell', name: 'Sell', line: 'Pages that turn visitors into customers.' },
    { key: 'show', name: 'Show', line: 'Pages that prove you are good at what you do.' },
    { key: 'home', name: 'Home pages', line: 'Whole front pages, laid out for a kind of business.' },
  ],
  pages: [
    { key: 'about_us', name: 'About us', group: 'introduce', title: 'About us', slug: 'about-us', description: 'Your story.', blocks: [{ type: 'title', title: 'About us' }, { type: 'richtext', title: 'Our story', body: 'Words' }] },
    { key: 'services', name: 'Services', group: 'sell', title: 'Services', slug: 'our-services', description: 'What you offer, each with a price and a way to book.', blocks: [{ type: 'title', title: 'Our services' }, { type: 'cards', id: 'services', title: 'What we offer', cards: [{ heading: 'One' }] }, { type: 'cta', text: 'Book' }] },
    BOOK,
    { key: 'gallery', name: 'Gallery', group: 'show', title: 'Gallery', slug: 'gallery', description: 'Your best photos.', blocks: [{ type: 'title', title: 'Our work' }, { type: 'gallery', title: 'Recent work', image_ids: [] }] },
    { key: 'generic', name: 'Simple business', group: 'home', title: 'Welcome', slug: 'welcome', description: 'A calm home page.', blocks: [{ type: 'richtext', title: 'Welcome', body: 'Hi' }] },
    { key: 'restaurant', name: 'Restaurant & cafe', group: 'home', title: 'Welcome', slug: 'welcome', description: 'For food places.', blocks: [{ type: 'richtext', title: 'Welcome', body: 'Hi' }] },
  ],
  recommended: 'restaurant',
};
const SAVED = [
  { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', name: 'Salon services', purpose: 'sell', from_name: 'Bella Hair Studio', created_at: '2026-11-12T10:00:00Z', outline: ['title', 'cards', 'pricing', 'accordion', 'cta'], summary: { sections: 5, photos: 3 } },
  { id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', name: 'Meet the team', purpose: 'introduce', from_name: 'Harbor Dental', created_at: '2026-10-21T10:00:00Z', outline: ['title', 'team'], summary: { sections: 2, photos: 0 } },
];
const ctx = (studio: boolean) => ({ data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: studio, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null, ...(studio ? { scope: { site_id: 's1', name: 'Marlow’s Kitchen' } } : {}) } });
const API: Record<string, unknown> = {
  '/site': { data: { site: SITE, identity: { business_name: 'Marlow’s Kitchen', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'x' }], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/pages/ready': { data: READY },
};
type Write = { method: string; path: string; body: any };
type Seen = { reads: string[]; writes: Write[] };
async function mount(page: Page, opts: { studio?: boolean; saved?: unknown[]; pages?: unknown[]; api?: Record<string, unknown> } = {}): Promise<Seen> {
  let settings: Record<string, unknown> = { blocks: BLOCKS, section_meta: META, pages: opts.pages || [{ slug: 'menu-page', title: 'Lunch', blocks: [{ type: 'richtext', title: 'Lunch', body: 'Soup' }] }] };
  await installApp(page, { api: { ...API, ...(opts.api || {}), '/portal/context': ctx(!!opts.studio), '/settings': { data: settings }, '/agency/pages': { data: opts.saved || SAVED, available: true, can_manage: true } } });
  const seen: Seen = { reads: [], writes: [] };
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (req.method() === 'GET') { seen.reads.push(path); return route.fallback(); }
    const body = req.postData() ? req.postDataJSON() : null;
    seen.writes.push({ method: req.method(), path, body });
    if (path === '/settings') { settings = { ...settings, ...body }; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) }); }
    if (path === '/pages/from-saved') {
      const pages = [...(settings.pages as unknown[]), { slug: body.slug, title: body.title, blocks: [{ type: 'title', title: 'Marlow’s Kitchen services' }] }];
      settings = { ...settings, pages };
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { slug: body.slug, title: body.title, pages, nav: null, sections: 1, photos: 3, photos_failed: 0, recorded: true } }) });
    }
    if (path === '/agency/pages') return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'new', ...body } }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, ...body } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.route('**/thumbs/**', (route: Route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="440" height="460"><rect width="440" height="460" fill="#ddd"/></svg>' }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
  await pinClock(page);   // the saved pages carry the days they were saved
  await page.goto('/presence.html#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
  return seen;
}
const isPhone = (page: Page) => page.viewportSize()!.width <= 620;
const openCard = async (page: Page) => { const sw = page.locator('#dcPageSwitch'); if ((await sw.getAttribute('aria-expanded')) !== 'true') await sw.click(); await expect(page.locator('#pagesCard')).toBeVisible(); };
async function openAdd(page: Page) {
  await openCard(page);
  await page.locator('#pagesCard .page-add').click();
  const dlg = page.getByRole('dialog', { name: 'Add a page' });
  await expect(dlg).toBeVisible();
  return dlg;
}
const card = (page: Page, name: string) => page.locator('dialog.ap-dlg .ap-card').filter({ has: page.locator('.ap-cn', { hasText: new RegExp(`^${name}$`) }) });
const lastWrite = (seen: Seen, path: string) => seen.writes.filter((w) => w.path === path).at(-1);


const bookable = (seen: Seen) => {
  const put = lastWrite(seen, '/settings')!.body;
  const added = put.pages.at(-1);
  return { added, cards: added.blocks.find((b: { type: string }) => b.type === 'cards').cards };
};
async function addBookAVisit(page: Page) {
  const dlg = await openAdd(page);
  await card(page, 'Book a visit').click();
  await dlg.getByRole('button', { name: 'Add the Book a visit page' }).click();
  await expect(dlg).toBeHidden();
}

test.describe('Book a visit’s What you can book is the site’s own (builder item 482)', () => {
  test('from the booking services: each with its length and its price', async ({ page }) => {
    const seen = await mount(page, { api: { '/bookings/types': { data: { types: [
      { id: 't1', name: 'Leak repair', duration_min: 60, price_cents: 8900, active: true },
      { id: 't2', name: 'Water heaters', duration_min: 90, price_cents: null, active: true },
      { id: 't3', name: 'Old service', duration_min: 30, active: false },
    ] } } } });
    await addBookAVisit(page);
    await expect.poll(() => lastWrite(seen, '/settings')?.body?.pages?.length).toBe(2);
    const { added, cards } = bookable(seen);
    expect(added.slug).toBe('book-a-visit');
    expect(cards).toEqual([{ heading: 'Leak repair', text: '1 hour · $89' }, { heading: 'Water heaters', text: '1 hour 30 minutes' }]);
    expect(JSON.stringify(added.blocks)).not.toContain('Another service');
  });

  test('with no booking service yet, the services the site lists, each with its own price if it has one', async ({ page }) => {
    const seen = await mount(page, { api: { '/bookings/types': { data: { types: [] } }, '/offerings': { data: [
      { id: 'o1', name: 'Drain cleaning', category: 'Services', price_text: 'from $95', is_visible: true },
      { id: 'o3', name: 'Leak repair', category: 'Services', price_text: '', is_visible: true },
      { id: 'o2', name: 'Hidden one', category: 'Services', is_visible: false },
    ] } } });
    await addBookAVisit(page);
    await expect.poll(() => lastWrite(seen, '/settings')?.body?.pages?.length).toBe(2);
    expect(bookable(seen).cards).toEqual([{ heading: 'Drain cleaning', text: 'from $95' }, { heading: 'Leak repair' }]);
  });

  const DISH = { data: [{ id: 'o1', name: 'Soup of the day', category: 'Starters', price_text: '$7', is_visible: true }] };
  for (const [when, api] of [['with neither', {}], ['a menu’s dishes aren’t things to book', { '/offerings': DISH, '/site': { data: { site: { ...SITE, template_slug: 'restaurant-classic' }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } } }]] as Array<[string, Record<string, unknown>]>) {
    test(`${when}: the section is left out, and the rest of the page arrives`, async ({ page }) => {
      const seen = await mount(page, { api: { '/bookings/types': { data: { types: [] } }, ...api } });
      await addBookAVisit(page);
      await expect.poll(() => lastWrite(seen, '/settings')?.body?.pages?.length).toBe(2);
      expect(lastWrite(seen, '/settings')!.body.pages.at(-1).blocks.map((b: { type: string }) => b.type)).toEqual(['title', 'booking', 'accordion']);
    });
  }

  test('chosen as the layout of an empty page, it is filled the same way', async ({ page }) => {
    const seen = await mount(page, { pages: [{ slug: 'visit', title: 'Visit', blocks: [] }], api: { '/bookings/types': { data: { types: [{ id: 't1', name: 'Leak repair', duration_min: 60, price_cents: 8900, active: true }] } } } });
    await page.evaluate(() => { (window as any).dcOpenPage('visit'); void (window as any).dcPickAndApplyLayout(); });
    await card(page, 'Book a visit').click();
    await page.locator('dialog.ap-dlg').getByRole('button', { name: 'Use this layout' }).click();
    await expect.poll(() => lastWrite(seen, '/settings')?.body?.pages?.at(-1)?.blocks?.length).toBe(4);
    expect(bookable(seen).cards).toEqual([{ heading: 'Leak repair', text: '1 hour · $89' }]);
  });
});
