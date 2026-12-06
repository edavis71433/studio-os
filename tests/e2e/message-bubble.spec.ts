import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { injectBubble } from '../../supabase/functions/presence/lib/message_bubble';
import { senderTag } from '../../supabase/functions/presence/lib/site_send';
import { applyPhoneBar } from '../../supabase/functions/presence/lib/phone_bar';
import { HEALTH_LINE, FORM_PRIVACY_LINE } from '../../supabase/functions/presence/lib/health_practice';

// Builder item 514: a small "Message us" button on a client's site opens a short form that lands
// in the Inbox; never a live chat. Item 555: a health practice's asks for a call back. Driven
// through the very button, file and sender a publish puts on the site (lib/message_bubble.ts).
const SITE = 'https://shop.example';
const FN = 'https://db.example.supabase.co/functions/v1/presence';
const SID = '51400000-0000-4000-8000-000000000001';
const EP = `${FN}/forms/${SID}/submit`;
const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
const DETAILS = { identity: { phone: '(555) 010-0144', email: 'hello@shop.example' }, locations: [{ address_line1: '12 Olive Ave', city: 'Burbank', region: 'CA', postal_code: '91502', phone: '(555) 010-0144' }] };

// A page as a publish draws it: the business's words, a footer, optionally its own form and the phone bar.
function site(opts: { health?: boolean; ownForm?: boolean; phoneBar?: boolean; label?: string } = {}) {
  const form = opts.ownForm ? `<form method="post" action="${EP}" class="card"><input type="hidden" name="form_kind" value="contact"><input type="hidden" name="source_page" value="/about/"><p><label for="f-name">Your name</label><input id="f-name" name="name"></p><button class="btn" type="submit">Send</button></form>` : '';
  const page = (title: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>:root{--accent:#2f5d8a}body{margin:0;font-family:system-ui}main{padding:16px}.btn{background:#2f5d8a;color:#fff;border:0;padding:10px 16px;border-radius:8px}</style></head>
<body><main id="main"><h1>${title}</h1><p style="height:1600px">About the business.</p>${form}</main><footer class="site"><p>The footer</p></footer></body></html>`;
  let files: Record<string, string | Uint8Array> = { 'about/index.html': page('About us'), 'contact/index.html': page('Contact') };
  if (opts.phoneBar) files = applyPhoneBar(files, 'light', DETAILS, '#2f5d8a');
  files = injectBubble(files, { settings: { message_bubble: { on: true, ...(opts.label ? { label: opts.label } : {}) }, industry: opts.health ? 'dental' : 'florist' } }, { formEndpoint: EP });
  // the page's own sender comes with a form of its own (lib/site_send.ts injectSender)
  if (opts.ownForm) files['about/index.html'] = String(files['about/index.html']).replace('</body>', `${senderTag(EP)}</body>`);
  return files;
}
async function open(page: Page, files: Record<string, string | Uint8Array>, path = '/about/', opts: { noFile?: boolean } = {}) {
  await page.route(`${FN}/forms/${SID}/ticket`, (route) => answer(route, 200, { data: { ticket: `1800000000.${'a'.repeat(32)}`, wait_s: 3 } }));
  await page.route(`${SITE}/**`, (route) => {
    const p = new URL(route.request().url()).pathname.replace(/^\//, '');
    const key = p.endsWith('/') || p === '' ? `${p}index.html` : p;
    if (key.startsWith('assets/') && opts.noFile) return route.fulfill({ status: 404, body: 'not found' });
    const body = files[key];
    if (body === undefined) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: key.endsWith('.js') ? 'text/javascript' : 'text/html', body: String(body) });
  });
  await page.goto(`${SITE}${path}`);
}
const button = (page: Page, name = 'Message us') => page.getByRole('link', { name });
const dialog = (page: Page, name = 'Message us') => page.getByRole('dialog', { name });

test.describe('the “Message us” button on a client’s site', () => {
  test('it opens a short form, and what’s sent lands as a message from the page it was on', async ({ page }) => {
    const sent: Record<string, string>[] = [];
    await page.route(EP, async (route) => {
      const fd = route.request().postData() || '';
      sent.push(Object.fromEntries([...fd.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)/g)].map((m) => [m[1], m[2]])));
      return answer(route, 200, { data: { ok: true, message: 'Thank you, your message was sent. We’ll get back to you soon.' } });
    });
    await open(page, site());
    await expect(button(page)).toBeVisible();
    await button(page).click();
    const d = dialog(page);
    await expect(d).toBeVisible();
    await expect(d).toContainText('Send a short message and we’ll get back to you.');
    await expect(d).toContainText(FORM_PRIVACY_LINE);
    await expect(d.getByLabel('Your name')).toBeFocused();
    await d.getByLabel('Your name').fill('Sam Rivera');
    await d.getByLabel('Email or phone').fill('sam@customer.example');
    await d.getByLabel('Message').fill('Do you deliver on Sundays?');
    await d.getByRole('button', { name: 'Send' }).click();
    await expect(d.getByRole('status')).toHaveText('Thank you, your message was sent. We’ll get back to you soon.', { timeout: 10_000 });
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ form_kind: 'contact', source_page: '/about/', name: 'Sam Rivera', contact: 'sam@customer.example', message: 'Do you deliver on Sundays?' });
    expect(sent[0].form_id).toBeUndefined();
    expect(sent[0]._tk).toBeTruthy();   // the time ticket every form on the site sends with
  });

  test('a name with nothing else isn’t sent: the box that’s missing is pointed out', async ({ page }) => {
    let posts = 0;
    await page.route(EP, (route) => { posts++; return answer(route, 200, { data: { ok: true } }); });
    await open(page, site());
    await button(page).click();
    const d = dialog(page);
    await d.getByLabel('Your name').fill('Sam');
    await d.getByRole('button', { name: 'Send' }).click();
    await expect(d.getByLabel('Email or phone')).toBeFocused();
    expect(posts).toBe(0);
  });

  test('Escape closes it and the button has the focus again; it opens again as it was', async ({ page }) => {
    await open(page, site());
    await button(page).click();
    await dialog(page).getByLabel('Your name').fill('Sam');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(button(page)).toBeFocused();
    await button(page).click();
    await expect(dialog(page).getByLabel('Your name')).toHaveValue('Sam');
    await expect(page.locator('script[src*="message-us-"]')).toHaveCount(1);   // the file is fetched once
  });

  test('on a page with a form of its own, the page’s sender sends it, once', async ({ page }) => {
    let posts = 0;
    await page.route(EP, (route) => { posts++; return answer(route, 200, { data: { ok: true, message: 'Thank you, your message was sent.' } }); });
    await open(page, site({ ownForm: true }));
    await button(page).click();
    const d = dialog(page);
    await d.getByLabel('Your name').fill('Sam');
    await d.getByLabel('Email or phone').fill('555 0100');
    await d.getByLabel('Message').fill('Hello');
    await d.getByRole('button', { name: 'Send' }).click();
    await expect(d.getByRole('status')).toHaveText('Thank you, your message was sent.', { timeout: 10_000 });
    await page.waitForTimeout(300);
    expect(posts).toBe(1);
  });

  test('a health practice’s button asks for a call back, with no medical details and no box to type in', async ({ page }) => {
    const sent: Record<string, string>[] = [];
    await page.route(EP, async (route) => {
      const fd = route.request().postData() || '';
      sent.push(Object.fromEntries([...fd.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)/g)].map((m) => [m[1], m[2]])));
      return answer(route, 200, { data: { ok: true, message: 'Thank you. We’ll call you back soon.' } });
    });
    await open(page, site({ health: true }));
    await button(page).click();
    const d = dialog(page, 'Request a call back');
    await expect(d).toBeVisible();
    await expect(d).toContainText(HEALTH_LINE);
    await expect(d.locator('textarea')).toHaveCount(0);
    await d.getByLabel('Your name').fill('Sam Rivera');
    await d.getByLabel('Phone').fill('(555) 010-0142');
    await d.getByLabel('Afternoon').check();
    await d.getByRole('button', { name: 'Call me back' }).click();
    await expect(d.getByRole('status')).toHaveText('Thank you. We’ll call you back soon.', { timeout: 10_000 });
    expect(sent[0]).toMatchObject({ form_id: 'call_back', form_kind: 'contact', name: 'Sam Rivera', phone: '(555) 010-0142', best_time: 'Afternoon' });
  });

  test('the Contact page has no button: its own form is there', async ({ page }) => {
    await open(page, site(), '/contact/');
    await expect(page.locator('#mu-b')).toHaveCount(0);
  });

  test('when its file can’t be had, the button goes to the Contact page', async ({ page }) => {
    await open(page, site(), '/about/', { noFile: true });
    await button(page).click();
    await expect(page).toHaveURL(`${SITE}/contact/`);
  });

  test('@layout it sits in the bottom corner, above the phone bar, and covers none of it', async ({ page }) => {
    await open(page, site({ phoneBar: true, label: 'Ask a question' }));
    const b = await button(page, 'Ask a question').boundingBox();
    const vp = page.viewportSize()!;
    expect(b).not.toBeNull();
    expect(b!.x + b!.width).toBeLessThanOrEqual(vp.width - 8);   // inside the screen, in the right-hand corner
    expect(b!.x).toBeGreaterThan(vp.width / 2 - 40);
    expect(b!.height).toBeGreaterThanOrEqual(44);                 // a finger's size
    const bar = page.locator('.dds-phonebar');
    if (vp.width <= 720) {   // the phone bar shows on a screen up to 720px wide (lib/phone_bar.ts)
      const r = await bar.boundingBox();
      expect(r).not.toBeNull();
      expect(b!.y + b!.height).toBeLessThanOrEqual(r!.y);          // above the bar, not over it
    } else {
      await expect(bar).toBeHidden();                              // a wider screen has no bar, so nothing lifts it
      expect(vp.height - (b!.y + b!.height)).toBeLessThanOrEqual(24);
    }
  });
});

// The editor: the button's card under the pop-up's (the Updates view), off until switched on
const API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
};
async function editor(page: Page, extra: Record<string, unknown> = {}) {
  let settings: Record<string, unknown> = { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [], popup: null, message_bubble: null, ...extra };
  await installApp(page, { api: { ...API, '/settings': { data: settings } } });
  const puts: any[] = [];
  await page.route('**/functions/v1/presence/settings', (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON(); puts.push(body); settings = { ...settings, ...body };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
  });
  await page.goto('/presence.html#updates');
  return puts;
}
test.describe('the “Message us” button’s card in the editor', () => {
  test('off until switched on; each change saves itself, and off saves nothing on', async ({ page }) => {
    const puts = await editor(page);
    const card = page.locator('#muCard');
    await expect(card).toBeVisible();
    await expect(card).toContainText('It’s not a live chat.');
    const on = card.getByLabel('Show a “Message us” button on your website');
    await expect(on).not.toBeChecked();
    await expect(card.locator('#mu-body')).toBeHidden();
    await on.check();
    await expect(card.locator('#mu-body')).toBeVisible();
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toEqual({ message_bubble: { on: true, label: 'Message us' } });
    await card.getByLabel('The button says').selectOption('Ask a question');
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]).toEqual({ message_bubble: { on: true, label: 'Ask a question' } });
    await on.uncheck();
    await expect.poll(() => puts.length).toBe(3);
    expect(puts[2]).toEqual({ message_bubble: null });
  });

  test('switched on before, it shows on with its words; a health practice’s says it asks for a call back', async ({ page }) => {
    await editor(page, { message_bubble: { on: true, label: 'Get in touch' }, health_practice: true });
    const card = page.locator('#muCard');
    await expect(card.getByLabel('Show a “Message us” button on your website')).toBeChecked();
    await expect(card.getByLabel('The button says')).toHaveValue('Get in touch');
    await expect(card).toContainText('a short form asking for a call back');
    await expect(card).toContainText('it asks for no medical details');
  });
});
