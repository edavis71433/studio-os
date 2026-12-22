import { test, expect, Page, Route } from '@playwright/test';
import { installApp, settled, ALL_FEATURES } from './helpers/app';
import { applyMotion } from '../../supabase/functions/presence/lib/site_motion';

// Builder item 941 (the second grading of Dec 22 2026): an owner couldn't see the motion they picked
// before publishing. The canvas leaves it out on purpose, and Preview left it out too, though its button
// says "See this page the way a visitor will". Now Preview asks the server for the page with its motion
// (&motion=1) and plays it in its walled-off frame, just as the live site does; the canvas and the
// Overview never ask, so they stay still; and somebody whose device asks for less motion sees none in
// Preview either. The server's half is tests/presence/preview_motion_941_test.mjs.
const PAGE = (name: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title><style>body{margin:0;font:16px/1.5 system-ui,sans-serif}section{min-height:900px;padding:40px 24px;box-sizing:border-box}</style></head><body><main id="main">`
  + `<section class="hero" data-dds-core="hero" id="s1"><h1>${name}</h1><a id="about" href="/about/">About us</a></section>`
  + [2, 3, 4, 5].map((n) => `<section class="block" id="s${n}" data-dds-sid="t${n}" data-dds-key="block_t${n}" data-dds-src="${n - 2}"><h2>Part ${n}</h2></section>`).join('')
  + '</main></body></html>';
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const BLOCKS = [2, 3, 4, 5].map((n) => ({ type: 'richtext', title: 'Part ' + n, body: 'We mow, edge and tidy up.' }));
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Greenway Lawn Co' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] }, '/health': { data: {} },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/settings': { data: { blocks: BLOCKS, section_meta: { blocks: BLOCKS.map((_, i) => ({ sid: 't' + (i + 2), key: 'block_t' + (i + 2), src_index: i })), pages: {} } } },
  '/dev/customization': { data: { theme_tokens: { motion: 'slide' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['view_site', 'edit', 'comment', 'design', 'publish', 'configure'] } },
};
// the server's own answer: the page with the motion only when it is asked for
async function mount(page: Page, hash: string) {
  await installApp(page, { api: API });
  const asked: { page: string; motion: string | null }[] = [];
  await page.route('**/functions/v1/presence/preview**', (route: Route) => {
    const q = new URL(route.request().url()).searchParams, at = q.get('page') || '/', still = PAGE(at === '/' ? 'Greenway Lawn Co' : 'About us');
    asked.push({ page: at, motion: q.get('motion') });
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: q.get('motion') === '1' ? String(applyMotion({ 'index.html': still }, 'slide')['index.html']) : still });
  });
  await page.route('**/functions/v1/presence/**', (route: Route) => route.request().method() === 'GET' ? route.fallback()
    : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {} }) }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html' + hash);
  return asked;
}

test('Preview plays the motion the owner picked, as the live site will @layout', async ({ page }) => {
  const asked = await mount(page, '#preview');
  const frame = page.frameLocator('#previewFrame'), sections = frame.locator('main > section');
  await expect(frame.locator('#s5'), 'a section below the screen waits').toHaveClass(/dds-rise/);
  expect(await sections.evaluateAll((ss) => ss.map((s) => [s.classList.contains('dds-rise'), s.getBoundingClientRect().top >= innerHeight].join() ))).toEqual(expect.not.arrayContaining(['true,false', 'false,true']));
  await expect(frame.locator('#s1'), 'the first section never waits').not.toHaveClass(/dds-/);
  // scrolled as a thumb does: each comes in once, from its side, when a tenth of the screen shows it
  const came = await frame.locator('main').evaluate(async (main) => {
    const ran: [string, string, number][] = [], frame2 = () => new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(k)));
    document.addEventListener('animationstart', (e) => { const n = e.target as HTMLElement; ran.push([n.id, getComputedStyle(n).getPropertyValue('--dds-x').trim(), Math.round((innerHeight - (n.offsetTop - scrollY)) / innerHeight * 100)]); });
    const waited = [...main.querySelectorAll('.dds-rise')].map((n) => n.id), end = document.documentElement.scrollHeight - innerHeight;
    for (let y = 0; y <= end; y += 30) { scrollTo(0, y); await frame2(); }
    scrollTo(0, end); await frame2();
    await Promise.all(document.getAnimations().map((a) => a.finished));
    return { waited, ran, left: [...main.children].map((n) => { const c = getComputedStyle(n); return [c.opacity, c.translate, n.className.includes('dds-')].join(' '); }) };
  });
  expect(came.waited.length).toBeGreaterThan(1);
  expect(came.ran.map(([id]) => id)).toEqual(came.waited);
  for (const [id, side, shown] of came.ran) { expect(side, `${id}: its side`).toBe(Number(id.slice(1)) % 2 ? '40px' : '-40px'); if (id !== 's5') expect(shown, `${id}: how much of the screen shows it as it comes in`).toBeGreaterThanOrEqual(10); }
  expect(came.left).toEqual(Array(5).fill('1 none false'));
  // and so does the next page, reached by a link inside it
  await frame.locator('#about').click();
  await expect(frame.locator('h1')).toHaveText('About us');
  await expect(frame.locator('#s5')).toHaveClass(/dds-rise/);
  expect(asked.filter((a) => a.motion === '1').map((a) => a.page), 'Preview’s own two pages; the Overview behind it asks for a still one').toEqual(['/', '/about/']);
});

test('the canvas and the Overview never ask for it, so they stay still', async ({ page }) => {
  for (const [hash, id] of [['#design', '#designPreview'], ['', '#siteFrame']]) {
    const asked = await mount(page, hash), frame = page.frameLocator(id);
    await expect(frame.locator('#s5')).toBeAttached();
    await settled(page);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.map((a) => a.motion), id).toEqual(asked.map(() => null));
    await expect(frame.locator('#dds-motion, #dds-motion-js, .dds-rise')).toHaveCount(0);
    expect(await frame.locator('main > section').evaluateAll((ss) => ss.map((s) => getComputedStyle(s).opacity))).toEqual(Array(5).fill('1'));
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('a device that asks for less motion sees none in Preview either', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mount(page, '#preview');
  const frame = page.frameLocator('#previewFrame');
  await expect(frame.locator('#dds-motion-js')).toBeAttached();
  const seen = await frame.locator('main').evaluate((main) => new Promise<string[]>((k) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => k([...main.children].map((n) => getComputedStyle(n).opacity + ' ' + n.className)), 150)))));
  expect(seen).toEqual(['1 hero', ...Array(4).fill('1 block')]);
  expect(await frame.locator('main').evaluate(() => document.getAnimations().length)).toBe(0);
});
