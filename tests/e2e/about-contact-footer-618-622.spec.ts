import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { mountCanvas, SETTINGS } from './helpers/editor';

// Builder items 618 and 622, gaps the studio's own site found on Studio OS (Dec 6 2026). The pages
// these draw are tests/presence/about_contact_footer_618_622_test.mjs's; here the editor's half.
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

// ═══ 618: About and Contact take sections, under their own words ═══
const NAV = '<header class="site"><nav class="primary" aria-label="Main"><a href="/">Home</a> <a href="/about/">About</a> <a href="/faq/">FAQ</a></nav></header>';
const PAGE = (sections: string) => '<!doctype html><html><head><meta charset="utf-8"></head><body>' + NAV
  + '<main id="main"><section class="hero" data-dds-core="hero"><h1>Copper Line</h1></section>' + sections + '</main></body></html>';
const ABOUT = '<section class="block wrap"><h1>About Copper Line</h1><p data-pr="identity.description">Plumbers since 2009.</p></section>';
const FAQ = '<section class="block wrap"><h1>Frequently asked questions</h1></section>';
const STEPS = '<section id="after-you-hit-send" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block wrap"><h2 data-dds-field="title">After you hit send</h2></section>';
type Paged = { pages?: Array<{ slug: string; serves?: string; hideNav?: boolean; blocks?: unknown[] }> };
async function canvas(page: Page) {
  const asked: string[] = [];
  const state: { puts: Paged[] | null } = { puts: null };
  const latest = () => (state.puts ? state.puts.filter((x) => x.pages).at(-1) || null : null) as Paged | null;
  const m = await mountCanvas(page, { settings: { ...SETTINGS, pages: [] }, beforeGoto: async (p) => {
    await p.route('**/functions/v1/presence/preview**', (route: Route) => {
      const pg = new URL(route.request().url()).searchParams.get('page') || '/'; asked.push(pg);
      const comp = latest()?.pages?.find((x) => x.serves === 'about');   // the preview draws a section once a save put one there
      const body = pg === '/about/' ? PAGE(ABOUT + (comp?.blocks?.length ? STEPS : '')) : pg === '/faq/' ? PAGE(FAQ) : PAGE('');
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
    });
  } });
  state.puts = m.puts as Paged[];
  return { ...m, asked, latest };
}
const openPage = async (page: Page, name: string) => {
  await page.locator('#dcPageSwitch').click();
  await page.locator('#pagesCard .pc-row').filter({ has: page.locator('.pp-name', { hasText: new RegExp('^' + name + '$') }) }).locator('.pc-open').click();
  await expect(page.locator('#dcPageName')).toHaveText(name);
};

test.describe('Builder item 618: About and Contact take sections', () => {
  test('About offers one Add section at its foot; FAQ, built from its questions, still offers none', async ({ page }) => {
    const { frame, asked } = await canvas(page);
    await openPage(page, 'About');
    await expect.poll(() => asked.at(-1)).toBe('/about/');
    await expect(frame.locator('.dc-ins')).toHaveCount(1);
    await expect(frame.locator('.dc-ins')).toHaveAttribute('aria-label', 'Add a section to About');
    await openPage(page, 'FAQ');
    await expect.poll(() => asked.at(-1)).toBe('/faq/');
    await expect(frame.locator('.dc-ins')).toHaveCount(0);
  });

  test('the first section makes About’s own page of sections, hidden from the menu, and lands on it; the canvas stays on /about/', async ({ page }) => {
    const { frame, asked, latest } = await canvas(page);
    await openPage(page, 'About');
    await frame.locator('.dc-ins').click();
    await expect(page.locator('.blk-insertmenu')).toBeVisible();
    await page.locator('.blk-insertmenu .tray-search').fill('title');
    await page.locator('.blk-insertmenu .tray-item').first().click();
    await expect.poll(() => latest()?.pages?.find((p) => p.serves === 'about')?.blocks?.length || 0).toBe(1);
    const comp = latest()!.pages!.find((p) => p.serves === 'about')!;
    expect(comp.hideNav).toBe(true);
    expect(comp.slug).toBe('about-sections');
    await expect(page.locator('#dcPageName')).toHaveText('About');
    expect(asked.filter((p) => p !== '/about/' && p !== '/')).toEqual([]);   // never its own address
    await expect(frame.locator('#after-you-hit-send')).toBeVisible();
    // the Pages card lists About once, and says what it now holds
    await page.locator('#dcPageSwitch').click();
    await expect(page.locator('#pagesCard .pc-row .pp-name', { hasText: /^About$/ })).toHaveCount(1);
  });
});

