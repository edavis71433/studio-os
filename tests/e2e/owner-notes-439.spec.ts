import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 439, the editor's half: the publish sheet names every note for the owner (text in
// square brackets) by its place, and its Fix opens that place itself: the question, the service,
// the section on its page. What can publish but deserves a look (sample words, the stand-in
// photo) is drawn too, each with its own Fix, while the gentle notes stay off the list. The
// server's half is tests/presence/owner_notes_439_test.mjs.
const BLOCKS = [
  { type: 'title', title: 'Fresh bread', subtitle: 'Baked daily' },
  { type: 'richtext', title: 'Our story', body: 'We started in [year].' },
];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }, { sid: 'richtext', key: 'block_richtext', src_index: 1 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}section{padding:56px 24px;min-height:300px}</style></head><body>'
  + '<main id="main"><section class="hero" data-dds-core="hero"><h1>Copper Line</h1></section>'
  + '<section id="a" class="block block-title" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0"><h2 data-dds-field="title">Fresh bread</h2></section>'
  + '<section id="b" class="block block-richtext" data-dds-sid="richtext" data-dds-key="block_richtext" data-dds-src="1"><h2 data-dds-field="title">Our story</h2><p>We started in [year].</p></section></main></body></html>';
const HEALTH = { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Sun, Nov 8', detail: 'published by you' }, domain: { label: 'copper.example', state: 'ok', detail: '' } } } };
const SITE = { id: 's1', edition: 'presence', status: 'live', template_slug: 'harbor', template_version: 1, custom_domain: 'copper.example', last_published_at: '2026-11-08T12:00:00Z' };
const FAQS = [
  { id: 'f1', question: 'Where do you work?', answer: 'Across Glendale.', is_visible: true, sort_order: 1 },
  { id: 'f2', question: 'How do I get in touch?', answer: 'Call [your phone number] or email [your email address].', is_visible: true, sort_order: 2 },
];
const OFFERINGS = [
  { id: 'o1', name: 'Leaks', category: 'Services', description: 'Found and fixed.', price_text: '', is_visible: true, sort_order: 1 },
  { id: 'o2', name: 'Drain cleaning', category: 'Services', description: 'From [price].', price_text: '', is_visible: true, sort_order: 2 },
];
const ctx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, scope: null, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };
const changes = (over: Record<string, unknown> = {}) => ({ data: { count: 1, first_publish: false, changes: [{ section: 'faqs', sentence: 'New answer to “How do I get in touch?”.' }], blockers: 0, warnings: 0, draft_hash: 'h', ...over } });
const NOTE_FAQ = 'The answer to “How do I get in touch?” has a note to fill in: “[your phone number]”. Write the words visitors should read instead.';
const NOTE_SVC = '“Drain cleaning” on your Services page has a note to fill in: “[price]”. Write the words visitors should read instead.';
const NOTE_SECTION = '“Our story” on your home page has a note to fill in: “[year]”. Write the words visitors should read instead.';

async function mount(page: Page, changesData: unknown) {
  const settings = { industry_key: 'plumber', blocks: BLOCKS, section_meta: META };
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity: { business_name: 'Copper Line' }, location: {} } },
    '/offerings': { data: OFFERINGS }, '/faqs': { data: FAQS }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/health': HEALTH, '/changes': changesData, '/settings': { data: settings },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } },
    '/portal/context': ctx,
  } });
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const body = req.postData() ? req.postDataJSON() : null;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: body || {} }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
  await pinClock(page);   // the fixtures hold dates (a last publish), so the page's clock is held too
  await page.goto('/presence.html#publish');
}
const blockerRow = (page: Page, text: string) => page.locator('#ritBlockers .blocklist:not(.rit-warn) li', { hasText: text });

