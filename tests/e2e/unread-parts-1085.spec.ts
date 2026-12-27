import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { API } from './helpers/editor';
import { pinClock } from './helpers/clock';

// Builder item 1085: the editor reads the site's lists and its pages in one go, and a part that couldn't be read counted as
// empty. An owner with services read "Your services are waiting for the first one", and one failed read during Load the latest
// closed every open card with its unsaved words, under "Everything saved". Now a part that can't be read is asked for once more.
// Opened without it, a list says that it couldn't load, with Try again, and a page without its sections doesn't open, since one
// added there would have taken the place of all the others. Read again, all of it comes or nothing here changes, and a save
// built on what was here before is never taken for one built on the newest. Every name is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });

type Row = Record<string, unknown> & { id: string };
type Part = 'offerings' | 'faqs' | 'testimonials' | 'posts' | 'media' | 'settings';
const LISTS: Record<Exclude<Part, 'settings'>, { rows: Row[]; at: string; host: string; has: string; empty: string; words: string }> = {
  offerings: { rows: [{ id: 'o1', name: 'Hedge trimming', category: 'Garden', price_text: '$45', description: 'Neat and level.', is_visible: true, sort_order: 0 }, { id: 'o2', name: 'Lawn care', category: 'Garden', price_text: '$60', description: '', is_visible: true, sort_order: 1 }],
    at: '#offerings', host: '#offeringsWrap', has: 'Hedge trimming', empty: 'waiting for the first one', words: 'Your services couldn’t load just now.' },
  faqs: { rows: [{ id: 'f1', question: 'Is there parking?', answer: 'Out back.', is_visible: true, sort_order: 0 }], at: '#faqs', host: '#faqList', has: 'Is there parking?', empty: 'The first question customers ask', words: 'Your questions couldn’t load just now.' },
  testimonials: { rows: [{ id: 't1', quote: 'So kind.', author: 'Maria G.', is_visible: true, sort_order: 0 }], at: '#testimonials', host: '#tesList', has: 'So kind.', empty: 'Someone has said something kind', words: 'Your testimonials couldn’t load just now.' },
  posts: { rows: [{ id: 'p1', title: 'Summer patio', slug: 'summer-patio', body: 'Open late.', status: 'draft', updated_at: '2026-07-01T00:00:00Z' }], at: '#updates', host: '#postList', has: 'Summer patio', empty: 'Your first post can be one sentence', words: 'Your posts couldn’t load just now.' },
  media: { rows: [{ id: 'm1', alt_text: 'The garden in June', mime: 'image/jpeg', kind: 'image', thumb: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', original_name: 'garden.jpg' }], at: '#media', host: '#mediaGrid', has: '', empty: 'No photos yet.', words: 'Your photos couldn’t load just now.' },
};
const PLURAL = { offerings: 'services', faqs: 'questions', testimonials: 'testimonials', posts: 'posts', media: 'photos', settings: 'pages' };

/** The editor on a pretend server. `line.lost`: the parts that can't be read; `line.gone`: those whose answer never comes;
 *  `line.slow`: what a read of the pages waits for, bringing them as they stood when it was asked; `line.unnamed`: the draft's version
 *  can't be read. `inOne`: the start-up answer brings the parts, but for these, which it couldn't
 *  read. `version`: the draft's, moved by each save, a restore and `elsewhere()`. */
async function open(page: Page, at: string, line: { lost?: Part[]; gone?: Part[]; slow?: Promise<void>; unnamed?: boolean } = {}, inOne?: Part[]) {
  const has = { offerings: LISTS.offerings.rows.map((r) => ({ ...r })) }, world = { version: 'v1', reads: [] as string[], saves: [] as Array<{ how: string; body: Record<string, unknown>; named: string | null; took: boolean }> };
  const settings = { blocks: [{ type: 'title', title: 'Welcome in' }, { type: 'cta', text: 'Ready to begin?', button: 'Book now', url: 'https://x.example' }], section_meta: { blocks: [], pages: {} }, pages: [] as unknown[] };
  const rowsOf = (p: Part) => (p === 'settings' ? settings : p === 'offerings' ? has.offerings : LISTS[p].rows);
  const said = (p: Part) => ({ error: 'read_failed', message: `We couldn’t load your ${PLURAL[p]} just now.` });
  const site = (API['/site'] as { data: Record<string, unknown> }).data;
  await installApp(page, { api: { ...API, ...(inOne ? { '/site': { data: site, parts: Object.fromEntries((Object.keys(PLURAL) as Part[]).map((p) => [p, inOne.includes(p) ? { status: 502, error: 'read_failed' } : { data: rowsOf(p) }])) } } : {}) } as never });
  const say = (route: Route, status: number, body: unknown, left?: string) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'X-Draft-Version', ...(left ? { 'X-Draft-Version': left } : {}) }, body: JSON.stringify(body) });
  await page.route(/\/functions\/v1\/presence\/changes(\?|$)/, (route) => line.unnamed ? say(route, 502, { error: 'read_failed' }) : say(route, 200, { data: { count: 1, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: world.version } }));
  await page.route(/\/functions\/v1\/presence\/(offerings|faqs|testimonials|posts|media|settings)(\/[^/?]+)?(\?|$)/, async (route) => {
    const [, col, id] = /\/presence\/([a-z]+)(?:\/([^/?]+))?/.exec(route.request().url())! as unknown as [string, Part, string | undefined], how = route.request().method();
    if (how === 'OPTIONS') return route.fallback();
    if (how === 'GET') {
      world.reads.push(col);
      const now = JSON.parse(JSON.stringify(rowsOf(col)));
      if (col === 'settings') await line.slow;
      if (line.gone?.includes(col)) return route.abort();
      return line.lost?.includes(col) ? say(route, 502, said(col)) : say(route, 200, { data: now });
    }
    // a save names the version it was built on; one built on an older version is refused, as the real server does
    const named = route.request().headers()['if-match'] || null, body = route.request().postDataJSON() as Record<string, unknown>, took = !named || named === world.version;
    world.saves.push({ how: `${how} /${col}${id ? '/' + id : ''}`, body, named, took });
    if (!took) return say(route, 409, { error: 'stale_draft', message: 'This site changed.', last_change: { actor_kind: 'staff' } });
    world.version += '+';
    if (col === 'settings') { Object.assign(settings, body); return say(route, 200, { data: settings }, world.version); }
    const row = has.offerings.find((r) => r.id === id) || { id: id || 'new' };
    return say(route, 200, { data: Object.assign(row, body) }, world.version);
  });
  // the Files page's own list is read from the same place as the photos
  await page.route(/\/functions\/v1\/presence\/assets(\/[^?]*)?(\?|$)/, (route) => (line.lost?.includes('media') ? say(route, 502, said('media')) : route.fallback()));
  // an earlier draft put back: the server has it from here on, and its answer names the version that left
  await page.route(/\/functions\/v1\/presence\/restore-to-draft$/, (route) => {
    settings.blocks = [{ type: 'title', title: 'As it was in May' }]; world.version = 'restored';
    return say(route, 200, { data: { message: 'Your draft is back the way it was.' } }, world.version);
  });
  await page.goto('/presence.html' + at);
  return { ...world, world, line, settings, has, elsewhere: (f: () => void) => { f(); world.version = 'elsewhere'; } };
}
const list = (page: Page, p: Exclude<Part, 'settings'>) => page.locator(LISTS[p].host);
const again = (page: Page, p: Exclude<Part, 'settings'>) => list(page, p).getByRole('button', { name: 'Try again' });
const card = (page: Page, id: string) => page.locator(`[data-offering="${id}"] .editor`);
const latest = (page: Page) => page.locator('.dds-toast').getByRole('button', { name: 'Load the latest' });
const bar = (page: Page) => page.locator('#topWhisper');
const said = (page: Page, words: string) => page.locator('.dds-toast').filter({ hasText: words });
const STILL = 'Some of your site couldn’t load just now, so this page still shows what it had. Try again in a moment.', DROPPED = 'Studio OS didn’t answer just now. Check your connection and try again.';
const sections = (page: Page) => page.evaluate(() => (0, eval)('currentBlocks().map((b) => b.title || b.type)') as string[]);
/** A section added on the page and saved, as the editor's own Add does it. */
const add = (page: Page, title: string) => page.evaluate((t) => { (0, eval)(`settingsPut({ blocks: [...currentBlocks(), { type: 'title', title: ${JSON.stringify(t)} }] }).catch(() => {})`); }, title);

