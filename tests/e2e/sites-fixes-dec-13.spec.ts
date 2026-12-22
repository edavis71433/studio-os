import { test, expect, Route, Page } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { applyMotion } from '../../supabase/functions/presence/lib/site_motion';
import { bookingScript, BOOKING_FILES, withBookingData, senderTag } from '../../supabase/functions/presence/lib/site_send';
import { renderForm } from '../../supabase/functions/presence/lib/forms';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown';
import { capAtTwice, veiledSizes } from '../../supabase/functions/presence/lib/photo_files';
import { pinClock } from './helpers/clock';

// Round eight, sites-fixes-dec-13: faults the sixth full review (Dec 13 2026) found on published
// sites, each pressed for real in a browser. The pages are drawn from the same parts the renderer
// uses, served at a made-up address.

const PHONE = { width: 390, height: 664 };

async function serveAt(page: Page, html: string, extra: Record<string, { type: string; body: string }> = {}) {
  await page.route('**/zz-site/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  for (const [glob, file] of Object.entries(extra)) await page.route(glob, (route: Route) => route.fulfill({ status: 200, contentType: file.type, body: file.body }));
  await page.goto('/zz-site/');
}

// ── Review 02 #1: with a motion style on, a section taller than ten screens never appeared ──
// A section below the first screen waits, then rises when it is reached. It used to rise once a
// tenth of it was in view, which a section taller than ten screens can never have: the visitor
// scrolled through a long blank gap. Now any part of it on screen brings it in.
test.describe('motion: a very long section still comes in (review 02 #1)', () => {
  const sec = (h: number, label: string, id = '') => `<section class="block"${id ? ` id="${id}"` : ''}><div class="wrap" style="height:${h}px"><h2>${label}</h2></div></section>`;
  const page = (tall: number) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}.block{padding:40px 0}</style></head><body><main id="main">${sec(900, 'Welcome')}${sec(500, 'Services')}${sec(tall, 'Our policies', 'tall')}${sec(400, 'Contact', 'last')}</main><footer><p>© Copper Line Plumbing</p></footer></body></html>`;

  for (const motion of ['gentle', 'slide'] as const) {
    test(`${motion}: a section of 9,000 and 20,000 px shows when the visitor reaches it @layout`, async ({ page: p }) => {
      for (const tall of [9000, 20000]) {
        const html = applyMotion({ 'index.html': page(tall) }, motion)['index.html'] as string;
        await p.unroute('**/zz-site/**');
        if (p.viewportSize()!.width > 720) await p.setViewportSize(PHONE);
        await serveAt(p, html);
        await expect.poll(() => p.locator('#tall.dds-rise').count(), `${tall}px: the tall section waits below the fold`).toBe(1);
        // the visitor scrolls until the tall section fills the screen, well short of a tenth of it
        await p.evaluate(() => { const t = document.getElementById('tall')!; window.scrollTo(0, t.getBoundingClientRect().top + window.scrollY + 1500); });
        await expect.poll(() => p.locator('#tall').evaluate((n) => n.classList.contains('dds-up')), `${tall}px: the section came in once it filled the screen`).toBe(true);
        await expect.poll(() => p.locator('#tall').evaluate((n) => getComputedStyle(n).opacity), { message: `${tall}px: its words can be read`, timeout: 5000 }).toBe('1');
        // the short last section still comes in when the visitor reaches the end of the page
        await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await expect.poll(() => p.locator('#last').evaluate((n) => !n.classList.contains('dds-rise') || n.classList.contains('dds-up')), `${tall}px: the last section came in at the end of the page`).toBe(true);
      }
    });
  }
});

// ── Review 11 #1: a visitor's first press of Confirm booking failed, and nothing reached the server ──
// The live booking was the one request on the page a browser checks with the host first (a preflight,
// because it went as JSON). When the host failed that check once, the browser never sent the booking:
// "Your booking didn't go through", while the second press, 20 seconds later, booked. Reproduced with a
// stand-in host that fails its first check. The booking now goes as plain text (no check), and a send
// that got no answer at all is tried once more by itself.
const SITE = 'https://shop.example';
const BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000013';
const TICKET = { data: { ticket: '1800000000.' + 'a'.repeat(32), wait_s: 3 } };
const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
const preflightOk = (route: Route) => route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, accept', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
const DAY_AHEAD = '2026-12-15';
const BOOK_TYPES = { data: { enabled: true, intro: '', timezone: 'UTC', today: '2026-12-13', max_days_ahead: 60, types: [{ id: '7e000000-0000-4000-8000-000000000013', name: 'Classic cut', duration_min: 30, price_text: '$35', description: '' }] } };
const bookingPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Book</title></head>
<body data-reach-tel="(818) 555-0142"><main id="main"><h1>Book a visit</h1>${withBookingData(`<section class="block wrap block-booking"><h2>Book online</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"><p class="bk-msg">Loading available times…</p></div></div></section>`, BOOK_TYPES.data)}${bookingScript()}</main></body></html>`;

async function walkToConfirm(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('button', { name: /Classic cut/ }).click();
  await page.getByRole('button', { name: 'Tue, Dec 15 at 9:00 AM' }).click();
  await page.getByRole('button', { name: '10:00 AM' }).click();
  await page.getByLabel('Your name').fill('Test Visitor');
  await page.getByLabel('Email').fill('visitor@example.com');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
}
const DAYS_ANSWER = { data: { today: '2026-12-13', last: '2027-02-11', open: [DAY_AHEAD], next: `${DAY_AHEAD}T09:00` } };
const SLOTS_ANSWER = { data: { date: DAY_AHEAD, duration_min: 30, slots: [`${DAY_AHEAD}T09:00`, `${DAY_AHEAD}T10:00`] } };
async function toConfirm(page: Page, post: (route: Route) => unknown) {
  await pinClock(page, '2026-12-13T17:00:00Z');
  await page.route(`${BK}/ticket`, (route) => answer(route, 200, TICKET));
  await page.route(`${BK}/types`, (route) => answer(route, 200, BOOK_TYPES));
  await page.route(`${BK}/days?**`, (route) => answer(route, 200, DAYS_ANSWER));
  await page.route(`${BK}/slots?**`, (route) => answer(route, 200, SLOTS_ANSWER));
  await page.route(BK, post);
  await page.route(`${SITE}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    return BOOKING_FILES[path] ? route.fulfill({ status: 200, contentType: 'text/javascript', body: BOOKING_FILES[path] }) : route.fulfill({ status: 200, contentType: 'text/html', body: bookingPage });
  });
  await walkToConfirm(page, `${SITE}/book-a-visit/`);
}

test.describe('Confirm booking books on the first press (review 11 #1)', () => {
  // A browser's own check with the host (the preflight) can't be played by the test's stand-in routes,
  // which answer it themselves, so this one runs against two small servers on this machine: the
  // business's site and a stand-in for the booking host, which fails its first check as the live host did.
  test('a host that fails its first check can’t stop the booking: it needs none, and books on the first press', async ({ page }) => {
    const seen: string[] = [];
    let checks = 0;
    const host = http.createServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, accept', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
      const send = (status: number, body: unknown) => { res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.method === 'OPTIONS') { if (++checks === 1) { res.writeHead(503, { 'Content-Type': 'text/plain' }); res.end('worker failed to boot'); } else { res.writeHead(204, cors); res.end(); } return; }
      const path = new URL(req.url || '/', 'http://x').pathname;
      if (path.endsWith('/ticket')) return send(200, TICKET);
      if (path.endsWith('/types')) return send(200, BOOK_TYPES);
      if (path.endsWith('/days')) return send(200, DAYS_ANSWER);
      if (path.endsWith('/slots')) return send(200, SLOTS_ANSWER);
      req.resume(); req.on('end', () => send(200, { data: { ok: true, status: 'pending', message: 'Thanks — your Classic cut request for Tuesday, Dec 15 at 10:00 AM was received.' } }));
    });
    await new Promise<void>((r) => host.listen(0, '127.0.0.1', () => r()));
    const bk = `http://127.0.0.1:${(host.address() as AddressInfo).port}/functions/v1/presence/book/5e000000-0000-4000-8000-000000000013`;
    const pageHtml = bookingPage.split(BK).join(bk);
    const site = http.createServer((req, res) => {
      const path = new URL(req.url || '/', 'http://x').pathname;
      if (BOOKING_FILES[path]) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(BOOKING_FILES[path]); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(pageHtml);
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', () => r()));
    try {
      await pinClock(page, '2026-12-13T17:00:00Z');
      await walkToConfirm(page, `http://127.0.0.1:${(site.address() as AddressInfo).port}/book-a-visit/`);
      await expect(page.locator('.bk-done-msg')).toContainText('was received', { timeout: 15_000 });
      await expect(page.locator('.bk-err')).toHaveCount(0);
      expect(seen.filter((x) => x.startsWith('OPTIONS')), 'the booking is sent without a check first').toEqual([]);
      expect(seen.filter((x) => x.startsWith('POST')).length, 'and once').toBe(1);
    } finally { host.close(); site.close(); }
  });

  test('a connection that drops on the first send is tried again by itself, and books on the first press', async ({ page }) => {
    const bodies: string[] = [];
    await toConfirm(page, (route) => {
      if (route.request().method() === 'OPTIONS') return preflightOk(route);
      bodies.push(route.request().postData() || '');
      return bodies.length === 1 ? route.abort('connectionreset') : answer(route, 200, { data: { ok: true, status: 'confirmed', message: 'You’re booked for Classic cut — Tuesday, Dec 15 at 10:00 AM.' } });
    });
    await expect(page.locator('.bk-done-msg')).toHaveText('You’re booked for Classic cut — Tuesday, Dec 15 at 10:00 AM.', { timeout: 15_000 });
    expect(bodies.length, 'sent twice: once dropped, once booked').toBe(2);
    expect(JSON.parse(bodies[1]), 'the same booking both times, as the server reads it').toMatchObject({ slot_start: `${DAY_AHEAD}T10:00`, name: 'Test Visitor', email: 'visitor@example.com' });
  });
});

// ── Review L09 #1: photos sent with a form were cut off after 15 seconds ──
// One 15-second timer covered the time ticket, the wait and the whole upload, so two or three phone
// photos on an ordinary phone connection never arrived, and trying again failed the same way. Now the
// wait counts from the last bit of the upload that moved. The upload is played here by a stand-in for
// the browser's request (the page's own code drives it), on a clock the test moves.
const EP = 'https://db.example.supabase.co/functions/v1/presence/forms/5e000000-0000-4000-8000-000000000013/submit';
const photoForm = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Quote</title></head><body data-reach-tel="(818) 555-0142"><main id="main">
<form id="presence-form-quote" class="card presence-form" method="post" action="${EP}" enctype="multipart/form-data" novalidate>
<input type="hidden" name="form_id" value="quote"><p><label for="q-name">Your name</label><input id="q-name" name="name" required></p>
<p><label for="q-photos">Photos</label><input id="q-photos" type="file" name="photos" multiple accept="image/*"></p><button class="btn" type="submit">Request a quote</button></form>
</main>${senderTag(EP)}</body></html>`;
const PHOTO = { name: 'roof.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(2 * 1024 * 1024, 7) };

test.describe('photos sent with a form (review L09 #1)', () => {
  test('photos still moving after 15 seconds keep sending, say how far along they are, and arrive', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __xhrs: unknown[]; XMLHttpRequest: unknown };
      w.__xhrs = [];
      class StandIn {
        upload: Record<string, ((e?: unknown) => void) | null> = {}; status = 0; responseText = ''; sent = false;
        onload: (() => void) | null = null; onerror: (() => void) | null = null; onabort: (() => void) | null = null;
        constructor() { w.__xhrs.push(this); }
        open() {} setRequestHeader() {} send() { this.sent = true; }
        abort() { this.onabort?.(); }
        move(loaded: number, total: number) { this.upload.onprogress?.({ lengthComputable: true, loaded, total }); }
        finish(status: number, body: unknown) { this.upload.onload?.(); this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); }
      }
      w.XMLHttpRequest = StandIn;
    });
    await page.clock.install();
    await page.route(EP.replace(/\/submit$/, '/ticket'), (route) => answer(route, 200, TICKET));
    await page.route(EP, () => { /* a send by fetch: still uploading, as a phone's photos are */ });
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: photoForm }));
    await page.goto(`${SITE}/quote/`);
    await page.getByLabel('Your name').fill('Sam Rivera');
    await page.locator('#q-photos').setInputFiles([PHOTO, { ...PHOTO, name: 'gutter.jpg' }]);
    await page.getByRole('button', { name: 'Request a quote' }).click();
    await page.clock.runFor(4000);   // the time ticket settles
    const total = 2 * PHOTO.buffer.length;
    for (let k = 1; k <= 6; k++) {   // 30 seconds of a slow upload, a sixth every 5 seconds
      await page.clock.runFor(5000);
      await page.evaluate(([l, t]) => (window as unknown as { __xhrs: Array<{ move: (a: number, b: number) => void }> }).__xhrs[0]?.move(l, t), [Math.floor((total * k) / 7), total]);
      await expect(page.locator('.ps-note.is-err'), `after ${4 + 5 * k} seconds the photos are still sending`).toHaveCount(0);
    }
    await expect(page.locator('.ps-note')).toHaveText('Sending your photos… 85%');
    await page.evaluate(() => (window as unknown as { __xhrs: Array<{ finish: (s: number, b: unknown) => void }> }).__xhrs[0].finish(200, { data: { ok: true, message: 'Thanks, we got your photos.' } }));
    await expect(page.locator('.ps-sent')).toHaveText('Thanks, we got your photos.');
  });

  test('photos that stop moving for 15 seconds are told they didn’t send, with the words and photos kept', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __xhrs: unknown[]; XMLHttpRequest: unknown };
      w.__xhrs = [];
      w.XMLHttpRequest = class { upload: Record<string, unknown> = {}; constructor() { w.__xhrs.push(this); } open() {} setRequestHeader() {} send() {} abort() { (this as unknown as { onabort?: () => void }).onabort?.(); } };
    });
    await page.clock.install();
    await page.route(EP.replace(/\/submit$/, '/ticket'), (route) => answer(route, 200, TICKET));
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: photoForm }));
    await page.goto(`${SITE}/quote/`);
    await page.getByLabel('Your name').fill('Sam Rivera');
    await page.locator('#q-photos').setInputFiles([PHOTO]);
    await page.getByRole('button', { name: 'Request a quote' }).click();
    await page.clock.runFor(4000 + 15_500);
    await expect(page.locator('.ps-note.is-err')).toContainText('Your message didn’t send. What you wrote is still here');
    await expect(page.getByLabel('Your name')).toHaveValue('Sam Rivera');
    expect(await page.locator('#q-photos').evaluate((i: HTMLInputElement) => i.files?.length)).toBe(1);
  });

  test('a form with photos really sends them, by the browser’s own request', async ({ page }) => {
    let body = '';
    await page.route(EP.replace(/\/submit$/, '/ticket'), (route) => answer(route, 200, TICKET));
    await page.route(EP, (route) => {
      if (route.request().method() === 'OPTIONS') return preflightOk(route);
      body = route.request().postDataBuffer()?.toString('latin1') || '';
      return answer(route, 200, { data: { ok: true, message: 'Thanks, we got your photos.' } });
    });
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: photoForm }));
    await page.goto(`${SITE}/quote/`);
    await page.getByLabel('Your name').fill('Sam Rivera');
    await page.locator('#q-photos').setInputFiles([{ ...PHOTO, buffer: Buffer.from('small photo bytes') }]);
    await page.getByRole('button', { name: 'Request a quote' }).click();
    await expect(page.locator('.ps-sent')).toHaveText('Thanks, we got your photos.', { timeout: 10_000 });
    expect(body).toContain('filename="roof.jpg"');
    expect(body).toContain('Sam Rivera');
  });
});

// ── Review L06 #2: a form's "make it optional" and "make it required" rules stuck on the page ──
// The page's rules only ever turned a box's "required" on, so a question a rule made optional stayed
// required, and one a rule made required stayed so after the answer changed back. The page refused
// to send what the server would have taken.
const EP_FORM = 'https://db.example.supabase.co/functions/v1/presence/forms/5e000000-0000-4000-8000-000000000014/submit';
const ruleForm = renderForm({
  type: 'form', id: 'reply', title: 'Ask us', kind: 'contact', submit_label: 'Send',
  fields: [
    { key: 'name', label: 'Your name', type: 'text', required: true },
    { key: 'how', label: 'How should we reply?', type: 'radio', choices: ['Phone', 'Email'] },
    { key: 'phone', label: 'Phone', type: 'phone', required: true },
    { key: 'email', label: 'Email', type: 'email' },
    { key: 'kind', label: 'What is it about?', type: 'select', choices: ['Repair', 'Other'] },
    { key: 'details', label: 'Tell us more', type: 'textarea' },
  ],
  rules: [
    { when: { field: 'how', op: 'equals', value: 'Email' }, then: { action: 'optional', target: 'phone' } },
    { when: { field: 'kind', op: 'equals', value: 'Other' }, then: { action: 'require', target: 'details' } },
  ],
} as unknown as Parameters<typeof renderForm>[0], { esc, attr, safeHref, formEndpoint: EP_FORM });
const rulePage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ask</title></head><body><main id="main">${ruleForm}</main>${senderTag(EP_FORM)}</body></html>`;

test.describe('a form’s rules let go as well as take hold (review L06 #2)', () => {
  async function openRuleForm(page: Page) {
    const sent: string[] = [];
    await page.route(EP_FORM.replace(/\/submit$/, '/ticket'), (route) => answer(route, 200, TICKET));
    await page.route(EP_FORM, (route) => { sent.push(route.request().postData() || ''); return answer(route, 200, { data: { ok: true, message: 'Thanks, we’ll be in touch.' } }); });
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: rulePage }));
    await page.goto(`${SITE}/ask/`);
    await page.getByLabel('Your name').fill('Sam Rivera');
    return sent;
  }
  const required = (page: Page, key: string) => page.locator(`#f-reply-${key}`).evaluate((e: HTMLInputElement) => e.required);

  test('a question a rule makes optional can be left empty, and is required again when the answer changes', async ({ page }) => {
    const sent = await openRuleForm(page);
    expect(await required(page, 'phone'), 'required to start with').toBe(true);
    await page.locator('#f-reply-email').fill('sam@customer.example');
    await page.getByRole('radio', { name: 'Email' }).check();
    expect(await required(page, 'phone'), 'the rule makes it optional').toBe(false);
    await page.getByRole('radio', { name: 'Phone' }).check();
    expect(await required(page, 'phone'), 'required again once the rule no longer holds').toBe(true);
    await page.getByRole('radio', { name: 'Email' }).check();
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.ps-sent')).toHaveText('Thanks, we’ll be in touch.', { timeout: 10_000 });
    expect(sent.length).toBe(1);
  });

  test('a question a rule made required lets go when the answer changes back', async ({ page }) => {
    const sent = await openRuleForm(page);
    await page.locator('#f-reply-phone').fill('(818) 555-0147');
    await page.locator('#f-reply-kind').selectOption('Other');
    expect(await required(page, 'details'), 'Other needs the details').toBe(true);
    await page.locator('#f-reply-kind').selectOption('Repair');
    expect(await required(page, 'details'), 'Repair doesn’t').toBe(false);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.ps-sent')).toHaveText('Thanks, we’ll be in touch.', { timeout: 10_000 });
    expect(sent.length).toBe(1);
  });
});

