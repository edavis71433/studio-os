import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 1242, the editor's half: the publish sheet names a form's unfinished question, and its Fix
// lands in that question's own box; the question says in the form's card that visitors don't see it yet.
// The server's half (the form stays, the question waits) is tests/presence/unfinished_question_1242_test.mjs.
const FORM = { type: 'form', id: 'ask', title: 'Ask us', kind: 'contact', rules: [], fields: [
  { key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true },
  { key: 'field_3', label: '', type: 'text' }, { key: 'field_4', label: 'How did you find us?', type: 'select', choices: [] },
] };
const BLOCKS = [{ type: 'richtext', title: 'Our story', body: 'We mend lamps.' }, FORM];
const META = { blocks: [{ sid: 'richtext', key: 'block_richtext', src_index: 0 }, { sid: 'form', key: 'block_form_ask', src_index: 1 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}section{padding:56px 24px;min-height:300px}</style></head><body><main id="main">'
  + '<section id="a" class="block block-richtext" data-dds-sid="richtext" data-dds-key="block_richtext" data-dds-src="0"><h2 data-dds-field="title">Our story</h2></section>'
  + '<section id="b" class="block block-form" data-dds-sid="form" data-dds-key="block_form_ask" data-dds-src="1"><h2>Ask us</h2></section></main></body></html>';
const SITE = { id: 's1', edition: 'presence', status: 'live', template_slug: 'harbor', template_version: 1, custom_domain: 'lamps.example', last_published_at: '2026-11-08T12:00:00Z' };
const ctx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, scope: null, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };
const NEW = 'Question 3 in “Ask us” on your home page has no words yet, so visitors don’t see it. Write it, or remove it.';
const LIST = '“How did you find us?” in “Ask us” on your home page has no choices yet, so visitors don’t see it. Add the choices, or remove it.';
const HELD = [{ field: 'blocks.1', message: NEW, at: { page: '', index: 1, q: 2 }, held: true }, { field: 'blocks.1', message: LIST, at: { page: '', index: 1, q: 3 }, held: true }];
const changes = (over: Record<string, unknown> = {}) => ({ data: { count: 1, first_publish: false, changes: [{ section: 'site', sentence: 'New form “Ask us” on your home page.' }], blockers: 0, warnings: 2, draft_hash: 'h1', warning_list: HELD, ...over } });

async function mount(page: Page, changesData: unknown) {
  const saves: Array<{ blocks?: Array<{ fields?: Array<{ key: string; label: string; choices?: string[] }> }> }> = [];
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity: { business_name: 'Example Lamps' }, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': changesData, '/settings': { data: { industry_key: 'plumber', blocks: BLOCKS, section_meta: META } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } }, '/portal/context': ctx,
  } });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const body = req.postData() ? req.postDataJSON() : null;
    if (req.method() === 'PUT' && /\/settings/.test(req.url())) saves.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { section_meta: META, ...(body || {}) } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
  await pinClock(page);
  await page.goto('/presence.html#publish');
  return saves;
}
const row = (page: Page, words: string) => page.locator('#ritWorth li', { hasText: words });
const question = (page: Page, i: number) => page.locator('#formsCard .ff-q').nth(i);
// what the question waits for (the box being written in has a mark of its own beside it, its count of letters)
const waits = (page: Page, i: number) => question(page, i).locator('.hint[role="status"]');

test.describe('a question that isn’t finished waits by itself (builder item 1242)', () => {
  test('the publish list names it, and its Fix lands in the question’s own box @touch', async ({ page }) => {
    const saves = await mount(page, changes());
    await expect(row(page, NEW)).toHaveCount(1);
    await expect(row(page, LIST)).toHaveCount(1);
    await expect(page.locator('#ritActions .pubbtn')).toHaveText('Publish this change');   // the rest can go live
    await row(page, NEW).getByRole('button', { name: /^Fix/ }).click();
    await expect(page.locator('#settingsPanel')).toHaveAttribute('data-mode', 'forms');
    const box = question(page, 2).getByPlaceholder('Question / label');
    await expect(box).toBeFocused();
    await expect(box).toBeInViewport();
    await expect(waits(page, 2)).toHaveText('Visitors don’t see this question until it has words.');
    await expect(waits(page, 0)).toBeHidden();
    await box.fill('Which lamp?');
    await box.blur();
    await expect(waits(page, 2)).toBeHidden();
    await expect.poll(() => saves.at(-1)?.blocks?.[1]?.fields?.[2]?.label).toBe('Which lamp?');
  });

  test('a list with no choices opens at its choices', async ({ page }) => {
    await mount(page, changes());
    await row(page, LIST).getByRole('button', { name: /^Fix/ }).click();
    const box = question(page, 3).getByPlaceholder('One choice per line');
    await expect(box).toBeFocused();
    await expect(waits(page, 3)).toHaveText('Visitors don’t see this question until it has choices.');
    await box.fill('A friend\nThe paper');
    await box.blur();
    await expect(waits(page, 3)).toBeHidden();
  });

  test('“+ Add field” says at once that visitors don’t see the new question yet', async ({ page }) => {
    const saves = await mount(page, changes());
    await row(page, NEW).getByRole('button', { name: /^Fix/ }).click();
    await expect(question(page, 2).getByPlaceholder('Question / label')).toBeFocused();
    await page.locator('#formsCard').getByRole('button', { name: '+ Add field' }).click();
    await expect(waits(page, 4)).toHaveText('Visitors don’t see this question until it has words.');
    await page.locator('#formsCard input[placeholder="Form title"]').fill('Ask us anything');
    await page.locator('#formsCard input[placeholder="Form title"]').blur();
    await expect.poll(() => saves.at(-1)?.blocks?.[1]?.fields?.length).toBe(5);
  });

  test('with nothing waiting to publish it is still named', async ({ page }) => {
    await mount(page, changes({ count: 0, changes: [], warning_list: [{ field: 'blocks.0', message: '“Our story” on your home page still has sample words.', at: { page: '', index: 0 } }, HELD[0]] }));
    await expect(page.locator('#ritTitle')).toHaveText('You’re up to date.');
    await expect(page.locator('#ritBlockers .rit-worth')).toHaveText('Not finished yet, so not on the website:');
    await expect(page.locator('#ritWorth li')).toHaveCount(1);   // what can be read on the site already isn't in this list
    await expect(row(page, NEW)).toHaveCount(1);
  });
});
