import { test, expect, Locator, Page, Route } from '@playwright/test';
import { senderTag, signupForm, bookingScript, withBookingData, BOOKING_FILES } from '../../supabase/functions/presence/lib/site_send';
import { injectBubble } from '../../supabase/functions/presence/lib/message_bubble';
import { renderForm } from '../../supabase/functions/presence/lib/forms';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown';
import { pinClock } from './helpers/clock';

// Builder item 1183: a website's form didn't say what was wrong. With the wrong box off the screen the page glided to
// it, which closed the browser's own note on the way, so the cursor stood in a box with no words. Now the reason stands
// under the box, tied to it, in every kind of form a published page can have, and the first wrong one is in view. The
// forms, the sender and the booking script here are the very ones a publish puts on a page.
const SITE = 'https://shop.example', EP = 'https://db.example.supabase.co/functions/v1/presence/forms/5e000000-0000-4000-8000-000000001183/submit';
const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000001183';
const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
// every template's page glides when it moves (scroll-behavior) and keeps its header at the top
const GLIDE = 'html{scroll-behavior:smooth}body{margin:0;font:16px/1.5 system-ui}header{position:sticky;top:0;height:64px;background:#eee;z-index:5}main{padding:0 16px}.above{height:1500px}.card{max-width:560px}label{font-weight:600}input:not([type=checkbox]):not([type=radio]),textarea,select{display:block;width:100%;box-sizing:border-box;padding:10px}.hp{position:absolute;left:-9999px}.nl-row{display:flex;flex-wrap:wrap;gap:8px}.nl-row .nl-label{flex:1 0 100%}.nl-row input{flex:1 1 180px;width:auto}';
// the Contact page's form, as lib/template_kit.ts draws it
const CONTACT = `<form method="post" action="${EP}" class="card presence-form" data-one-of="email phone"><h2>Send us a message</h2>
<input type="hidden" name="form_kind" value="contact"><input type="hidden" name="source_page" value="/contact/">
<p class="hp" aria-hidden="true"><label for="f-hp">Leave this field empty</label><input id="f-hp" name="_hp" tabindex="-1" autocomplete="off"></p>
<p><label for="f-name">Your name</label><input id="f-name" name="name" required maxlength="120"></p>
<p class="f-one" id="f-one">Leave an email or a phone number, so we can reply.</p>
<p><label for="f-email">Email</label><input id="f-email" type="email" name="email" maxlength="254" aria-describedby="f-one"></p>
<p><label for="f-phone">Phone</label><input id="f-phone" type="tel" name="phone" maxlength="40" aria-describedby="f-one"></p>
<p><label for="f-msg">Message</label><textarea id="f-msg" name="message" required maxlength="2000" rows="14"></textarea></p>
<p>Please don’t include sensitive information.</p><button class="btn" type="submit">Send</button></form>`;
const doc = (body: string, tail = senderTag(EP)) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Contact</title><style>${GLIDE}</style></head><body data-reach-tel="(555) 010-0142"><header>Copper Line</header><main id="main"><h1>Contact</h1><p class="above">About us</p>${body}<p class="above">More</p></main>${tail}</body></html>`;

let sent: string[] = [];
async function open(page: Page, html: string, reply: { status: number; body: unknown } = { status: 200, body: { data: { ok: true, message: 'Thank you, your message was sent.' } } }) {
  sent = [];
  await page.route(EP.replace(/\/submit$/, '/ticket'), (r) => answer(r, 200, { data: { ticket: '1800000000.' + 'a'.repeat(32), wait_s: 3 } }));
  await page.route(EP, (r) => { sent.push(r.request().postData() || ''); return answer(r, reply.status, reply.body); });
  await page.route(`${SITE}/**`, (r) => { const js = BOOKING_FILES[new URL(r.request().url()).pathname]; return js ? r.fulfill({ status: 200, contentType: 'text/javascript', body: js }) : r.fulfill({ status: 200, contentType: 'text/html', body: html }); });
  await page.goto(`${SITE}/contact/`);
}
/** The words tied to a box: what a screen reader says after its name. */
const reason = (box: Locator) => box.evaluate((e) => (e.getAttribute('aria-describedby') || '').split(' ').map((id) => document.getElementById(id)?.textContent || '').filter(Boolean).pop() || '');
async function says(box: Locator, words?: string | RegExp) {
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  const why = await reason(box), own = await box.evaluate((e: HTMLInputElement) => e.validationMessage);
  if (words) expect(why).toMatch(words); else { expect(why).not.toBe(''); expect(why).toBe(own); }   // in the visitor's own language, as the browser words it
  await expect(box.page().getByText(why, { exact: true }).last()).toBeVisible();
}
const free = async (box: Locator) => expect(box).not.toHaveAttribute('aria-invalid', 'true');

