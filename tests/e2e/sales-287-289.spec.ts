import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { STUDIO_CTX } from './tap-targets-98.fixtures';

// Sales items 287, 288 and 289, from the Nov 30 test (Settings).
// 287 Automations said two things about overdue-invoice reminders: the recipe "twice once it's
//     overdue, a week apart", the switch "three reminders at most" and then one more. One sentence
//     now comes from the real schedule (commerce/lifecycle.ts invoiceReminderSlot), with its numbers,
//     and every recipe line says the days its switch row is set to.
// 288 the menu's Goal and AI help summary kept "AI help off" after the switch went on, until a
//     reload, and a card glided down the page so slowly that a click a moment later landed on
//     another control. A card now goes straight to its part; a read that left before a save never
//     paints over it, and coming back to the tab reads again.
// 289 the AI help switch covers sales help only (Draft a reply, Where things stand), and an owner
//     couldn't tell: it is "AI help for sales" now, with a line saying the websites' AI is separate.

const GOAL = { goal_cents: null, ai_on: false, ai_on_at: null, can_switch: true, from_studio: false, ready: true,
  usage: { month_uses: 0, month_cents: 0, last_at: null, today_uses: 0, day_limit: 50, cents_each: 1 } };
const SUMMARY = { data: { total: 4, open: { count: 3, value_cents: 975000 }, won_month: { count: 1, value_cents: 195000 }, expected: { value_cents: 418000 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], goal: null } };
const SAVED = { industry_key: 'generic', invoice_reminders: true, invoice_remind_after_days: 5, invoice_overdue_repeat: false,
  enquiry_followups: false, enquiry_followup_1_days: 4, enquiry_followup_2_days: 10, review_requests: false, review_request_after_days: 1, deal_nudges: false, deal_nudge_days: 7 };

/** Answer each settings PUT the way the route does: the whole row, with the patch applied. */
async function settingsPuts(page: Page, base: Record<string, unknown>) {
  const row = { ...base };
  await page.route('**/functions/v1/presence/settings', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    Object.assign(row, route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...row } }) });
  });
}

test.describe('287: Automations says one thing about invoice reminders, with its numbers', () => {
  test('the switch’s sentence follows the real schedule, its days box and the second switch', async ({ page }) => {
    await installApp(page, { api: { '/settings': { data: SAVED } } as never });
    await settingsPuts(page, SAVED);
    await page.goto('/settings.html#automations');
    const when = page.locator('#inv-when');
    await expect(when).toHaveText('A week before the due date, on the due date, and 5 days after: three reminders at most, each with the same secure payment link, to the deal’s contact. An invoice with no due date counts as due a week after it was sent. One you send after its due date starts with the overdue one, counted from the day you sent it.');
    await page.locator('#sw-inv2').click();
    await expect(page.locator('#sw-inv2')).toHaveAttribute('aria-checked', 'true');
    await expect(when).toContainText('A week before the due date, on the due date, 5 days after, and once more a week later: four reminders at most');
    await page.locator('#n-inv').fill('1');
    await expect(when).toContainText('on the due date, 1 day after, and once more a week later');
    await expect(page.locator('#row-inv .subrow .how')).toHaveText('A fourth and last reminder, a week after the overdue one. Nothing else goes on its own.');
  });

  test('each recipe’s line says the days its row is set to', async ({ page }) => {
    await installApp(page, { api: { '/settings': { data: SAVED } } as never });
    await page.goto('/settings.html#automations');
    const line = (k: string) => page.locator(`#recipes [data-recipe="${k}"] .rl`);
    await expect(line('inv')).toHaveText('A week before and on the due date, then 5 days after, and once more a week later.');
    await expect(line('fu')).toHaveText('Two short emails in your words, on day 4 and day 10. They stop when they write back or book.');
    await expect(line('rev')).toHaveText('One email with your review link, a day after you mark it complete.');
    await expect(line('deal')).toHaveText('Your bell rings when an open deal has had no next step for 7 days.');
    await expect(page.locator('#recipes')).not.toContainText('twice once it’s overdue');
  });
});

test.describe('288 and 289: Goal and AI help', () => {
  const open = async (page: Page, reads: Array<() => Promise<Record<string, unknown>>>) => {
    let n = 0;
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/summary': SUMMARY } as never });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/goal-ai'), async (route: Route) => {
      if (route.request().method() === 'PUT') {
        const b = route.request().postDataJSON();
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { goal_cents: null, ai_on: !!b.ai_on, ai_on_at: null, writing: '' } }) });
      }
      const answer = await reads[Math.min(n++, reads.length - 1)]();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: answer }) });
    });
    await page.goto('/settings.html');
    await expect(page.locator('[data-card="goal"] .st')).toHaveText('No goal yet · AI help for sales off');
  };
  const backToTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  test('sales item 359: the part shows with the others once its read is in, with no press on its row', async ({ page }) => {
    await open(page, [async () => GOAL]);
    await expect(page.locator('#goal')).toBeVisible();   // was hidden until its row in the list was pressed
    await expect(page.locator('#goal').getByRole('switch', { name: 'AI help for sales: draft a reply, and sum a person up' })).toBeVisible();
  });
  test('289: the switch is AI help for sales, and says the websites’ AI is separate', async ({ page }) => {
    await open(page, [async () => GOAL]);
    await page.locator('[data-card="goal"]').click();
    const sec = page.locator('#goal');
    await expect(sec.getByRole('switch', { name: 'AI help for sales: draft a reply, and sum a person up' })).toBeVisible();
    await expect(sec.locator('#aiWebsite')).toHaveText('Your websites’ AI is separate and doesn’t follow this switch: a new site’s first draft, the website writer, Improve in the editor and Suggest with AI on photos. Each runs only when you ask for it.');
  });

  test('288: a card goes straight to its part, with no glide for a second click to land in', async ({ page }) => {
    await open(page, [async () => GOAL]);
    await page.locator('[data-card="goal"]').click();
    // at once, not after a glide: the heading is on screen the moment the click is done (a smooth
    // scroll is still near the top then, with Goal and AI help thousands of points below)
    const top = await page.evaluate(() => document.getElementById('goalHead')!.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(-1);
    expect(top).toBeLessThan(await page.evaluate(() => innerHeight));
  });

  test('288: switching it on shows on the menu, and a read that left before the save can’t take it back', async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((ok) => { release = ok; });
    await open(page, [async () => GOAL, async () => { await held; return GOAL; }]);   // the second read is old by the time it lands
    await page.locator('[data-card="goal"]').click();
    await backToTab(page);   // a read leaves…
    const sw = page.locator('#sw-aihelp');
    await sw.click();          // …then the switch saves
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-card="goal"] .st')).toHaveText('No goal yet · AI help for sales on');
    release();
    await page.waitForTimeout(300);
    await expect(page.locator('[data-card="goal"] .st')).toHaveText('No goal yet · AI help for sales on');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  test('288: switched on somewhere else, it shows when you come back to the tab', async ({ page }) => {
    await open(page, [async () => GOAL, async () => ({ ...GOAL, ai_on: true })]);
    await backToTab(page);
    await expect(page.locator('[data-card="goal"] .st')).toHaveText('No goal yet · AI help for sales on');
  });
});
