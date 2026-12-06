import { test, expect, type Page } from '@playwright/test';
import { pinClock } from './helpers/clock';

// Builder item 386: the free tools' start pages asked for details before showing what you get,
// had no menu or "Book a call", and on a phone the consent bar covered the bottom third of the
// first screen. Each page now links one real report (the studio's own, config.ts SAMPLE_REPORTS),
// carries a slim menu, and the consent bar is one line on a phone.
const CAL = 'https://calendly.com/eric-davisdigitalstudio/30min';
const PAGES = [
  { path: '/site-review.html', current: 'Site Review', other: 'AI Visibility Check', sample: '/report/05d742cc-d2f9-4595-8aa5-783a3f1356dd' },
  { path: '/ai-visibility.html', current: 'AI Visibility Check', other: 'Site Review', sample: '/report/9e5e23f9-b09a-4d01-8538-f9327fdde295' },
];
// Cloudflare's check loads only once the visitor starts; nothing here starts, so nothing is asked.
const quiet = (page: Page) => page.route('https://challenges.cloudflare.com/**', (r) => r.abort());

for (const p of PAGES) {
  test(`${p.path}: a slim menu with the other tool and Book a call, and a real report to look at first`, async ({ page }) => {
    await quiet(page);
    await page.goto(p.path);
    const nav = page.getByRole('navigation', { name: 'Free tools' });
    await expect(nav.getByRole('link', { name: p.current })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: p.other })).not.toHaveAttribute('aria-current', 'page');
    const call = page.locator('header').getByRole('link', { name: 'Book a call' });
    await expect(call).toHaveAttribute('href', CAL);
    await expect(page.locator('#srSample a')).toHaveAttribute('href', p.sample);
    await expect(page.locator('#srSample')).toBeVisible();
    // the menu fits: nothing pushes the page sideways, and each link is a full-size tap
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const link of [call, nav.getByRole('link', { name: p.current }), nav.getByRole('link', { name: p.other })]) {
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
  });
}

test('on a phone the logo and Book a call share the first row, and the two tools sit on a slim row below', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'the phone layout');
  await quiet(page);
  await page.goto('/site-review.html');
  const logo = (await page.locator('.tr-logo img').boundingBox())!;
  const call = (await page.locator('.tr-call').boundingBox())!;
  const nav = (await page.locator('.tr-nav').boundingBox())!;
  expect(Math.abs((logo.y + logo.height / 2) - (call.y + call.height / 2))).toBeLessThan(6);
  expect(nav.y).toBeGreaterThanOrEqual(call.y + call.height - 1);
  expect((await page.locator('.tr-top').boundingBox())!.height).toBeLessThanOrEqual(110);
  // the form's first field still shows on the first screen
  const field = (await page.locator('#srForm input[name="url"]').boundingBox())!;
  expect(field.y + field.height).toBeLessThan(page.viewportSize()!.height);
});

test('on a phone the consent bar is one line: a short question, the privacy link and two buttons', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'the phone bar');
  await quiet(page);
  await page.goto('/site-review.html');
  const bar = page.locator('#ddsCookie');
  await expect(bar).toBeVisible();
  await expect(bar.locator('.dds-ck-short')).toHaveText('Okay to use analytics?');
  await expect(bar.locator('.dds-ck-long').first()).toBeHidden();
  await expect(bar.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  const box = (await bar.boundingBox())!;
  expect(box.height, 'one line, not a third of the screen').toBeLessThanOrEqual(56);
  const text = (await bar.locator('.dds-ck-text').boundingBox())!;
  const ok = (await bar.getByRole('button', { name: 'Allow' }).boundingBox())!;
  const no = (await bar.getByRole('button', { name: 'No' }).boundingBox())!;
  expect(Math.abs(ok.y - no.y)).toBeLessThan(2);
  expect(text.x + text.width).toBeLessThanOrEqual(ok.x);
  expect(ok.height).toBeGreaterThanOrEqual(44);
  // the page still gets room at the bottom while it shows, and it goes on a choice
  const room = parseFloat(await page.evaluate(() => document.body.style.paddingBottom));
  expect(Math.abs(room - (box.height + 16))).toBeLessThanOrEqual(1);
  await bar.getByRole('button', { name: 'No' }).click();
  await expect(bar).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('cookie_consent'))).toBe('declined');
});

test('on a computer the consent bar keeps its full words', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the desktop bar');
  await quiet(page);
  await page.goto('/ai-visibility.html');
  const bar = page.locator('#ddsCookie');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('Okay to use privacy-friendly analytics to see which pages help visitors most?');
  await expect(bar.locator('.dds-ck-short')).toBeHidden();
  await expect(bar.getByRole('button', { name: 'Allow analytics' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'No thanks' })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Privacy Policy' })).toBeVisible();
});

const REPORT = {
  id: '05d742cc-d2f9-4595-8aa5-783a3f1356dd', tool: 'site_review', tool_name: 'Site Review', unlocked: true, sample: true, created_at: '2026-10-31T17:00:00Z',
  business: { name: 'Example Studio', url: 'https://example-studio.example/', city: 'Burbank', type: 'other' },
  overall: 83, label: 'Strong', pillars: [{ key: 'performance', name: 'Performance', score: 80 }], highlights: [], notes: [],
  summary: 'A fast, clear site with a few things to tidy.', findings: [{ title: 'Add a page description', what_we_found: 'One page has none.', why_it_matters: 'Google shows it in results.', fix: 'Write one sentence.', priority: 'Important' }],
  findings_total: 1, top_three: ['Add a page description'], tables: [], closing: { text: 'Want me to go through the rest of your site? Book a free 30 minute call.', url: CAL },
};

test('a sample report says it is one, shows in full with no email form, and points to running your own', async ({ page }) => {
  await pinClock(page);
  let report: Record<string, unknown> = REPORT;
  await page.route(/\/functions\/v1\/tool-report\?id=/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ report }) }));
  await page.goto(`/report.html?id=${REPORT.id}`);
  const line = page.locator('#trSample');
  await expect(line).toHaveText('This is a sample: a real Site Review we ran on our own website. Review your website free');
  await expect(line.getByRole('link', { name: 'Review your website free' })).toHaveAttribute('href', '/site-review');
  await expect(page.locator('#trUnlock')).toBeHidden();
  await expect(page.locator('#trFindings')).toContainText('Add a page description');
  // a visitor's own report says nothing of the kind
  report = { ...REPORT, sample: false, unlocked: false };
  await page.reload();
  await expect(page.locator('#trBusiness')).toHaveText('Example Studio');
  await expect(line).toBeHidden();
  await expect(page.locator('#trUnlock')).toBeVisible();
});