for (const p of Object.keys(LISTS) as Array<keyof typeof LISTS>) test(`opened while the ${PLURAL[p]} can’t be read: it says so, and Try again brings them`, async ({ page }) => {
  const { line, world } = await open(page, LISTS[p].at, { lost: [p] }), reads = () => world.reads.filter((r) => r === p).length;
  await expect(list(page, p)).toContainText(LISTS[p].words);
  await expect(list(page, p)).not.toContainText(LISTS[p].empty);
  await expect(page.locator('#app')).toBeVisible();   // the rest of the editor is there
  if (p === 'posts') await expect(page.locator('#blFilters'), 'no count of posts nobody could read').toBeEmpty();
  await settled(page);   // the Files page draws once more when its own list has answered
  // still not there: it goes on saying so, and says it again to somebody who only listens; the keyboard stays where it was
  await again(page, p).focus();
  const before = reads();
  await page.keyboard.press('Enter');
  await expect.poll(reads).toBeGreaterThan(before);
  await settled(page);   // that answer is in: the Files page says the same words for its own list
  await expect(again(page, p)).toBeEnabled();
  await expect(said(page, `We couldn’t load your ${PLURAL[p]} just now.`)).toBeVisible();
  await expect(list(page, p)).toContainText(LISTS[p].words);
  await expect(again(page, p)).toBeFocused();
  line.lost = [];
  await page.keyboard.press('Enter');
  await expect(list(page, p)).not.toContainText(LISTS[p].words);
  if (LISTS[p].has) await expect(list(page, p)).toContainText(LISTS[p].has);
  else await expect(list(page, p).locator('.mcell')).toHaveCount(1);
  await expect.poll(() => list(page, p).evaluate((n) => n.contains(document.activeElement)), 'and it goes on in the list').toBe(true);
});

