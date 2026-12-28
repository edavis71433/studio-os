import { test, expect, type Page, type Route } from '@playwright/test';
import { senderTag } from '../../supabase/functions/presence/lib/site_send';
import { renderForm } from '../../supabase/functions/presence/lib/forms';

// Builder item 1234: Enter sent a form that goes in steps from its first step, so a business got a name and nothing
// else. Now Enter in a step is its Next button, wherever the cursor stands, and only the last step sends. In a long text
// box it stays a new line. The form, its scripts and the sender are the very ones a publish puts on a page, and the
// studio's preview draws the same. Every name is made up.
const SITE = 'https://shop.example', EP = 'https://db.example.supabase.co/functions/v1/presence/forms/5e000000-0000-4000-8000-000000001234/submit';
const f = (key: string, type: string, label: string, step: number, more = {}) => ({ key, type, label, step, ...more });
const DEF = { id: 'quote', kind: 'contact', title: 'Ask for a quote', fields: [
  f('name', 'text', 'Your name', 1, { required: true }),
  f('how', 'radio', 'How do we reach you', 1, { choices: ['Call me', 'Write to me'] }),
  f('parts', 'checkbox', 'What is it about', 1, { choices: ['Lamps', 'Chairs'] }),
  f('size', 'select', 'How many', 1, { choices: ['One', 'More'] }),
  f('when', 'date', 'By when', 1),
  f('story', 'textarea', 'What happened', 1),
  f('company', 'text', 'Company name', 2),   // shown only for "More", so the first question here can be away
  f('email', 'email', 'Email', 2, { required: true }),
  f('photo', 'file', 'A photo', 2),
  f('note', 'text', 'Anything else', 3),
], rules: [{ when: { field: 'size', op: 'notEquals', value: 'More' }, then: { action: 'hide', target: 'company' } }] };
const html = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quote</title></head><body><main>${renderForm(DEF as never, { formEndpoint: EP, sourcePage: '/quote/' } as never)}</main>${senderTag(EP)}</body></html>`;
const cors = { 'Access-Control-Allow-Origin': '*' };

async function open(page: Page) {
  const sent: string[] = [];
  await page.route(EP.replace(/submit$/, 'ticket'), (r: Route) => r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ data: { ticket: '1800000000.' + 'a'.repeat(32) } }) }));
  await page.route(EP, (r: Route) => { sent.push(r.request().postData() || ''); return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ data: { ok: true, message: 'Thanks, we got it.' } }) }); });
  await page.route(`${SITE}/**`, (r: Route) => r.fulfill({ status: 200, contentType: 'text/html', body: html() }));
  await page.goto(`${SITE}/quote/`);
  return sent;
}
const at = (page: Page, n: number) => expect(page.locator('.ff-progress')).toHaveText(`Step ${n} of 3`);

test.describe('Enter in a form that goes in steps (builder item 1234)', () => {
  test('goes to the next step from the first and the second, and sends from the last @touch', async ({ page }) => {
    const sent = await open(page);
    await page.getByLabel('Your name').press('Enter');   // empty, and it has to be filled in
    await at(page, 1);
    await expect(page.getByLabel('Your name')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Your name').fill('Sam');
    await page.getByLabel('Your name').press('Enter');
    await at(page, 2);
    await expect(page.getByLabel('Email')).toBeFocused();   // the first question a person can see in this step
    await page.getByLabel('Email').fill('sam@customer.example');
    await page.getByLabel('Email').press('Enter');
    await at(page, 3);
    await expect(page.getByLabel('Anything else')).toBeFocused();
    expect(sent).toEqual([]);
    await page.getByLabel('Anything else').fill('Please ring twice');
    await page.getByLabel('Anything else').press('Enter');
    await expect(page.getByRole('status')).toHaveText('Thanks, we got it.', { timeout: 10_000 });
    expect(sent).toHaveLength(1);
    for (const words of ['Sam', 'sam@customer.example', 'Please ring twice']) expect(sent[0]).toContain(words);
  });

  test('also from a choice, a tick box and a date; a long text box takes a new line', async ({ page }) => {
    const sent = await open(page);
    await page.getByLabel('Your name').fill('Sam');
    const story = page.getByLabel('What happened');
    await story.fill('One');
    await story.press('End');
    await story.press('Enter');
    await story.press('Shift+Enter');
    await story.pressSequentially('two');
    await expect(story).toHaveValue('One\n\ntwo');
    await at(page, 1);
    for (const box of [page.getByLabel('Write to me'), page.getByLabel('Chairs'), page.getByLabel('By when')]) {
      await box.focus();
      await page.keyboard.press('Enter');
      await at(page, 2);
      await page.getByRole('button', { name: 'Back' }).focus();
      await page.keyboard.press('Enter');   // on a button, Enter is still that button
      await at(page, 1);
      await expect(page.getByLabel('Your name')).toBeFocused();
    }
    await expect(page.getByLabel('Chairs')).not.toBeChecked();   // Enter picks nothing by itself
    expect(sent).toEqual([]);
  });

  test('where a browser sends the form itself, as from a list, that is Next too', async ({ page }) => {
    const sent = await open(page);
    await page.getByLabel('Your name').fill('Sam');
    await page.getByLabel('How many').selectOption('More');
    await page.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
    await at(page, 2);
    await expect(page.getByLabel('Company name')).toBeFocused();   // there now, so it is the first question
    await expect(page.locator('form')).not.toHaveAttribute('data-sending', '1');
    expect(sent).toEqual([]);
  });

  test('Enter held down goes one step on and doesn’t run through to the end', async ({ page }) => {
    const sent = await open(page);
    await page.getByLabel('Your name').fill('Sam');
    await page.getByLabel('Your name').focus();
    await page.keyboard.down('Enter');
    await at(page, 2);
    await page.getByLabel('Email').fill('sam@customer.example');
    await page.keyboard.down('Enter');   // still the same press: a browser says so
    await at(page, 2);
    await page.keyboard.up('Enter');
    await page.keyboard.down('Enter');
    await at(page, 3);
    await page.keyboard.down('Enter');
    await expect(page.locator('form')).not.toHaveAttribute('data-sending', '1');
    await page.keyboard.up('Enter');
    expect(sent).toEqual([]);
  });
});
