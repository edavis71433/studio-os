import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, settled } from './helpers/app';
import { mountCanvas, editHome, blocksIn, BLOCKS } from './helpers/editor';
import { pinClock } from './helpers/clock';

// the fixtures hold calendar dates: every test's page opens on a clock held still (timers still run)
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-12-13T18:00:00Z'); });

// ── The editor's fixes from the sixth full review (Dec 13 2026), round eight ──
// Each test failed on main 6a7cfd84 and passes with its fix. Hermetic: the pretend server answers
// every read and save. The made-up business is invented.

const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Greenway Lawn Co</h1></section></main></body></html>';
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Greenway Lawn Co' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: [], plan_key: 'presence', upsell: null } },
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const MEDIA = [{ id: 'm1', alt_text: 'The front lawn', mime: 'image/jpeg', thumb: PNG, used_by: [] }];
const run = (page: Page, code: string) => page.evaluate((c) => (0, eval)(c), code);

let PUTS: Array<Record<string, unknown>> = [];   // every settings save the page sent, since the last mount
async function mount(page: Page, hash: string, over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  let settings: Record<string, unknown> = { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [], nav: [], ...over };
  PUTS = [];
  await installApp(page, { api: { ...API, '/media': { data: MEDIA }, ...extra, '/settings': { data: settings } } as never });
  await page.route('**/functions/v1/presence/settings**', (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
    const body = route.request().postDataJSON();
    PUTS.push(body);
    settings = { ...settings, ...body };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.goto('/presence.html' + hash);
}
const blockSaves = () => PUTS.filter((b) => 'blocks' in b);
const lastBlocks = () => (blockSaves().at(-1)?.blocks || []) as Array<Record<string, unknown>>;

// ── 01 #1: the Image + text panel threw the section's button away ──
// A note added on Dec 8 ran on into the line that keeps the button, so the panel's save never
// carried one: a button typed there was never saved, and a section that had one lost it at the
// first change made in the panel. The bar said Saved, and the next publish took it off the site.
test.describe('01 #1: an Image + text section keeps its button', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-chromium', 'the section panel on a computer'); });
  const WITH_BUTTON = { type: 'image_text', title: 'Our yard', body: 'Words beside it.', image_id: 'm1', button: { label: 'Get a quote', url: '/contact/' } };
  async function openPanel(page: Page, blk: Record<string, unknown>) {
    await mount(page, '#design', { blocks: [blk] });
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await settled(page);
    await run(page, 'eeEditBlock(0)');
    const words = page.locator('#blocksCard textarea[data-k="body_md"]');
    await expect(words).toBeVisible();
    return words;
  }

  test('changing the words keeps the button that was there', async ({ page }) => {
    const words = await openPanel(page, WITH_BUTTON);
    await words.fill('New words typed in the panel');
    await words.dispatchEvent('change');
    await expect.poll(() => blockSaves().length).toBe(1);
    expect(lastBlocks()[0]).toMatchObject({ type: 'image_text', body: 'New words typed in the panel', button: { label: 'Get a quote', url: '/contact/' } });
  });

  test('a button typed in the panel is saved', async ({ page }) => {
    await openPanel(page, { type: 'image_text', title: 'Our yard', body: 'Words beside it.', image_id: 'm1' });
    await page.locator('#blocksCard input[placeholder="Button label (optional)"]').fill('Book a visit');
    const link = page.locator('#blocksCard input[placeholder="Button link (optional)"]');
    await link.fill('/book-a-visit/');
    await link.dispatchEvent('change');
    await expect.poll(() => blockSaves().length).toBe(1);
    expect(lastBlocks()[0].button).toEqual({ label: 'Book a visit', url: '/book-a-visit/' });
  });

  test('pressing Change image keeps the button too', async ({ page }) => {
    await openPanel(page, WITH_BUTTON);
    await page.locator('#blocksCard textarea[data-k="body_md"]').fill('Other words');
    await page.locator('#blocksCard').getByRole('button', { name: 'Change image', exact: true }).click();
    await expect.poll(() => blockSaves().length).toBe(1);
    expect(lastBlocks()[0].button).toEqual({ label: 'Get a quote', url: '/contact/' });
  });
});

// ── 01 #5, #6, #7: saving when the line is bad ──
// #5: a save stopped at the time limit said "it'll be tried again", and nothing tried until Not saved
//     · Try again was pressed. It goes again by itself now; a refusal still waits for the person.
// #6: Undo whose save failed said Undone, held the undone list as saved, and Try again found nothing
//     to send. The list counts as saved only once its save lands.
// #7: after a timed-out save, "mine" meant the same person, not this tab; and a late save landing
//     after the read that followed it made the next save "changed by someone else". The tab names
//     itself once the server says it reads the name, and the newest change is read once more.
const canvasWords = (puts: Array<Record<string, unknown>>) => puts.map((p) => blocksIn(p)?.[0]?.subtitle);
const dcWhisper = (page: Page) => page.locator('#dcWhisper');
const slow = (page: Page, saveMs: number, retryMs: number) => page.addInitScript(([a, b]) => { (window as unknown as Record<string, number>).DDS_SAVE_LIMIT_MS = a; (window as unknown as Record<string, number>).DDS_AUTO_RETRY_MS = b; }, [saveMs, retryMs]);

test.describe('01 #5: a save that failed goes again by itself', () => {
  test.beforeEach(({}, info) => { test.skip(!!info.project.use.hasTouch, 'typing on the canvas: the computer’s path'); });

  test('one stopped at the time limit is sent again, with nothing pressed', async ({ page }) => {
    let stalled = 0;
    const { frame, puts } = await mountCanvas(page, { beforeGoto: async (p) => {
      await slow(p, 1000, 1500);
      await p.route('**/functions/v1/presence/settings**', (route) => { if (route.request().method() === 'PUT' && !stalled++) return; return route.fallback(); });   // the first never answers
    } });
    await editHome(page, frame, 'Typed on a weak line');
    await expect(dcWhisper(page)).toHaveText('Not saved · Try again', { timeout: 6000 });
    await expect(page.locator('.dds-toast').last()).toContainText('it will be tried again');
    await expect.poll(() => canvasWords(puts), { timeout: 10000 }).toContain('Typed on a weak line');   // nobody pressed anything
    await expect(dcWhisper(page)).not.toHaveText(/Not saved/);
  });

  test('one the server stumbled on (500) goes again too; one it refused (400) waits for the person', async ({ page }) => {
    const tries: number[] = [];
    let answer = 500;
    const { frame, puts } = await mountCanvas(page, { beforeGoto: async (p) => {
      await slow(p, 20000, 1200);
      await p.route('**/functions/v1/presence/settings**', (route) => {
        if (route.request().method() !== 'PUT') return route.fallback();
        tries.push(answer);
        if (answer) { const a = answer; answer = 0; return route.fulfill({ status: a, contentType: 'application/json', body: JSON.stringify({ error: 'x', message: 'The database blinked.' }) }); }
        return route.fallback();
      });
    } });
    await editHome(page, frame, 'After a stumble');
    await expect.poll(() => canvasWords(puts), { timeout: 10000 }).toContain('After a stumble');
    // a refusal: the page goes back the way it was saved, and nothing goes again by itself
    answer = 400; tries.length = 0;
    await editHome(page, frame, 'Refused words');
    await expect(page.locator('.dds-toast').last()).toContainText('The page is back the way it was saved.');
    await page.waitForTimeout(3000);   // more than twice the retry's wait
    expect(tries).toEqual([400]);
  });
});

test.describe('01 #6: Undo whose save can’t land', () => {
  test.beforeEach(({}, info) => { test.skip(!!info.project.use.hasTouch, 'typing on the canvas: the computer’s path'); });

  test('stays waiting: the close-tab warning asks, and Try again sends the undone list', async ({ page }) => {
    let failing = false;
    const { frame, puts } = await mountCanvas(page, { beforeGoto: async (p) => {
      await slow(p, 20000, 600000);   // only the person retries here
      await p.route('**/functions/v1/presence/settings**', (route) => {
        if (route.request().method() === 'PUT' && failing) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'down', message: 'The database blinked.' }) });
        return route.fallback();
      });
    } });
    await editHome(page, frame, 'Words to take back');
    await expect.poll(() => canvasWords(puts)).toContain('Words to take back');
    failing = true;
    await page.evaluate(() => (0, eval)('dcUndo()'));
    await expect(page.locator('.dds-toast', { hasText: 'Undone' }).last()).toBeVisible();
    await expect(dcWhisper(page)).toHaveText('Not saved · Try again');
    expect(await page.evaluate(() => (0, eval)('blocksDirty()'))).toBe(true);
    expect(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })).toBe(true);
    failing = false;
    const before = puts.length;
    await dcWhisper(page).click();
    await expect.poll(() => canvasWords(puts.slice(before)), { timeout: 8000 }).toContain(BLOCKS[0].subtitle);   // the words as they were before
    await expect.poll(() => page.evaluate(() => (0, eval)('blocksDirty()'))).toBe(false);   // once its answer is in
  });

  test('Redo still works after an Undo whose save failed', async ({ page }) => {
    let failing = false;
    const { frame, puts } = await mountCanvas(page, { beforeGoto: async (p) => {
      await slow(p, 20000, 600000);
      await p.route('**/functions/v1/presence/settings**', (route) => {
        if (route.request().method() === 'PUT' && failing) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'down', message: 'The database blinked.' }) });
        return route.fallback();
      });
    } });
    await editHome(page, frame, 'Back and forth');
    await expect.poll(() => canvasWords(puts)).toContain('Back and forth');
    failing = true;
    await page.evaluate(() => (0, eval)('dcUndo()'));
    await expect(dcWhisper(page)).toHaveText('Not saved · Try again');
    failing = false;
    const before = puts.length;
    await page.evaluate(() => (0, eval)('dcRedo()'));
    await expect(page.locator('.dds-toast', { hasText: 'Redone' }).last()).toBeVisible();
    await expect.poll(() => canvasWords(puts.slice(before))).toContain('Back and forth');
  });
});

