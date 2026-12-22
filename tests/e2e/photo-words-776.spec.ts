import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// ── Builder item 776: descriptions for a site's photos, drafted from the pictures (photo-words.js) ──
// From Files, one screen lists the photos whose description is missing, a file's name, a placeholder or
// a stock photographer's caption. "Write descriptions" drafts one for each, a person checks them, and one
// Save keeps them. photo_words_776_test.mjs covers the server. The AI is a stand-in; made-up shop.

const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const pic = (hue: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="hsl(${hue} 45% 60%)"/><circle cx="160" cy="120" r="60" fill="hsl(${hue} 45% 35%)"/></svg>`)}`;
const PLACE = 'the Photo gallery section “Our work” on your Home page';
type Photo = { id: string; thumb: string | null; words: string; kind: string; needs: boolean; why: string; uses: string[] };
const photo = (n: number, words: string, kind: string, why: string, uses = [PLACE]): Photo => ({ id: id(n), thumb: pic(n * 37), words, kind, needs: kind !== 'described' && kind !== 'stand_in', why, uses });
const NAMED = photo(1, 'IMG_2034', 'file_name', 'That is the file’s name.');
const HOLD = photo(2, 'Placeholder', 'placeholder', 'It only says “Placeholder”.', ['the About section “Our story” on your Home page']);
const STOCK = photo(3, 'Traditional barber pole in Lakeview, Farland', 'stock', 'That is the stock photographer’s caption.', ['your cover photo', PLACE]);
const GUESS = photo(4, 'Front counter', 'guess', 'That is a first guess from the file’s name.');
const DONE = photo(5, 'A barber trims a beard with small scissors', 'described', '', [PLACE, 'the update “A new chair”', 'the photo of Sam, who writes on your blog']);
const STAND = photo(6, 'Placeholder image for Haircuts', 'stand_in', 'This is a stand-in picture. Swap it for a photo of the business, then describe that.', ['“Haircuts” on your Services page']);
const SITE = [NAMED, HOLD, STOCK, GUESS, STAND, DONE];
const DRAFT: Record<string, string> = { [NAMED.id]: 'A row of three black barber chairs facing a long mirror', [HOLD.id]: 'Two barbers standing beside a shop window', [STOCK.id]: 'A red, white and blue barber pole on a brick wall', [GUESS.id]: 'A wooden counter with combs and a glass jar', [DONE.id]: 'Close-up of scissors trimming a short beard' };

type Sent = { ids?: string[]; again?: boolean; items?: Array<{ id: string; words: string; was: string; by: string; again?: boolean; sent?: string[]; had?: string[] }> };
type Reply = { status?: number; body: unknown } | null;
interface Stand { drafts: Sent[]; saves: Sent[]; named: Array<string | undefined>; lists: number; filesRead: number; onDraft: (s: Sent, n: number) => Reply | Promise<Reply>; onSave: (s: Sent, n: number) => Reply | Promise<Reply>; onList: (n: number) => Reply }

const DROPPED = -1;   // the connection goes before any answer: the server may have done the work all the same
const stand = (): Stand => ({ drafts: [], saves: [], named: [], lists: 0, filesRead: 0, onDraft: () => null, onSave: () => null, onList: () => null });

/** Files, with a pretend server behind the screen: it keeps what was sent, and each test may answer its own way. */
async function files(page: Page, photos: Photo[] = SITE, over: { ai?: unknown; context?: unknown } = {}): Promise<Stand> {
  const s = stand();
  const file = (p: Photo) => ({ id: p.id, name: p.words || 'Photo', kind: 'image', mime: 'image/jpeg', alt_text: p.words, tags: [], collection: '', metadata: {}, asset_status: 'approved', state: 'approved', favorite: false, in_use: true, bytes: 200000, width: 1200, height: 900, created_at: '2026-12-01T10:00:00Z', thumb: p.thumb });
  await pinClock(page, '2026-12-21T18:00:00Z', { ticking: true });   // it runs on: Stop tells a double press by the time between them
  await page.addInitScript(() => { try { localStorage.setItem('dds-display:files', 'grid'); } catch { /* denied */ } });
  await installApp(page, { api: {
    '/assets/collections': { data: [] },
    '/assets/health': { data: { findings: photos.filter((p) => p.needs).map((p) => ({ kind: 'missing_alt', asset_id: p.id, detail: '' })) } },
    '/assets': () => { s.filesRead++; return { data: { assets: photos.map(file), total: photos.length, shown: photos.length, live_count: 0, policy: 'immediate' } }; },
    ...(over.context ? { '/portal/context': over.context } : {}),
  } as never });
  await server(page, s, photos, over.ai);
  await page.goto('/files.html');
  return s;
}
/** The screen's three requests, answered here. */
async function server(page: Page, s: Stand, photos: Photo[], ai?: unknown): Promise<void> {
  const answer = (route: Route, r: NonNullable<Reply>, headers = {}) => r.status === DROPPED ? route.abort() : route.fulfill({ status: r.status || 200, contentType: 'application/json', headers, body: JSON.stringify(r.body) });
  await page.route(/\/functions\/v1\/presence\/assets\/words$/, async (route) => {
    if (route.request().method() === 'GET') {
      s.lists++;
      const n = (k: (p: Photo) => boolean) => photos.filter(k).length;
      return answer(route, s.onList(s.lists) || { body: { data: { photos, counts: { total: photos.length, described: n((p) => p.kind === 'described'), need: n((p) => p.needs), stand_in: n((p) => p.kind === 'stand_in') }, ai: ai || { ready: true }, draft_max: 8, save_max: 25 } } });
    }
    const sent = route.request().postDataJSON() as Sent; s.drafts.push(sent);
    return answer(route, await s.onDraft(sent, s.drafts.length) || { body: { data: { drafts: (sent.ids || []).map((x) => ({ id: x, words: DRAFT[x] || `A draft for photo ${Number(x.slice(-2))}` })), missed: [] } } });
  });
  await page.route(/\/functions\/v1\/presence\/media\/words$/, async (route) => {
    const sent = route.request().postDataJSON() as Sent; s.saves.push(sent); s.named.push(route.request().headers()['if-match']);
    return answer(route, await s.onSave(sent, s.saves.length) || { body: { data: { saved: (sent.items || []).map((x) => ({ id: x.id, words: x.words })), left: [] } } }, { 'X-Draft-Version': `saved-${s.saves.length}`, 'Access-Control-Expose-Headers': 'X-Draft-Version' });
  });
}
const screen = (page: Page) => page.getByRole('dialog', { name: 'Photo descriptions' });
const row = (page: Page, n: number) => screen(page).locator('.phw-row').filter({ has: page.locator('.phw-where', { hasText: new RegExp(`^Photo ${n}: `) }) });
const box = (page: Page, n: number) => screen(page).getByRole('textbox', { name: new RegExp(`^Description for photo ${n}$`) });
const press = (page: Page, name: string | RegExp) => screen(page).getByRole('button', { name, exact: typeof name === 'string' }).click();
const inRow = (page: Page, n: number, name: string) => row(page, n).getByRole('button', { name: `${name} photo ${n}`, exact: true });
const close = (page: Page) => screen(page).locator('.phw-foot').getByRole('button', { name: 'Close' }).click();
const foot = (page: Page) => screen(page).locator('.phw-say');
const open = async (page: Page) => { await page.locator('#describe').click(); await expect(screen(page)).toBeVisible(); };
const held = () => { let go = () => {}; const gate = new Promise<null>((r) => { go = () => r(null); }); return { gate, go }; };

test.describe('Photo descriptions, drafted from the pictures (builder item 776)', () => {
  test('Files opens it; every photo says why it is there; one Save keeps the drafts, the edited one as a person’s', async ({ page }) => {
    const s = await files(page);
    await expect(page.locator('.nudge')).toContainText('4 need a description');
    await open(page);
    await expect(screen(page).locator('.phw-count')).toHaveText('4 of the 6 photos on this site need a description.One is a stand-in picture to swap for a photo of the business.');
    await expect(screen(page).getByRole('list', { name: 'Photos that need a description' }).locator('.phw-row')).toHaveCount(4);
    await expect(row(page, 1)).toContainText('The Photo gallery section “Our work” on your Home page');
    await expect(row(page, 1)).toContainText('Now: “IMG_2034”. That is the file’s name.');
    await expect(row(page, 2)).toContainText('It only says “Placeholder”.');
    await expect(row(page, 3)).toContainText('Your cover photo and the Photo gallery section “Our work” on your Home page');
    await expect(row(page, 3)).toContainText('Now: “Traditional barber pole in Lakeview, Farland”. That is the stock photographer’s caption.');
    await expect(screen(page)).toContainText('A small copy of each photo goes to the AI');
    expect(s.drafts).toEqual([]);   // opening it asks the AI nothing
    await expect(screen(page).getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-disabled', 'true');

    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('4 are ready to check. Change any that are off, then press Save.');
    expect(s.drafts).toEqual([{ ids: [NAMED.id, HOLD.id, STOCK.id, GUESS.id] }]);   // four photos, one question; never the described one or the stand-in
    await expect(box(page, 1)).toHaveValue(DRAFT[NAMED.id]);
    await expect(row(page, 1)).toContainText('Drafted by AI. Check it against the photo.');
    await expect(screen(page).getByRole('button', { name: 'Write descriptions' })).toHaveCount(0);   // nothing left to write
    expect(s.saves).toEqual([]);   // and nothing is saved yet

    await box(page, 2).fill('Two barbers at the shop window');
    await expect(row(page, 2)).not.toContainText('Drafted by AI');
    await inRow(page, 4, 'Skip').click();
    await expect(row(page, 4)).toContainText('Skipped for now. It stays on this list.');
    await expect(inRow(page, 4, 'Undo')).toBeFocused();
    const before = s.filesRead;
    await press(page, 'Save 3 descriptions');
    await expect(foot(page)).toHaveText('Saved 3 descriptions. They go live the next time this site is published.');
    expect(s.saves).toEqual([{ items: [
      { id: NAMED.id, words: DRAFT[NAMED.id], was: 'IMG_2034', by: 'ai' },
      { id: HOLD.id, words: 'Two barbers at the shop window', was: 'Placeholder', by: 'person' },
      { id: STOCK.id, words: DRAFT[STOCK.id], was: STOCK.words, by: 'ai' },
    ] }]);
    // the count is what is true now: the skipped photo still needs one
    await expect(screen(page).locator('.phw-count')).toHaveText('1 of the 6 photos on this site needs a description.One is a stand-in picture to swap for a photo of the business.');
    await expect(screen(page).getByText('4 photos already have a description')).toBeVisible();
    await expect.poll(() => s.filesRead).toBeGreaterThan(before);   // Files behind it read its photos again
    await close(page);
    await expect(screen(page)).toHaveCount(0);
    await expect(page.locator('#describe')).toBeFocused();
    expect(s.saves).toHaveLength(1);
  });

  test('closing with words not saved asks first; nothing is saved without Save', async ({ page }) => {
    const s = await files(page);
    await open(page);
    await press(page, 'Write descriptions');
    await expect(box(page, 4)).toHaveValue(DRAFT[GUESS.id]);
    await page.keyboard.press('Escape');
    const ask = page.locator('dialog.ask-yes');
    await expect(ask).toContainText('Close without saving?');
    await expect(ask).toContainText('4 descriptions aren’t saved yet.');
    await ask.getByRole('button', { name: 'Keep going' }).click();
    await expect(box(page, 4)).toHaveValue(DRAFT[GUESS.id]);
    await screen(page).locator('.phw-head').getByRole('button', { name: 'Close' }).click();   // the cross and the button at the foot do the same
    await ask.getByRole('button', { name: 'Close without saving' }).click();
    await expect(screen(page)).toHaveCount(0);
    await expect(page.locator('#describe')).toBeFocused();
    expect(s.saves).toEqual([]);
    // with nothing typed or drafted, it closes at once
    await open(page);
    await expect(screen(page).locator('.phw-row').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveCount(0);
    await expect(ask).toHaveCount(0);
  });

  test('with the AI off it says so, offers no draft, and what a person types is saved', async ({ page }) => {
    const s = await files(page, SITE, { ai: { ready: false, message: 'AI descriptions aren’t switched on right now. You can type each description yourself.' } });
    await open(page);
    await expect(screen(page)).toContainText('AI descriptions aren’t switched on right now. You can type each description yourself.');
    await expect(screen(page).getByRole('button', { name: /Write/ })).toHaveCount(0);
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published.');
    expect(s.saves).toEqual([{ items: [{ id: NAMED.id, words: 'Three black barber chairs', was: 'IMG_2034', by: 'person' }] }]);
    expect(s.drafts).toEqual([]);
  });

  test('the month’s AI running out part way keeps the drafts that came, says so, and leaves the rest to type', async ({ page }) => {
    const many = Array.from({ length: 11 }, (_, i) => photo(i + 11, `IMG_20${i + 11}`, 'file_name', 'That is the file’s name.'));
    const s = await files(page, many);
    s.onDraft = (_sent, n) => (n === 2 ? { status: 429, body: { error: 'ai_cost_ceiling', message: 'This month’s AI is used up on your plan. It starts again next month. You can type each description yourself.' } } : null);
    await open(page);
    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('8 are ready to check. This month’s AI is used up on your plan. It starts again next month. You can type each description yourself.');
    expect(s.drafts.map((d) => d.ids?.length)).toEqual([8, 3]);   // eight at a time
    await expect(box(page, 8)).toHaveValue('A draft for photo 18');
    await expect(box(page, 9)).toHaveValue('');
    await expect(screen(page).getByRole('button', { name: /Write/ })).toHaveCount(0);
    await expect(screen(page).locator('.phw-ai')).toContainText('This month’s AI is used up');
    await box(page, 9).fill('A shelf of hair wax tins');
    await expect(screen(page).getByRole('button', { name: 'Save 9 descriptions' })).toBeVisible();
  });

  test('an answer that never comes says so and changes nothing; pressing again works', async ({ page }) => {
    const s = await files(page);
    s.onDraft = (_sent, n) => (n === 1 ? { status: 502, body: { error: 'suggest_failed', message: 'The AI didn’t answer. Nothing was changed. Try again in a minute. You can type each description yourself.' } } : null);
    await open(page);
    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('The AI didn’t answer. Nothing was changed. Try again in a minute. You can type each description yourself.');
    await expect(box(page, 1)).toHaveValue('');
    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('4 are ready to check. Change any that are off, then press Save.');
  });

  test('a photo it won’t describe, or can’t open, says why and leaves its box to fill in', async ({ page }) => {
    const s = await files(page);
    s.onDraft = (sent) => ({ body: { data: { drafts: [{ id: NAMED.id, words: DRAFT[NAMED.id] }, { id: GUESS.id, words: DRAFT[GUESS.id] }], missed: (sent.ids || []).filter((x) => x === HOLD.id || x === STOCK.id).map((x) => (x === HOLD.id
      ? { id: x, reason: 'refused', message: 'The AI wouldn’t describe this photo. Please type a description yourself.' }
      : { id: x, reason: 'unreadable', message: 'This photo wouldn’t open, so there is no draft. Try again, or type a description yourself.' })) } } });
    await open(page);
    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('2 are ready to check. Change any that are off, then press Save. 2 have no draft, and each says why.');
    await expect(row(page, 2)).toContainText('The AI wouldn’t describe this photo. Please type a description yourself.');
    await expect(row(page, 3)).toContainText('This photo wouldn’t open, so there is no draft.');
    await expect(box(page, 2)).toHaveValue('');
    await expect(box(page, 2)).toBeEditable();
  });

  test('words typed while a draft is on its way stay; asked for again, the draft can be put back', async ({ page }) => {
    const s = await files(page);
    const first = held();
    s.onDraft = (sent, n) => (n === 1 ? first.gate : { body: { data: { drafts: [{ id: (sent.ids || [])[0], words: n === 2 ? 'Black barber chairs in a bright shop' : 'A tidy barber shop with three chairs' }], missed: [] } } });
    await open(page);
    await press(page, 'Write descriptions');
    await expect(screen(page).getByRole('button', { name: 'Stop' })).toBeVisible();
    await box(page, 1).fill('My three chairs');
    first.go();
    await expect(box(page, 4)).toHaveValue(DRAFT[GUESS.id]);
    await expect(box(page, 1)).toHaveValue('My three chairs');
    await expect(row(page, 1)).toContainText('You were typing, so your words stayed.');
    await expect(foot(page)).toHaveText('3 are ready to check. Change any that are off, then press Save.');   // what they typed isn't a draft to check
    // asked for again on that one photo: the draft takes its place, and theirs can come back
    await inRow(page, 1, 'Write again').click();
    await expect(box(page, 1)).toHaveValue('Black barber chairs in a bright shop');
    expect(s.drafts[1]).toEqual({ ids: [NAMED.id] });
    await inRow(page, 1, 'Write again').click();
    await expect(box(page, 1)).toHaveValue('A tidy barber shop with three chairs');
    await inRow(page, 1, 'Put my words back').click();   // still theirs, however many drafts came after them
    await expect(box(page, 1)).toHaveValue('My three chairs');
    await expect(inRow(page, 1, 'Put my words back')).toHaveCount(0);
  });

  test('a photo skipped, or described by hand, while the drafts are being written is left out, and out of the count', async ({ page }) => {
    const many = Array.from({ length: 11 }, (_, i) => photo(i + 11, `IMG_20${i + 11}`, 'file_name', 'That is the file’s name.'));
    const s = await files(page, many);
    const first = held();
    s.onDraft = (_sent, n) => (n === 1 ? first.gate : null);
    await open(page);
    await press(page, 'Write descriptions');
    await inRow(page, 9, 'Skip').click();
    await box(page, 10).fill('A shelf of hair wax tins');
    first.go();
    await expect(foot(page)).toHaveText('9 are ready to check. Change any that are off, then press Save.');
    expect(s.drafts.map((d) => d.ids)).toEqual([many.slice(0, 8).map((p) => p.id), [many[10].id]]);
    await expect(box(page, 10)).toHaveValue('A shelf of hair wax tins');
  });

  test('closed while Files is still reading its photos again, the focus isn’t lost', async ({ page }) => {
    await files(page);
    const reading = held(); let again = 0;
    await page.route(/\/functions\/v1\/presence\/assets\?/, async (route) => { again++; await reading.gate; await route.fallback(); });
    await open(page);
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toContainText('Saved.');
    await expect.poll(() => again).toBe(1);
    await page.locator('#describe').evaluate((b) => { (b as HTMLElement).dataset.old = 'yes'; });
    await close(page);
    await expect(page.locator('#describe')).toBeFocused();
    reading.go();
    await expect(page.locator('#describe')).not.toHaveAttribute('data-old', 'yes');   // the page has been drawn again
    await expect(page.locator('#describe')).toBeFocused();
  });

  test('changing a photo’s folder in its details never sends its description back', async ({ page }) => {
    await files(page);
    const sent: Array<Record<string, unknown>> = []; let note = '';
    await page.route(new RegExp(`/functions/v1/presence/assets/${DONE.id}$`), async (route) => {
      if (route.request().method() === 'PATCH') sent.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...(note ? { note } : {}), asset: { id: DONE.id, name: 'chairs', kind: 'image', mime: 'image/jpeg', alt_text: DONE.words, tags: [], collection: '', metadata: {}, asset_status: 'approved', state: 'approved', bytes: 200000, width: 1200, height: 900, created_at: '2026-12-01T10:00:00Z', thumb: DONE.thumb }, usage: [], versions: { has_history: false }, usage_complete: true, summary: { headline: '' } } }) });
    });
    // somebody described it while these details were open: a folder change must not put the old words back
    const change = async (box: string, words: string) => {
      await page.locator(`[data-open="${DONE.id}"]`).first().click();
      await page.locator(box).fill(words);
      await page.locator('#panel').getByRole('button', { name: 'Save details' }).click();
      await expect(page.locator('#panel #f-name')).toHaveCount(0);
    };
    await change('#f-col', 'Shop');
    expect(sent[0]).toMatchObject({ collection: 'Shop' });
    expect(sent[0]).not.toHaveProperty('alt_text');
    note = 'Saved. “A new chair” still has the old description in the post. Change it there.';
    await change('#f-alt', 'A barber trims a short grey beard');
    expect(sent[1]).toMatchObject({ alt_text: 'A barber trims a short grey beard' });
    await expect(page.getByText(note), 'a post that kept the old words is named').toBeVisible();
  });

  test('Replace keeps the words a person stood by, though they are the photo’s name too', async ({ page }) => {
    await files(page);
    const sent: Array<Record<string, unknown>> = [], answer = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    const asset = { id: DONE.id, name: 'Front counter', kind: 'image', mime: 'image/jpeg', alt_text: 'Front counter', tags: [], collection: '', metadata: { title: 'Front counter', alt_ok: 'Front counter' }, asset_status: 'approved', state: 'approved', favorite: false, bytes: 1000 };
    await page.route(new RegExp(`/functions/v1/presence/assets/${DONE.id}(/replace)?$`), (route) => answer(route, { asset, usage: [], usage_complete: true, versions: { has_history: false, prior: null }, summary: { headline: '' } }));
    await page.route('**/functions/v1/presence/media/upload-url', (route) => { sent.push(route.request().postDataJSON()); return answer(route, { media_id: DONE.id, upload_url: 'https://files.example/put' }); });
    await page.route('https://files.example/**', (route) => route.fulfill({ status: 200, body: '' }));
    await page.locator(`[data-open="${DONE.id}"]`).first().click();
    await expect(page.locator('#panel #f-alt')).toHaveValue('Front counter');
    await page.locator('#replacer').setInputFiles({ name: 'counter-in-june.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    await page.locator('dialog[open]').getByRole('button', { name: 'Replace' }).click();
    await expect.poll(() => sent.map((x) => x.alt_text)).toEqual(['Front counter']);
  });

  test('Stop asks for no more, and keeps what was written', async ({ page }) => {
    const many = Array.from({ length: 20 }, (_, i) => photo(i + 11, `IMG_20${i + 11}`, 'file_name', 'That is the file’s name.'));
    const s = await files(page, many);
    const first = held();
    s.onDraft = (_sent, n) => (n === 1 ? first.gate : null);
    await open(page);
    await screen(page).getByRole('button', { name: 'Write descriptions' }).dblclick();   // a double press starts it once, and doesn't stop it
    await expect(foot(page)).toHaveText('Writing 20 descriptions. The first ones take a few seconds.');
    await page.clock.fastForward(1000);   // past the moment in which a second press is taken for a double one
    await press(page, 'Stop');
    await expect(foot(page)).toHaveText('Stopping after these.');
    first.go();
    await expect(foot(page)).toHaveText('Stopped. 8 are ready to check.');
    expect(s.drafts).toHaveLength(1);
    await expect(screen(page).getByRole('button', { name: 'Write descriptions' })).toBeVisible();   // twelve are left
  });

  test('a draft that comes after its photo was left as it was, or saved, is dropped: it never replaces words nobody saw go', async ({ page }) => {
    const s = await files(page);
    const one = held(), two = held(), three = held();
    s.onDraft = (_sent, n) => [one, two, three][n - 1].gate;
    await open(page);
    // left as it was before the draft came
    await screen(page).getByText('One photo already has a description').click();
    await inRow(page, 6, 'Write again').click();
    await inRow(page, 6, 'Leave it as it was').click();
    one.go();
    await expect(row(page, 6)).not.toHaveAttribute('aria-busy', 'true');
    // saved before the draft came: their own words were typed, and the draft was only to compare
    await box(page, 1).fill('My three chairs');
    await inRow(page, 1, 'Write again').click();
    await press(page, 'Save 1 description');
    await expect(foot(page)).toContainText('Saved.');
    two.go();
    // skipped while it was being written: back again, it is as it was
    await inRow(page, 2, 'Write this one').click();
    await inRow(page, 2, 'Skip').click();
    three.go();
    await inRow(page, 2, 'Undo').click();
    await expect(box(page, 2)).toHaveValue('');
    await expect(row(page, 6)).toContainText('“A barber trims a beard with small scissors”');
    await expect(row(page, 1)).toContainText('“My three chairs”');
    await expect(screen(page).getByRole('button', { name: 'Save', exact: true }), 'nothing waits to be saved').toHaveAttribute('aria-disabled', 'true');
    expect(s.drafts.length).toBe(3);
    expect(s.saves).toEqual([{ items: [{ id: NAMED.id, words: 'My three chairs', was: 'IMG_2034', by: 'person' }] }]);
  });

  test('a person’s own words are out of the way, and replaced only when they ask for that photo again', async ({ page }) => {
    const s = await files(page);
    await open(page);
    await screen(page).getByText('One photo already has a description').click();
    await expect(row(page, 6)).toContainText('“A barber trims a beard with small scissors”');
    await expect(row(page, 6)).toContainText('The Photo gallery section “Our work” on your Home page and 2 other places');
    await inRow(page, 6, 'Write again').click();
    await expect(box(page, 6)).toHaveValue(DRAFT[DONE.id]);
    expect(s.drafts).toEqual([{ ids: [DONE.id], again: true }]);
    await inRow(page, 6, 'Put my words back').click();
    await expect(box(page, 6)).toHaveValue(DONE.words);
    await expect(screen(page).getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-disabled', 'true');   // back as it was: nothing to save
    await inRow(page, 6, 'Leave it as it was').click();
    await expect(inRow(page, 6, 'Change')).toBeFocused();
    await inRow(page, 6, 'Change').click();
    await box(page, 6).fill('A barber trims a short grey beard');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toContainText('Saved.');
    expect(s.saves).toEqual([{ items: [{ id: DONE.id, words: 'A barber trims a short grey beard', was: DONE.words, by: 'person' }] }]);
    // the stand-in is named and never offered a description
    await screen(page).getByText('One stand-in picture to swap').click();
    await expect(row(page, 5)).toContainText('Swap it for a photo of the business, then describe that.');
    await expect(row(page, 5).getByRole('textbox')).toHaveCount(0);
  });

  test('words that are right as they are can be kept, and a file’s name can’t', async ({ page }) => {
    const s = await files(page);
    await open(page);
    await expect(inRow(page, 1, 'Keep these words')).toHaveCount(0);
    await inRow(page, 4, 'Keep these words').click();
    await expect(box(page, 4)).toHaveValue('Front counter');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved.');   // nothing on the site changes, so nothing is said to go live
    expect(s.saves).toEqual([{ items: [{ id: GUESS.id, words: 'Front counter', was: 'Front counter', by: 'person' }] }]);
  });

  test('a photo someone else described meanwhile keeps their words, however often Save is pressed; one that failed can be saved again', async ({ page }) => {
    const s = await files(page);
    s.onSave = (sent, n) => (n > 1 ? null : { body: { data: { saved: [{ id: STOCK.id, words: DRAFT[STOCK.id], posts_left: ['Spring hours', 'Winter hours'] }], left: [
      { id: NAMED.id, reason: 'changed', message: 'Someone changed this photo’s description a moment ago, so theirs was kept.', words: 'Chairs by the mirror' },
      { id: HOLD.id, reason: 'failed', message: 'This one didn’t save. Press Save again.' },
      { id: GUESS.id, reason: 'not_here', message: 'This photo isn’t on the site any more, so nothing was saved for it.' },
    ].filter((l) => (sent.items || []).some((i) => i.id === l.id)) } } });
    await open(page);
    await press(page, 'Write descriptions');
    await press(page, 'Save 4 descriptions');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published. 3 didn’t save, and each says why. “Spring hours” and “Winter hours” still have the old words in the posts themselves. Change them there.');
    await expect(row(page, 1)).toContainText('“Chairs by the mirror”');
    await expect(row(page, 1)).toContainText('Someone changed this photo’s description a moment ago, so theirs was kept.');
    await expect(row(page, 4)).toContainText('This photo isn’t on the site any more');
    await expect(row(page, 4).getByRole('textbox')).toHaveCount(0);
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published. “Spring hours” and “Winter hours” still have the old words in the posts themselves. Change them there.');
    expect(s.saves[1], 'the next press leaves their words alone').toEqual({ items: [{ id: HOLD.id, words: DRAFT[HOLD.id], was: 'Placeholder', by: 'ai' }] });
    // the draft is a press away, for whoever wants it after all
    await inRow(page, 1, 'Put the last draft back').click();
    await expect(box(page, 1)).toHaveValue(DRAFT[NAMED.id]);
    await expect(row(page, 1)).toContainText('Now: “Chairs by the mirror”');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toContainText('Saved.');
    expect(s.saves[2]).toEqual({ items: [{ id: NAMED.id, words: DRAFT[NAMED.id], was: 'Chairs by the mirror', by: 'ai', again: true }] });
  });

  test('a Save that fails keeps every word in its box', async ({ page }) => {
    const s = await files(page);
    s.onSave = (_sent, n) => (n === 1 ? { status: 502, body: { error: 'save_failed', message: 'Those descriptions didn’t save. Nothing was changed. Press Save again.', data: { saved: [], left: [{ id: NAMED.id, reason: 'failed', message: 'This one didn’t save. Press Save again.' }] } } }
      : n === 2 ? { status: 409, body: { error: 'stale_draft', message: 'This site changed since you opened it. Refresh to load the latest.' } } : null);
    await open(page);
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Those descriptions didn’t save. Nothing was changed. Press Save again.');
    await expect(box(page, 1)).toHaveValue('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('This site changed since you opened it. Refresh to load the latest.');
    await expect(row(page, 1), 'both were answered, so nobody is told it may have saved').toContainText('Now: “IMG_2034”');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published.');
  });

  test('after a Save nobody answered, words put back take a Save too: the draft may be on the site', async ({ page }) => {
    const s = await files(page);
    s.onSave = (_sent, n) => (n % 2 ? { status: DROPPED, body: {} } : null);
    await open(page);
    await screen(page).getByText('One photo already has a description').click();
    const said = 'The last Save may have changed this one. Press Save to put these words back.';
    const lost = async () => {
      await inRow(page, 6, 'Write again').click();
      await expect(box(page, 6)).toHaveValue(DRAFT[DONE.id]);
      await press(page, 'Save 1 description');
      await expect(foot(page)).toHaveText('No answer came, so those descriptions may not have saved. Check your connection, then press Save again.');
    };
    const putBack = { items: [{ id: DONE.id, words: DONE.words, was: DONE.words, by: 'person', sent: [DRAFT[DONE.id]] }] };
    await lost();
    await inRow(page, 6, 'Put my words back').click();
    await expect(box(page, 6)).toHaveValue(DONE.words);
    await expect(row(page, 6)).toContainText(said);
    await expect(row(page, 6), 'nobody knows what it has now').toContainText('Before the last Save: “A barber trims a beard with small scissors”');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved.');
    expect(s.saves[1]).toEqual(putBack);
    // the same by the other button: it doesn't say it is as it was while nobody knows that
    await lost();
    await inRow(page, 6, 'Leave it as it was').click();
    await expect(box(page, 6)).toHaveValue(DONE.words);
    await expect(row(page, 6)).toContainText(said);
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved.');
    expect(s.saves[3]).toEqual(putBack);
    await expect(row(page, 6)).toContainText('“A barber trims a beard with small scissors”');
    await expect(screen(page).getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-disabled', 'true');
  });

  test('skipped or closed after a Save nobody answered: it says the photo may have changed, and Files looks again', async ({ page }) => {
    const s = await files(page);
    s.onSave = () => ({ status: DROPPED, body: {} });
    await open(page);
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toContainText('No answer came');
    await inRow(page, 1, 'Skip').click();
    await expect(row(page, 1)).toContainText('Skipped for now. The last Save may have changed it already.');
    const before = s.filesRead;
    await close(page);
    await expect(screen(page)).toHaveCount(0);
    await expect.poll(() => s.filesRead).toBeGreaterThan(before);
    await expect(page.locator('#describe')).toBeFocused();
  });

  test('a post that kept the old words is named for as long as that is true, and told them again with the next Save', async ({ page }) => {
    const many = Array.from({ length: 11 }, (_, i) => photo(i + 11, `IMG_20${i + 11}`, 'file_name', 'That is the file’s name.'));
    const s = await files(page, many);
    const second = held();
    s.onDraft = (_sent, n) => (n === 2 ? second.gate : null);
    s.onSave = (sent, n) => ({ body: { data: { saved: (sent.items || []).map((x, i) => ({ id: x.id, words: x.words, ...(n < 3 && !i ? { posts_left: ['Spring hours'] } : {}) })), left: [], ...(n === 2 ? { posts_unsure: true } : {}) } } });
    await open(page);
    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('Writing 11 descriptions. 8 ready to check so far.');
    await press(page, 'Save 8 descriptions');
    const still = '“Spring hours” still has the old words in the post itself. Change them there.';
    await expect(foot(page)).toHaveText(`Saved 8 descriptions. They go live the next time this site is published. ${still}`);
    second.go();
    await expect(foot(page), 'three are left to check, and that is what Save says too').toHaveText(`3 are ready to check. Change any that are off, then press Save. ${still}`);
    await expect(screen(page).getByRole('button', { name: 'Save 3 descriptions' })).toBeVisible();
    // the next Save of that photo says which words the post still has
    await screen(page).getByText('8 photos already have a description').click();
    await inRow(page, 1, 'Change').click();
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 4 descriptions');
    const first = (n: number) => (s.saves[n].items || []).find((x) => x.id === many[0].id);
    expect(first(1)).toEqual({ id: many[0].id, words: 'Three black barber chairs', was: 'A draft for photo 11', by: 'person', had: ['IMG_2011'] });
    await expect(foot(page), 'no answer about the post: nobody is told it still has them').toHaveText('Saved 4 descriptions. They go live the next time this site is published. “Spring hours” may still have the old words in the post itself. Check it there.');
    await inRow(page, 1, 'Change').click();
    await box(page, 1).fill('Three black chairs');
    await press(page, 'Save 1 description');
    expect(first(2)?.had).toEqual(['IMG_2011', 'A draft for photo 11']);
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published.');
    await inRow(page, 1, 'Change').click();
    await box(page, 1).fill('Three chairs');
    await press(page, 'Save 1 description');
    await expect.poll(() => s.saves.length).toBe(4);
    expect(first(3)).not.toHaveProperty('had');   // the post has them now
  });

  test('their own words stay a press away after someone else’s are kept and a new draft comes', async ({ page }) => {
    const s = await files(page);
    s.onSave = () => ({ body: { data: { saved: [], left: [{ id: NAMED.id, reason: 'changed', message: 'Someone changed this photo’s description a moment ago, so theirs was kept.', words: 'Chairs by the mirror' }] } } });
    await open(page);
    await box(page, 1).fill('My three chairs');
    await press(page, 'Save 1 description');
    await expect(row(page, 1)).toContainText('“Chairs by the mirror”');
    await inRow(page, 1, 'Write again').click();
    await expect(box(page, 1)).toHaveValue(DRAFT[NAMED.id]);
    await inRow(page, 1, 'Put my words back').click();
    await expect(box(page, 1)).toHaveValue('My three chairs');
    await expect(row(page, 1)).toContainText('Now: “Chairs by the mirror”');
    // and so they do when the box is emptied before the next draft
    await box(page, 4).fill('Our own counter');
    await inRow(page, 4, 'Write again').click();
    await expect(box(page, 4)).toHaveValue(DRAFT[GUESS.id]);
    await box(page, 4).fill('');
    await inRow(page, 4, 'Write this one').click();
    await expect(box(page, 4)).toHaveValue(DRAFT[GUESS.id]);
    await inRow(page, 4, 'Put my words back').click();
    await expect(box(page, 4)).toHaveValue('Our own counter');
    // …and when it is a draft over their own words that somebody else's took the place of
    s.onSave = () => ({ body: { data: { saved: [], left: [{ id: HOLD.id, reason: 'changed', message: 'Someone changed this photo’s description a moment ago, so theirs was kept.', words: 'The shop window at night' }] } } });
    await inRow(page, 4, 'Skip').click();
    await inRow(page, 1, 'Leave it as it was').click();
    await box(page, 2).fill('Our own two barbers');
    await inRow(page, 2, 'Write again').click();
    await expect(box(page, 2)).toHaveValue(DRAFT[HOLD.id]);
    await press(page, 'Save 1 description');
    await expect(row(page, 2)).toContainText('“The shop window at night”');
    await inRow(page, 2, 'Put my words back').click();
    await expect(box(page, 2)).toHaveValue('Our own two barbers');
  });

  test('after a Save nobody answered, no line on the screen says more than anyone knows', async ({ page }) => {
    const s = await files(page);
    // that Save had landed: the server has words for the photo, and turns away a draft nobody asked for again
    s.onSave = (_sent, n) => (n === 1 ? { status: DROPPED, body: {} } : null);
    s.onDraft = (sent) => (sent.again ? null : { body: { data: { drafts: (sent.ids || []).filter((x) => x !== HOLD.id).map((x) => ({ id: x, words: DRAFT[x] })), missed: [{ id: HOLD.id, reason: 'has_words', message: 'Someone already described this photo, so it was left alone.' }] } } });
    await open(page);
    await box(page, 2).fill('Two barbers at the window');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('No answer came, so those descriptions may not have saved. Check your connection, then press Save again.');
    await expect(row(page, 2), 'it may not say that any more').toContainText('Before the last Save: “Placeholder”.');
    await expect(row(page, 2)).not.toContainText('It only says');
    // it was this person, not someone else, who described it
    await box(page, 2).fill('');
    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('3 are ready to check. Change any that are off, then press Save. One has no draft, and says why.');
    await expect(row(page, 2)).toContainText('This photo has a description now, maybe from your last Save. For a new draft, press Write this one.');
    await inRow(page, 2, 'Write this one').click();
    await expect(box(page, 2)).toHaveValue(DRAFT[HOLD.id]);
    expect(s.drafts.at(-1)).toEqual({ ids: [HOLD.id], again: true });
    await expect(foot(page), 'a draft that comes doesn’t take the warning away').toHaveText('A new draft is ready to check. The last Save may not have gone through. Press Save again.');
    await box(page, 2).fill('Two barbers at the window');
    await close(page);
    await expect(page.getByRole('dialog', { name: 'Close without saving?' })).toContainText('4 descriptions may not be saved yet.');
    await page.getByRole('button', { name: 'Keep going' }).click();
    await press(page, 'Save 4 descriptions');
    await expect(foot(page)).toHaveText('Saved 4 descriptions. They go live the next time this site is published.');
  });

  test('a post that had the old words before a Save nobody answered may have the new ones by now', async ({ page }) => {
    const s = await files(page, [NAMED, DONE]);
    s.onSave = (sent, n) => (n === 2 ? { status: DROPPED, body: {} } : { body: { data: { saved: (sent.items || []).map((x) => ({ id: x.id, words: x.words, ...(n === 1 ? { posts_left: ['Spring hours'] } : {}) })), left: [] } } });
    await open(page);
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published. “Spring hours” still has the old words in the post itself. Change them there.');
    await screen(page).getByText('2 photos already have a description').click();
    await inRow(page, 1, 'Change').click();
    await box(page, 1).fill('Three chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('No answer came, so those descriptions may not have saved. Check your connection, then press Save again. “Spring hours” may still have the old words in the post itself. Check it there.');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published.');
  });

  test('a long Save that stops part way says how many are left, and never that nothing changed', async ({ page }) => {
    const many = Array.from({ length: 30 }, (_, i) => photo(i + 1, `IMG_20${10 + i}`, 'file_name', 'That is the file’s name.'));
    const s = await files(page, many);
    const all = (sent: Sent, but = '') => ({ body: { data: { saved: (sent.items || []).filter((x) => x.id !== but).map((x) => ({ id: x.id, words: x.words })), left: but ? [{ id: but, reason: 'changed', message: 'Someone changed this photo’s description a moment ago, so theirs was kept.', words: 'Chairs by the mirror' }] : [] } } });
    s.onSave = (sent, n) => (n === 1 ? all(sent, many[6].id) : n === 5 ? all(sent) : n === 4 ? { status: DROPPED, body: {} } : n === 2
      ? { status: 502, body: { error: 'save_failed', message: 'Those descriptions didn’t save. Nothing was changed. Press Save again.', data: { saved: [], left: (sent.items || []).map((x) => ({ id: x.id, reason: 'failed', message: 'This one didn’t save. Press Save again.' })) } } }
      : { status: 504, body: {} });
    await open(page);
    await press(page, 'Write descriptions');
    await expect(foot(page)).toContainText('30 are ready to check.', { timeout: 15000 });
    await press(page, 'Save 30 descriptions');
    await expect(foot(page)).toHaveText('Saved 24 descriptions. They go live the next time this site is published. One was left alone, and says why. The other 5 didn’t save. Press Save again.');
    await expect(row(page, 7)).toContainText('so theirs was kept');
    // no answer at all: it may have saved, so nobody is told that it didn't
    await press(page, 'Save 5 descriptions');
    await expect(foot(page)).toHaveText('No answer came, so those descriptions may not have saved. Press Save again in a minute.');
    await press(page, 'Save 5 descriptions');
    await expect(foot(page)).toHaveText('No answer came, so those descriptions may not have saved. Check your connection, then press Save again.');
    await press(page, 'Save 5 descriptions');
    await expect(foot(page)).toHaveText('Saved 5 descriptions. They go live the next time this site is published.');
    expect(s.saves.map((x) => (x.items || []).length)).toEqual([25, 5, 5, 5, 5]);
  });

  test('a Save whose answer can’t be read is one nobody answered', async ({ page }) => {
    const s = await files(page);
    s.onSave = (_sent, n) => (n === 1 ? { body: {} } : null);
    await open(page);
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('No answer came, so those descriptions may not have saved. Press Save again in a minute.');
    await expect(row(page, 1)).toContainText('Before the last Save: “IMG_2034”');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published.');
    expect(s.saves[1]).toEqual({ items: [{ id: NAMED.id, words: 'Three black barber chairs', was: 'IMG_2034', by: 'person' }] });
  });

  test('a photo the database never answered about may have saved, and is said that way', async ({ page }) => {
    const s = await files(page, [NAMED, GUESS]);
    s.onSave = (_sent, n) => (n > 1 ? null : { body: { data: { saved: [{ id: NAMED.id, words: 'Three black barber chairs' }], left: [{ id: GUESS.id, reason: 'no_answer', message: 'No answer came for this one, so it may not have saved. Press Save again.' }] } } });
    await open(page);
    await box(page, 1).fill('Three black barber chairs');
    await box(page, 2).fill('A wooden counter with a till');
    await press(page, 'Save 2 descriptions');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published. One may not have saved, and says why.');
    await expect(row(page, 2)).toContainText('No answer came for this one, so it may not have saved. Press Save again.');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saved. It goes live the next time this site is published.');
  });

  test('a Save nobody answered is told with the next one, so their own words are never taken for someone else’s; and nothing in a row moves while it saves', async ({ page }) => {
    const s = await files(page), gate = held();
    s.onSave = async (_sent, n) => (n === 1 ? { status: DROPPED, body: {} } : n === 3 ? gate.gate : null);
    await open(page);
    await box(page, 1).fill('Three blak barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toContainText('may not have saved');
    await box(page, 1).fill('Three black barber chairs');
    await press(page, 'Save 1 description');
    await expect(foot(page)).toContainText('Saved.');
    expect(s.saves[1]).toEqual({ items: [{ id: NAMED.id, words: 'Three black barber chairs', was: 'IMG_2034', by: 'person', sent: ['Three blak barber chairs'] }] });
    // their own words can't be put back under a Save that is on its way with the draft
    await screen(page).getByText('2 photos already have a description').click();
    await inRow(page, 6, 'Write again').click();
    await expect(box(page, 6)).toHaveValue(DRAFT[DONE.id]);
    await press(page, 'Save 1 description');
    await expect(foot(page)).toHaveText('Saving…');
    for (const name of ['Put my words back', 'Leave it as it was']) await expect(inRow(page, 6, name)).toHaveAttribute('aria-disabled', 'true');
    await inRow(page, 6, 'Put my words back').click({ force: true });
    await expect(box(page, 6)).toHaveValue(DRAFT[DONE.id]);
    gate.go();
    await expect(foot(page)).toContainText('Saved.');
    await expect(row(page, 6)).toContainText(`“${DRAFT[DONE.id]}”`);
    await expect(inRow(page, 6, 'Change')).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('a list that won’t load says so and can be tried again; a site with nothing to do says that', async ({ page }) => {
    const s = await files(page);
    s.onList = (n) => (n === 1 ? { status: 502, body: { error: 'read_failed', message: 'x' } } : n === 2 ? null : { body: { data: { photos: n === 3 ? [DONE] : [], counts: {}, ai: { ready: true }, draft_max: 8, save_max: 25 } } });
    await open(page);
    await expect(screen(page).locator('.phw-count')).toHaveText('We couldn’t read this site’s photos just now. Nothing was changed. Try again in a moment.');
    await press(page, 'Try again');
    await expect(screen(page).locator('.phw-count')).toContainText('4 of the 6 photos');
    await close(page);
    await open(page);
    await expect(screen(page).locator('.phw-count')).toHaveText('The one photo on this site has a description.');
    await expect(screen(page).getByRole('button', { name: /Write descriptions/ })).toHaveCount(0);
    await close(page);
    await open(page);
    await expect(screen(page).locator('.phw-count')).toHaveText('There are no photos on this site yet. Once there are, the ones that need a description show here.');
    await close(page);
  });

  test('the editor’s Search tab opens the same screen; its Save keeps the editor in step, and the list is read again', async ({ page }) => {
    await pinClock(page, '2026-12-21T18:00:00Z', { ticking: true });
    const s = stand(), read = { visibility: 0, media: 0, changes: 0 };
    const task = { key: 'health:accessibility.img_alt_missing', priority: 'medium', done: false, title: 'Describe 4 photos for Google', sub: 'Google can’t see pictures. It reads their descriptions.', go: 'files' };
    const inPost = (words: string) => `Hello.\n\n![${words}](media:${STOCK.id})`;
    const llms = { key: 'llms', priority: 'medium', done: false, title: 'Write your llms.txt for AI tools', sub: 'A short file that tells ChatGPT and Claude what you do.', go: 'tool:llms' };
    await installApp(page, { api: {
      '/changes': () => { read.changes++; return { data: { count: s.saves.length ? 4 : 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: s.saves.length > 1 ? 'saved-2' : 'before' } }; },
      '/settings': { data: { blocks: [], section_meta: {}, pages: [], search_hidden: false, llms_txt: null } },
      '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [{ id: id(80), title: 'A new chair', slug: 'a-new-chair', status: 'published', body_md: inPost(STOCK.words), tags: [], published_at: '2026-12-01T00:00:00Z' }] },
      '/media': () => { read.media++; return { data: [] }; },
      '/site': { data: { site: { id: id(90), status: 'live', edition: 'presence', custom_domain: 'maple.example', template_slug: 'bistro', last_published_at: '2026-12-01T00:00:00Z', netlify_site_id: 'n1' }, identity: { business_name: 'Maple & Main Barbers' }, location: null } },
      '/visibility': () => { read.visibility++; return { data: { state: 'ready', address: { url: 'https://maple.example/', domain: 'maple.example', hosted: true }, score: null, ai: null,
        console: { status: 'disconnected', health: 'unknown', reason: '', connect_href: '/connections.html', readiness: 'waiting', unavailable: false, has_data: false }, listing: { status: 'disconnected', health: 'unknown', reason: '', connect_href: '/connections.html', property: null, data: null },
        tools: { ready: true, redirects: 0, verification: { google: false, bing: false }, sitemap: 'https://maple.example/sitemap.xml', llms: { set: false, chars: 0, url: 'https://maple.example/llms.txt', max: 4000 }, hidden: false },
        tasks: s.saves.length ? [llms] : [task, llms], movers: null, follow: { count: 0, max: 10 } } }; },
    } as never });
    await server(page, s, SITE);
    await page.goto('/presence.html#search');
    await page.locator(`[data-task="${task.key}"]`).getByRole('button', { name: 'Describe: Describe 4 photos for Google' }).click();
    await expect(screen(page).locator('.phw-count')).toContainText('4 of the 6 photos on this site need a description.');
    await press(page, 'Write descriptions');
    await expect(foot(page)).toHaveText('4 are ready to check. Change any that are off, then press Save.');
    // a Save the server stumbled on, and one with no connection: said here, and nothing written is lost.
    // The editor's own words for no connection promise to send it later, and nothing sends these again.
    s.onSave = (sent, n) => (n === 1 ? { status: 502, body: { error: 'save_failed', message: 'Those descriptions didn’t save. Nothing was changed. Press Save again.', data: { saved: [], left: [] } } }
      : { body: { data: { saved: (sent.items || []).map((x) => ({ id: x.id, words: x.words })), left: [], posts: [{ id: id(80), body_md: inPost(DRAFT[STOCK.id]) }] } } });
    await press(page, 'Save 4 descriptions');
    await expect(foot(page)).toHaveText('Those descriptions didn’t save. Nothing was changed. Press Save again.');
    await page.context().setOffline(true);
    await press(page, 'Save 4 descriptions');
    await expect(foot(page)).toHaveText('No answer came, so those descriptions may not have saved. Check your connection, then press Save again.');
    await page.context().setOffline(false);
    const before = { ...read };
    await press(page, 'Save 4 descriptions');
    await expect(foot(page)).toHaveText('Saved 4 descriptions. They go live the next time this site is published.');
    expect(s.named, 'it names the version of the draft the editor holds').toEqual(['before', 'before']);
    expect(await page.evaluate('S.draftHash'), 'and the editor holds the new one').toBe('saved-2');
    // the blog's writing screen opens a post from the page's copy and sends all of its text with any edit
    expect(await page.evaluate('S.posts[0].body_md'), 'the post here has the new words too').toBe(inPost(DRAFT[STOCK.id]));
    await expect.poll(() => read.visibility > before.visibility && read.media > before.media).toBe(true);
    await expect.poll(() => read.changes, { message: 'what waits to be published is read again too' }).toBeGreaterThan(before.changes);
    await expect(page.locator(`[data-task="${task.key}"]`)).toHaveCount(0);
    await close(page);
    await expect(screen(page)).toHaveCount(0);
    await expect(page.locator('#seoTasks button:focus')).toHaveCount(1);   // its own row is done, so the focus goes to the list
  });

  test('someone who may only look isn’t offered it', async ({ page }) => {
    await files(page, SITE, { context: { data: { site_role: 'member', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, capabilities: ['view_all'], landing: '/today.html', attention_count: 0, nav: [], plan_key: 'presence', upsell: null } } });
    await expect(page.locator('.nudge')).toContainText('need a description');
    await expect(page.locator('#describe')).toHaveCount(0);
    await expect(page.locator('#tidy')).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`at phone size it fills the screen and every control is big enough to tap, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 375, height: 812 });
      const s = await files(page);
      s.onDraft = () => ({ body: { data: { drafts: [{ id: NAMED.id, words: DRAFT[NAMED.id] }], missed: [{ id: HOLD.id, reason: 'refused', message: 'The AI wouldn’t describe this photo. Please type a description yourself.' }] } } });
      await expect(page.locator('.nudge')).toBeVisible();
      expect(say(await smallTargets(page, '.nudge')), 'the line on Files that opens it').toBe('');
      await open(page);
      await press(page, 'Write descriptions');
      await expect(box(page, 1)).toHaveValue(DRAFT[NAMED.id]);
      await screen(page).getByText('One photo already has a description').click();
      const at = await screen(page).boundingBox();
      expect(at && [Math.round(at.x), Math.round(at.y), Math.round(at.width)]).toEqual([0, 0, 375]);
      expect(await page.evaluate(() => { const b = document.querySelector('.phw-body') as HTMLElement; return b.scrollWidth - b.clientWidth; }), 'nothing runs off the side').toBe(0);
      expect(await box(page, 1).evaluate((b) => parseFloat(getComputedStyle(b).fontSize)), 'an iPhone zooms in on a box with smaller words').toBeGreaterThanOrEqual(16);
      expect(say(await smallTargets(page, 'dialog.phw'))).toBe('');
      const axe = await new AxeBuilder({ page }).include('dialog.phw').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`on a computer it reads well, ${scheme}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop-chromium', 'the phone size has a test of its own');
      await page.emulateMedia({ colorScheme: scheme });
      await files(page);
      await open(page);
      await press(page, 'Write descriptions');
      await expect(box(page, 1)).toHaveValue(DRAFT[NAMED.id]);
      await screen(page).getByText('One photo already has a description').click();
      const axe = await new AxeBuilder({ page }).include('dialog.phw').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
      const nudge = await new AxeBuilder({ page }).include('.nudge').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(nudge.violations.map((v) => v.id)).toEqual([]);
    });
  }
});
