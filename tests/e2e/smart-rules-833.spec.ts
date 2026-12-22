import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { animationsDone, touchScreen } from './helpers/app';
import { mountCanvas } from './helpers/editor';
import { normalizeFormDefinition, renderForm } from '../../supabase/functions/presence/lib/forms';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown';

// Builder item 833: a form's Smart rule never saved whole. Each change to a rule replaced its half (`when` or `then`)
// with that one setting, so a rule set up in full on screen was kept with no question or no action, and no live form
// ever followed it. A rule saved that way since July 13 stays as it is, and the editor says what is missing from it.
type Rule = { when: { field?: string; op?: string; value?: string }; then: { action?: string; target?: string } };
type Form = { id: string; rules: Rule[] };
const FORM = (rules: Rule[] = []) => ({ type: 'form', id: 'quote', title: 'Ask for a quote', kind: 'quote', rules, fields: [
  { key: 'name', label: 'Your name', type: 'text', required: true },
  { key: 'email', label: 'Email', type: 'email', required: true },
  { key: 'service', label: 'What do you need?', type: 'select', choices: ['Website', 'Logo', 'Other'] },
  { key: 'other', label: 'Tell us more', type: 'text' },
] });
async function open(page: Page, rules: Rule[] = []) {
  const { puts } = await mountCanvas(page, { settings: { blocks: [FORM(rules)], section_meta: { blocks: [], pages: {} }, pages: [] } });
  await page.locator('#btnTrayOpen').click();
  await page.locator('.tray-more').getByRole('button', { name: 'Forms' }).click();
  await expect(page.locator('#settingsPanel')).toHaveClass(/\bon\b/);
  if (touchScreen()) await page.screenshot();   // the iPhone's Safari reports the card as hidden until the panel has painted once; a person sees it
  await expect(page.locator('#formsCard')).toBeVisible();
  await page.locator('#formsCard summary', { hasText: 'Smart rules' }).click();
  return puts;
}
const kept = (puts: Array<Record<string, unknown>>) => ((puts[puts.length - 1]?.blocks as Form[]) || []).find((b) => b.id === 'quote')?.rules || [];
const rule = (page: Page, n = 0) => page.locator('#formsCard .ff-rule').nth(n);
const box = (page: Page, name: string, n = 0) => rule(page, n).getByLabel(name, { exact: true });