test('a part the one answer couldn’t bring is asked for once more by itself, and nobody sees a thing', async ({ page }) => {
  const { world } = await open(page, '#offerings', {}, ['offerings', 'settings']);
  await expect(list(page, 'offerings')).toContainText('Hedge trimming');
  await settled(page);
  expect(world.reads.filter((r) => r === 'offerings' || r === 'settings').sort()).toEqual(['offerings', 'settings']);
  await expect(page.locator('#gate')).toBeHidden();
});

test('…and when asking again gets no answer at all, the editor opens too, and that list says so', async ({ page }) => {
  const { line } = await open(page, '#faqs', { gone: ['faqs'] }, ['faqs']);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#gate')).toBeHidden();
  await expect(list(page, 'faqs')).toContainText(LISTS.faqs.words);
  line.gone = [];
  await again(page, 'faqs').click();
  await expect(list(page, 'faqs')).toContainText('Is there parking?');
});

test('a page’s search words changed while the photos can’t be read: the picture it is shared with stays', async ({ page }) => {
  const w = await open(page, '#pages', { lost: ['media'] });
  await settled(page);
  Object.assign(w.settings, { page_seo: { about: { title: 'About us', share_image: 'm1' } } });
  await page.reload();
  await page.getByRole('button', { name: 'Settings for About' }).click();
  await expect(page.locator('#pageSettings').locator('input, select').first()).toBeFocused();
  await expect(page.getByLabel('Share picture for About').locator('option:checked')).toHaveText('The picture you chose');
  await page.getByLabel('Search headline for About').fill('Our garden, since 1998');
  await page.getByLabel('Search headline for About').press('Tab');
  await expect.poll(() => w.world.saves.length).toBe(1);
  expect(w.world.saves[0].body.page_seo).toEqual({ about: { title: 'Our garden, since 1998', share_image: 'm1' } });
});

test('opened while the pages can’t be read, there is nothing to add a section to, only Try again', async ({ page }) => {
  const { line, world } = await open(page, '', { lost: ['settings'] });
  await expect(page.locator('#gateMsg')).toContainText('Your words are safe and your live site is untouched');
  await expect(page.locator('#app')).toBeHidden();
  line.lost = [];
  await page.locator('#gateBtn').click();
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#gate')).toBeHidden();
  await settled(page);
  expect(await sections(page)).toEqual(['Welcome in', 'cta']);
  expect(world.saves).toEqual([]);
});

test('Try again without a connection says that, not that a change isn’t saved', async ({ page, context }) => {
  await open(page, '#faqs', { lost: ['faqs'] });
  await expect(again(page, 'faqs')).toBeVisible();
  await context.setOffline(true);
  await again(page, 'faqs').click();
  await expect(said(page, 'You’re offline just now. Try again when your connection is back.')).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator('.dds-toast').filter({ hasText: 'isn’t saved' })).toHaveCount(0);
});

