import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 774, finding F402: a client's content form said "It will try again" about answers it never sent again, blamed
// their connection for a form the studio had closed, sat loading for ever when the first answer couldn't be read, and its
// button said "Add photos" though it takes PDFs too. It says only what is so, tries again where it says it does, lets them
// send again, and what they typed stays in its box. Names are made up.

const TOKEN = '11111111111141118111111111111111' + 'ab'.repeat(20);
const FORM = { status: 'open', business_name: 'Juniper Floral Co.', studio: { name: 'Bright Studio', logo_url: null, accent: '#5b3fa0' },
  questions: [
    { id: 'hours', label: 'Opening hours', hint: '', kind: 'words' },
    { id: 'people', label: 'You, your team and your place', hint: '', kind: 'files' },
    { id: 'story', label: 'Your story', hint: '', kind: 'words' },
  ],
  answers: {}, answered: 0, total: 3, files: 0, sent_at: null, saved_at: null, limits: { text: 4000, files_per_question: 20, files_per_form: 60, kinds: [] } };
type Save = { answers: Record<string, string>; send?: boolean };
type Reply = { status?: number; body?: unknown; raw?: string } | 'offline';
const saved = (b: Save): Reply => ({ body: { data: { saved_at: '2026-12-22T18:00:00Z', sent_at: b.send ? '2026-12-22T18:01:00Z' : null, answered: 1, total: 3, files: 0 } } });
const no = (status: number, message?: string): Reply => ({ status, body: { error: 'x', message } });
const CLOSED = 'This form is closed, so nothing more can be added. If you need to change something, reply to the studio’s email.';
const shutNow: Reply = { status: 409, body: { error: 'closed', message: CLOSED } };
const WIFI = { raw: '<!doctype html><title>Welcome to the cafe wifi</title>' };   // an answer that isn't ours

async function open(page: Page, o: { form?: Reply; save?: (b: Save, n: number) => Reply; file?: (name: string) => Reply } = {}): Promise<{ saves: Save[] }> {
  const saves: Save[] = [];
  const give = (route: Route, r: Reply) => (r === 'offline' ? route.abort() : route.fulfill({ status: r.status ?? 200, contentType: r.raw === undefined ? 'application/json' : 'text/html', body: r.raw ?? JSON.stringify(r.body) }));
  await pinClock(page, '2026-12-22T18:00:00Z', { ticking: true });
  await installApp(page);
  await page.route(/\/functions\/v1\/presence\/intake\//, async (route: Route) => {
    const r = route.request(), u = new URL(r.url());
    if (r.method() === 'GET') return give(route, o.form ?? { body: { data: FORM } });
    if (/\/files(\/|$)/.test(u.pathname)) return give(route, (o.file ?? (() => no(502)))(u.searchParams.get('name') || ''));
    const b = JSON.parse(r.postData() || '{}') as Save;
    saves.push(b);
    return give(route, (o.save ?? saved)(b, saves.length));
  });
  await page.goto(`/intake.html?t=${TOKEN}`);
  return { saves };
}
const hours = (page: Page) => page.getByLabel('Opening hours'), story = (page: Page) => page.getByLabel('Your story');
const said = (page: Page, id: string) => page.locator('#sv-' + id);
const send = (page: Page) => page.getByRole('button', { name: 'Send to Bright Studio' });
const WORDS = 'Tue–Sat 9 to 6';
/** Ten more seconds go by, and whatever the page sends in them arrives. */
const later = async (page: Page) => { await page.clock.fastForward(10_000); await settled(page); };

test.describe('the first answer', () => {
  for (const [name, form] of [['isn’t ours', WIFI], ['is empty', { raw: '' }], ['holds no form', { body: {} }], ['is half a form', { body: { data: { status: 'open', business_name: 'Juniper Floral Co.' } } }]] as Array<[string, Reply]>) {
    test(`${name}: the page says it couldn’t open the form, and stops loading`, async ({ page }) => {
      await open(page, { form });
      await expect(page.getByRole('heading', { level: 1, name: 'We couldn’t open the form' })).toBeVisible();
      await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
    });
  }
});