test.describe('a form’s Smart rules (builder item 833)', () => {
  test('every setting of a rule, changed in every order, is kept', async ({ page }) => {
    await open(page);
    const wrong = await page.evaluate(() => {
      const w = window as unknown as Record<string, any>, get = (s: string) => (0, eval)(s);
      const want: Record<string, string> = { 'Which question it goes by': 'service', 'How to compare the answer': 'contains', 'The answer it waits for': 'Other', 'What it does': 'require', 'Which question it changes': 'other' };
      const orders: string[][] = []; const go = (left: string[], got: string[]) => { if (!left.length) orders.push(got); left.forEach((k) => go(left.filter((x) => x !== k), [...got, k])); };
      go(Object.keys(want), []);
      const bad: string[] = [];
      for (const order of orders) {
        get('FORMS_WORK')[0].rules = [{ when: { field: 'name', op: 'equals', value: '' }, then: { action: 'show', target: 'name' } }]; get('renderFormsCard')();
        for (const name of order) {
          const c = document.querySelector(`#formsCard .ff-rule [aria-label="${name}"]`) as HTMLInputElement | null; if (!c) { bad.push('no ' + name); break; }
          c.value = want[name]; c.dispatchEvent(new Event('change', { bubbles: true }));
        }
        const r = JSON.stringify(get('FORMS_WORK')[0].rules[0]);
        if (r !== JSON.stringify({ when: { field: 'service', op: 'contains', value: 'Other' }, then: { action: 'require', target: 'other' } })) bad.push(order.map((x) => x.split(' ').pop()).join('>') + ' ' + r);
      }
      return { orders: orders.length, bad: bad.length, first: bad.slice(0, 2), w: !!w };
    });
    expect(wrong).toEqual({ orders: 120, bad: 0, first: [], w: true });
  });

  test('set up on the page, saved whole, and followed by the live form', async ({ page }) => {
    const puts = await open(page);
    await page.locator('#formsCard').getByRole('button', { name: '+ Add rule' }).click();
    await expect(box(page, 'What it does')).toBeVisible();   // builder item 858: adding draws the card again, and the rules stay open
    await box(page, 'What it does').selectOption({ label: 'hide it' });
    await box(page, 'Which question it changes').selectOption({ label: 'Tell us more' });
    await box(page, 'Which question it goes by').selectOption({ label: 'What do you need?' });
    await expect(rule(page).locator('.ff-rule-miss')).toHaveText('This rule isn’t finished, so it does nothing yet. Still to pick: the answer it waits for.');
    await box(page, 'The answer it waits for').fill('Website');
    await box(page, 'The answer it waits for').press('Tab');
    await expect(rule(page).locator('.ff-rule-miss')).toBeHidden();
    const whole = [{ when: { field: 'service', op: 'equals', value: 'Website' }, then: { action: 'hide', target: 'other' } }];
    await expect.poll(() => kept(puts), { timeout: 8000 }).toEqual(whole);
    // the form as the site draws it, from what was saved
    const def = normalizeFormDefinition({ ...FORM(), rules: kept(puts) });
    expect(def.ok && def.form.rules).toEqual(whole);
    const html = renderForm((def as { form: Parameters<typeof renderForm>[0] }).form, { esc, attr, safeHref } as never);
    await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><head><title>x</title></head><body>${html}</body></html>` }));
    await page.goto('/zz-site/');
    const more = page.locator('[data-field="other"]');
    await expect(more).toBeVisible();
    await page.locator('[name="service"]').selectOption('Website');
    await expect(more).toBeHidden();
    await page.locator('[name="service"]').selectOption('Logo');
    await expect(more).toBeVisible();
  });

  test('a rule kept broken says what is missing from it, stays as it was, and is whole once that is picked', async ({ page }) => {
    test.slow();   // two accessibility scans, light and dark: on GitHub's phone this ran past 30 seconds once
    const broken: Rule[] = [{ when: { value: 'Website' }, then: { target: 'other' } }, { when: { field: 'gone', op: 'notEmpty' }, then: { action: 'hide' } }, { when: { field: 'service', op: 'isEmpty' }, then: { action: 'show', target: 'other' } }];
    const puts = await open(page, broken);
    const miss = (n: number) => rule(page, n).locator('.ff-rule-miss');
    await expect(miss(0)).toHaveText('This rule isn’t finished, so it does nothing yet. Still to pick: which question it goes by, how to compare the answer and what it does.');
    await expect(miss(1)).toHaveText('This rule isn’t finished, so it does nothing yet. Still to pick: which question it goes by and which question it changes.');   // its question was taken off the form
    await expect(miss(2)).toBeHidden();
    // nothing on screen stands in for what isn't there
    await expect(box(page, 'Which question it goes by')).toHaveValue('');
    await expect(box(page, 'What it does')).toHaveValue('');
    await expect(box(page, 'Which question it changes')).toHaveValue('other');
    expect(await page.evaluate(() => (0, eval)('JSON.stringify(FORMS_WORK[0].rules)'))).toBe(JSON.stringify(broken));   // opening it repairs nothing by itself
    expect(puts.length).toBe(0);
    await box(page, 'Which question it goes by').selectOption('service');
    await box(page, 'What it does').selectOption('hide');
    await expect(miss(0)).toHaveText('This rule isn’t finished, so it does nothing yet. Still to pick: how to compare the answer.');
    await box(page, 'How to compare the answer').selectOption('equals');
    await expect.poll(() => kept(puts)[0], { timeout: 8000 }).toEqual({ when: { value: 'Website', field: 'service', op: 'equals' }, then: { target: 'other', action: 'hide' } });
    expect(kept(puts).slice(1)).toEqual(broken.slice(1));   // the other two are left alone
    // last: on an iPhone, Safari reads the card as hidden after a colour scheme change until it paints, so nothing is pressed after it
    // the scans run on the computer: after a colour scheme change the iPhone's Safari in the test stops drawing the page
    if (!touchScreen()) for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await animationsDone(page);
      expect((await new AxeBuilder({ page }).include('#formsCard .ff-rule').analyze()).violations.map((v) => v.id), scheme).toEqual([]);
    }
  });
});
