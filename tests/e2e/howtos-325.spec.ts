import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_NAV } from './helpers/app';
import { HOWTOS } from '../../supabase/functions/presence/lib/howtos';

// Builder item 325: a dozen short how-tos, four steps and one picture each, opened from the "?"
// in the editor's top bar and listed in Help under "Step by step", where Help's Ask box links to
// them. The words are lib/howtos.ts's, the pictures thumbs/howtos/<id>.jpg. Hermetic; every
// name is made up.
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
const BLOCKS = [{ type: 'title', title: 'Fresh pasta, made every morning', subtitle: 'A neighborhood kitchen' }];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} };
const CANVAS = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Fresh pasta, made every morning</h2></section></main></body></html>';
const API = {
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: BLOCKS, section_meta: META, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
};
async function editor(page: Page) {
  await installApp(page, { api: API as never });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: CANVAS }));
  await page.goto('/presence.html#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
}
// the rule the dialog's box finds by: every word, anywhere in a how-to's own words
const finds = (q: string) => HOWTOS.filter((h) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => `${h.title} ${h.group} ${h.steps.join(' ')} ${h.kw.join(' ')}`.toLowerCase().includes(w)));

test.describe('The how-tos (builder item 325)', () => {
  test('the "?" in the editor’s bar opens them, in the dock on a tablet and under More on a phone; find one, open it with its picture and four steps; Escape gives the focus back @layout', async ({ page }) => {
    await editor(page);
    // a tablet's and a phone's bar have no room for it, so there the how-tos are in the dock, a phone's under More
    const w = page.viewportSize()!.width, phone = w <= 760, tablet = !phone && w <= 1180;
    const bar = page.locator('.dc-bar').getByRole('button', { name: 'How to' });
    const q = phone ? page.locator('#dkMore') : tablet ? page.locator('#dkHowto') : bar;
    if (phone) {
      await expect(bar).toBeHidden();
      await page.locator('#dkMore').click();
      await page.locator('#dkHowto').click();
    } else if (tablet) {
      await expect(bar).toBeHidden();
      await page.locator('#dkHowto').click();
    } else {
      await expect(bar).toBeVisible();
      await bar.click();
    }
    const dlg = page.getByRole('dialog', { name: 'How to…' });
    await expect(dlg).toBeVisible();
    const find = dlg.getByRole('searchbox', { name: 'Find a how-to' });
    await expect(find).toBeFocused();
    const items = dlg.locator('details[data-howto]');
    await expect(items).toHaveCount(12);
    // the box finds by any of a how-to's own words
    await find.fill('holiday');
    const want = finds('holiday').map((h) => h.id);
    await expect(dlg.locator('details[data-howto]:not([hidden])')).toHaveCount(want.length);
    expect(await dlg.locator('details[data-howto]:not([hidden])').evaluateAll((d) => d.map((x) => x.getAttribute('data-howto')))).toEqual(want);
    await find.fill('zzzz');
    await expect(dlg.getByText('No how-to has those words. Try another, or ask in Help.')).toBeVisible();
    await find.fill('');
    await expect(dlg.locator('details[data-howto]:not([hidden])')).toHaveCount(12);
    // one, opened: its picture loads, its four steps, where it is done
    const photo = dlg.locator('details[data-howto="change-photo"]');
    await photo.locator('summary').click();
    const img = photo.locator('img.howto-pic');
    await expect(img).toHaveAttribute('src', '/thumbs/howtos/change-photo.jpg');
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
    await expect(photo.locator('.howto-steps li')).toHaveText(['Double-click the photo. On a phone, tap its section, then the pencil.', ...HOWTOS.find((h) => h.id === 'change-photo')!.steps.slice(1)]);
    // builder item 854: this window opens in Edit site, so no first step says to press it; each still says what to do
    const first = Object.fromEntries(await dlg.locator('details[data-howto]').evaluateAll((d) => d.map((x) => [x.getAttribute('data-howto'), x.querySelector('.howto-steps li')!.textContent])));
    expect(Object.values(first).filter((s) => /Press Edit site/.test(String(s)))).toEqual([]);
    expect([first['add-page'], first['edit-words'], first['move-section'], first.logo]).toEqual(['Press Pages in the editor’s tools. The page’s name at the top opens it too.', 'Open the page with its name at the top.', 'Point at the section. On a phone, tap it.', 'Press Look, and open the Colours tab.']);
    expect(first['schedule-post'], 'one done elsewhere reads as it did').toBe(HOWTOS.find((h) => h.id === 'schedule-post')!.steps[0]);
    // builder item 657: this window opens in Edit site, so a how-to done there doesn't end with a link to it; one done elsewhere keeps its link
    await expect(photo.getByRole('link')).toHaveCount(0);
    await expect(dlg.getByRole('link', { name: /Edit site|Open the editor/, includeHidden: true })).toHaveCount(0);
    await expect(dlg.locator('details[data-howto="add-page"]').getByRole('link', { name: 'Add a page now →', includeHidden: true })).toHaveAttribute('href', '/presence.html#addpage');
    // it fits a phone: nothing runs off the side
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(q).toBeFocused();
  });

  test('Help lists the twelve under Step by step; a link opens the one it names, and Ask’s link opens it here', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/help/ask', (route: Route) => route.fulfill(json({ matched: true, id: 'howto:schedule-post', question: 'Schedule a blog post',
      answer: '1. Open Blog, then press + New post, or Keep writing on a draft.',
      links: [{ href: '/help.html#how-schedule-post', label: 'Step by step, with a picture: Schedule a blog post' }, { href: '/presence.html#updates', label: 'Open Blog' }, { href: '/help.html', label: 'Open full Help' }, { href: 'mailto:support@davisdigitalstudio.com', label: 'Email a person' }] })));
    await page.goto('/help.html#how-add-page');
    const list = page.locator('#howtos');
    await expect(page.getByRole('heading', { name: 'Step by step' })).toBeVisible();
    await expect(list.locator('details')).toHaveCount(12);
    await expect(list.locator('details summary b')).toHaveText(HOWTOS.map((h) => h.title));
    const add = page.locator('details#how-add-page');
    await expect(add).toHaveAttribute('open', '');
    await expect.poll(() => add.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
    // builder item 657: outside the editor, the link to it still says Open the editor
    await expect(page.locator('details#how-change-photo').getByRole('link', { name: 'Open the editor →', includeHidden: true })).toHaveAttribute('href', '/presence.html#design');
    await expect(page.locator('details#how-change-photo .howto-steps li').first()).toHaveText(/^Press Edit site, then double-click the photo\./);   // and its first step still says to
    // Ask: the how-to's own link opens it on this page; Help's own door isn't offered here
    await page.getByLabel('Ask a question').fill('how do I schedule a blog post');
    await page.getByRole('button', { name: 'Ask' }).click();
    // builder item 797: the box draws Ask for help's answer, the how-to's own link among it
    const step = page.locator('#ans').getByRole('link', { name: 'Step by step, with a picture: Schedule a blog post' });
    await expect(step).toHaveAttribute('href', '#how-schedule-post');
    await expect(page.locator('#ans').getByRole('link', { name: /Open full Help/ })).toHaveCount(0);
    await step.click();
    await expect(page.locator('details#how-schedule-post')).toHaveAttribute('open', '');
  });
});
