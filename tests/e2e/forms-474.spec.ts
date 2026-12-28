import { test, expect, Page, Route } from '@playwright/test';
import { senderJs } from '../../supabase/functions/presence/lib/site_send';

// Builder item 474: the Contact form refused a customer who had only a phone. Now a form marked
// data-one-of needs an email or a phone, and the page's own sender says so before anything is sent;
// a phone alone goes through. The form is the Contact page's, as lib/template_kit.ts draws it.
const EP = 'https://db.test/functions/v1/presence/forms/s1/submit';
const FORM = `<form method="post" action="${EP}" class="card" data-one-of="email phone"><h2>Send us a message</h2>
<input type="hidden" name="form_kind" value="contact"><input type="hidden" name="source_page" value="/contact/">
<p><label for="f-name">Your name</label><input id="f-name" name="name" required maxlength="120"></p>
<p class="f-one" id="f-one">Leave an email or a phone number, so we can reply.</p>
<p><label for="f-email">Email</label><input id="f-email" type="email" name="email" maxlength="254" aria-describedby="f-one"></p>
<p><label for="f-phone">Phone</label><input id="f-phone" type="tel" name="phone" maxlength="40" aria-describedby="f-one"></p>
<p><label for="f-msg">Message</label><textarea id="f-msg" name="message" required></textarea></p>
<button class="btn" type="submit">Send</button></form>`;
const PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main>${FORM}</main><script>${senderJs(EP)}</script></body></html>`;

async function open(page: Page, sent: string[]) {
  await page.route('https://db.test/**', async (r: Route) => {
    if (r.request().url().endsWith('/ticket')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ticket: '1.abc' } }) });
    sent.push(r.request().postData() || '');
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, message: 'Thanks, we got it.' } }) });
  });
  await page.route('**/zz-forms/', (r: Route) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE }));
  await page.goto('/zz-forms/');
}

test.describe('Builder item 474: an email or a phone', () => {
  test('neither: the form says what to do, at the email box, and sends nothing', async ({ page }) => {
    const sent: string[] = [];
    await open(page, sent);
    await page.fill('#f-name', 'Dana');
    await page.fill('#f-msg', 'A leaking tap');
    await page.click('button[type=submit]');
    await expect(page.locator('#f-email + .ps-why')).toHaveText('Leave an email or a phone number, so we can reply.');   // builder item 1183: under the box
    await expect(page.locator('#f-email')).toBeFocused();
    expect(sent).toHaveLength(0);
  });

  test('a phone alone goes through', async ({ page }) => {
    const sent: string[] = [];
    await open(page, sent);
    await page.fill('#f-name', 'Dana');
    await page.fill('#f-phone', '(818) 555-0100');
    await page.fill('#f-msg', 'A leaking tap');
    await page.click('button[type=submit]');
    await expect(page.locator('.ps-sent')).toContainText('Thanks, we got it.', { timeout: 10_000 });
    expect(sent).toHaveLength(1);
  });
});