test.describe('review of PR 698: the late-save resend needs a server that reads tab names; retries stop', () => {
  test.beforeEach(({}, info) => { test.skip(!!info.project.use.hasTouch, 'typing on the canvas: the computer’s path'); });
  test('a server that reads no tab names: a refusal after a timed-out save is never sent again over the change', async ({ page }) => {
    let stalled = 0;
    const named: string[] = [];
    const { frame } = await mountCanvas(page, { beforeGoto: async (p) => {
      await slow(p, 1000, 600000);
      await p.route('**/functions/v1/presence/changes**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'v1', last_change: { mine: true, actor_kind: 'client', at: '2026-12-13T10:00:00Z' } } }) }));
      await p.route('**/functions/v1/presence/settings**', (route) => {
        if (route.request().method() !== 'PUT') return route.fallback();
        named.push(route.request().headers()['if-match'] || '');
        if (!stalled++) return;
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'stale_draft', current_hash: 'v2-phone', last_change: null }) });
      });
    } });
    await editHome(page, frame, 'Saved on a weak line');
    await expect(dcWhisper(page)).toHaveText('Not saved · Try again', { timeout: 6000 });
    await editHome(page, frame, 'Then more');
    await expect(page.getByText('changed by someone else').first()).toBeVisible();
    expect(named.filter((v) => v === 'v2-phone')).toEqual([]);   // never sent over the phone’s change
  });
  test('the automatic retries stop after four, and wait for the person', async ({ page }) => {
    await mountCanvas(page);
    expect(await page.evaluate(() => (0, eval)('AUTO_RETRY.tries = AUTO_RETRY_MAX; AUTO_RETRY.t = 0; autoRetrySoon(); AUTO_RETRY.t'))).toBe(0);
  });
});

