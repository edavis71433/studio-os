import { test, expect, Page, Route } from '@playwright/test';
import { shellCss, shellCritical, MENU_JS, MENU_BREAK, menuButtonHtml } from '../../supabase/functions/presence/lib/site_shell';

// Builder item 470: the header wrapped. The menu folded only at 720 px and under, so an iPad held
// upright got the name, every link and the search box over two or three rows. Now a site's fold width
// is worked out when it is drawn (tests/presence/header_fold_470_test.mjs holds that part), and on
// the visitor's screen the site's script measures the row and folds the menu wherever it still
// doesn't fit. Here the script meets a header built like the row templates', drawn with a fold width
// of 720 on purpose, as if the estimate had been wrong.
const ROW_CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}.wrap{max-width:1080px;margin:0 auto;padding:0 24px}header.site{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;z-index:20}.nav{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:15px;padding-bottom:15px;flex-wrap:wrap}.brand{font-weight:800;font-size:1.2rem;text-decoration:none;color:#123}nav.primary ul{display:flex;gap:4px;list-style:none;margin:0;padding:0;flex-wrap:wrap}nav.primary a{display:inline-block;padding:9px 14px;text-decoration:none;color:#333;font-weight:600}
nav.primary li.has-sub{position:relative}nav.primary ul.subnav{position:absolute;left:0;top:100%;min-width:190px;padding:6px;list-style:none;background:#fff;border:1px solid #ddd;display:none;z-index:60}nav.primary li.has-sub:hover>ul.subnav,nav.primary li.has-sub:focus-within>ul.subnav,nav.primary li.has-sub.open>ul.subnav{display:block}nav.primary ul.subnav li{display:block}`;
const link = (l: string) => `<li><a href="/zz-fold/${l.toLowerCase().replace(/ /g, '-')}/">${l}</a></li>`;
const dropdown = `<li class="has-sub"><a href="/zz-fold/services/" aria-haspopup="true">Services<span class="sub-caret" aria-hidden="true">▾</span></a><ul class="subnav"><li><a href="/zz-fold/drains/">Drains</a></li><li><a href="/zz-fold/heaters/">Water heaters</a></li></ul></li>`;
const sitePage = (items: string, fold = MENU_BREAK) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${shellCritical(fold)}</style><style>${ROW_CSS}${shellCss(fold)}</style></head><body>
<header class="site"><div class="wrap nav"><a class="brand" href="/zz-fold/"><span class="brand-name">Copper Line Plumbing and Drains</span></a>${menuButtonHtml()}<div class="site-menu" id="site-menu"><nav class="primary" aria-label="Main"><ul>${items}</ul></nav></div></div></header>
<main id="main"><h1 style="margin:40px 24px">Licensed plumbers</h1><p style="margin:0 24px;height:1400px">Same-day repairs.</p></main><script src="/zz-fold/site.js" defer></script></body></html>`;
const LONG = ['Home', 'Services', 'Results', 'Pricing', 'Free Tools', 'About', 'Reviews', 'Contact'].map(link).join('');
const SHORT = ['Home', 'About', 'Contact'].map(link).join('');

async function draw(p: Page, html: string, width: number) {
  await p.setViewportSize({ width, height: 800 });
  await p.route('**/zz-fold/site.js', (r: Route) => r.fulfill({ status: 200, contentType: 'text/javascript', body: MENU_JS }));
  await p.route('**/zz-fold/', (r: Route) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await p.goto('/zz-fold/');
  await p.waitForFunction(() => (document.querySelector('header.site') as HTMLElement).offsetHeight > 0 && document.readyState === 'complete');
}
const folded = (p: Page) => p.locator('header.site .menu-btn').isVisible();
const headerHeight = (p: Page) => p.locator('header.site').evaluate((h) => Math.round(h.getBoundingClientRect().height));

test.describe('Builder item 470: the menu folds whenever the header row doesn\'t fit', () => {
  test('a long menu on a tablet held upright folds into Menu, one row, even when the width drawn into the page was too low @layout', async ({ page }) => {
    await draw(page, sitePage(LONG), 834);
    await expect.poll(() => folded(page)).toBe(true);
    expect(await headerHeight(page)).toBeLessThan(80);
    await page.locator('header.site .menu-btn').click();
    await expect(page.locator('#site-menu')).toBeVisible();
    await expect(page.locator('#site-menu a', { hasText: 'Free Tools' })).toBeVisible();
  });

  test('a short menu keeps its links in the row, with no Menu button', async ({ page }) => {
    await draw(page, sitePage(SHORT), 834);
    expect(await folded(page)).toBe(false);
    await expect(page.locator('header.site nav.primary a', { hasText: 'Contact' })).toBeVisible();
    expect(await headerHeight(page)).toBeLessThan(80);
  });

  test('a wider window gives the links back when they fit, and folds them again when it narrows', async ({ page }) => {
    await draw(page, sitePage(SHORT + ['Pricing', 'Reviews'].map(link).join('')), 760);
    const at760 = await folded(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(() => folded(page)).toBe(false);
    expect(await headerHeight(page)).toBeLessThan(80);
    await page.setViewportSize({ width: 760, height: 800 });
    await expect.poll(() => folded(page)).toBe(at760);
    expect(await headerHeight(page)).toBeLessThan(80);
  });

  test('the width the site was drawn with folds it from the first paint, before the script', async ({ page }) => {
    await page.route('**/zz-fold/site.js', (r: Route) => r.fulfill({ status: 404, body: '' }));
    await page.setViewportSize({ width: 900, height: 800 });
    await page.route('**/zz-fold/', (r: Route) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: sitePage(LONG, 1040) }));
    await page.goto('/zz-fold/');
    expect(await folded(page)).toBe(true);
  });

  test('without a mouse a dropdown opens on a tap in the row, a second tap follows its link, and a tap elsewhere closes it @touch', async ({ page }) => {
    await draw(page, sitePage(SHORT.replace('</li>', `</li>${dropdown}`)), 1100);
    test.skip(await page.evaluate(() => matchMedia('(hover: hover)').matches), 'this screen has a mouse: the dropdown opens on hover');
    expect(await folded(page)).toBe(false);
    const parent = page.locator('header.site li.has-sub > a');
    await parent.click();
    await expect(page.locator('header.site ul.subnav')).toBeVisible();
    await expect(parent).toHaveAttribute('aria-expanded', 'true');
    await page.locator('main h1').click();
    await expect(page.locator('header.site ul.subnav')).toBeHidden();
    await parent.click();
    await expect(page.locator('header.site ul.subnav')).toBeVisible();
    await parent.click();
    await expect(page).toHaveURL(/\/zz-fold\/services\/$/);
  });
});

