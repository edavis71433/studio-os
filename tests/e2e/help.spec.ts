import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';

// Help — the approved "ask in your own words" board. The ask box asks the same
// helper as the ? panel (POST /help/ask; builder item 202: it used to ask the site
// Concierge, so one question got two answers); the topic cards open the places
// they name; the popular answers are the plain answers this page always carried.
test.describe('Help (ask in your own words)', () => {
  test('title · ask box with ONE filled button · suggested questions · seven topic cards · answers · rail', async ({ page }) => {
    await installApp(page);
    await page.goto('/help.html');
    await expect(page.locator('#dds-shell')).toBeAttached();   // the shell mounts (phones keep its nav in the drawer)
    await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();   // builder item 165: the page is named as the menu names it
    await expect(page.getByLabel('Ask a question')).toBeVisible();
    await expect(page.locator('.btn.primary')).toHaveCount(1);
    await expect(page.locator('.btn.primary')).toHaveText('Ask');
    await expect(page.locator('#suggest button')).toHaveCount(4);
    const cards = page.locator('.setgrid .setcard');
    // item 166: Client sites joins, after Invoices and payments
    await expect(cards).toHaveCount(7);
    await expect(cards.locator('b')).toHaveText(['Getting started', 'Your website', 'Customers and deals', 'Invoices and payments', 'Client sites', 'Files and sharing', 'Connections']);
    await expect(cards.nth(1)).toHaveAttribute('href', '/presence.html');
    await expect(cards.nth(2)).toHaveAttribute('href', '/customers.html');   // item 202: Customers, never the empty "Open a client" picker
    await expect(cards.nth(4)).toHaveAttribute('href', '/sites.html');
    await expect(cards.nth(6)).toHaveAttribute('href', '/connections.html');
    // the answers: one row each, folded, with the original copy inside
    const answers = page.locator('#answers details');
    await expect(answers).toHaveCount(12);   // builder item 860 adds Bringing in a list of people or deals; item 166 adds Running your clients’ sites, and Updates and estimates; sales item 85 adds To-dos, invoices, and getting something back; item 80 adds Emailing someone from their record
    await expect(answers.nth(0)).not.toHaveAttribute('open', '');
    await answers.nth(0).locator('summary').click();
    await expect(answers.nth(0)).toHaveAttribute('open', '');
    await expect(answers.nth(0)).toContainText('Nothing goes live without your OK.');
    // the rail
    await expect(page.getByRole('heading', { name: 'Still stuck?' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Write to support' })).toHaveAttribute('href', /^mailto:support@davisdigitalstudio\.com/);
    await expect(page.getByRole('heading', { name: 'Take the tour again' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start the tour' })).toBeVisible();
  });

  test('asking sends the question to /help/ask and shows the answer; a chip asks its question', async ({ page }) => {
    const asked: string[] = [];
    await installApp(page);
    await page.route('**/functions/v1/presence/help/ask', (route) => {
      asked.push(route.request().postDataJSON().question);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { matched: true, answer: 'Publish from the website builder — nothing goes live until you press Publish.', links: [] } }) });
    });
    await page.goto('/help.html');
    await page.getByLabel('Ask a question').fill('How do I publish?');
    await page.getByRole('button', { name: 'Ask' }).click();
    await expect(page.locator('#ans .dds-ask-a')).toHaveText('Publish from the website builder — nothing goes live until you press Publish.');
    await expect.poll(() => asked).toEqual(['How do I publish?']);
    // builder item 797: then Send my question, to a person at Studio OS, with the question in it
    await expect(page.locator('#ans #sendQ')).toHaveAttribute('href', /^mailto:support@davisdigitalstudio\.com\?subject=Studio%20OS%20question%3A%20How%20do%20I%20publish%3F&body=My%20question%3A%20How%20do%20I%20publish%3F/);
    await page.locator('#suggest button', { hasText: 'Where do enquiries go?' }).click();
    await expect.poll(() => asked).toEqual(['How do I publish?', 'Where do enquiries go?']);
    await expect(page.getByLabel('Ask a question')).toHaveValue('Where do enquiries go?');
    // the answer box is a polite live region
    await expect(page.locator('#ans')).toHaveAttribute('aria-live', 'polite');
  });

  // Builder item 1102: the email's subject is the question's first 80 letters. An emoji counts as two there, so one on the
  // 80th was cut in half, no link can hold half of one, and the page stopped with Ask on "Asking…", for good.
  for (const [who, helper] of [['Ask for help’s own link', true], ['the page’s own, when that script doesn’t arrive', false]] as const) {
    test(`1102: an emoji on the 80th letter still makes Send my question, and Ask can be pressed again: ${who}`, async ({ page }) => {
      const first = 'Can the opening hours show a smile on Saturday, right beside the time we open? '.padEnd(79, 'x'), q = `${first}\u{1F600} and one on Sunday`;
      expect(first).toHaveLength(79);
      await installApp(page, { api: { '/help/ask': { data: { matched: true, answer: 'Type it in the hours box.', links: [] } } } as never });
      if (!helper) await page.route('**/ask-help.js*', (route) => route.abort());
      await page.goto('/help.html');
      await page.getByLabel('Ask a question').fill(q);
      await page.locator('#ask').click();
      await expect(page.locator('#ans')).toContainText('Type it in the hours box.');
      const mail = new URL(String(await page.locator('#ans #sendQ').getAttribute('href')));
      expect(mail.searchParams.get('subject')).toBe(`Studio OS question: ${first}\u{1F600}`);
      expect(mail.searchParams.get('body')).toContain(`My question: ${q}`);
      await expect(page.locator('#ask')).toBeEnabled();
      await expect(page.locator('#ask')).toHaveText('Ask');
    });
  }

  // builder item 597: every answer carries the full Help's door, and the ? box has its own at its
  // foot, so it said "Open full Help" twice; on the full Help page the door led to itself
  const ANSWER = { data: { matched: true, id: 'deleted', question: 'How do I bring back a customer I deleted?',
    answer: 'Undo, in the message that follows a delete, brings it straight back. After that, Recently deleted keeps customers, enquiries, deals, projects, contacts and to-dos for 30 days, each with Restore.',
    links: [{ href: '/recently-deleted.html', label: 'Open Recently deleted' }, { href: '/help.html', label: 'Open full Help' }, { href: 'mailto:support@davisdigitalstudio.com', label: 'Email a person' }] } };
  test('the ? opens Ask for help: an answer leads to Recently deleted, never to Help itself', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/help/ask', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ANSWER) }));
    await page.goto('/today.html');
    // the shell draws the ? after the page loads; on a phone it sits in the account menu, so it is pressed
    // here as a page script would, once it is there (it wasn't yet, 5 times on GitHub in Dec 2026)
    await page.locator('#dds-help').dispatchEvent('click');
    // builder item 797: the ? opens Ask for help (ask-help.js), which asks on a press of Ask
    const box = page.getByRole('dialog', { name: 'Ask for help' });
    await page.locator('#dds-ask-q').fill('bring back a deleted customer');
    await page.locator('#dds-ask-go').click();
    await expect(box).toContainText('Recently deleted keeps customers, enquiries, deals, projects, contacts and to-dos for 30 days');
    await expect(box.getByRole('link', { name: 'Open Recently deleted' })).toHaveAttribute('href', '/recently-deleted.html');
    await expect(box.getByRole('link', { name: /Open full Help/ })).toHaveCount(0);
    await expect(box.getByRole('link', { name: 'Send my question' })).toBeVisible();
  });
  test('on the full Help page an answer doesn’t offer the page itself; the page says customers come back too', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/help/ask', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ANSWER) }));
    await page.goto('/help.html');
    await page.getByLabel('Ask a question').fill('bring back a deleted customer');
    await page.getByRole('button', { name: 'Ask' }).click();
    // builder item 797: its own place, never Help itself; a person is Send my question
    await expect(page.locator('.answer .dds-ask-more a')).toHaveText(['Open Recently deleted']);
    await expect(page.locator('.answer a[href^="/help"]')).toHaveCount(0);
    await expect(page.locator('.answer #sendQ')).toHaveText('Send my question');
    await expect(page.locator('body')).toContainText('keeps customers, enquiries, deals, projects, contacts and to-dos for 30 days, each with Restore. A customer comes back with their website');
  });

  test('a helper that can’t answer says so — it never guesses', async ({ page }) => {
    await installApp(page);
    await page.route('**/functions/v1/presence/help/ask', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/help.html');
    await page.getByLabel('Ask a question').fill('Anything?');
    await page.keyboard.press('Enter');
    await expect(page.locator('#ans')).toContainText('I’d rather say so than guess');
    await expect(page.getByRole('button', { name: 'Ask' })).toBeEnabled();
  });

  test('signed out, the ask box points at the answers and support instead of calling anything', async ({ page }) => {
    let calls = 0;
    await installApp(page, { session: null });
    await page.route('**/functions/v1/presence/help/ask', (route) => { calls++; return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    await page.goto('/help.html');
    await page.getByLabel('Ask a question').fill('How do I publish?');
    await page.getByRole('button', { name: 'Ask' }).click();
    await expect(page.locator('#ans')).toContainText('Sign in to ask');
    expect(calls).toBe(0);
  });

  test('Start the tour runs the shell’s own tour', async ({ page }) => {
    await installApp(page);
    await page.goto('/help.html');
    await page.waitForFunction(() => typeof (window as unknown as { ddsTour?: unknown }).ddsTour === 'function');   // the shell is up
    await page.getByRole('button', { name: 'Start the tour' }).click();
    await expect(page.locator('.dds-tour-card')).toBeVisible();
    await page.locator('.dds-tour-card .skip').click();
    await expect(page.locator('.dds-tour-card')).toHaveCount(0);
  });

  test('a #hash deep link opens its answer', async ({ page }) => {
    await installApp(page);
    await page.goto('/help.html#a-billing');
    await expect(page.locator('#a-billing')).toHaveAttribute('open', '');
    await expect(page.locator('#a-billing')).toContainText('Your plan decides which features you see.');
  });

  test('no serious/critical axe violations (desktop)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chromium', 'axe once, on desktop');
    await installApp(page);
    await page.goto('/help.html');
    await page.waitForLoadState('networkidle');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(serious.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);
  });
});