test.describe('01 #7: a save that lands late, and two tabs on one sign-in', () => {
  test.beforeEach(({}, info) => { test.skip(!!info.project.use.hasTouch, 'typing on the canvas: the computer’s path'); });

  test('the tab names itself on what it sends, once the server says it reads the name', async ({ page }) => {
    const named: Array<string | undefined> = [];
    let tabs = false;
    const { frame } = await mountCanvas(page, { beforeGoto: async (p) => {
      await p.route('**/functions/v1/presence/changes**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h1', ...(tabs ? { tabs: true } : {}) } }) }));
      await p.route('**/functions/v1/presence/settings**', (route) => { if (route.request().method() === 'PUT') named.push(route.request().headers()['x-dds-tab']); return route.fallback(); });
    } });
    await editHome(page, frame, 'Before the server reads tab names');
    await expect.poll(() => named.length).toBe(1);
    expect(named[0]).toBeUndefined();   // a server from before: never a header its door refuses
    tabs = true;
    await page.evaluate(() => (0, eval)('readChanges()'));
    await editHome(page, frame, 'Once it does');
    await expect.poll(() => named.length).toBe(2);
    expect(named[1]).toMatch(/^[a-z0-9]{6,16}$/);
  });

  test('a late save landing after the read that followed it is taken as this tab’s, not someone else’s', async ({ page }) => {
    let stalled = 0, version = 'v1';
    const asked: string[] = [], named: string[] = [];
    let lateLanded = false;
    const { frame, puts } = await mountCanvas(page, { beforeGoto: async (p) => {
      await slow(p, 1000, 600000);
      await p.route('**/functions/v1/presence/changes**', (route) => {
        const who = new URL(route.request().url()).searchParams.get('who') === '1';
        if (who) asked.push(route.request().headers()['x-dds-tab'] || '');
        // the first look after the timeout: nothing new yet; then the late save has landed, made by this tab
        const lc = who && lateLanded ? { mine: true, actor_kind: 'client', at: '2026-12-13T10:00:00Z' } : null;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: version, tabs: true, ...(lc ? { last_change: lc } : {}) } }) });
      });
      await p.route('**/functions/v1/presence/settings**', (route) => {
        if (route.request().method() !== 'PUT') return route.fallback();
        named.push(route.request().headers()['if-match'] || '');
        if (!stalled++) return;   // the first save stalls past the limit...
        if (!lateLanded) { lateLanded = true; version = 'v2-late'; return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'stale_draft', current_hash: 'v2-late', last_change: null }) }); }   // ...and lands just before the resend
        return route.fallback();
      });
    } });
    await page.evaluate(() => (0, eval)('readChanges()'));   // the server says it reads tab names
    await editHome(page, frame, 'Saved on a weak line');
    await expect(dcWhisper(page)).toHaveText('Not saved · Try again', { timeout: 6000 });
    await editHome(page, frame, 'Saved on a weak line, then more');
    await expect.poll(() => canvasWords(puts), { timeout: 8000 }).toContain('Saved on a weak line, then more');
    expect(named.at(-1)).toBe('v2-late');   // sent once more, naming the version its own late save left
    await expect(page.getByText('changed by someone else')).toHaveCount(0);
    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(asked.every((t) => /^[a-z0-9]{6,16}$/.test(t))).toBe(true);   // each look names this tab
  });
});