test.describe('an answer that doesn’t save', () => {
  for (const [name, status, message] of [
    ['the studio closed the form', 409, CLOSED],
    ['the link was replaced', 404, 'This link isn’t live. Ask the studio that sent it for a new one.'],
  ] as const) {
    test(`${name}: it says why, promises no second try, and their words stay`, async ({ page }) => {
      let shut = true;
      const { saves } = await open(page, { save: (b) => (shut ? no(status, message) : saved(b)) });
      await hours(page).fill(WORDS);
      await expect(said(page, 'hours')).toHaveText(message);
      await later(page);
      expect(saves, 'nothing says it tries again, and nothing does').toHaveLength(1);
      await send(page).click();
      await expect(page.locator('#sendErr')).toHaveText(message);
      await expect(page.locator('#sentBanner')).toBeEmpty();
      await expect(hours(page)).toHaveValue(WORDS);
      // the studio opened it again: Send sends, their words with it
      shut = false;
      await send(page).click();
      await expect(page.locator('#sentBanner')).toContainText('Sent to Bright Studio');
      await expect(page.locator('#sendErr')).toBeEmpty();
      await expect(said(page, 'hours')).toHaveText('✓ Saved');
      expect(saves.at(-1)).toEqual({ answers: { hours: WORDS }, send: true });
    });
  }

  for (const [name, reply, words] of [
    ['a fault on our side', no(502, 'That didn’t save — please try again.'), 'Not saved yet. It will try again in a moment.'],
    ['too many at once', no(429), 'Too many saves at once. It will try again in a moment.'],
    ['no connection', 'offline', 'Not saved. Check your connection. It will try again.'],
    ['an answer nobody can read', WIFI, 'We couldn’t tell if that saved. It will try again in a moment.'],
  ] as Array<[string, Reply, string]>) {
    test(`${name}: it says it tries again, and it does`, async ({ page }) => {
      const { saves } = await open(page, { save: (b, n) => (n === 1 ? reply : saved(b)) });
      await hours(page).fill(WORDS);
      await expect(said(page, 'hours')).toHaveText(words);
      await later(page);
      await expect(said(page, 'hours')).toHaveText('✓ Saved');
      expect(saves).toEqual([{ answers: { hours: WORDS } }, { answers: { hours: WORDS } }]);
    });
  }

  test('a question the studio took off the form never holds up the others, or Send', async ({ page }) => {
    const GONE = 'This question isn’t on the form any more, so your answer to it can’t be saved.';
    const { saves } = await open(page, { save: (b) => ('story' in b.answers ? no(400, GONE) : saved(b)) });
    await story(page).fill('We opened in 2009.');
    await expect(said(page, 'story')).toHaveText(GONE);
    await hours(page).fill(WORDS);
    await expect(said(page, 'hours')).toHaveText('✓ Saved');
    await expect(said(page, 'story')).toHaveText(GONE);
    await expect(story(page)).toHaveValue('We opened in 2009.');
    await send(page).click();
    await expect(page.locator('#sentBanner')).toContainText('Sent to Bright Studio');
    expect(saves.at(-1), 'sent once, when everything it takes is in').toEqual({ answers: {}, send: true });
    expect(saves.filter((s) => s.send && !('story' in s.answers))).toHaveLength(1);
  });

  test('closed while it was open here: nothing on the page goes on saying it can be changed', async ({ page }) => {
    let shut = true;
    const { saves } = await open(page, { form: { body: { data: { ...FORM, sent_at: '2026-12-21T18:00:00Z' } } }, save: (b) => (shut ? shutNow : saved(b)) });
    await expect(page.locator('#sentBanner')).toContainText('You can still change them');
    await expect(page.locator('.end .note')).toBeVisible();
    await hours(page).fill(WORDS);
    await expect(said(page, 'hours')).toHaveText(CLOSED);
    await expect(page.locator('#sentBanner')).toHaveText('Sent to Bright StudioThey have your answers.');
    await expect(page.locator('.end .note')).toBeHidden();
    await expect(hours(page), 'their words stay, to copy into an email').toHaveValue(WORDS);
    expect(saves).toHaveLength(1);
    // the studio opens it again, and Send goes: it says so again
    shut = false;
    await send(page).click();
    await expect(page.locator('#sentBanner')).toContainText('You can still change them');
    await expect(page.locator('.end .note')).toBeVisible();
  });

  test('words that are only in the box: the browser asks before the page goes; saved words, never', async ({ page }) => {
    let shut = true;
    await open(page, { save: (b) => (shut ? no(409, 'This form is closed.') : saved(b)) });
    const asks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
    expect(await asks()).toBe(false);
    await hours(page).fill(WORDS);
    await expect(said(page, 'hours')).toHaveText('This form is closed.');
    expect(await asks()).toBe(true);
    shut = false;
    await send(page).click();
    await expect(said(page, 'hours')).toHaveText('✓ Saved');
    expect(await asks()).toBe(false);
  });
});

