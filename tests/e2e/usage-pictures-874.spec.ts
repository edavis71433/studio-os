import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 874: Usage left out the pictures AI made, though the month's row keeps them and the
// monthly limit counts them. Each client now shows the pictures and what they cost beside the words,
// the sums hold both, and a part that couldn't be read is named: a sum without it says "At least",
// and with nothing else to add up it isn't a number. The answer's shape is foldCosts' in
// supabase/functions/presence/agency/usage.ts (usage_ai_pictures_874_test.mjs covers the server).
// Fake names only.
const NOW = '2026-12-21T19:00:00Z';
const MB = 1024 ** 2;
type Row = Record<string, unknown>;
const site = (site_id: string, name: string, over: Row = {}) => ({ site_id, name, edition: 'presence', state: 'live', state_words: 'Live', address: `https://${site_id}.example`, domain: null, ...over });
const SITES = [site('words', 'Bluebird Bakery'), site('pics', 'Pine & Pour'), site('both', 'Maple Street Salon'), site('none', 'Ortiz Photography')];
const ai = (words: number, count = 0) => ({ cents: words + count * 4, pictures: { count, cents: count * 4 } });
const cost = (over: Row = {}) => ({ publishes_cents: 0, ai: ai(0), ai_why: null, scans: { count: 0, cents: 0 }, emails: { count: 0, cents: 0 }, emails_why: null, total_cents: 0, retainer: null, retainer_why: null, ...over });
const use = (over: Row = {}) => ({ publishes: 0, restores: 0, skipped: 0, cost_cents: 0, publishes_why: null, burst: null, storage: { bytes: 10 * MB, files: 3 }, visits: { value: 100, prior: 100 }, visits_why: null, cost: cost(), ...over });
const WHOLE = {
  words: use({ publishes: 4, cost_cents: 40, cost: cost({ publishes_cents: 40, ai: ai(15), total_cents: 55, retainer: { monthly_cents: 25000, currency: 'usd' } }) }),
  pics: use({ cost: cost({ ai: ai(0, 12), total_cents: 48 }) }),
  both: use({ publishes: 1, cost_cents: 10, cost: cost({ publishes_cents: 10, ai: ai(0.2, 1), total_cents: 14.2 }) }),
  none: use(),
};
const usage = (data: Row, over: Row = {}) => ({
  data, totals: { publishes: 5, restores: 0, skipped: 0, cost_cents: 50, bytes: 40 * MB, files: 12, visits: 400 },
  days: Array.from({ length: 31 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, publishes: 0 })),
  month: '2026-12', month_label: 'December', visits_month: '2026-11', visits_label: 'November', prior_label: 'October',
  plan: { cost_cents: 10, credits: 15, host: { ok: false, why: 'no_token' } },
  cost_totals: { cost_cents: 117.2, retainer_cents: 25000 }, partial: false, ...over,
});
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', nav: STUDIO_LEVEL_NAV } };

async function open(page: Page, answer: unknown) {
  await pinClock(page, NOW);
  await installApp(page, { api: { '/portal/context': ctx, '/agency/sites': { data: SITES, partial: false, can_open: true, can_create: true, trash: [], trash_days: 90 } } as never });
  await page.route(/\/functions\/v1\/presence\/agency\/usage(\?.*)?$/, (r: Route) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) }));
  await page.goto('/usage.html');
  await expect(page.locator('tr[data-site="words"]')).toHaveCount(1);
  const all = page.locator('#showAll');   // a phone shows the first three until it is asked for the rest
  if (await all.isVisible()) await all.click();
}
const cell = (page: Page, id: string) => page.locator(`tr[data-site="${id}"] td.c-cost`);
/** The month's AI couldn't be read: every client's AI part is missing, and the sums are of the rest. */
const noAi = () => {
  const lose = (u: Row, total: number) => ({ ...u, cost: { ...(u.cost as Row), ai: null, ai_why: 'unavailable', total_cents: total } });
  return { words: lose(WHOLE.words, 40), pics: lose(WHOLE.pics, 0), both: lose(WHOLE.both, 10), none: lose(WHOLE.none, 0) };
};

