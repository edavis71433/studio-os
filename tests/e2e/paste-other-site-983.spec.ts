import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, touchScreen, pressButton } from './helpers/app';

// Builder item 983: a section copied on one client's site stays in the browser tab, so it can be pasted when the next
// client's editor opens in that tab. A form brought the first client's "Send its alerts to" address and thank-you link
// along, and one shop's messages were emailed to another shop. Two made-up shops, one tab, the editor's own buttons.
type Block = Record<string, any>;
const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const PHOTO = '99999999-0000-4000-8000-000000000901';
const FORM: Block = { type: 'form', id: 'quote', title: 'Ask for a quote', kind: 'quote', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'Message', type: 'textarea' }],
  confirmation_text: 'Thank you.', redirect_url: 'https://first-shop.example/thanks', notify: ['front@first-shop.example'] };
const GALLERY: Block = { type: 'gallery', title: 'Our work', image_ids: [PHOTO], captions: ['The Lee kitchen'] };
const HELLO: Block = { type: 'title', title: 'Say hello', subtitle: 'We answer the same day' };
const SHOPS: Record<string, { name: string; blocks: Block[]; media: Block[] }> = {
  s1: { name: 'First Shop', blocks: [FORM, GALLERY], media: [{ id: PHOTO, alt_text: 'The Lee kitchen', thumb: DOT, used_by: [] }] },
  s2: { name: 'Second Shop', blocks: [HELLO], media: [] },
};
const sidsOf = (blocks: Block[]) => blocks.map((b, i) => (b.type === 'form' ? 'form:' + b.id : b.type + (i ? '_' + i : '')));
const meta = (blocks: Block[]) => ({ blocks: sidsOf(blocks).map((sid, i) => ({ sid, key: 'block_' + sid, src_index: i })), pages: {} });
const draw = (name: string, blocks: Block[]) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Draft</title><style>body{margin:0}section{padding:56px 24px;min-height:260px}</style></head><body><main id="main">'
  + `<section class="hero" data-dds-core="hero"><h1>${name}</h1></section>`
  + blocks.map((b, i) => `<section class="block block-${b.type}" data-dds-sid="${sidsOf(blocks)[i]}" data-dds-key="block_${sidsOf(blocks)[i]}" data-dds-src="${i}"><h2 data-dds-field="title">${b.title}</h2><p>Words</p></section>`).join('') + '</main></body></html>';

/** One tab, and the editor of whichever shop is open in it. */
async function oneTab(page: Page) {
  const shops = structuredClone(SHOPS), puts: Array<{ shop: string; blocks: Block[] }> = [];
  let now = 's1';
  await installApp(page, { api: {
    '/portal/context': { data: { site_role: 'agency_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
    '/site': () => ({ data: { site: { id: now, edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: shops[now].name }, location: {} } }),
    '/settings': () => ({ data: { blocks: shops[now].blocks, pages: [], section_meta: meta(shops[now].blocks) } }),
    '/media': () => ({ data: shops[now].media }),
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  } as never });
  await page.route('**/functions/v1/presence/settings**', (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const { blocks } = route.request().postDataJSON() as { blocks: Block[] };
    puts.push({ shop: now, blocks });
    shops[now].blocks = blocks.map(({ _site, ...b }) => b);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { blocks: shops[now].blocks, pages: [], section_meta: meta(shops[now].blocks) } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: draw(shops[now].name, shops[now].blocks) }));
  const frame = page.frameLocator('#designPreview');
  const open = async (shop: string) => {
    now = shop;
    await page.goto(`/presence.html?client=${shop}#design`);
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await expect(frame.locator('h1')).toHaveText(shops[shop].name);
    await expect(frame.locator('#dds-dc-bar')).toBeAttached();
    await page.waitForLoadState('networkidle');
    await expect(frame.locator('#dds-dc-bar')).toBeAttached();
  };
  // the section's own list: a right-click with a mouse, More on its tools with a finger
  const press = async (type: string, action: string) => {
    const sec = frame.locator(`.block-${type}`).first();
    if (touchScreen()) {
      await sec.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await sec.locator('p').tap();
      await expect(frame.locator('#dds-dc-bar')).toHaveClass(/\bon\b/);
      await frame.locator('#dds-dc-bar .dc-b', { hasText: 'More' }).tap();
      await frame.locator('#dds-dc-more .dc-mi', { hasText: action }).tap();
      return;
    }
    await sec.locator('p').click({ button: 'right' });
    await frame.getByRole('menuitem', { name: action, exact: true }).click();
  };
  return { open, press, frame, on: (shop: string) => puts.filter((p) => p.shop === shop).at(-1)?.blocks };
}
const toast = (page: Page) => page.locator('.dds-toast').last();

test('a form copied on one client’s site leaves its alert address and thank-you link there, and says so', async ({ page }) => {
  const { open, press, on } = await oneTab(page);
  await open('s1');
  await press('form', 'Copy');
  await expect(toast(page)).toContainText('Copied “');
  await open('s2');
  await press('title', 'Paste below');
  const { notify, redirect_url, ...plain } = FORM;
  await expect.poll(() => on('s2')).toEqual([HELLO, plain]);
  await expect(toast(page)).toContainText('Pasted from another site. Left there: its “Send its alerts to” address and its thank-you link. Check its words.');
  expect(JSON.stringify(on('s2'))).not.toContain('first-shop');
  // its Undo takes the paste back
  await pressButton(page.locator('.dds-toast').getByRole('button', { name: 'Undo' }));
  await expect.poll(() => on('s2')).toEqual([HELLO]);
});

test('on its own site a copied form keeps both, and nothing is said', async ({ page }) => {
  const { open, press, on } = await oneTab(page);
  await open('s1');
  await press('form', 'Copy');
  await open('s1');   // opened again: the copy is still that site's
  await press('gallery', 'Paste below');
  await expect.poll(() => on('s1')).toEqual([FORM, GALLERY, { ...FORM, id: 'form_quote' }]);
  await expect(page.locator('.dds-toast', { hasText: 'another site' })).toHaveCount(0);
});

test('a gallery comes without the first client’s photos, and its card opens to pick this one’s', async ({ page }) => {
  const { open, press, on } = await oneTab(page);
  await open('s1');
  await press('gallery', 'Copy');
  await open('s2');
  await press('title', 'Paste below');
  await expect(toast(page)).toContainText('Left there: its photo.');
  await expect(page.locator('#blocksCard').getByRole('button', { name: '+ Add photos' })).toBeVisible();
  await expect(page.locator('#blocksCard .gal-cell')).toHaveCount(0);
  await expect(page.locator('#blocksCard')).not.toContainText('The Lee kitchen');
  expect(on('s2')).toBeUndefined();   // empty, the server would leave it out: it's saved once a photo is picked
});