// ═══ 622: columns of links in the footer (the Pages card, Header and footer) ═══
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'harbor', template_version: 1, netlify_site_id: 'abc' };
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, scope: null, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const BLOCKS = [{ type: 'title', title: 'Your heading', subtitle: 'A quiet sub line' }];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><header class="site"><b>Copper Line</b></header><main id="main"><section class="hero" data-dds-core="hero"><h1>Copper Line</h1></section>'
  + '<section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Your heading</h2></section></main></body></html>';
type Col = { title: string; links: Array<{ label: string; href: string }> };
async function headFoot(page: Page, settings: Record<string, unknown>) {
  let cur: Record<string, unknown> = { blocks: BLOCKS, section_meta: META, pages: [{ slug: 'gallery', title: 'Gallery', blocks: [] }], ...settings };
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity: { business_name: 'Copper Line' }, location: { city: 'Burbank' } } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/page-locks': { data: { ids: [], ready: true } },
    '/settings': { data: cur }, '/portal/context': ctx,
  } });
  const saved: Col[][] = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    if (path === '/settings') { if (body && 'footer_columns' in body) saved.push(body.footer_columns); cur = { ...cur, ...body }; return route.fulfill(json({ data: cur })); }
    return route.fulfill(json({ data: body || {} }));
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
  await page.locator('#dcPageSwitch').click();
  await expect(page.locator('#pagesCard')).toHaveClass(/\bon\b/);
  await page.locator('#pcHeadFoot').click();
  await expect(page.locator('#pcHeadFootPane')).toBeVisible();
  return saved;
}

test.describe('Builder item 622: columns of links in the footer', () => {
  test('a column with a title, a page of the site and another website, saved as the footer draws it', async ({ page }) => {
    const saved = await headFoot(page, { footer_columns: null });
    const ed = page.locator('#fcEditor');
    await ed.locator('#fcAddCol').click();
    const col = ed.locator('.fc-col').first();
    await col.locator('.fc-title').fill('Services');
    await col.locator('.fc-label').first().fill('Our work');
    await col.locator('.fc-page').first().selectOption('/gallery/');
    await col.locator('.fc-addlink').click();
    await col.locator('.fc-label').nth(1).fill('Free site review');
    await col.locator('.fc-page').nth(1).selectOption('');
    await col.locator('.fc-url').nth(1).fill('https://tools.example/site-review');
    await ed.locator('#fcSave').click();
    await expect.poll(() => saved.at(-1)).toEqual([{ title: 'Services', links: [{ label: 'Our work', href: '/gallery/' }, { label: 'Free site review', href: 'https://tools.example/site-review' }] }]);
    await expect(page.getByText('Your footer’s links are saved. Publish to apply.')).toBeVisible();
  });

  test('three columns at most; a link with no words is left out; removing every column saves none', async ({ page }) => {
    const saved = await headFoot(page, { footer_columns: [{ title: 'A', links: [{ label: 'Home', href: '/' }] }, { title: 'B', links: [{ label: 'About', href: '/about/' }] }] });
    const ed = page.locator('#fcEditor');
    await expect(ed.locator('.fc-col')).toHaveCount(2);
    await ed.locator('#fcAddCol').click();
    await expect(ed.locator('.fc-col')).toHaveCount(3);
    await expect(ed.locator('#fcAddCol')).toHaveCount(0);
    await ed.locator('#fcSave').click();                      // the new column has a link with no words: it goes
    await expect.poll(() => saved.at(-1)?.length).toBe(2);
    for (let i = 0; i < 2; i++) await ed.locator('.fc-rmcol').first().click();
    await ed.locator('#fcSave').click();
    await expect.poll(() => saved.at(-1)).toBeNull();
  });

  test('before the database keeps them, there is nothing to fill in', async ({ page }) => {
    await headFoot(page, {});
    await expect(page.locator('#pcHeadFootPane')).toContainText('Footer');
    await expect(page.locator('#fcEditor')).toHaveCount(0);
  });
});