test('words only, pictures only, both and neither: each client says what AI made and what it cost', async ({ page }) => {
  await open(page, usage(WHOLE));
  await expect(cell(page, 'words').locator('.cv')).toHaveText('≈ 55¢');
  await expect(cell(page, 'words').locator('.cd')).toHaveText('Publishes 40¢ · AI words 15¢');
  await expect(cell(page, 'pics').locator('.cv')).toHaveText('≈ 48¢');
  await expect(cell(page, 'pics').locator('.cd')).toHaveText('12 AI pictures 48¢');
  await expect(cell(page, 'both').locator('.cd')).toHaveText('Publishes 10¢ · AI words under 1¢ · 1 AI picture 4¢');
  await expect(cell(page, 'none').locator('.cv')).toHaveText('≈ 0¢');
  await expect(cell(page, 'none').locator('.cd')).toHaveCount(0);
  await expect(page.locator('#allCost')).toHaveText('About $1.17 for every client in all, with publishes, AI words and pictures, map scans and emails, beside $250 a month of retainers');
  await expect(page.locator('.partial')).toHaveCount(0);
  // the pictures count when the list is put in order of cost
  await page.locator('#sortSel').selectOption('cost');
  await expect(page.locator('.utable tbody tr')).toHaveCount(4);
  expect(await page.locator('.utable tbody tr').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.site))).toEqual(['words', 'pics', 'both', 'none']);
});

test('the month’s AI couldn’t be read: every client says so, and no sum reads as if there were none', async ({ page }) => {
  await open(page, usage(noAi(), { cost_totals: { cost_cents: 50, retainer_cents: 25000 }, partial: true }));
  await expect(cell(page, 'words').locator('.cv')).toHaveText('At least 40¢');
  await expect(cell(page, 'words').locator('.cd').first()).toHaveText('Publishes 40¢');
  await expect(cell(page, 'words').locator('.miss')).toHaveText('AI couldn’t be read just now');
  // nothing else to add up: not a number at all, and never 0¢
  await expect(cell(page, 'pics').locator('.cv')).toHaveText('Not known');
  await expect(cell(page, 'pics')).not.toContainText('¢');
  await expect(page.locator('#allCost')).toHaveText('At least 50¢ for every client in all, with publishes, map scans and emails, beside $250 a month of retainers. AI couldn’t be read just now.');
  await expect(page.locator('.partial')).toHaveText('Some numbers couldn’t be read just now; the rest are right.');
});

test('several parts and the retainer couldn’t be read: each is named, and "none set up" isn’t said', async ({ page }) => {
  const lose = (u: Row) => ({ ...u, publishes: null, cost: { ...(u.cost as Row), publishes_cents: 0, ai: null, ai_why: 'unavailable', scans: null, emails: null, emails_why: 'unavailable', total_cents: 0, retainer: null, retainer_why: 'unavailable' } });
  const all = Object.fromEntries(Object.entries(WHOLE).map(([k, u]) => [k, lose(u)]));
  await open(page, usage(all, { cost_totals: { cost_cents: 0, retainer_cents: 0 }, partial: true }));
  await expect(cell(page, 'words').locator('.cv')).toHaveText('Not known');
  await expect(cell(page, 'words').locator('.miss')).toHaveText('Publishes, AI, map scans and emails couldn’t be read just now');
  await expect(cell(page, 'words').locator('.rt')).toHaveText('Retainer couldn’t be read');
  await expect(page.locator('#allCost')).toHaveText('What every client cost in all isn’t known. Publishes, AI, map scans and emails couldn’t be read just now.');
});

test('an answer from before this still shows its words, and no picture line', async ({ page }) => {
  const before = { ...WHOLE.words, cost: { publishes_cents: 40, ai: { cents: 15 }, scans: { count: 0, cents: 0 }, emails: { count: 0, cents: 0 }, emails_why: null, total_cents: 55, retainer: null } };
  await open(page, usage({ ...WHOLE, words: before }));
  await expect(cell(page, 'words').locator('.cd')).toHaveText('Publishes 40¢ · AI words 15¢');
  await expect(cell(page, 'words').locator('.rt')).toHaveText('No retainer set up');
});

// a burst paints its row in the warning colour, so the line about a missing part is read on it too
const LOOKS = {
  'every part read': () => usage(WHOLE),
  'a part missing': () => usage({ ...noAi(), words: { ...noAi().words, burst: { count: 8, day: '2026-12-09' } } }, { cost_totals: { cost_cents: 50, retainer_cents: 25000 }, partial: true }),
};
for (const scheme of ['light', 'dark'] as const) for (const [name, answer] of Object.entries(LOOKS)) {
  test(`@layout the costs are readable and fit, ${name} (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, answer());
    const cut = await page.locator('td.c-cost, #allCost').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    expect(cut, 'nothing cut off').toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll').toBe(true);
    const axe = await new AxeBuilder({ page }).include('.uband').include('#ucard').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
  });
}