test('choosing a photo while the photos can’t be read: it opens on their own, and says so there', async ({ page }) => {
  const { line } = await open(page, '#offerings', { lost: ['media'] });
  await list(page, 'offerings').getByText('Lawn care').click();
  await card(page, 'o2').getByRole('button', { name: 'Choose one' }).click();
  const grid = page.locator('#pickerGrid');
  await expect(grid).toContainText(LISTS.media.words);
  await expect(grid).not.toContainText('No photos yet');
  line.lost = [];
  await grid.getByRole('button', { name: 'Try again' }).click();
  await expect(grid.locator('.mcell')).toHaveCount(1);
});

/** Words typed in Lawn care's card are refused: the studio changed Hedge trimming's price meanwhile. Load the latest is offered. */
async function refused(page: Page) {
  const w = await open(page, '#offerings');
  await list(page, 'offerings').getByText('Lawn care').click();
  w.elsewhere(() => { w.has.offerings[0].price_text = '$55'; });
  await card(page, 'o2').getByLabel('Description').fill('Mown and edged.');
  await card(page, 'o2').getByLabel('Description').press('Tab');
  await expect(bar(page)).toHaveText('Not saved · Try again');
  await expect(latest(page)).toBeVisible();
  return w;
}
for (const how of ['refused', 'dropped'] as const) test(`Load the latest while the services can’t be read, ${how}: the card and its words stay, and the next press brings all of it`, async ({ page }) => {
  const w = await refused(page);
  if (how === 'refused') w.line.lost = ['offerings']; else w.line.gone = ['offerings'];
  await latest(page).click();
  await expect(said(page, how === 'refused' ? STILL : DROPPED)).toBeVisible();
  await settled(page);
  await expect(card(page, 'o2').getByLabel('Description')).toHaveValue('Mown and edged.');
  await expect(bar(page), 'nothing says that it was saved').toHaveText('Not saved · Try again');
  await expect(page.locator('[data-offering]')).toHaveCount(2);
  // sent again, it still names what it was built on: the page never saw what is newer, so the server refuses it as before
  await bar(page).click();
  await expect.poll(() => w.world.saves.length).toBeGreaterThan(1);
  expect(w.world.saves.every((s) => !s.took), JSON.stringify(w.world.saves)).toBe(true);
  w.line.lost = []; w.line.gone = [];
  await expect(latest(page), 'offered once').toHaveCount(1);
  await expect(said(page, how === 'refused' ? STILL : DROPPED), 'said as what went wrong, not with a tick').toHaveClass(/\berr\b/);
  await latest(page).click();
  await expect(page.locator('[data-offering="o1"]')).toContainText('$55');
  await expect(card(page, 'o2').getByLabel('Description')).toHaveValue('Mown and edged.');
  await bar(page).click();
  await expect.poll(() => w.has.offerings[1].description).toBe('Mown and edged.');
  expect(w.has.offerings[0].price_text, 'the studio’s price stands').toBe('$55');
});

test('Load the latest while the pages can’t be read: the sections stay, and no save from here goes over the newer ones', async ({ page }) => {
  const w = await refused(page);
  w.elsewhere(() => { w.settings.blocks = [...w.settings.blocks, { type: 'title', title: 'Added by the studio' } as never]; });
  w.line.lost = ['settings'];
  await latest(page).click();
  await expect(said(page, STILL)).toBeVisible();
  await settled(page);
  expect(await sections(page), 'the two it had').toEqual(['Welcome in', 'cta']);
  const before = w.world.saves.length;
  await add(page, 'Mine');
  await expect.poll(() => w.world.saves.length).toBeGreaterThan(before);
  expect(w.world.saves.at(-1)).toMatchObject({ how: 'PUT /settings', took: false });
  expect(w.settings.blocks.map((b) => (b as { title?: string }).title)).toContain('Added by the studio');
});

