// Sales 390: Settings, Automations lists what already goes by itself, with a switch for the one reminder about a
// proposal, agreement or estimate, and its sentences are true. Made-up names; no network.
import { test, expect } from '@playwright/test';
import { installApp, settled } from './helpers/app';

const SAVED = { site_id: 's', deal_nudges: false, deal_nudge_days: 3, invoice_reminders: false };
const open = async (page: import('@playwright/test').Page, documents: boolean | null) => {
  await installApp(page, { api: { '/settings': { data: SAVED }, '/identity': { data: { business_name: 'North Studio' } }, '/sales/auto-reminders': { data: documents === null ? {} : { documents } } } });
};
const sw = '#sw-doc';

test.describe('sales 390: what already goes by itself', () => {
  test('it is listed, the reminder has a switch that shows how it stands, and the estimate sentence is true', async ({ page }) => {
    await open(page, true);
    await page.goto('/settings.html#automations');
    await expect(page.locator('#autoAlready')).toHaveText('Already goes by itself');
    await expect(page.locator(sw)).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator(sw)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#row-doc')).toContainText('after 3 days, they get one email');
    await expect(page.locator('#row-proj')).toContainText('A to-do, a questionnaire or an approval');
    await expect(page.locator('#row-exp')).toContainText('A proposal or an estimate is good for 30 days after you send it.');
    await expect(page.locator('#automations')).not.toContainText('until the date you set');
  });

  test('turning it off saves that alone; a save that fails puts it back and says so', async ({ page }) => {
    await open(page, true);
    const sent: unknown[] = [];
    let fails = false;
    await page.route('**/functions/v1/presence/sales/auto-reminders*', (r) => {
      if (r.request().method() !== 'PUT') return r.fallback();
      if (fails) return r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"write_failed","message":"no"}' });
      sent.push(r.request().postDataJSON());
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: r.request().postDataJSON() }) });
    });
    await page.goto('/settings.html#automations');
    await expect(page.locator(sw)).not.toHaveAttribute('aria-disabled', 'true');
    await page.locator(sw).click();
    await expect(page.locator(sw)).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#fs-row-doc')).toHaveText('Saved');
    expect(sent).toEqual([{ documents: false }]);
    fails = true;
    await page.locator(sw).click();
    await expect(page.locator('#fs-row-doc')).toContainText('Couldn’t save');
    await expect(page.locator(sw)).toHaveAttribute('aria-checked', 'false');
  });

  test('when it can’t be read it says so, and pressing it changes nothing', async ({ page }) => {
    await open(page, null);
    let puts = 0;
    page.on('request', (r) => { if (r.method() === 'PUT') puts++; });
    await page.goto('/settings.html#automations');
    await expect(page.locator('#fs-row-doc')).toContainText('Couldn’t load');
    await settled(page);   // Settings goes back to this card each time a part of the page comes in, and a forced press is tried only once (builder 1056)
    await page.locator(sw).click({ force: true });
    await settled(page);
    expect(puts).toBe(0);
  });
});