// ── Builder item 856: the red star is where an answer is needed ──
// It was drawn once, from the question's own setting: a rule that made Phone optional let it be left
// empty, and the page still marked it required. Every kind of question, since each writes its label its own way.
const KINDS = ['text', 'textarea', 'select', 'radio', 'checkbox', 'consent', 'rating', 'date', 'file'];
const starForm = renderForm({
  type: 'form', id: 'stars', title: 'Ask us', kind: 'contact', submit_label: 'Send',
  fields: [
    { key: 'mode', label: 'Which way?', type: 'select', choices: ['Swap'] },
    ...KINDS.flatMap((type) => [true, false].map((required) => ({ key: `${type}_${required ? 'yes' : 'no'}`, label: `A ${type} question`, type, required, choices: ['One', 'Two'] }))),
  ],
  rules: KINDS.flatMap((type) => [['optional', 'yes'], ['require', 'no']].map(([action, target]) => ({ when: { field: 'mode', op: 'equals', value: 'Swap' }, then: { action, target: `${type}_${target}` } }))),
} as unknown as Parameters<typeof renderForm>[0], { esc, attr, safeHref, formEndpoint: EP_FORM });

test.describe('a form’s red star follows its rules (builder 856)', () => {
  test('it goes from a question a rule makes optional, and comes to one a rule makes required, whatever its kind', async ({ page }) => {
    await serveAt(page, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Ask</title></head><body><main id="main">${starForm}</main></body></html>`);
    /** The questions with a star a visitor can see, and how many stars each has. */
    const starred = () => page.locator('[data-field]').evaluateAll((all) => Object.fromEntries(all.map((f) => [f.getAttribute('data-field'), [...f.querySelectorAll('.ff-req')].filter((s) => s.getClientRects().length > 0 && s.textContent === '*').length]).filter(([, n]) => n)));
    const set = (which: string) => Object.fromEntries(KINDS.map((type) => [`${type}_${which}`, 1]));
    expect(await starred(), 'as the owner set them').toEqual(set('yes'));
    for (let i = 0; i < 2; i++) {   // there and back twice: never a second star
      await page.locator('#f-stars-mode').selectOption('Swap');
      expect(await starred(), 'the rules hold').toEqual(set('no'));
      await page.locator('#f-stars-mode').selectOption('');
      expect(await starred(), 'the rules let go').toEqual(set('yes'));
    }
    await page.locator('#f-stars-mode').selectOption('Swap');
    expect(await page.locator('.ff-req:not([aria-hidden="true"])').count(), 'a star is never read out; the box itself says it is required').toBe(0);
    expect(await page.locator('[data-field="text_no"] label').textContent()).toBe('A text question *');
  });
});

// ── Review 02 #7: the welcome photo under the words, on an iPhone ──
// Drawn 173% of the phone's width (a photo four by three), the photo was fetched as the 1,600 px file
// even at the two thirds a sharp phone is asked for. Under the veil, half is plenty: the 1,200 px file.
// The renderer's own lists (tests/presence/photo_sizes_dec_13_test.mjs checks it writes them), each
// given to a real phone's browser, which picks the file it fetches.
test.describe('the welcome photo on a phone (review 02 #7)', () => {
  test('an iPhone fetches the 1,200 px welcome photo under the words, not the 1,600 px one', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'an iPhone: 390 points, three screen pixels to a point');
    const phone = '(max-width:640px) 173vw, 100vw';   // coverSizes for a photo four by three
    const set = (base: string) => [400, 800, 1200, 1600].map((w) => `/img/${base}-${w}.avif ${w}w`).join(', ');
    const pic = (base: string, sizes: string) => `<picture><source type="image/avif" srcset="${set(base)}" sizes="${sizes}"><img src="/img/${base}-800.webp" alt="" width="1600" height="1200"></picture>`;
    const asked: string[] = [];
    await page.route(`${SITE}/img/**`, (route) => { asked.push(new URL(route.request().url()).pathname); return route.fulfill({ status: 200, contentType: 'image/avif', body: Buffer.alloc(16) }); });
    await page.route(`${SITE}/home/`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${pic('before', capAtTwice(phone))}${pic('now', capAtTwice(veiledSizes(phone)))}</body></html>` }));
    await page.goto(`${SITE}/home/`);
    await expect.poll(() => asked.length, 'both pictures were fetched').toBe(2);
    expect(asked.sort(), 'the list before took the 1,600 px file; the list now takes the 1,200 px one').toEqual(['/img/before-1600.avif', '/img/now-1200.avif']);
  });
});

// Review of PR 699: listening for the upload's progress makes the browser check with the host first
// (the check that once failed a booking), so a photo send that fails before anything moved is tried
// once more by itself. Nothing reached the server then, so it can't arrive twice.
test.describe('photos sent with a form, when the first try fails before anything moves (review of PR 699)', () => {
  test('the send is tried once more by itself, and the photos arrive with no red line', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __xhrs: unknown[]; XMLHttpRequest: unknown };
      w.__xhrs = [];
      w.XMLHttpRequest = class {
        upload: Record<string, ((e?: unknown) => void) | null> = {}; status = 0; responseText = ''; sent = false;
        onload: (() => void) | null = null; onerror: (() => void) | null = null; onabort: (() => void) | null = null;
        constructor() { w.__xhrs.push(this); }
        open() {} setRequestHeader() {} send() { this.sent = true; }
        abort() { this.onabort?.(); }
        fail() { this.onerror?.(); }
        move(loaded: number, total: number) { this.upload.onprogress?.({ lengthComputable: true, loaded, total }); }
        finish(status: number, body: unknown) { this.upload.onload?.(); this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); }
      };
    });
    await page.clock.install();
    await page.route(EP.replace(/\/submit$/, '/ticket'), (route) => answer(route, 200, TICKET));
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: photoForm }));
    await page.goto(`${SITE}/quote/`);
    await page.getByLabel('Your name').fill('Sam Rivera');
    await page.locator('#q-photos').setInputFiles([PHOTO]);
    await page.getByRole('button', { name: 'Request a quote' }).click();
    await page.clock.runFor(4000);   // the time ticket settles
    type X = { fail: () => void; move: (a: number, b: number) => void; finish: (s: number, b: unknown) => void };
    await expect.poll(() => page.evaluate(() => (window as unknown as { __xhrs: unknown[] }).__xhrs.length)).toBe(1);
    await page.evaluate(() => (window as unknown as { __xhrs: X[] }).__xhrs[0].fail());   // the host's check failed: nothing moved
    await page.clock.runFor(1600);
    await expect(page.locator('.ps-note.is-err'), 'no red line for a try that never started').toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __xhrs: unknown[] }).__xhrs.length), 'sent once more by itself').toBe(2);
    await page.evaluate(() => { const x = (window as unknown as { __xhrs: X[] }).__xhrs[1]; x.move(2097152, 2097152); x.finish(200, { data: { ok: true, message: 'Thanks, we got your photos.' } }); });
    await expect(page.locator('.ps-sent')).toHaveText('Thanks, we got your photos.');
  });
});