test.describe('Send that doesn’t go', () => {
  for (const [name, reply, words] of [
    ['a fault on our side', no(502, 'That didn’t save — please try again.'), 'That didn’t send just now. Press Send again in a moment.'],
    ['too many at once', no(429), 'That was a lot of tries in a short time. Wait a minute, then press Send again.'],
    ['an answer nobody can read', WIFI, 'We couldn’t tell if that went. Press Send again to be sure.'],
  ] as Array<[string, Reply, string]>) {
    test(`${name}: it says so, and never blames their connection`, async ({ page }) => {
      await open(page, { save: () => reply });
      await send(page).click();
      await expect(page.locator('#sendErr')).toHaveText(words);
      await expect(page.locator('#sentBanner')).toBeEmpty();
      await expect(send(page)).toBeEnabled();
    });
  }
});

test.describe('photos and PDFs', () => {
  const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') });

  test('the button says what it takes', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('button', { name: 'Add photos or PDFs' })).toBeVisible();
  });

  test('every file that didn’t go is named, not only the last', async ({ page }) => {
    await open(page, { file: () => no(502, 'That didn’t save — please try again.') });
    await page.locator('#fi-people').setInputFiles([pdf('Menu.pdf'), pdf('Prices.pdf')]);
    await expect(page.locator('#fe-people')).toHaveText('“Menu.pdf” didn’t upload. Add it again in a moment. “Prices.pdf” didn’t upload. Add it again in a moment.');
    await expect(page.locator('#fl-people > *')).toHaveCount(0);
  });

  test('a photo or a PDF that can’t be added or taken off says why, once the studio closed the form', async ({ page }) => {
    await open(page, { form: { body: { data: { ...FORM, answers: { ...FORM.answers, people: { text: '', files: [{ id: 'f1', name: 'Team.pdf', mime: 'application/pdf', thumb_url: null }] } } } } }, file: () => shutNow });
    await page.getByRole('button', { name: 'Remove Team.pdf' }).click();
    await expect(page.locator('#fe-people')).toHaveText(CLOSED);
    await expect(page.locator('#fl-people')).toContainText('Team.pdf');
    await expect(page.locator('.end .note')).toBeHidden();
    await page.locator('#fi-people').setInputFiles(pdf('Menu.pdf'));
    await expect(page.locator('#fe-people')).toHaveText(CLOSED);
    await expect(page.locator('#fl-people > *')).toHaveCount(1);
  });

  test('an answer nobody can read never leaves “Adding…” there', async ({ page }) => {
    await open(page, { file: () => WIFI });
    await page.locator('#fi-people').setInputFiles(pdf('Menu.pdf'));
    await expect(page.locator('#fe-people')).toHaveText('We couldn’t tell if “Menu.pdf” arrived. Reload this page to see.');
    await expect(page.getByText('Adding…')).toHaveCount(0);
  });
});