// ── Report 11, the Dec 13 test build: #6, #8 and #10 ──
test.describe('report 11: what the test build met', () => {
  test('#6: a booking link the server refuses marks its box and says why; a page of the site then saves', async ({ page }) => {
    let refuse = true;
    const sent: Array<Record<string, unknown>> = [];
    await mount(page, '#business');
    await page.route('**/functions/v1/presence/identity**', (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      sent.push(route.request().postDataJSON());
      if (refuse) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'validation_failed', message: 'Some fields need a second look.', fields: [{ field: 'booking_url', message: 'Use a full address starting https://, or a page of this site starting with /, like /book-a-visit/.' }] }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: route.request().postDataJSON() }) });
    });
    const box = page.locator('#f-booking_url');
    await expect(box).toBeVisible();
    await box.fill('book-a-visit');
    await expect(page.locator('#err-booking_url')).toHaveText('Use a full address starting https://, or a page of this site starting with /, like /book-a-visit/.');
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.dds-toast').last()).toContainText('Booking link: Use a full address');
    await expect(page.locator('#topWhisper')).not.toHaveText(/Saved/);
    refuse = false;
    await box.fill('/book-a-visit/');
    await expect.poll(() => sent.map((b) => b.booking_url)).toContain('/book-a-visit/');
    await expect(page.locator('#err-booking_url')).toBeHidden();
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('#8: the Contact form tile on the Contact page says what to do, instead of nothing', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'the Add panel on a computer');
    await mount(page, '#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await settled(page);
    await run(page, 'DC_PAGE = "~contact"');   // the built-in Contact page, open on the canvas (a built-in page is "~" and its key)
    expect(await run(page, '!!dcBuiltinPage()')).toBe(true);
    await run(page, 'trayAddContactForm()');
    await expect(page.locator('.dds-toast').last()).toContainText('Use Add section at the foot of Contact to start its sections.');
    expect(blockSaves()).toEqual([]);
  });

  test('#10: a post that is published on a site not live yet reads Ready to publish, never Live', async ({ page }) => {
    const POST = { id: 'p1', title: 'Now taking online bookings', slug: 'now-taking-online-bookings', body_md: 'Book online.', excerpt: '', hero_media_id: null, status: 'published', published_at: '2026-12-13T15:00:00Z', tags: [], noindex: false, category: '', author: '', updated_at: '2026-12-13T15:00:00Z' };
    await mount(page, '#updates', {}, { '/posts': { data: [POST] } });
    const card = page.locator('.bl-card').first();
    await expect(card.locator('.bl-chip')).toHaveText('Ready to publish');
    await expect(page.locator('#blFilters [data-show="live"]')).toHaveText('Ready to publish 1');
  });
});