test.describe('a note for the owner never goes live (builder item 439)', () => {
  test('a question’s note blocks the publish by name, and Fix opens that very question', async ({ page }) => {
    await mount(page, changes({ blockers: 1, blocker_list: [{ field: 'faqs.f2', message: NOTE_FAQ }] }));
    await expect(blockerRow(page, NOTE_FAQ)).toHaveCount(1);
    await expect(page.locator('#ritActions .pubbtn')).toHaveCount(0);   // nothing to press until it is fixed
    await blockerRow(page, NOTE_FAQ).getByRole('button', { name: /^Fix/ }).click();
    await expect(page.locator('#ritualWrap')).not.toHaveClass(/\bon\b/);
    const row = page.locator('[data-faq="f2"]');
    await expect(row.locator('.editor textarea[data-k="answer"]')).toHaveValue('Call [your phone number] or email [your email address].');
    await expect(page.locator('[data-faq="f1"] .editor')).toHaveCount(0);   // only that one opens
    await expect(row.locator('.editor input, .editor textarea').first()).toBeFocused();
  });

  test('a service’s note opens that service on the Services tab', async ({ page }) => {
    await mount(page, changes({ blockers: 1, blocker_list: [{ field: 'offerings.o2', message: NOTE_SVC }] }));
    await blockerRow(page, NOTE_SVC).getByRole('button', { name: /^Fix/ }).click();
    await expect(page.locator('[data-offering="o2"] .editor textarea[data-k="description"]')).toHaveValue('From [price].');
    await expect(page.locator('[data-offering="o1"] .editor')).toHaveCount(0);
  });

  test('a section’s note opens the section on its page', async ({ page }) => {
    await mount(page, changes({ blockers: 1, blocker_list: [{ field: 'blocks.1', message: NOTE_SECTION, at: { page: '', index: 1 } }] }));
    await blockerRow(page, NOTE_SECTION).getByRole('button', { name: /^Fix/ }).click();
    await expect(page.locator('#ritualWrap')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#settingsPanel')).toHaveAttribute('data-mode', 'section');
    await expect(page.locator('#blocksCard input[id^="insTitle-"]')).toHaveValue('Our story');
  });
});

test.describe('worth a look before visitors see it (item 275’s other half)', () => {
  const SAMPLE = '“Before you come” on the Book a visit page still has sample words.';
  const STAND_IN = 'The photo at the top of your home page is a stand-in picture. Swap it for a photo of the business before people see it.';
  const LIST = [
    { field: 'identity.seo_title', message: 'Search title/description are empty — using your name and description instead.' },
    { field: 'identity.booking_url', message: 'No booking link, so the site points people to your Services page instead.' },
    { field: 'sample_words', message: '2 sections still have sample words. They can publish as they are, but visitors will read them.' },
    { field: 'blocks.1', message: '“Our story” on your home page still has sample words.', at: { page: '', index: 1 } },
    { field: 'page:book-a-visit.blocks.3', message: SAMPLE, at: { page: 'book-a-visit', index: 3 } },
    { field: 'settings.cover', message: STAND_IN },
  ];

  test('what can publish but deserves a look is listed by name, the gentle notes left off, and it can still publish', async ({ page }) => {
    await mount(page, changes({ warnings: LIST.length, warning_list: LIST }));
    const rows = page.locator('#ritWorth li');
    await expect(rows).toHaveCount(3);
    await expect(rows).toHaveText([/Our story” on your home page still has sample words\.Fix$/, new RegExp(SAMPLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), /stand-in picture/]);
    await expect(page.locator('#ritBlockers .rit-worth')).toHaveText('3 things worth a look before visitors see them. They can publish as they are:');
    await expect(page.locator('#ritBlockers')).not.toContainText('Search title/description');
    await expect(page.locator('#ritBlockers')).not.toContainText('No booking link');
    await expect(page.locator('#ritActions .pubbtn')).toHaveText('Publish this change');   // a look, never a block
  });

  test('Fix on a section’s sample words opens that section', async ({ page }) => {
    await mount(page, changes({ warnings: LIST.length, warning_list: LIST }));
    await page.locator('#ritWorth li', { hasText: 'Our story' }).getByRole('button', { name: /^Fix/ }).click();
    await expect(page.locator('#settingsPanel')).toHaveAttribute('data-mode', 'section');
    await expect(page.locator('#blocksCard input[id^="insTitle-"]')).toHaveValue('Our story');
  });

  test('a blocked publish still shows what is worth a look below what blocks it', async ({ page }) => {
    await mount(page, changes({ blockers: 1, blocker_list: [{ field: 'faqs.f2', message: NOTE_FAQ }], warnings: 1, warning_list: [LIST[5]] }));
    await expect(blockerRow(page, NOTE_FAQ)).toHaveCount(1);
    await expect(page.locator('#ritWorth li')).toHaveCount(1);
    await expect(page.locator('#ritBlockers .rit-worth')).toHaveText('One thing worth a look before visitors see it. It can publish as it is:');
  });
});
