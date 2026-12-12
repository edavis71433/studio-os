import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';

// ── Builder item 574, from the full test of Nov 30 2026 ──
// The blog's "Draft one with help" brought back three good drafts, and none of them could be kept:
// each draft's "Keep this one" button was made and never put on its card, and the sheet's main
// button stayed on "Writing…". The same sheet serves the questions' improve, the site-wide Polish
// and the "Start it with help" doors, so none of those could be kept either, and each press is a
// paid AI call. Now each draft carries its button, a press keeps that draft, and the main button
// goes once the drafts are in. Hermetic: the writer is this file's own stand-in. Every project
// runs it: computer, tablet, phone. The made-up business is invented.

const SITE = { data: {
  site: { id: 's1', client_id: 'c1', status: 'live', edition: 'presence', custom_domain: 'greenway.example', template_slug: 'trades-classic', netlify_site_id: 'n1' },
  identity: { business_name: 'Greenway Lawn Co' },
  location: { timezone: 'America/Los_Angeles', city: 'Burbank' }, voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
} };
const FAQ = { id: 'f1', question: 'Do you aerate lawns?', answer: 'Yes, in spring and fall.', is_visible: true, sort_order: 0 };
const POST_DRAFT = { data: { id: 'd1', missing_facts: ['Do you overseed as well?'], options: [
  { label: 'Practical fall lawn tip', payload: { post: { title: 'Why late fall is the time to aerate', body_md: 'The soil is still warm enough for seed to take root.' } } },
  { label: 'December openings', payload: { post: { title: 'December openings for lawn work', body_md: 'We have a few mornings left before the holidays.' } } },
  { label: 'Short and friendly', payload: { post: { title: 'Ready for a greener spring?', body_md: 'Book a fall visit and the lawn thanks you in April.' } } },
] } };
const IMPROVED = { data: { id: 'd2', missing_facts: [], options: [
  { label: 'Clearer', payload: { faqs: [{ question: 'Do you aerate lawns?', answer: 'Yes. We aerate in spring and in fall, when the soil is soft.' }] },
    compare: { before: { answer: 'Yes, in spring and fall.' }, change_summary: 'said when', why: 'people plan around it', expected_benefit: 'fewer calls asking' } },
] } };

interface World { generated: unknown[]; improved: unknown[]; accepted: Array<{ id: string; body: unknown }> }
async function open(page: Page, hash: string, postDraft: unknown = POST_DRAFT): Promise<World> {
  const w: World = { generated: [], improved: [], accepted: [] };
  await installApp(page, { api: {
    '/site': SITE,
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [FAQ] }, '/testimonials': { data: [] }, '/posts': { data: [] },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
    'POST /writer/generate': (sent) => { w.generated.push(sent); return { data: { draft_id: 'd1' } }; },
    'POST /editor/improve': (sent) => { w.improved.push(sent); return { data: { draft_id: 'd2' } }; },
    '/writer/drafts/d1': postDraft,
    '/writer/drafts/d2': IMPROVED,
    'POST /writer/drafts/d1/accept': (sent) => { w.accepted.push({ id: 'd1', body: sent }); return { data: { note: 'The update is in your drafts.' } }; },
    'POST /writer/drafts/d2/accept': (sent) => { w.accepted.push({ id: 'd2', body: sent }); return { data: { note: 'The answer is better in your draft.' } }; },
  } as never });
  await page.goto('/presence.html' + hash);
  return w;
}
const sheet = (page: Page) => page.locator('#deskScrim');

