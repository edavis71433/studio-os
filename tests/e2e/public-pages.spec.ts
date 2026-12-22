import { test, expect, Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Pages that come from the server open on the app (Supabase serves HTML from its own
// address as plain text): the shared draft viewer, the review page viewer, and the
// unsubscribe page. The server is faked here; the pages only ever ask it.
const FN = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence';
const TOKEN = 'ab'.repeat(16);
const SITE = '11111111-1111-4111-8111-111111111111';
const DRAFT = (title: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><main><h1>${title}</h1><a id="menu" href="/draft.html?t=${TOKEN}&page=%2Fmenu%2F">Menu</a></main></body></html>`;
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });

test.describe('a shared draft opens on the app', () => {
  test('a protected link asks for the password, sends it in the body, and keeps a pass', async ({ page }) => {
    const asks: any[] = [];
    await page.route(`${FN}/p/${TOKEN}`, (route) => {
      const body = route.request().postDataJSON() || {};
      asks.push(body);
      if (body.pass === '1900000000.' + 'c'.repeat(64)) return json(route, 200, { data: { html: DRAFT('Our menu') } });
      if (!body.pw) return json(route, 401, { error: 'password_required', message: 'This preview is password-protected.' });
      if (body.pw !== 'open sesame') return json(route, 401, { error: 'wrong_password', message: 'That password didn’t match. Try again.' });
      return json(route, 200, { data: { html: DRAFT('Marlow’s Kitchen'), pass: '1900000000.' + 'c'.repeat(64) } });
    });
    await page.goto(`/draft.html?t=${TOKEN}`);
    await expect(page.getByRole('heading', { name: 'This preview is password-protected' })).toBeVisible();
    await page.getByLabel('Password').fill('nope');
    await page.getByRole('button', { name: 'View' }).click();
    await expect(page.getByRole('alert')).toHaveText('That password didn’t match. Try again.');
    await page.getByLabel('Password').fill('open sesame');
    await page.getByRole('button', { name: 'View' }).click();
    await expect(page.locator('h1')).toHaveText('Marlow’s Kitchen');
    expect(page.url()).not.toContain('sesame');
    expect(asks.some((a) => a.pw === 'open sesame')).toBe(true);
    // the draft's own link stays on the viewer, and the pass opens the next page without asking
    await page.locator('#menu').click();
    await expect(page.locator('h1')).toHaveText('Our menu');
    expect(asks[asks.length - 1]).toEqual({ page: '/menu/', pass: '1900000000.' + 'c'.repeat(64) });
  });
  test('the timed link opens the page it names', async ({ page }) => {
    await page.route(`${FN}/p/s/abc.def?embed=1&page=%2Fabout%2F`, (route) => route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: DRAFT('About us') }));
    await page.goto('/draft.html?s=abc.def&page=/about/');
    await expect(page.locator('h1')).toHaveText('About us');
  });
  test('a broken link says so in a sentence', async ({ page }) => {
    await page.goto('/draft.html?t=nope');
    await expect(page.getByRole('heading', { name: 'This preview link isn’t valid' })).toBeVisible();
  });
});

test.describe('the review page opens on the app', () => {
  test('it shows the page the server draws, plain text and all', async ({ page }) => {
    await page.route(`${FN}/reviews/${SITE}?embed=1`, (route) => route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<!doctype html><html><body><h1>How was your visit to Marlow’s Kitchen?</h1><form id="rv"><button>Send</button></form></body></html>' }));
    await page.goto(`/review.html?site=${SITE}`);
    await expect(page.locator('h1')).toHaveText('How was your visit to Marlow’s Kitchen?');
    await expect(page.locator('#rv button')).toBeVisible();
  });

  // builder list item 200 (review file 06, finding 62): a link that will never work says so,
  // and a weak signal says the link is still good, with Try again
  test('a link to a page that is gone says to ask for a fresh one, with no Try again', async ({ page }) => {
    await page.route(`${FN}/reviews/${SITE}?embed=1`, (route) => route.fulfill({ status: 404, contentType: 'text/html', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<p>This review page could not be found.</p>' }));
    await page.goto(`/review.html?site=${SITE}`);
    await expect(page.getByRole('heading', { name: 'This review link doesn’t work' })).toBeVisible();
    await expect(page.getByText('Ask the business for a fresh link.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  test('no answer says to check the connection, and Try again opens the page', async ({ page }) => {
    let fail = true;
    await page.route(`${FN}/reviews/${SITE}?embed=1`, (route) => fail ? route.abort('internetdisconnected') : route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<!doctype html><html><body><h1>Leave a review</h1><form id="rv"><button>Send review</button></form></body></html>' }));
    await page.goto(`/review.html?site=${SITE}`);
    await expect(page.getByRole('heading', { name: 'This review page couldn’t open' })).toBeVisible();
    await expect(page.getByText('Check your connection, then try again. The link is still good.')).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('h1')).toHaveText('Leave a review');
  });

  test('trouble on our side says to try again in a moment, not to ask for a new link', async ({ page }) => {
    await page.route(`${FN}/reviews/${SITE}?embed=1`, (route) => route.fulfill({ status: 503, contentType: 'text/html', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<p>Not now.</p>' }));
    await page.goto(`/review.html?site=${SITE}`);
    await expect(page.getByRole('heading', { name: 'This review page isn’t available right now' })).toBeVisible();
    await expect(page.getByText('fresh link')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

// Builder item 933 (live checks, Dec 22): the page never said thank you. Its words were written inside the form, and a send
// hides the form, so the customer was left with "Leave a review" over an empty card and might send it all again.
test.describe('the review page says thank you (builder item 933)', () => {
  /** The page as the server draws it: reviewPageHtml itself, cut out of routes/reviews.ts with its types taken off. */
  function drawn(): string {
    const src = readFileSync(resolve(__dirname, '../../supabase/functions/presence/routes/reviews.ts'), 'utf8').replace(/\r\n/g, '\n');
    const cut = /\nfunction reviewPageHtml\([^\n]*\{\n([\s\S]*?)\n\}\n/.exec(src + '\n');
    if (!cut) throw new Error('reviewPageHtml wasn’t found in routes/reviews.ts');
    const words = (v: unknown) => String(v);
    const inScript = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
    return new Function('studio', 'endpoint', 'ticket', 'esc', 'scriptJson', cut[1])({ name: 'Juniper Floral', logo_url: '', accent: '#b4532a' }, `${FN}/reviews/${SITE}`, '', words, inScript);
  }
  const THANKS = 'Thank you. Your review was received. It’ll appear once the owner approves it.';
  async function write(page: Page, answers: Array<[number, unknown]>) {
    const sent: any[] = [];
    await page.route(`${FN}/reviews/${SITE}?embed=1`, (route) => route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: drawn() }));
    await page.route(`${FN}/reviews/${SITE}`, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
      sent.push(route.request().postDataJSON());
      const [status, body] = answers[Math.min(sent.length, answers.length) - 1];
      return json(route, status, body);
    });
    await page.goto(`/review.html?site=${SITE}`);
    await page.locator('label[for="s4"]').click();
    await page.getByLabel('Your name').fill('Pat Test');
    await page.getByRole('textbox', { name: 'Your review' }).fill('Lovely flowers, on time.');
    return sent;
  }

  test('the words stay when the form goes, in view and heard by a screen reader', async ({ page }) => {
    const sent = await write(page, [[200, { data: { ok: true, message: 'Thank you — your review was received. It’ll appear once the owner approves it.' } }]]);
    const place = await page.locator('#rv-msg').elementHandle();
    const before = await place!.evaluate((el) => [el.getAttribute('role'), el.textContent, getComputedStyle(el).display !== 'none', el.getBoundingClientRect().height]);
    await page.getByRole('button', { name: 'Send review' }).click();
    const thanks = page.getByRole('status').filter({ hasText: THANKS });
    await expect(thanks).toBeVisible();
    await expect(thanks).toHaveText(THANKS);
    await expect(thanks).toBeInViewport({ ratio: 1 });
    await expect(thanks).toBeFocused();   // the button pressed went with the form: a screen reader and the keyboard carry on from here
    // a screen reader hears words put into a place it already knows: there from the start, empty, taking no room, never hidden
    expect(before).toEqual(['status', '', true, 0]);
    expect(await place!.evaluate((el, w) => el.isConnected && el.textContent === w, THANKS)).toBe(true);
    await expect(page.locator('#rv')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Send review' })).toHaveCount(0);
    expect(sent).toEqual([expect.objectContaining({ rating: '4', name: 'Pat Test', body: 'Lovely flowers, on time.' })]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test('a send that didn’t go through says so under the form, which keeps what was typed; the next one says thank you', async ({ page }) => {
    const sent = await write(page, [[429, { error: 'rate_limited' }], [200, { data: { ok: true } }]]);
    await page.getByRole('button', { name: 'Send review' }).click();
    await expect(page.getByRole('alert')).toHaveText('Too many tries in a row. Wait a minute, then send it again. Your review is still here.');
    await expect(page.getByRole('alert')).toBeInViewport();
    await expect(page.getByRole('textbox', { name: 'Your review' })).toHaveValue('Lovely flowers, on time.');
    await page.getByRole('button', { name: 'Send review' }).click();
    await expect(page.getByRole('status').filter({ hasText: THANKS })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(sent).toHaveLength(2);
  });
});

test.describe('unsubscribe works from the link a person clicks', () => {
  async function stub(page: Page, valid: boolean) {
    const calls: string[] = [];
    await page.route(`${FN}/unsubscribe?**`, (route) => {
      calls.push(route.request().method());
      if (!valid) return json(route, 400, { error: 'bad_link', message: 'This unsubscribe link looks incomplete or expired. Email support@davisdigitalstudio.com and we’ll take care of it.' });
      return json(route, 200, route.request().method() === 'POST' ? { data: { unsubscribed: true } } : { data: { valid: true } });
    });
    return calls;
  }
  test('a good link asks, then unsubscribes', async ({ page }) => {
    const calls = await stub(page, true);
    await page.goto('/unsubscribe.html?e=pat%40client.example&t=tok');
    await expect(page.getByRole('heading', { name: 'Stop these emails?' })).toBeVisible();
    await expect(page.getByText('pat@client.example')).toBeVisible();
    await page.getByRole('button', { name: 'Yes, unsubscribe' }).click();
    await expect(page.getByRole('heading', { name: 'You’re unsubscribed' })).toBeVisible();
    expect(calls).toEqual(['GET', 'POST']);
  });
  test('a bad link says so, and nothing is sent', async ({ page }) => {
    const calls = await stub(page, false);
    await page.goto('/unsubscribe.html?e=pat%40client.example&t=nope');
    await expect(page.getByRole('heading', { name: 'That link didn’t work' })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    expect(calls).toEqual(['GET']);
  });
});

// Sales item 74: unsubscribing says what still arrives, and can be taken back from the same page.
test.describe('unsubscribe can be taken back', () => {
  // a small server: where the address stands, and what the page asked for
  async function world(page: Page, start: { unsubscribed?: boolean; since?: string; stopped?: string } = {}) {
    const w = { unsubscribed: !!start.unsubscribed, calls: [] as string[] };
    await page.route(`${FN}/unsubscribe?**`, (route) => {
      const u = new URL(route.request().url()), m = route.request().method();
      const resume = u.searchParams.get('resume') === '1';
      w.calls.push(m + (resume ? ' resume' : ''));
      if (m === 'GET') return json(route, 200, { data: { valid: true, unsubscribed: w.unsubscribed, since: w.unsubscribed ? (start.since || null) : null, stopped: start.stopped || null } });
      w.unsubscribed = !resume;
      return json(route, 200, { data: { unsubscribed: w.unsubscribed } });
    });
    return w;
  }
  test('Start emails again turns them back on, and Unsubscribe stops them again', async ({ page }) => {
    const w = await world(page);
    await page.goto('/unsubscribe.html?e=pat%40client.example&t=tok');
    await expect(page.getByText('Receipts, documents, sign-in links, bookings, payment reminders and alerts about your own business still arrive.')).toBeVisible();
    await page.getByRole('button', { name: 'Yes, unsubscribe' }).click();
    await expect(page.getByRole('heading', { name: 'You’re unsubscribed' })).toBeVisible();
    await page.getByRole('button', { name: 'Start emails again' }).click();
    await expect(page.getByRole('heading', { name: 'Emails are back on' })).toBeVisible();
    await expect(page.getByText('will get these emails again.')).toBeVisible();
    await page.getByRole('button', { name: 'Unsubscribe', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'You’re unsubscribed' })).toBeVisible();
    expect(w.calls).toEqual(['GET', 'POST', 'POST resume', 'POST']);
  });
  test('someone already unsubscribed is told since when, and offered Start emails again', async ({ page }) => {
    const w = await world(page, { unsubscribed: true, since: '2026-11-03T18:00:00Z' });
    await page.goto('/unsubscribe.html?e=pat%40client.example&t=tok');
    await expect(page.getByRole('heading', { name: 'You’re already unsubscribed' })).toBeVisible();
    await expect(page.getByText('has been unsubscribed since Nov 3, 2026.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yes, unsubscribe' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Start emails again' }).click();
    await expect(page.getByRole('heading', { name: 'Emails are back on' })).toBeVisible();
    expect(w.calls).toEqual(['GET', 'POST resume']);
  });
  test('an address that bounced is not started again from here', async ({ page }) => {
    const w = await world(page, { stopped: 'bounce' });
    await page.goto('/unsubscribe.html?e=pat%40client.example&t=tok');
    await expect(page.getByRole('heading', { name: 'Emails to this address are stopped' })).toBeVisible();
    await expect(page.getByText('stopped because they couldn’t be delivered.')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    expect(w.calls).toEqual(['GET']);
  });
  test('a failed Start emails again keeps the button and says so', async ({ page }) => {
    await page.route(`${FN}/unsubscribe?**`, (route) => {
      if (route.request().method() === 'GET') return json(route, 200, { data: { valid: true, unsubscribed: true, since: null } });
      return json(route, 502, { error: 'not_saved', message: 'That didn’t go through. Try again in a moment.' });
    });
    await page.goto('/unsubscribe.html?e=pat%40client.example&t=tok');
    await expect(page.getByRole('heading', { name: 'You’re already unsubscribed' })).toBeVisible();
    await expect(page.getByText('has been unsubscribed.')).toBeVisible();
    await page.getByRole('button', { name: 'Start emails again' }).click();
    await expect(page.getByRole('alert')).toHaveText('That didn’t go through. Try again in a moment.');
    await expect(page.getByRole('button', { name: 'Start emails again' })).toBeEnabled();
  });
});

// Builder item 532: each business keeps its own unsubscribe list. A business's link names it
// (?s=<site id>, signed into its token), the page says whose emails stop and
// passes the business on to the server; an older link names none and reads as before.
test.describe('an unsubscribe names the business it is for (item 532)', () => {
  const BIZ_SITE = '53200000-0000-4000-8000-000000000001';
  async function world(page: Page) {
    const w = { urls: [] as string[], unsubscribed: false };
    await page.route(`${FN}/public/studio/${BIZ_SITE}/brand`, (route) => json(route, 200, { data: { name: 'Someone Else', logo_url: null, accent: '#1f5f8b', is_default: false, contact: { email: null, phone: null } } }));
    await page.route(`${FN}/unsubscribe?**`, (route) => {
      const u = new URL(route.request().url()), m = route.request().method();
      w.urls.push(m + ' ' + u.search);
      if (m === 'GET') return json(route, 200, { data: { valid: true, unsubscribed: w.unsubscribed, since: null, stopped: null, business: 'Pipe Pros', studio: { name: 'Pipe Pros', logo_url: null, accent: '#1f5f8b' }, everyone: false } });
      w.unsubscribed = u.searchParams.get('resume') !== '1';
      return json(route, 200, { data: { unsubscribed: w.unsubscribed } });
    });
    return w;
  }
  test('the page says whose emails stop, and only theirs', async ({ page }) => {
    const w = await world(page);
    await page.goto(`/unsubscribe.html?e=pat%40client.example&t=tok&s=${BIZ_SITE}&studio=${BIZ_SITE}`);
    await expect(page.getByRole('heading', { name: 'Stop emails from Pipe Pros?' })).toBeVisible();
    await expect(page.locator('#state')).toContainText('Emails from Pipe Pros to pat@client.example stop. Other businesses’ emails don’t change.');
    await expect(page.locator('#pf-studio')).toContainText('Pipe Pros');   // the band is the business's own, from the link's token (item 774), whatever ?studio= says
    await page.getByRole('button', { name: 'Yes, unsubscribe' }).click();
    await expect(page.getByRole('heading', { name: 'You’re unsubscribed' })).toBeVisible();
    await expect(page.locator('#state')).toContainText('pat@client.example won’t get emails from Pipe Pros anymore.');
    await page.getByRole('button', { name: 'Start emails again' }).click();
    await expect(page.locator('#state')).toContainText('pat@client.example will get emails from Pipe Pros again.');
    // every ask carries the business, so the server stops (and starts) only theirs
    expect(w.urls.length).toBe(3);
    for (const u of w.urls) expect(u).toContain(`&s=${BIZ_SITE}`);
  });
  test('an older link names no business, and reads as it always did', async ({ page }) => {
    const urls: string[] = [];
    await page.route(`${FN}/unsubscribe?**`, (route) => { urls.push(new URL(route.request().url()).search); return json(route, 200, { data: { valid: true, unsubscribed: false, business: null, everyone: true } }); });
    await page.goto('/unsubscribe.html?e=pat%40client.example&t=tok');
    await expect(page.getByRole('heading', { name: 'Stop these emails?' })).toBeVisible();
    expect(urls[0]).not.toContain('&s=');
  });
});