test.describe('a website’s form says what is wrong, under the box (item 1183)', () => {
  test('the Contact form: every wrong box says why, and the first is in view with its words though the page glides @layout', async ({ page }) => {
    await open(page, doc(CONTACT.replace('rows="14"', 'style="height:120vh"')));   // higher than any screen
    const name = page.getByLabel('Your name'), email = page.getByLabel('Email'), msg = page.getByLabel('Message'), send = page.getByRole('button', { name: 'Send' });
    await send.scrollIntoViewIfNeeded();
    await expect(name).not.toBeInViewport();   // the case that said nothing
    await send.click();
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#f-name + .ps-why')).toBeInViewport({ ratio: 1 });
    // not behind the header that stays, once the page has come to rest
    await expect.poll(async () => { const [box, head] = [(await name.boundingBox())!, (await page.locator('header').boundingBox())!]; return box.y >= head.y + head.height; }).toBe(true);
    await says(name); await says(msg);
    await says(email, 'Leave an email or a phone number, so we can reply.');
    expect(await email.getAttribute('aria-describedby')).toMatch(/^f-one ps-why-\d+$/);   // the form's own line is still read with the box
    await expect(page.locator('.ps-why')).toHaveCount(3);
    expect(sent).toHaveLength(0);

    // each reason goes as its box is put right, and no sooner
    await name.fill('Sam');
    await free(name);
    await says(email, 'Leave an email or a phone number, so we can reply.');   // still true: an answer elsewhere doesn't take it away
    await email.pressSequentially('sam');
    await free(email);   // there is something now, so those words would be untrue
    await send.click();
    await says(email);   // an email that isn't one yet, in the browser's words
    await expect(page.locator('.ps-why')).toHaveCount(2);
    await email.pressSequentially('@customer.example');
    await free(email);
    expect(await email.getAttribute('aria-describedby')).toBe('f-one');
    await msg.fill('Do you fix gutters?');
    await expect(page.locator('.ps-why')).toHaveCount(0);
    await send.click();
    await expect(page.getByRole('status')).toContainText('your message was sent', { timeout: 10_000 });
    expect(sent).toHaveLength(1);
  });

  test('the page goes to the first wrong box at once: on some pages Safari drops a glide and stays where it was @layout', async ({ page }) => {
    await open(page, doc(CONTACT.replace('rows="14"', 'style="height:120vh"')));
    const there = await page.getByRole('button', { name: 'Send' }).evaluate((b: HTMLElement) => {
      b.scrollIntoView({ behavior: 'instant' }); b.click();
      const box = () => document.getElementById('f-name')!.getBoundingClientRect(), before = box().bottom;
      return new Promise<boolean[]>((done) => setTimeout(() => done([before < 0, box().top > 64 && box().bottom < innerHeight]), 0));   // after the sender's own turn, before any glide could get there
    });
    expect(there, 'the box was above the screen, and is in view').toEqual([true, true]);
  });

  test('the words stand clear of the bar a site can keep at the foot of a phone @layout', async ({ page }) => {
    await open(page, doc(CONTACT + '<nav class="bar" style="position:fixed;inset:auto 0 0;height:64px;background:#fff;z-index:60">Call</nav>'));
    const email = page.getByLabel('Email');
    await page.getByLabel('Your name').fill('Sam'); await page.getByLabel('Message').fill('Do you fix gutters?');
    await email.focus();
    await email.evaluate((e) => { document.documentElement.style.scrollBehavior = 'auto'; scrollBy(0, e.getBoundingClientRect().bottom - innerHeight + 76); });   // the box just above the bar
    await page.keyboard.press('Enter');
    await says(email, 'Leave an email or a phone number, so we can reply.');
    await expect.poll(async () => { const [why, bar] = [(await page.locator('#f-email + .ps-why').boundingBox())!, (await page.locator('.bar').boundingBox())!]; return why.y + why.height <= bar.y; }).toBe(true);
  });

  test('a phone answers for the email; the server’s own reason stands under the box it is about', async ({ page }) => {
    await open(page, doc(CONTACT), { status: 400, body: { error: 'empty', field: 'message', message: 'Add a short message.' } });
    await page.getByLabel('Your name').fill('Sam');
    await page.getByLabel('Message').fill('.');
    await page.getByLabel('Message').press('Tab');
    await page.getByRole('button', { name: 'Send' }).click();
    await says(page.getByLabel('Email'), /^Leave an email or a phone number/);
    await expect(page.getByLabel('Email')).toBeFocused();
    await page.getByLabel('Phone').fill('555 0100');
    await free(page.getByLabel('Email'));
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('#f-msg + .ps-why')).toHaveText('Add a short message.', { timeout: 10_000 });
    await expect(page.getByLabel('Message')).toBeFocused();
    await expect(page.locator('.ps-note')).toHaveText('');   // said once
    await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  test('a form of the owner’s: every kind of question says why, once, where it is asked @layout', async ({ page }) => {
    const form = renderForm({ type: 'form', id: 'all', title: 'Ask us', kind: 'quote', confirmation_text: '', rules: [], fields: [
      { key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true },
      { key: 'service', label: 'What do you need?', type: 'select', required: true, choices: ['A repair', 'Something else'] },
      { key: 'when', label: 'When?', type: 'radio', required: true, choices: ['This week', 'Next week', 'Later'], help: 'Our best guess is fine.' },
      { key: 'stars', label: 'How did we do?', type: 'rating', required: true, max: 5 }, { key: 'day', label: 'Which day?', type: 'date', required: true },
      { key: 'rooms', label: 'How many rooms?', type: 'number', required: true, min: 1, max: 9 }, { key: 'photos', label: 'Photos', type: 'file', required: true },
      { key: 'details', label: 'Tell us more', type: 'textarea', required: true }, { key: 'yes', label: 'You may call me back.', type: 'consent', required: true },
    ] } as never, { esc, attr, safeHref, formEndpoint: EP });
    await open(page, doc(form));
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.ps-why')).toHaveCount(10);   // one each, however many boxes a question has
    await expect(page.getByLabel('Your name')).toBeFocused();
    for (const n of ['Your name', 'Email', 'What do you need?', 'Which day?', 'How many rooms?', 'Photos', 'Tell us more', 'You may call me back.']) await says(page.getByLabel(n));
    await says(page.getByRole('radio', { name: 'This week' })); await says(page.getByRole('radio', { name: '1 star', exact: true }));
    // under its own question: inside it, below the box (or below the question's words where it has several boxes)
    const off = await page.evaluate(() => [...document.querySelectorAll('[data-field]')].filter((w) => {
      const s = w.querySelector('.ps-why'), top = w.querySelector('legend') || w.querySelector('label') || w; if (!s) return true;
      const [r, t, q] = [s, top, w].map((x) => x.getBoundingClientRect()); return !(r.top >= t.bottom - 1 && r.left >= q.left - 1 && r.right <= q.right + 1 && r.height > 10);
    }).map((w) => w.getAttribute('data-field')));
    expect(off).toEqual([]);
    await page.getByRole('radio', { name: 'Later' }).check();
    await free(page.getByRole('radio', { name: 'This week' }));   // any answer to the question will do
    await page.getByLabel('How many rooms?').fill('12');
    await page.getByRole('button', { name: 'Send' }).click();
    await says(page.getByLabel('How many rooms?'));   // the browser's own words for "at most 9"
    expect(sent).toHaveLength(0);
  });

  test('a form in steps says it on the step, and Next waits', async ({ page }) => {
    const form = renderForm({ type: 'form', id: 'steps', title: 'Ask us', kind: 'quote', confirmation_text: '', rules: [], fields: [
      { key: 'name', label: 'Your name', type: 'text', required: true, step: 1 }, { key: 'email', label: 'Email', type: 'email', required: true, step: 1 }, { key: 'details', label: 'Tell us more', type: 'textarea', required: true, step: 2 },
    ] } as never, { esc, attr, safeHref, formEndpoint: EP });
    await open(page, doc(form));
    // Enter in a box sends the whole form in some browsers, with the step nobody has reached yet
    await page.locator('form').evaluate((f: HTMLFormElement) => f.requestSubmit());
    await says(page.getByLabel('Your name')); await says(page.getByLabel('Email'));
    await expect(page.locator('.ps-why')).toHaveCount(2);   // nothing about a question nobody has seen
    await page.getByLabel('Your name').fill('A'); await page.getByLabel('Email').fill('ana@customer.example');
    await expect(page.locator('.ps-why')).toHaveCount(0);
    await page.getByLabel('Your name').fill(''); await page.getByLabel('Email').fill('');
    await page.getByRole('button', { name: 'Next' }).click();
    await says(page.getByLabel('Your name')); await says(page.getByLabel('Email'));
    await expect(page.getByLabel('Your name')).toBeFocused();
    await expect(page.locator('.ff-progress')).toHaveText('Step 1 of 2');
    await page.getByLabel('Your name').fill('Ana'); await page.getByLabel('Email').fill('ana@customer.example');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('.ff-progress')).toHaveText('Step 2 of 2');
    await free(page.getByLabel('Tell us more'));   // nobody is told off for a box they haven't reached
    await page.getByRole('button', { name: 'Send' }).click();
    await says(page.getByLabel('Tell us more'));
  });

  test('Join our list: the reason under the row, and under the yes @layout', async ({ page }) => {
    await open(page, doc(signupForm('nl', EP, 'Sign up')));
    const row = page.locator('.nl-row'), before = (await row.boundingBox())!.height;
    await page.getByRole('button', { name: 'Sign up' }).click();
    await says(page.getByLabel('Your email')); await says(page.getByRole('checkbox'));
    const at = (await row.boundingBox())!, yes = (await page.locator('label', { has: page.getByRole('checkbox') }).boundingBox())!, [first, second] = await Promise.all([0, 1].map(async (n) => (await page.locator('.ps-why').nth(n).boundingBox())!));
    expect(at.height).toBe(before);   // the box and its button stay where they were
    expect([first.y >= at.y + at.height - 1, second.y >= yes.y + yes.height - 1]).toEqual([true, true]);
    await page.getByLabel('Your email').fill('sam@customer.example'); await page.getByRole('checkbox').check();
    await expect(page.locator('.ps-why')).toHaveCount(0);
  });

  test('the Message us button’s form says it too, in its dialog', async ({ page }) => {
    const files = injectBubble({ 'about/index.html': doc('', '') }, { settings: { message_bubble: { on: true }, industry: 'florist' } }, { formEndpoint: EP });
    await open(page, String(files['about/index.html']));
    const js = Object.keys(files).find((k) => k.endsWith('.js'))!;
    await page.route(`${SITE}/${js}`, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: String(files[js]) }));
    await page.getByRole('link', { name: 'Message us' }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('button', { name: 'Send' }).click();
    for (const n of ['Your name', 'Email or phone', 'Message']) await says(d.getByLabel(n));
    await expect(d.getByLabel('Your name')).toBeFocused();
  });

  test('a booking: a name, where to come and a way to reach them, each said under its box @layout', async ({ page }) => {
    await pinClock(page, '2026-11-30T18:00:00Z', { ticking: true });
    const offer = { enabled: true, intro: 'Pick a service, then a time.', timezone: 'America/Los_Angeles', max_days_ahead: 60, goes_out: true, types: [{ id: 't1', name: 'Yard check-up visit', duration_min: 60, price_text: '$65', description: '' }] };
    const booked: unknown[] = [];
    await page.route(`${BK}/**`, (r) => {
      const last = new URL(r.request().url()).pathname.split('/').pop();
      return answer(r, 200, { data: last === 'ticket' ? { ticket: '1.abc', wait_s: 0 } : last === 'types' ? offer : last === 'days' ? { today: '2026-11-30', open: ['2026-11-30'], next: '2026-11-30T15:00', last: '2027-01-28' } : { slots: ['2026-11-30T15:00'] } });
    });
    await page.route(BK, (r) => { booked.push(r.request().postDataJSON()); return answer(r, 200, { data: { ok: true, status: 'confirmed', message: 'You’re booked.' } }); });
    await open(page, withBookingData(doc(`<section><h2>Choose a time</h2><div class="booking-widget" data-book="${BK}"><p class="bk-intro">Pick a service, then a time.</p><div class="bk-stage" aria-live="polite"></div></div></section>`, bookingScript()), offer));
    await page.locator('.booking-widget').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: /Yard check-up visit/ }).click();
    await page.locator('.bk-next-btn').click();
    await page.getByRole('button', { name: '3:00 PM' }).click();
    const name = page.getByLabel('Your name'), where = page.getByLabel('Address for the visit'), email = page.getByLabel('Email'), go = page.getByRole('button', { name: 'Confirm booking' });
    await go.click();
    await says(name, 'Please add your name.'); await says(where, 'Please add the address for the visit.'); await says(email, 'Leave an email or a phone number, so we can confirm.');
    await expect(name).toBeFocused();
    expect(booked).toHaveLength(0);
    await name.fill('Dana'); await where.fill('12 Elm St, Burbank'); await email.fill('dana@');
    await free(email);   // there is something now, so "leave an email" would be untrue
    await go.click();
    await says(email);
    await expect(page.locator('.bk-why')).toHaveCount(1);
    await email.fill(''); await page.getByLabel('Phone').fill('555 0100');
    await expect(page.locator('.bk-why')).toHaveCount(0);
    await go.click();
    await expect(page.locator('.bk-done')).toContainText('You’re booked.', { timeout: 10_000 });
    expect(booked).toHaveLength(1);
  });

  test('with scripts off the browser still checks the Contact form itself', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false }), page = await ctx.newPage();
    await page.setContent(doc(CONTACT));
    await expect(page.locator('form')).not.toHaveAttribute('novalidate', /.*/);
    await ctx.close();
  });
});
