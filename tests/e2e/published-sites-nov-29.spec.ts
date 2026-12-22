import { test, expect, Route, Page } from '@playwright/test';
import { SHELL_CSS, SHELL_CRITICAL, SHELL_NOSCRIPT, MENU_JS, menuButtonHtml, callButtonHtml, menuCallHtml } from '../../supabase/functions/presence/lib/site_shell';
import { applyPhoneBar } from '../../supabase/functions/presence/lib/phone_bar';
import { applyMotion } from '../../supabase/functions/presence/lib/site_motion';

// Builder items 462 and 463 (Nov 29 2026 review), on a visitor's phone, pressed for real. 462: the
// phone menu's sheet closes on a link to a part of the same page, ends above the phone bar with a
// long menu, dims the page behind it (a tap there only closes it), and marks the page the visitor
// is on. 463: "Slide" motion never makes a phone page wider than the screen. The page is drawn from
// the same parts the renderer uses (lib/site_shell.ts, lib/phone_bar.ts, lib/site_motion.ts, all of
// which import nothing), served at a made-up address. On the desktop project each test narrows the
// window to a phone's width, so Chromium checks what the phone project checks in WebKit.

const PHONE = { width: 390, height: 664 };
const link = (href: string, label: string, current = false) => `<li><a href="${href}"${current ? ' aria-current="page"' : ''}>${label}</a></li>`;
const menu = (extra: number) => `<ul>${link('/zz-site/', 'Home', true)}${link('#hours', 'Hours')}${link('/zz-site/about/', 'About')}${Array.from({ length: extra }, (_, i) => link(`/zz-site/p${i}/`, `Page ${i + 1}`)).join('')}${link('/zz-site/contact/', 'Contact')}</ul>`;
// the few template rules the shell builds on (every template sizes a box by its border, a sticky header, the row, a band)
const BASE_CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}.wrap{max-width:1080px;margin:0 auto;padding:0 24px}header.site{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;z-index:20}.nav{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:15px;padding-bottom:15px;flex-wrap:wrap}nav.primary ul{display:flex;gap:2px;list-style:none;margin:0;padding:0}nav.primary a{display:inline-block;padding:9px 14px;text-decoration:none;color:#333}nav.primary a[aria-current="page"]{color:#000}.sitesearch{display:flex;border:1px solid #ddd;border-radius:999px;padding:5px 12px}.sitesearch input{border:0;width:100%}.block{padding:60px 0}.block.alt{background:#eef}:root{--accent:#b4532a}`;
const pageHtml = (extra = 2, sections = 3) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>${SHELL_CRITICAL}</style><style>${BASE_CSS}${SHELL_CSS}</style>${SHELL_NOSCRIPT}</head><body>
<header class="site"><div class="wrap nav"><a class="brand" href="/zz-site/"><span class="brand-name">Copper Line Plumbing</span></a>${menuButtonHtml()}<div class="site-menu" id="site-menu"><nav class="primary" aria-label="Main">${menu(extra)}</nav><form class="sitesearch" role="search" action="/search/" method="get"><input type="search" name="q" aria-label="Search this site" placeholder="Search"></form></div></div></header>
<main id="main"><section class="block"><div class="wrap" style="height:1100px"><h1>Copper Line Plumbing</h1><p><a id="under" class="btn" href="/zz-site/elsewhere/" style="display:block;height:900px">A big link under the sheet</a></p></div></section>${Array.from({ length: sections }, (_, i) => `<section class="block${i % 2 ? '' : ' alt'}"><div class="wrap" style="height:500px"><h2>Part ${i + 1}</h2></div></section>`).join('')}<section class="block" id="hours"><div class="wrap" style="height:900px"><h2>Hours</h2></div></section></main>
<footer class="site"><div class="wrap"><p>© Copper Line Plumbing</p></div></footer>
<script src="/assets/site-zz.js" defer></script></body></html>`;
const DETAILS = { identity: { phone: '(818) 555-0100', email: 'hello@example.com' }, locations: [{ address_line1: '12 Main St', city: 'Burbank', region: 'CA', postal_code: '91502', timezone: 'America/Los_Angeles', hours: [{ day: 'mon', intervals: [{ open: '08:00', close: '17:00' }] }] }] };

async function serve(page: Page, html: string) {
  await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.route('**/assets/site-zz.js', (route: Route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: MENU_JS }));
  if (page.viewportSize()!.width > 720) await page.setViewportSize(PHONE);
  await page.goto('/zz-site/');
  // a click handler of the page's own on the big link, to see whether a tap reaches it
  await page.evaluate(() => { (window as unknown as { hits: number }).hits = 0; document.getElementById('under')!.addEventListener('click', (e) => { (window as unknown as { hits: number }).hits++; e.preventDefault(); }); });
}
const open = async (page: Page) => { await page.locator('.menu-btn').click(); await expect(page.locator('.site-menu')).toBeVisible(); };

test.describe('the phone menu’s sheet (builder item 462)', () => {
  test('a link to a part of the same page closes the sheet, and the page goes there @touch', async ({ page }) => {
    await serve(page, pageHtml());
    await open(page);
    await page.locator('.site-menu a', { hasText: 'Hours' }).click();
    await expect(page.locator('.site-menu')).toBeHidden();
    await expect(page.locator('.menu-btn')).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('hours')!.getBoundingClientRect().top - document.querySelector('header.site')!.getBoundingClientRect().bottom))).toBeLessThan(40);
    expect(page.url()).toContain('#hours');
  });

  test('a dropdown’s opener still only opens its list; a link in it closes the sheet', async ({ page }) => {
    await serve(page, pageHtml().replace(link('/zz-site/about/', 'About'), `<li class="has-sub"><a href="/zz-site/services/" aria-haspopup="true">Services<span class="sub-caret" aria-hidden="true">▾</span></a><ul class="subnav"><li><a href="#hours">Emergency hours</a></li></ul></li>`));
    await open(page);
    await page.locator('.site-menu li.has-sub > a').click();
    await expect(page.locator('.site-menu')).toBeVisible();
    await expect(page.locator('.site-menu li.has-sub')).toHaveClass(/\bopen\b/);
    await page.locator('.site-menu a', { hasText: 'Emergency hours' }).click();
    await expect(page.locator('.site-menu')).toBeHidden();
  });

  test('the page behind the sheet is dimmed; a tap there only closes the sheet, and reaches nothing under it @touch', async ({ page }) => {
    await serve(page, pageHtml());
    await open(page);
    const look = await page.locator('.site-menu').evaluate((n) => { const s = getComputedStyle(n); return { shadow: s.boxShadow, clip: s.clipPath }; });
    expect(look.shadow, 'a shadow as wide as the screen dims the page').toMatch(/rgba\(0, 0, 0, 0\.4\).*\b0px 0px 0px \d{3,}px|\b0px 0px 0px \d{3,}px.*rgba\(0, 0, 0, 0\.4\)/);
    expect(look.clip, 'clipped at the sheet’s top, so the bar with the button stays bright').toMatch(/^inset\(0px -/);
    const box = (await page.locator('#under').boundingBox())!;
    const sheet = (await page.locator('.site-menu').boundingBox())!;
    const y = Math.max(box.y + 10, sheet.y + sheet.height + 10);
    expect(y, 'there is page to tap below the sheet').toBeLessThan(box.y + box.height);
    await page.mouse.click(box.x + 40, y);
    await expect(page.locator('.site-menu')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { hits: number }).hits), 'the link under the tap was never pressed').toBe(0);
    expect(page.url()).not.toContain('elsewhere');
  });

  test('the page the visitor is on is marked in the sheet', async ({ page }) => {
    await serve(page, pageHtml());
    await open(page);
    const [cur, other] = await Promise.all(['Home', 'About'].map((t) => page.locator('.site-menu a', { hasText: t }).evaluate((n) => { const s = getComputedStyle(n); return { weight: Number(s.fontWeight), line: s.textDecorationLine, colour: s.textDecorationColor }; })));
    expect(cur.weight).toBeGreaterThanOrEqual(700);
    expect([cur.line, cur.colour], 'underlined in the site’s colour').toEqual(['underline', 'rgb(180, 83, 42)']);
    expect(other.weight).toBeLessThan(700);
    expect(other.line).toBe('none');
  });

  test('with the phone bar on and a long menu, the sheet ends above the bar and its last part can be reached @layout', async ({ page }) => {
    const html = applyPhoneBar({ 'index.html': pageHtml(10) }, 'light', DETAILS)['index.html'] as string;
    expect(html).toContain('class="dds-phonebar"');
    await serve(page, html);
    await open(page);
    const m = page.locator('.site-menu'), bar = page.locator('.dds-phonebar');
    const [s, b] = [(await m.boundingBox())!, (await bar.boundingBox())!];
    expect(s.y + s.height, 'the sheet’s foot is at or above the bar’s top').toBeLessThanOrEqual(b.y + 1);
    expect(await m.evaluate((n) => n.scrollHeight > n.clientHeight), 'thirteen links and the search box need more room than that, so the sheet scrolls').toBe(true);
    await m.evaluate((n) => { n.scrollTop = n.scrollHeight; });
    const search = (await page.locator('.site-menu .sitesearch').boundingBox())!;
    expect(search.y + search.height, 'scrolled to its end, the search box shows above the bar').toBeLessThanOrEqual(b.y + 1);
    // a tap on the phone bar isn't dimmed: it closes the sheet and still works
    await page.evaluate(() => { (window as unknown as { called: number }).called = 0; document.querySelector('.dds-phonebar a[href^="tel:"]')!.addEventListener('click', (e) => { (window as unknown as { called: number }).called++; e.preventDefault(); }); });
    await page.locator('.dds-phonebar a[href^="tel:"]').click();
    await expect(m).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { called: number }).called), 'Call still pressed').toBe(1);
  });

  test('on a screen with no camera cut-out, the room kept at the screen’s edges is none, so nothing moves', async ({ page }) => {
    await serve(page, pageHtml());
    const edges = await page.evaluate(() => [...document.querySelectorAll('.wrap')].map((n) => { const s = getComputedStyle(n); return s.borderLeftWidth + ' ' + s.borderRightWidth; }));
    expect(new Set(edges)).toEqual(new Set(['0px 0px']));
    const brand = (await page.locator('.brand').boundingBox())!;
    expect(Math.round(brand.x)).toBe(24);
  });
});

test.describe('“Slide” motion on a phone (builder item 463)', () => {
  test('the page is never wider than the screen, so it can’t be dragged sideways @layout', async ({ page }) => {
    const html = applyMotion({ 'index.html': pageHtml(2, 8) }, 'slide')['index.html'] as string;
    expect(html).toContain('id="dds-motion"');
    await serve(page, html);
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('main>section.dds-rise').length), 'sections below the fold wait').toBeGreaterThan(1);
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth, document.body.scrollWidth]);
    expect(widths[0], 'the page is as wide as the screen').toBeLessThanOrEqual(widths[1]);
    expect(widths[2]).toBeLessThanOrEqual(widths[1]);
    await page.evaluate(() => window.scrollTo(120, 0));
    expect(await page.evaluate(() => window.scrollX), 'a sideways scroll goes nowhere').toBe(0);
    // the sections still slide in as they are reached
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('main>section.dds-rise').length)).toBe(0);
  });

  // The Dec 7 live check: every second section (the right-hand ones) stayed 40px to the right after
  // it came in, cut off on an iPhone and 40px off on a computer, because its starting rule beat the
  // rule that brings a section in. Each section is reached in turn, then all must rest unmoved.
  test('every section comes to rest where it belongs, the right-hand ones too, on a computer and on a phone @layout', async ({ page }) => {
    const html = applyMotion({ 'index.html': pageHtml(2, 8) }, 'slide')['index.html'] as string;
    await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
    await page.route('**/assets/site-zz.js', (route: Route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: MENU_JS }));
    const computer = page.viewportSize()!.width > 720;
    for (const size of computer ? [{ width: 1280, height: 800 }, PHONE] : [page.viewportSize()!]) {
      await page.setViewportSize(size);
      await page.goto('/zz-site/');
      const sections = page.locator('main>section'), waiting = page.locator('main>section.dds-rise');
      await expect.poll(() => waiting.count(), `${size.width}px: sections below the fold wait`).toBeGreaterThan(1);
      const n = await sections.count();
      // the side each comes from: every second one from the right
      expect(await sections.evaluateAll((ss) => ss.map((s) => getComputedStyle(s).getPropertyValue('--dds-x').trim()))).toEqual(Array.from({ length: n }, (_, i) => (i > 1 && i % 2 === 0 ? '40px' : '-40px')));
      for (let i = 0; i < n; i++) await sections.nth(i).scrollIntoViewIfNeeded();
      await expect.poll(() => waiting.count(), `${size.width}px: each section came in when it was reached`).toBe(0);
      // the slide takes .7s; then every section, either side, has nothing left that moves it
      await expect.poll(() => sections.evaluateAll((ss) => ss.map((s) => { const c = getComputedStyle(s); return [c.transform, c.translate, c.scale, s.getAnimations().length].join(' '); })), { message: `${size.width}px: every section rests unmoved`, timeout: 5000 }).toEqual(Array(n).fill('none none none 0'));
      const width = await page.evaluate(() => document.documentElement.clientWidth);
      const edges = await page.locator('main>section').evaluateAll((ss) => ss.map((s) => { const r = s.getBoundingClientRect(); return `${Math.round(r.left)} ${Math.round(r.right)}`; }));
      expect(new Set(edges), `${size.width}px: every section starts at the left edge and ends at the right one`).toEqual(new Set([`0 ${width}`]));
    }
  });
});

// Builder item 469: a Call button beside Menu and a Call row at the top of the menu, drawn as
// lib/template_kit.ts draws them for a business with a number (the site's own .btn look for the button).
test.describe('a Call button on a visitor’s phone (builder item 469)', () => {
  const withCall = (html: string) => html
    .replace(menuButtonHtml(), callButtonHtml('8185550167') + menuButtonHtml())
    .replace('<nav class="primary" aria-label="Main"><ul>', '<nav class="primary" aria-label="Main"><ul>' + menuCallHtml('8185550167', '(818) 555-0167'))
    .replace('</style><style>', '.btn{display:inline-block;padding:14px 26px;background:#b4532a;color:#fff;border-radius:8px;text-decoration:none}</style><style>');

  test('on a phone the Call button sits just left of Menu, 44px tall, dialling the number; the name keeps its place @layout', async ({ page }) => {
    await serve(page, withCall(pageHtml()));
    const call = page.locator('header.site .call-btn'), menu = page.locator('.menu-btn'), brand = page.locator('.brand');
    await expect(call).toBeVisible();
    await expect(call).toHaveAttribute('href', 'tel:8185550167');
    const [c, m, b] = [(await call.boundingBox())!, (await menu.boundingBox())!, (await brand.boundingBox())!];
    expect(c.height).toBeGreaterThanOrEqual(44);
    expect(c.x + c.width, 'Call ends before Menu starts').toBeLessThanOrEqual(m.x);
    expect(m.x - (c.x + c.width), '…with the row’s gap between them').toBeLessThan(20);
    expect(b.x + b.width, 'the name ends before Call').toBeLessThanOrEqual(c.x);
    expect(Math.abs((c.y + c.height / 2) - (m.y + m.height / 2)), 'on one line with Menu').toBeLessThan(3);
    expect(await page.locator('header.site').evaluate((n) => n.getBoundingClientRect().height), 'the bar stays slim').toBeLessThanOrEqual(76);
  });

  test('the menu opens on a Call row first, in the site’s colour; tapping it closes the menu', async ({ page }) => {
    await serve(page, withCall(pageHtml()));
    await open(page);
    const first = page.locator('.site-menu nav.primary li').first();
    await expect(first).toHaveClass('menu-call');
    const row = first.locator('a');
    await expect(row).toHaveText('Call (818) 555-0167');
    await expect(row).toHaveAttribute('href', 'tel:8185550167');
    expect(await row.evaluate((n) => [getComputedStyle(n).fontWeight, getComputedStyle(n).color])).toEqual(['700', 'rgb(180, 83, 42)']);
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => document.querySelector('.menu-call a')!.addEventListener('click', (e) => e.preventDefault()));
    await row.click();
    await expect(page.locator('.site-menu')).toBeHidden();
  });

  test('on a wide screen neither shows', async ({ page }) => {
    await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: withCall(pageHtml()) }));
    await page.route('**/assets/site-zz.js', (route: Route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: MENU_JS }));
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/zz-site/');
    await expect(page.locator('header.site .call-btn')).toBeHidden();
    await expect(page.locator('.menu-call')).toBeHidden();
    await expect(page.locator('nav.primary a', { hasText: 'Contact' })).toBeVisible();
  });
});
