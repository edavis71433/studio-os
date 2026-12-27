import { test, expect, Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installApp, ALL_FEATURES } from './helpers/app';
import { applyMotion } from '../../supabase/functions/presence/lib/site_motion';

// Builder item 942 (the second grading of Dec 22 2026): there was no speed to choose, the cards of a
// section all came in together, and a page that is one section (Services, About, FAQ, Contact, Updates)
// stood still. Here a visitor scrolls pages drawn with lib/site_motion.ts at each speed, with cards and
// photos coming in one by one, and through the built-in pages of all eight designs, on a computer
// (Chromium), a tablet and a phone (WebKit). tests/presence/motion_choices_942_test.mjs holds what is
// stored and what each page is given.

const CSS = `*{box-sizing:border-box}html{scroll-padding-top:84px}body{margin:0;font:16px/1.5 system-ui,sans-serif}header.site{position:sticky;top:0;height:72px;background:#fff;border-bottom:1px solid #ccc;z-index:9}h1,h2,p{margin:0}h2{font-size:28px;line-height:36px}.block{padding:40px 24px}.svc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:24px}.svc{height:200px;padding:20px;border:1px solid #bbb}`;
const plain = (id: string, tall: number) => `<section class="block" id="${id}"><h2>${id}</h2><div style="height:${tall}px"></div></section>`;
const cards = (id: string, n: number) => `<section class="block" id="${id}"><h2>${id}</h2><div class="svc-grid">${Array.from({ length: n }, (_, i) => `<div class="svc" id="${id}-${i + 1}"><a href="/${id}/${i + 1}/">Service ${i + 1}</a></div>`).join('')}</div></section>`;
const doc = (body: string, foot = '<footer style="height:420px">Copper Line Plumbing</footer>') => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Copper Line Plumbing</title><style>${CSS}</style></head><body><header class="site">Copper Line Plumbing</header><main id="main">${body}</main>${foot}</body></html>`;
const PAGE = doc(`${plain('welcome', 1100)}${cards('services', 10)}${plain('hours', 300)}${cards('team', 3)}`);
type Choice = { speed?: string; cards?: string };
const moving = (html: string, choice: Choice = {}, style = 'gentle') => applyMotion({ 'index.html': html }, style, choice)['index.html'] as string;

async function open(page: Page, html: string, at = '') {
  await page.unroute('**/zz-site/**');
  await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto('about:blank');
  await page.goto('/zz-site/' + at);
}
/** The browser has had its first look, and marked what waits below the screen. */
const looked = (page: Page) => expect(page.locator('.dds-rise').first()).toBeAttached();
const opacity = (page: Page, id: string) => page.locator('#' + id).evaluate((n) => getComputedStyle(n).opacity);

/** Scrolls to the end of the page a little at a time, as a thumb does. What waited at first; each thing
 *  that came in, in order, with its row, how much of the screen showed it and when; whatever stood
 *  see-through above the middle of the screen; and what is left waiting once the end is reached. */
const walk = (page: Page) => page.evaluate(async () => {
  const frame = () => new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(k)));
  const ALL = [...document.querySelectorAll<HTMLElement>('main > section, [data-dds-each] > *')], name = (n: Element) => n.id || `${n.localName}.${n.className.split(' ').filter((c) => !c.startsWith('dds-'))[0] || ''}`;
  const place = new Map(ALL.map((n) => [n as Element, Math.round(n.getBoundingClientRect().top + scrollY)]));   // before anything moves
  const seen = ALL.filter((n) => n.getBoundingClientRect().top < innerHeight), waited = ALL.filter((n) => n.classList.contains('dds-rise'));
  const came: { id: string; row: number; up: number; at: number }[] = [], high: string[] = [];
  document.addEventListener('animationstart', (e) => { const n = e.target as HTMLElement; if (e.animationName === 'dds-in') came.push({ id: name(n), row: place.get(n)!, up: Math.round((innerHeight - n.getBoundingClientRect().top) / innerHeight * 100), at: Math.round(performance.now()) }); });
  const end = () => document.documentElement.scrollHeight - innerHeight;
  for (let y = 0; y < end(); y += 40) { scrollTo(0, y); await frame(); for (const n of waited) { const r = n.getBoundingClientRect(); if (r.height && r.top < innerHeight * 0.3 && r.bottom > 80 && getComputedStyle(n).opacity === '0' && !high.includes(name(n))) high.push(name(n)); } }
  scrollTo(0, end());
  for (let k = 0; k < 60 && document.querySelector('.dds-rise,.dds-up'); k++) await new Promise((r) => setTimeout(r, 60));
  return { hidden: seen.filter((n) => waited.includes(n)).map(name), waited: waited.map(name), came, high, left: ALL.filter((n) => { const c = getComputedStyle(n); return c.opacity !== '1' || c.translate !== 'none' || c.scale !== 'none' || /dds-/.test(n.className); }).map(name), style: ALL.filter((n) => n.getAttribute('style') === '').length, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
});

const once = (came: { id: string }[]) => came.map((x) => x.id).sort();

test.describe('motion: a speed to choose (builder item 942)', () => {
  test('Slow takes its time, Quick is brisk, and Normal is as it was @layout', async ({ page }) => {
    const took: Record<string, number[]> = {};
    for (const speed of ['slow', '', 'quick']) {
      await open(page, moving(PAGE.replace('<h2>welcome</h2>', '<div class="hero-img"><img alt="" width="300" height="200" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></div>'), { speed }, 'zoom'));
      await looked(page);
      took[speed || 'normal'] = await page.evaluate(async () => {
        const long = (name: string) => new Promise<number>((k) => { const look = () => { const a = document.getAnimations().find((x) => (x as CSSAnimation).animationName === name); if (a) k(Number(a.effect!.getTiming().duration)); else requestAnimationFrame(look); }; look(); });
        const photo = await long('dds-zoom'), n = document.getElementById('services')!;
        scrollTo(0, n.offsetTop - innerHeight * 0.8);
        return [await long('dds-in'), photo];
      });
    }
    expect(took.normal).toEqual([700, 18000]);
    expect(took.slow[0]).toBeGreaterThan(1000); expect(took.slow[1]).toBeGreaterThan(24000);
    expect(took.quick[0]).toBeLessThan(500); expect(took.quick[1]).toBeLessThan(12000);
  });
});

test.describe('motion: cards and photos one by one (builder item 942)', () => {
  test('each card comes in once, in its turn, as it is reached; switched off, they come in with their section @layout', async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, moving(PAGE));
    await looked(page);
    expect((await walk(page)).came.map((x) => x.id), 'switched off: the sections alone').toEqual(['services', 'hours', 'team']);
    for (const style of ['gentle', 'slide', 'scale']) {
      await expect(async () => {   // a busy machine can hold two turns until one frame
        await open(page, moving(PAGE, { cards: 'on' }, style));
        await looked(page);
        const r = await walk(page);
        expect(once(r.came), `${style}: each once`).toEqual([...r.waited].sort());
        expect(r.waited.length).toBe(16);   // three sections and thirteen cards
        expect([r.hidden, r.left, r.high, r.wide, r.style], `${style}: nothing hidden on the first screen, nothing left over, nothing see-through high on the screen, nothing wider than it`).toEqual([[], [], [], 0, 0]);
        // a row starts as it is reached, whether or not the row above has finished: the order is each row's own
        for (const at of [...new Set(r.came.filter((x) => /-\d+$/.test(x.id)).map((x) => x.row))]) {
          const row = r.came.filter((x) => x.row === at && /-\d+$/.test(x.id)), nth = (x: { id: string }) => Number(x.id.split('-')[1]);
          for (let i = 1; i < row.length; i++) { expect(nth(row[i]), `${style}, ${row[i].id}: from left to right`).toBe(nth(row[i - 1]) + 1); expect(row[i].at - row[i - 1].at, `${style}, ${row[i].id}: after the one before it`).toBeGreaterThan(30); }
          expect(row.at(-1)!.at - row[0].at, `${style}, ${row[0].id}: the whole row is on its way within half a second or so`).toBeLessThan(900);
        }
        const alone = r.came.filter((x) => x.id.startsWith('services-'));
        for (const x of alone) expect(x.up, `${style}, ${x.id}: how much of the screen shows it as it comes in`).toBeGreaterThanOrEqual(8);
      }).toPass({ timeout: 45_000 });
    }
  });

  test('a row already on the first screen is simply there; a link to the section finds every card @layout', async ({ page }) => {
    // the first section after a short welcome: its first row is in sight as the page opens
    await page.addInitScript(() => { const w = window as unknown as { dim: number }; w.dim = 1; const look = () => { for (const n of document.querySelectorAll('.svc')) if (n.getBoundingClientRect().top < innerHeight - 1 && scrollY < 5) w.dim = Math.min(w.dim, Number(getComputedStyle(n).opacity)); requestAnimationFrame(look); }; requestAnimationFrame(look); });
    await open(page, moving(doc(`${plain('welcome', 100)}${cards('services', 24)}${plain('hours', 900)}`), { cards: 'on' }));
    await looked(page);
    expect(await opacity(page, 'services-1')).toBe('1');
    expect(await opacity(page, 'services-24')).toBe('0');
    expect(await page.evaluate(() => (window as unknown as { dim: number }).dim), 'never dim, not for a frame').toBe(1);
    await open(page, moving(PAGE, { cards: 'on' }), '#services');
    await looked(page);
    expect(await page.locator('#services .svc').evaluateAll((ns) => ns.map((n) => getComputedStyle(n).opacity + /dds-/.test(n.className)))).toEqual(Array(10).fill('1false'));
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });

  test('the keyboard goes to a card at once, though its turn hasn’t come; and none is hidden in print, with less motion or when a script fails @layout', async ({ page }) => {
    // the section and its cards have just been reached: the last card on the screen is still waiting its turn
    await expect(async () => {   // a busy machine can let its turn come before the keyboard gets there
      await open(page, moving(PAGE, { cards: 'on' }));
      await looked(page);
      const last = await page.evaluate(async () => {
        const n = document.getElementById('team')!; scrollTo(0, n.offsetTop - innerHeight * 0.55);
        while (!n.matches('.dds-up')) await new Promise((k) => requestAnimationFrame(k));
        const card = [...n.querySelectorAll('.svc')].filter((c) => c.getBoundingClientRect().top < innerHeight * 0.88).pop()!;
        const before = card.matches('.dds-rise'); card.querySelector('a')!.focus({ preventScroll: true });
        let dimmest = 1; for (const until = performance.now() + 700; performance.now() < until;) { dimmest = Math.min(dimmest, Number(getComputedStyle(card).opacity)); await new Promise((k) => requestAnimationFrame(k)); }
        return [before, dimmest, /dds-/.test(card.className)];
      });
      expect(last, 'it waited; from the moment the keyboard is on it, it is there and stays there; and nothing is left on it').toEqual([true, 1, false]);
    }).toPass({ timeout: 20_000 });
    await open(page, moving(PAGE, { cards: 'on' }));
    await looked(page);
    await page.emulateMedia({ media: 'print' });
    const all = () => page.locator('main > section, .svc').evaluateAll((ns) => [...new Set(ns.map((n) => { const c = getComputedStyle(n); return [c.opacity, c.translate, c.scale].join(' '); }))]);
    expect(await all(), 'printed').toEqual(['1 none none']);
    await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
    await open(page, moving(PAGE, { cards: 'on' }));
    await page.evaluate(() => new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(k, 100)))));
    expect(await all(), 'less motion').toEqual(['1 none none']);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, moving(PAGE, { cards: 'on' }).replace('<body>', () => '<body><script>window.IntersectionObserver=function(){throw new Error("no")}</script>'));
    expect(await all(), 'a script that fails').toEqual(['1 none none']);
  });
});

test.describe('motion: the pages that are one section (builder item 942)', () => {
  const GOLDEN = join(__dirname, '..', 'presence', 'golden');
  const DESIGNS = ['restaurant-classic', 'business-classic', 'editorial', 'aurora', 'slate', 'meadow', 'atelier', 'harbor'];
  const file = (design: string, f: string) => { try { return readFileSync(join(GOLDEN, `${design}-1.0.0`, f), 'utf8'); } catch { return ''; } };
  async function show(page: Page, design: string, f: string, choice: Choice = {}, style = 'gentle') {
    const html = file(design, f); if (!html) return false;
    await page.unroute('**/assets/**'); await page.route('**/assets/**', (route: Route) => { const css = file(design, 'assets/' + new URL(route.request().url()).pathname.split('/').pop()) || file(design, 'assets/site.css'); return route.fulfill({ status: 200, contentType: route.request().url().endsWith('.js') ? 'text/javascript' : 'text/css', body: css }); });
    await page.route('**/img/**', (route: Route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="10"/>' }));
    await open(page, moving(html, choice, style));
    await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });
    await page.evaluate(() => new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(k, 60)))));
    return true;
  }

  for (const [part, designs] of [['four designs', DESIGNS.slice(0, 4)], ['the other four', DESIGNS.slice(4)]] as const) {
    test(`Services, About, FAQ, Contact and Updates come in below the first screen, ${part} @layout`, async ({ page }) => {
      test.setTimeout(120_000);
      let moved = 0;
      for (const design of designs) for (const f of ['services', 'menu', 'products', 'classes', 'about', 'faq', 'contact', 'updates']) {
        if (!await show(page, design, `${f}/index.html`)) continue;
        const r = await walk(page), where = `${design} /${f}/`;
        expect([r.hidden, r.left, r.high, r.wide], `${where}: nothing hidden on the first screen, nothing left over, nothing see-through high on the screen, nothing wider than it`).toEqual([[], [], [], 0]);
        expect(once(r.came), `${where}: each once`).toEqual([...r.waited].sort());
        expect(r.waited, `${where}: the page’s heading never waits`).not.toContain('h1.');
        moved += r.waited.length;
      }
      expect(moved, 'and there is something to come in').toBeGreaterThan(page.viewportSize()!.width < 600 ? 12 : 0);
    });
  }

  test('what is there to be read stays still: an update, privacy and accessibility @layout', async ({ page }) => {
    for (const f of ['privacy', 'accessibility', 'updates/open-house']) {
      await show(page, 'aurora', `${f}/index.html`, { cards: 'on' });
      expect(await page.locator('#dds-motion-js').count(), f).toBe(1);
      expect(await page.locator('.dds-rise, .dds-up, [data-dds-each]').count(), f).toBe(0);
    }
  });
});

test.describe('Styles: the speed and the switch, under the motion that was picked (builder item 942)', () => {
  const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
  const HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Copper Line Plumbing</title></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Copper Line Plumbing</h1></section></main></body></html>';
  async function looks(page: Page, tokens: Record<string, string>) {
    await installApp(page, { api: {
      '/site': { data: { site: SITE, identity: { business_name: 'Copper Line Plumbing' }, location: {} } },
      '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] }, '/health': { data: {} },
      '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
      '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} } } },
      '/dev/customization': { data: { theme_tokens: tokens, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['view_site', 'edit', 'comment', 'design', 'publish', 'configure'] } },
    } });
    const saved: Record<string, string>[] = [];
    await page.route('**/functions/v1/presence/**', (route: Route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const body = route.request().postData() ? route.request().postDataJSON() : {};
      if (route.request().url().includes('/dev/customization')) saved.push(body.theme_tokens);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...body, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } }) });
    });
    await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
    await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
    await page.goto('/presence.html#design');
    await expect(page.frameLocator('#designPreview').locator('#dds-dc-bar')).toBeAttached();
    await page.locator('#btnSettingsOpen').click();
    await page.locator('#stylesSeg [data-stab="looks"]').click();
    await expect(page.locator('#designCard .ins-motion')).toHaveCount(5);
    return saved;
  }

  test('they show once a motion is picked, say what is on, and Normal or off is no setting at all @layout', async ({ page }) => {
    const saved = await looks(page, { accent: '#335577' }), card = page.locator('#designCard');
    const speed = card.locator('#motionSpeed'), one = card.getByRole('checkbox', { name: 'Cards and photos come in one by one' });
    await expect(speed).toHaveCount(0);   // nothing moves, so there is nothing to set
    await expect(one).toHaveCount(0);
    await card.locator('.ins-motion').filter({ hasText: 'Slide' }).click();
    await expect(speed.getByRole('button')).toHaveText(['Slow', 'Normal ✓', 'Quick']);
    await expect(one).not.toBeChecked();
    await speed.getByRole('button', { name: 'Slow' }).click();
    await expect.poll(() => saved.at(-1)).toEqual({ accent: '#335577', motion: 'slide', motion_speed: 'slow' });
    await expect(speed.getByRole('button')).toHaveText(['Slow ✓', 'Normal', 'Quick']);
    await one.check();
    await expect.poll(() => saved.at(-1)).toEqual({ accent: '#335577', motion: 'slide', motion_speed: 'slow', motion_cards: 'on' });
    await expect(one).toBeChecked();
    await speed.getByRole('button', { name: 'Normal' }).click();
    await expect.poll(() => saved.at(-1)).toEqual({ accent: '#335577', motion: 'slide', motion_cards: 'on' });
    await one.uncheck();
    await expect.poll(() => saved.at(-1)).toEqual({ accent: '#335577', motion: 'slide' });
    await card.locator('.ins-motion').filter({ hasText: 'Still' }).click();
    await expect(speed).toHaveCount(0);
    await expect(one).toHaveCount(0);
  });

  test('the picked tile plays at the speed picked; on a touch screen each choice is a full tap @layout', async ({ page }) => {
    await looks(page, { motion: 'gentle', motion_speed: 'slow' });
    const tile = page.locator('#designCard .ins-motion').filter({ hasText: 'Gentle' });
    const rate = () => tile.evaluate((b) => { b.dispatchEvent(new MouseEvent('mouseenter')); return [...new Set(b.querySelector('.ins-motion-pic')!.getAnimations({ subtree: true }).map((a) => a.playbackRate))]; });
    const slow = await rate();
    expect(slow.length).toBe(1);
    expect(slow[0]).toBeLessThan(0.7);
    const touch = await page.evaluate(() => matchMedia('(pointer:coarse)').matches), room = page.viewportSize()!.width;
    for (const n of [...await page.locator('#motionSpeed button').all(), page.locator('#designCard label', { hasText: 'Cards and photos come in one by one' })]) {
      const r = (await n.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(room);
      if (touch) expect(Math.round(r.height)).toBeGreaterThanOrEqual(44);
    }
    // the switch stands at the end of its line, level with its words
    const level = await page.locator('#designCard label', { hasText: 'Cards and photos come in one by one' }).evaluate((l) => { const mid = (n: Element) => { const r = n.getBoundingClientRect(); return r.top + r.height / 2; }, a = l.querySelector('span')!, b = l.querySelector('input')!; return [Math.abs(mid(a) - mid(b)), b.getBoundingClientRect().left - a.getBoundingClientRect().right]; });
    expect(level[0]).toBeLessThanOrEqual(2);
    expect(level[1]).toBeGreaterThanOrEqual(8);
  });
});