// A restore writes first and is read afterwards. Its answer names the newest version, and the page still has the old sections: a save
// from it in between passed for one built on what was just brought back
for (const how of ['couldn’t be read', 'is still being read'] as const) test(`a draft brought back that ${how}: no save from the page before it goes over it`, async ({ page }) => {
  const w = await open(page, '');
  await expect(page.locator('#ssStatus')).not.toBeEmpty();
  await settled(page);
  let read = () => {};
  if (how === 'couldn’t be read') w.line.lost = ['settings']; else w.line.slow = new Promise<void>((ok) => { read = ok; });
  await page.evaluate(() => { (0, eval)('putDraftBack("kept-1")'); });
  await expect(said(page, how === 'couldn’t be read' ? STILL : 'Your draft is back the way it was.')).toBeVisible();
  await add(page, 'Mine');
  await expect.poll(() => w.world.saves.length).toBe(1);
  expect(w.world.saves[0].took, JSON.stringify(w.world.saves[0])).toBe(false);
  expect(w.settings.blocks).toEqual([{ type: 'title', title: 'As it was in May' }]);
  if (how === 'couldn’t be read') {
    w.line.lost = [];
    await latest(page).click();
  } else read();
  await expect.poll(() => sections(page)).toEqual(['As it was in May']);
  await settled(page);
  await add(page, 'Mine');
  await expect.poll(() => w.world.saves.length).toBe(2);
  expect(w.world.saves[1].took, 'and from there on it saves as always').toBe(true);
  expect(w.settings.blocks.map((b) => (b as { title: string }).title)).toEqual(['As it was in May', 'Mine']);
});

test('Load the latest brings all of it, but for the draft’s version: the page saves again', async ({ page }) => {
  // the press before it failed, so the page named a version no draft has, and went on doing so: every save from it was refused
  const w = await refused(page);
  w.line.lost = ['offerings'];
  await latest(page).click();
  await expect(said(page, STILL)).toBeVisible();
  await settled(page);
  w.line.lost = []; w.line.unnamed = true;
  await latest(page).click();
  await expect(page.locator('[data-offering="o1"]')).toContainText('$55');
  await settled(page);
  await bar(page).click();
  await expect.poll(() => w.has.offerings[1].description).toBe('Mown and edged.');
  expect(w.has.offerings[0].price_text, 'the studio’s price stands').toBe('$55');
});

// Load the latest pressed on a slow line, and an earlier draft brought back meanwhile: the older answer, landing last, put the old
// sections back on the page under the newest version, and the next save went over what had just been brought back
for (const how of ['brings the pages', 'fails'] as const) test(`an older reading that ${how} after a newer one changes nothing here`, async ({ page }) => {
  const w = await open(page, '');
  await expect(page.locator('#ssStatus')).not.toBeEmpty();
  await settled(page);
  let read = () => {}; const before = w.world.reads.filter((r) => r === 'settings').length;
  w.line.slow = new Promise<void>((ok) => { read = ok; });
  await page.evaluate(() => { (0, eval)('loadLatest()'); });
  await expect.poll(() => w.world.reads.filter((r) => r === 'settings').length).toBeGreaterThan(before);
  w.line.slow = undefined;
  await page.evaluate(() => { (0, eval)('putDraftBack("kept-1")'); });
  await expect.poll(() => page.evaluate(() => (0, eval)('S.draftHash') as string), 'read whole').toBe('restored');
  expect(await sections(page)).toEqual(['As it was in May']);
  if (how === 'fails') w.line.lost = ['settings'];
  read();
  await expect(said(page, 'Loaded the latest version.')).toBeVisible();
  await settled(page);
  expect(await sections(page)).toEqual(['As it was in May']);
  await expect(latest(page), 'and there is nothing to load').toHaveCount(0);
  await add(page, 'Mine');
  await expect.poll(() => w.world.saves.length).toBe(1);
  expect(w.world.saves[0].took).toBe(true);
  expect(w.settings.blocks.map((b) => (b as { title: string }).title)).toEqual(['As it was in May', 'Mine']);
});

test('Load the latest when the page open here was deleted by somebody else: it goes to Home, and says so', async ({ page }) => {
  const w = await open(page, '');
  Object.assign(w.settings, { pages: [{ slug: 'visit', title: 'Visit us', blocks: [{ type: 'title', title: 'Find the garden' }] }] });
  await page.reload();
  await expect(page.locator('#ssStatus')).not.toBeEmpty();
  await settled(page);
  await page.evaluate(() => { (0, eval)('dcOpenPage("visit")'); });
  await expect.poll(() => sections(page)).toEqual(['Find the garden']);
  w.elsewhere(() => { w.settings.pages = []; });
  await page.evaluate(() => { (0, eval)('loadLatest()'); });
  await expect(said(page, 'The page you had open was deleted')).toBeVisible();
  await expect.poll(() => sections(page), 'Home’s own').toEqual(['Welcome in', 'cta']);
  expect(await page.evaluate(() => (0, eval)('BLOCKS_WORK.map((b) => b.title || b.type)') as string[])).toEqual(['Welcome in', 'cta']);
});