test.describe('574: a draft from Draft with help can be kept', () => {
  test('each blog draft has its Keep this one button, and the main button goes when they arrive', async ({ page }) => {
    const w = await open(page, '#updates');
    await expect(page.locator('#view-updates')).toBeVisible();
    await page.locator('#btnPostHelp').click();
    await expect(sheet(page)).toHaveClass(/\bon\b/);
    const go = page.locator('#deskGo');
    await expect(go).toHaveText('Write the drafts');
    await go.click();
    const cards = page.locator('#deskResults .deskopt');
    await expect(cards).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(cards.nth(i).getByRole('button', { name: 'Keep this one' })).toBeVisible();
    await expect(go).toBeHidden();
    await expect(go).not.toHaveText(/Writing/);
    expect(w.generated).toEqual([{ kind: 'post', instructions: '' }]);
    // keeping the second draft sends its place in the list, and the sheet closes
    await cards.nth(1).getByRole('button', { name: 'Keep this one' }).click();
    await expect.poll(() => w.accepted).toEqual([{ id: 'd1', body: { option: 1 } }]);
    await expect(sheet(page)).not.toHaveClass(/\bon\b/);
    await settled(page);
  });

  test('an improved answer has its Keep this one button too', async ({ page }) => {
    const w = await open(page, '#faqs');
    await expect(page.locator('#view-faqs')).toBeVisible();
    await page.evaluate(() => (window as unknown as { openEditDesk: (k: string, v: string, id: string, a: string) => void }).openEditDesk('edit_faq', 'faqs', 'f1', 'rewrite'));
    const go = page.locator('#deskGo');
    await expect(go).toHaveText('Suggest improvements');
    await go.click();
    const card = page.locator('#deskResults .deskopt');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('We aerate in spring and in fall');
    await expect(go).toBeHidden();
    await card.getByRole('button', { name: 'Keep this one' }).click();
    await expect.poll(() => w.accepted).toEqual([{ id: 'd2', body: { option: 0 } }]);
    expect(w.improved).toEqual([{ kind: 'edit_faq', action: 'rewrite', target_id: 'f1', instructions: '' }]);
    await settled(page);
  });

  test('the sheet opened again starts with its main button ready', async ({ page }) => {
    await open(page, '#updates');
    await page.locator('#btnPostHelp').click();
    await page.locator('#deskGo').click();
    await expect(page.locator('#deskResults .deskopt')).toHaveCount(3);
    await sheet(page).getByRole('button', { name: 'Never mind' }).click();
    await expect(sheet(page)).not.toHaveClass(/\bon\b/);
    await page.locator('#btnPostHelp').click();
    await expect(page.locator('#deskGo')).toBeVisible();
    await expect(page.locator('#deskGo')).toBeEnabled();
    await expect(page.locator('#deskGo')).toHaveText('Write the drafts');
    await expect(page.locator('#deskResults .deskopt')).toHaveCount(0);
  });
});

// ── Builder item 651, batch seven's live checks (Dec 7): the writer's bold marks ──
// The writer marks words **bold**, and the sheet showed the two stars on each side. A pair is drawn
// as bold, a mark left over is dropped, and the words stay words: nothing in them is read as markup.
test.describe('651: the writer’s bold marks in Draft with help', () => {
  const BOLD = { data: { id: 'd1', missing_facts: [], options: [
    { label: 'Practical fall lawn tip', payload: { post: { title: 'Why late fall is the time to aerate', body_md: 'The soil is **still warm** enough for seed, and **cool nights** help it. One <b>more</b> ** left over.' } } },
  ] } };
  test('a pair of marks is drawn as bold; no ** shows, and the words are never read as markup', async ({ page }) => {
    await open(page, '#updates', BOLD);
    await expect(page.locator('#view-updates')).toBeVisible();
    await page.locator('#btnPostHelp').click();
    await page.locator('#deskGo').click();
    const words = page.locator('#deskResults .deskopt .dop').first();
    await expect(words).toContainText('Why late fall is the time to aerate');
    await expect(words.locator('strong')).toHaveText(['still warm', 'cool nights']);
    await expect(words).not.toContainText('**');
    await expect(words).toContainText('One <b>more</b>  left over.');   // shown as typed, not made bold
    await expect(words.locator('b')).toHaveCount(0);
  });
});
