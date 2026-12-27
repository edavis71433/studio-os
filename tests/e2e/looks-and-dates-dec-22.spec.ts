import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { API } from './helpers/editor';
import { allIndustryKeys } from '../../supabase/functions/presence/lib/industry_vocab';
import { bookingScript, BOOKING_FILES, BOOKING_MONTH_PATH } from '../../supabase/functions/presence/lib/site_send';
import { validateBlocks, resolveBlockMedia, renderSiteBlocks, cellWords, BLOCK_CSS } from '../../supabase/functions/presence/lib/site_blocks';
import { fitHeadline } from '../../supabase/functions/presence/lib/head_fit';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Small faults seen on the live site, Dec 21 and 22 2026 (builder items 872 and 959 to 967, 873, 920).

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });

// A browser sends "change" at each digit of a year, so 12242026 passes through the years 0002, 0020 and 0202.
// A box that acts on the first of them saves the wrong day, or goes away with the rest untyped.
test.describe('builder 872: a date typed by hand', () => {
  test.beforeEach(async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    await pinClock(page, '2026-12-01T18:00:00Z');
  });
  const typed = async (page: Page, digits: string) => { await page.keyboard.type(digits, { delay: 40 }); };

  test('Prospects: a day to call back makes one to-do, on that day; typing over it moves it once', async ({ page }) => {
    const P1 = '11111111-1111-4111-8111-111111111111', tasks: any[] = [], moved: any[] = [];
    await installApp(page);
    await page.route('**/functions/v1/presence/sales/prospects**', (route: Route) => route.fulfill(json(200, { data: route.request().method() === 'GET' ? [{
      id: P1, business_name: 'Fresh Fades Barbershop', phone: '(818) 555-0102', website: null, address: '2 Main St, Burbank, CA 91501', industry: 'Barber shop', site_health: 'no_website', score: 95,
      status: 'New', search_query: 'barbers in Burbank', source: 'Google Maps', notes: null, deal_id: null, created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z', health_word: 'No website',
    }] : {} })));
    await page.route('**/functions/v1/presence/sales/tasks', (route: Route) => { tasks.push(route.request().postDataJSON()); return route.fulfill(json(201, { data: { id: 't1' } })); });
    await page.route('**/functions/v1/presence/sales/deal-tasks/t1', (route: Route) => { moved.push(route.request().postDataJSON()); return route.fulfill(json(200, { data: { id: 't1' } })); });
    await page.goto('/prospects.html');
    const box = page.locator('[data-pcb]').first();
    await box.focus();
    await typed(page, '12242026');
    await expect.poll(() => tasks.map((t) => t.due_date)).toEqual(['2026-12-24']);
    await expect(page.locator('.dds-toast, #toast').last()).toContainText('On your To-dos for Thu, Dec 24');
    // typed over a day the box holds, the first digit alone is a day in January, long past
    await box.evaluate((b: HTMLInputElement) => { b.value = '2026-12-24'; });
    await box.focus();
    await typed(page, '12282026');
    await expect(page.locator('.dds-toast, #toast').last()).toContainText('On your To-dos for Mon, Dec 28');
    expect(moved.map((t) => t.due_date)).toEqual(['2026-12-28']);
  });

  test('a to-do: a year typed as two digits is this century’s, saved with Enter', async ({ page }) => {
    const saved: any[] = [];
    await installApp(page);
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), (route: Route) => route.fulfill(json(200, { data: { items: [{ kind: 'deal_task', id: 't1', title: 'Call Ivy', due: '2026-12-04', for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null }], done: [], now: 0 } })));
    await page.route('**/functions/v1/presence/sales/deal-tasks/t1', (route: Route) => { saved.push(route.request().postDataJSON()); return route.fulfill(json(200, { data: { id: 't1' } })); });
    await page.goto('/todos.html');
    await page.locator('[data-edit]').first().click();
    await page.locator('#te-d').focus();
    await typed(page, '122426');
    await page.keyboard.press('Enter');
    await expect.poll(() => saved.map((t) => t.due_date)).toEqual(['2026-12-24']);
  });

  test('changing a booking: only the day typed is looked up', async ({ page }) => {
    const T = 'b1000000-0000-4000-8000-000000000001.' + 'a'.repeat(32), asked: string[] = [];
    const MANAGE = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage';
    await page.route(`${MANAGE}?**`, (route) => route.fulfill(json(200, { data: { business: 'Marlow Salon', service: 'Haircut', when: 'Tuesday, Dec 8 at 10:00 AM', status: 'confirmed', state: 'open', can_move: true, date: '2026-12-08', today: '2026-12-01', max_days_ahead: 60, duration_min: 60 } })));
    await page.route(`${MANAGE}/slots?**`, (route) => { const d = new URL(route.request().url()).searchParams.get('date') || ''; asked.push(d); return route.fulfill(json(200, { data: { date: d, slots: d === '2026-12-24' ? ['2026-12-24T09:00'] : [] } })); });
    await page.goto(`/booking.html?t=${T}`);
    await page.getByRole('button', { name: 'Pick another time' }).click();
    await page.getByLabel('Day').focus();
    await typed(page, '12242026');
    await expect(page.getByRole('button', { name: '9:00 AM' })).toBeVisible();
    expect(asked).toEqual(['2026-12-24']);
  });

  test('the booking window on a site: the date box stays until the day is typed', async ({ page }) => {
    const SITE = 'https://shop.example', BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000001', asked: string[] = [];
    await page.route(`${BK}/types`, (route) => route.fulfill(json(200, { data: { enabled: true, timezone: 'UTC', today: '2026-12-01', max_days_ahead: 60, types: [{ id: '7e000000-0000-4000-8000-000000000001', name: 'Haircut', duration_min: 30, description: '' }] } })));
    await page.route(`${BK}/ticket`, (route) => route.fulfill(json(200, { data: { ticket: 't' } })));
    await page.route(`${BK}/slots?**`, (route) => { const d = new URL(route.request().url()).searchParams.get('date') || ''; asked.push(d); return route.fulfill(json(200, { data: { slots: d === '2026-12-24' ? ['2026-12-24T09:00'] : [] } })); });
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Book</title></head><body><main id="main"><h1>Book</h1><section class="block wrap block-booking"><h2>Book online</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"></div></div></section>${bookingScript()}</main></body></html>` }));
    for (const [path, body] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => (path === BOOKING_MONTH_PATH ? route.abort('connectionrefused') : route.fulfill({ status: 200, contentType: 'text/javascript', body })));
    await page.goto(`${SITE}/contact/`);
    await page.getByRole('button', { name: /Haircut/ }).click();
    await page.locator('.bk-date').focus();
    await typed(page, '12242026');
    await expect(page.locator('.bk-slot')).toHaveText(['9:00 AM']);
    expect(asked).toEqual(['2026-12-24']);
  });

  test('the client portal: only the day typed is looked up', async ({ page }) => {
    const SITE = 'cccccccc-3333-4333-8333-cccccccccccc', PID = '11111111-1111-4111-8111-111111111111', asked: string[] = [];
    await installApp(page, { api: {
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: SITE }, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } } } },
      '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
      [`/client/projects/${PID}/messages`]: { data: [] },
      '/client/book': { data: { site_id: SITE, open: true } },
      [`/book/${SITE}/types`]: { data: { enabled: true, timezone: 'America/Los_Angeles', today: '2026-12-01', max_days_ahead: 30, types: [{ id: 'bt1', name: 'Intro call', duration_min: 30 }] } },
    } });
    await page.route(`**/functions/v1/presence/book/${SITE}/days**`, (route) => route.fulfill(json(500, { error: 'boom' })));
    await page.route(`**/functions/v1/presence/book/${SITE}/slots**`, (route) => { const d = new URL(route.request().url()).searchParams.get('date') || ''; asked.push(d); return route.fulfill(json(200, { data: { slots: [`${d}T13:15`] } })); });
    await page.goto('/client.html#messages');
    await page.locator('#mbook').click();
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.locator('#bk-slots').getByRole('button')).toHaveText(['1:15 PM']);
    await page.locator('#bk-date').focus();
    await typed(page, '12242026');
    await expect.poll(() => asked.at(-1)).toBe('2026-12-24');
    expect(asked.filter((d) => !d.startsWith('2026-'))).toEqual([]);
  });
});

// ── the shared sections, on a client's page in every design ──
const DESIGNS = ['atelier', 'aurora', 'business-classic', 'editorial', 'harbor', 'meadow', 'restaurant-classic', 'slate'];
const SHOP = 'https://shop.example', PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR42mPYsmoBSYhhVMPQ1AAALgk+0OxUxMMAAAAASUVORK5CYII=', 'base64');
const photo = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
/** A design's own page, from its committed sample, with these sections on it as the renderer draws them today. */
async function designPage(page: Page, design: string, blocks: unknown[], ctx: Record<string, unknown> = {}) {
  const dir = join(__dirname, '..', 'presence', 'golden', `${design}-1.0.0`), file = (path: string) => readFileSync(join(dir, path));
  const ref = (id: string) => ({ alt: `Photo ${id.slice(-1)}`, variants: { w400: '/img/a.png', w800: '/img/b.png' }, width: 1600, height: 1000 });
  const reviews = { items: Array.from({ length: 8 }, (_, i) => ({ author: `Guest ${i + 1}`, rating: 5, body: 'Tidy, on time and fairly priced.' })), aggregate: { count: 8, average: 5 } };
  const drawn = renderSiteBlocks(resolveBlockMedia(validateBlocks(blocks as never), ref as never, { reviewsWall: reviews } as never), { esc, attr, safeHref, ...ctx } as never).map((b) => b.html).join('\n');
  const html = file('index.html').toString().replace(/(<main[^>]*>)[\s\S]*(<\/main>)/, (_m, open, close) => open + drawn + close).replace('</head>', `<style>${BLOCK_CSS}</style></head>`);
  await page.route(`${SHOP}/**`, (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(`${SHOP}/img/**`, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(`${SHOP}/assets/site.css`, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: file('assets/site.css') }));
  await page.route(`${SHOP}/`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto(`${SHOP}/`);
}

// The figure stayed 2rem in a card half a phone wide, in a section whose words may break anywhere.
test.describe('builder 966: a big figure keeps to one line', { tag: '@layout' }, () => {
  const SETS = [['1,200+', '15 yrs', '4.9★'], ['10,000+', '25 years', '98%', '4.9★'], ['$1.2 million', '1,000,000+', '24/7']];
  for (const design of DESIGNS) test(`on a client’s page [${design}]`, async ({ page }) => {
    for (const set of SETS) {
      await designPage(page, design, [{ type: 'stats', title: 'In numbers', items: set.map((value) => ({ value, label: 'Happy customers' })) }]);
      for (const width of [320, 360, 375, 390, 430, 768, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const got = await page.locator('.stat-v').evaluateAll((els) => els.map((e) => {
          const words = document.createRange(); words.selectNodeContents(e);
          const t = words.getBoundingClientRect(), card = e.parentElement!.getBoundingClientRect();
          return { figure: e.textContent, lines: new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size, inside: t.left >= card.left && t.right <= card.right, size: Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10 };
        }));
        expect(got.map((g) => g.figure)).toEqual(set);
        expect(got.filter((g) => g.lines !== 1 || !g.inside), `at ${width} wide`).toEqual([]);
        expect(new Set(got.map((g) => g.size)).size, `one size for the whole set at ${width} wide`).toBe(1);
        expect(got[0].size, `still a big figure at ${width} wide`).toBeGreaterThanOrEqual(19);
      }
    }
  });
  test('one too long for a line wraps between its words, never inside one', async ({ page }) => {
    await designPage(page, 'atelier', [{ type: 'stats', title: 'In numbers', items: [{ value: 'Over 10 years of care', label: 'Since 2009' }, { value: '10,000+', label: 'Jobs' }] }]);
    await page.setViewportSize({ width: 375, height: 800 });
    const lines = await page.locator('.stat-v').first().evaluate((e) => {
      const text = e.firstChild!, out: string[] = []; let top = NaN;
      for (let i = 0; i < text.textContent!.length; i++) { const r = document.createRange(); r.setStart(text, i); r.setEnd(text, i + 1); const b = r.getBoundingClientRect(), c = text.textContent![i]; if (c === ' ') { if (out.length) out[out.length - 1] += c; continue; } if (Math.abs(b.top - top) > 4 || !out.length) { out.push(''); top = b.top; } out[out.length - 1] += c; }
      return out.map((l) => l.trim());
    });
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ').split(' ')).toEqual(['Over', '10', 'years', 'of', 'care']);
  });
});

// The pill took a colour one design never sets, and that is a tinted band's own colour on five others.
test.describe('builder 967: every town’s pill can be seen', { tag: '@layout' }, () => {
  for (const design of DESIGNS) test(`on a client’s page [${design}]`, async ({ page }) => {
    const areas = ['Burbank', 'Glendale', 'North Hollywood'], grounds = [undefined, 'tinted', 'dark', 'accent'];
    await designPage(page, design, grounds.map((background) => ({ type: 'service_areas', title: `Areas ${background || 'plain'}`, areas, ...(background ? { look: { background } } : {}) })));
    const seen = await page.locator('section.block-areas').evaluateAll((sections) => {
      const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const paint = (...colours: string[]) => { pen.clearRect(0, 0, 1, 1); for (const c of colours) { pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); } return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const light = (c: number[]) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const apart = (a: number[], b: number[]) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      return sections.map((s) => {
        const under: string[] = []; for (let e: Element | null = s; e; e = e.parentElement) under.unshift(getComputedStyle(e).backgroundColor);
        const li = s.querySelector('li')!, css = getComputedStyle(li), ground = paint('#fff', ...under), fill = paint('#fff', ...under, css.backgroundColor);
        const line = /^((?:rgba?|color)\([^)]*\))[^,]*inset/.exec(css.boxShadow)?.[1];
        const drawn = line ? paint('#fff', ...under, css.backgroundColor, line) : fill;   // the line is seen against the page on one side and the pill on the other
        return { where: s.querySelector('h2')!.textContent, edge: Math.round(Math.max(apart(fill, ground), apart(drawn, ground), apart(drawn, fill)) * 100) / 100, words: Math.round(apart(paint('#fff', ...under, css.backgroundColor, css.color), fill) * 10) / 10 };
      });
    });
    expect(seen.map((s) => s.where)).toEqual(['Areas plain', 'Areas tinted', 'Areas dark', 'Areas accent']);
    expect(seen.filter((s) => s.edge < 1.25), 'a pill whose edge can’t be told from the page').toEqual([]);
    expect(seen.filter((s) => s.words < 4.5), 'a pill whose words don’t read').toEqual([]);
  });
});

// The same rule broke "$120" into "$12" and "0" in a table: its words could break anywhere too, so it squeezed instead of scrolling.
test.describe('builder 966, in a table: words and prices stay whole on a phone', { tag: '@layout' }, () => {
  const TABLES = [
    { title: 'By service', headers: ['Service', 'Price'], rows: [['Full detail inside and out, wax and polish, engine bay, headlights and trim', '$1,250'], ['Wash', '$45']] },
    { title: 'By size', headers: ['Service', 'Small', 'Medium', 'Large'], rows: [['Deep cleaning', '$120', '$180', '$240'], ['Move out', '$220', '$310', '$1,250']] },
    { title: 'By day', headers: ['Service', 'Small', 'Medium', 'Large', 'Saturday', 'Appointment'], rows: [['Deep cleaning', '$120', '$180', '$240', 'By request', 'Recommended']] },
    { title: 'Who to write to', headers: ['Who', 'Email'], rows: [['Reservations', 'reservations@golden-lantern.example']] }].map((t) => ({ type: 'table', ...t }));
  for (const design of DESIGNS) test(`on a client’s page [${design}]`, async ({ page }) => {
    await designPage(page, design, TABLES);
    for (const width of [320, 360, 375, 390, 430]) {
      await page.setViewportSize({ width, height: 800 });
      const got = await page.locator('.table-wrap').evaluateAll((boxes) => boxes.map((box) => ({
        broken: [...box.querySelectorAll('th,td')].flatMap((cell) => {
          const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT), out: string[] = [];
          for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) for (const m of n.data.matchAll(/\S+/g)) {
            const r = document.createRange(); r.setStart(n, m.index!); r.setEnd(n, m.index! + m[0].length);
            if (new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size > 1) out.push(m[0]);
          }
          return out;
        }),
        over: box.scrollWidth - box.clientWidth, inside: box.getBoundingClientRect().right <= innerWidth })));
      expect(got.map((g) => g.broken), `words broken at ${width} wide`).toEqual([[], [], [], []]);
      expect(got.every((g) => g.inside), `every table keeps to the page at ${width} wide`).toBe(true);
      expect([got[0].over, got[3].over], `two columns fit without scrolling at ${width} wide`).toEqual([0, 0]);
      expect(got[2].over, `six columns scroll in their own box at ${width} wide`).toBeGreaterThan(40);
    }
    // a cut that falls between two columns would hide the rest, so the edge fades while there is more to see
    const fade = (n: number) => page.locator('.table-wrap').nth(n).evaluate((e) => parseFloat(getComputedStyle(e).maskSize));
    expect([await fade(0), await fade(3)], 'a table that fits never fades').toEqual([0, 0]);
    await expect.poll(() => fade(2), 'six columns fade at the right edge').toBeGreaterThan(30);
    await page.locator('.table-wrap').nth(2).evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    await expect.poll(() => fade(2), 'and stop once the last one is in view').toBeLessThan(1);
  });
});

// Safari's engine gives a box that scrolls no tab stop of its own; Chrome's does. Both must have a name.
test.describe('builder 959: a strip that scrolls sideways can be moved with the keyboard', { tag: '@layout' }, () => {
  test('photos as a film strip, reviews as a strip, and a wide table', async ({ page }) => {
    await designPage(page, 'atelier', [
      { type: 'gallery', title: 'Recent work', variant: 'filmstrip', image_ids: [1, 2, 3, 4, 5, 6, 7, 8].map(photo) },
      { type: 'reviews_wall', title: 'What customers say', variant: 'strip', max: 8 },
      { type: 'table', title: 'Our prices', headers: Array.from({ length: 6 }, (_, i) => `Appointments ${i + 1}`), rows: [Array(6).fill('Recommended')] }]);
    await page.setViewportSize({ width: 390, height: 800 });
    for (const [name, box] of [['Recent work', '.gallery'], ['What customers say', '.rw-strip'], ['Our prices', '.table-wrap']]) {
      const strip = page.locator(box);
      expect(await strip.evaluate((e) => e.scrollWidth - e.clientWidth), `${name} is wider than the page`).toBeGreaterThan(100);
      for (let i = 0; i < 40 && !(await strip.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
      await expect(strip).toBeFocused();
      expect(await strip.evaluate((e) => getComputedStyle(e).outlineStyle), `${name} shows where the keyboard is`).not.toBe('none');
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight', { delay: 150 });   // held as a finger holds it: Safari glides while the key is down
      await expect.poll(() => strip.evaluate((e) => e.scrollLeft), `${name} moves`).toBeGreaterThan(20);
      await expect(page.getByRole('group', { name, exact: true })).toHaveCount(1);
    }
  });
});

// The New site sheet's slips are in start-sheet-481-483, the When tab's in business-day-851, a Designer's pill in
// designer-role, Old addresses in move-over-522-524 and the portal's band in portal-look-486.
test.describe('builder 873: small slips in the workspace', () => {
  const open = async (page: Page, tab: string, over: Record<string, unknown> = {}) => {
    await pinClock(page, '2026-12-22T18:00:00Z');
    await installApp(page, { api: { ...API, ...over } as never });
    await page.goto('/presence.html#' + tab);
  };

  test('an empty Services panel shows a barber no plumber’s example', async ({ page }) => {
    await open(page, 'offerings', { '/settings': { data: { industry_key: 'barber' } } });
    const view = page.locator('#view-offerings');
    await expect(view.locator('.eq')).toHaveText('Your first service …… from $45');
    await expect(view.locator('.estate')).toContainText('Your services are waiting for the first one.');
    const said: Array<[string, string, string]> = await page.evaluate((kinds) => kinds.map((k) => { const w = (0, eval)(`S.settings.industry_key = ${JSON.stringify(k)}; vocabWords()`); return [k, w.example, w.catHint]; }), allIndustryKeys());
    expect(said.length).toBeGreaterThan(40);
    // only the trades that repair and install are shown a repair, and offered "Repairs, Installations…" for a new group
    const FIXERS = ['home_services', 'plumber', 'hvac', 'electrician', 'contractor', 'roofing'];
    expect(said.filter(([, example]) => /repair|leak/i.test(example)).map(([k]) => k)).toEqual(FIXERS);
    expect(said.filter(([, , hint]) => /Installations/.test(hint)).map(([k]) => k)).toEqual(FIXERS);
    expect(said.filter(([, example, hint]) => !/ …… /.test(example) || !/…$/.test(hint)).map(([k]) => k)).toEqual([]);
  });

  test('the date boxes on the Blog page, and the pop-up’s numbers, look like the boxes beside them', async ({ page }) => {
    await open(page, 'updates', { '/settings': { data: { popup: { on: true } } } });   // on, so the pop-up's own dates are there too
    const look = (id: string) => page.locator(id).evaluate(async (e) => { void getComputedStyle(e).borderTopColor; await Promise.all(e.getAnimations().map((a) => a.finished)); const s = getComputedStyle(e); return {   // once its edge has faded in
      corner: s.borderTopLeftRadius, line: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`, back: s.backgroundColor, words: `${s.color} ${s.fontFamily} ${s.fontSize}`, tall: Math.round(e.getBoundingClientRect().height) }; });
    await expect(page.locator('#ann-until')).toBeVisible();
    expect(await look('#ann-until')).toEqual(await look('#ann-url'));
    await page.locator('#ann-until').focus();
    const lit = await look('#ann-until');
    await page.locator('#ann-url').focus();
    expect(lit).toEqual(await look('#ann-url'));
    await expect(page.locator('#pop-from')).toBeVisible();
    for (const id of ['#pop-from', '#pop-until', '#pop-seconds', '#pop-scroll']) expect(await look(id), id).toEqual(await look('#pop-heading'));
    // the row still fits: the date takes its own width, the link the rest, nothing past the column
    const [col, date, link] = await Promise.all(['#annCard .field', '#ann-until', '#ann-url'].map((s) => page.locator(s).evaluate((e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, wide: r.width }; })));
    expect(date.right).toBeLessThanOrEqual(col.right + 1);
    expect(date.wide).toBeLessThan(200);
    expect(link.wide).toBeGreaterThan(150);
  });

  for (const [n, says] of [[1, '1 looks like a duplicate'], [2, '2 look like duplicates']] as const) test(`Files: ${says}`, async ({ page }) => {
    await open(page, 'media', { '/assets/health': { data: { findings: Array.from({ length: n }, (_, i) => ({ kind: 'duplicate', asset_id: 'a' + i, detail: '' })) } } });
    await expect(page.locator('#assetHealth')).toHaveText(`Your library: ${says}.`);
  });
});

// ── builder 968: a business named by its web address. The headline was wider than a phone in all eight designs, and the page slid sideways with it. ──
test.describe('builder 968: a name like a web address keeps to the phone', { tag: '@layout' }, () => {
  const NAME = 'BurbankPipePros.example', MAIL = 'service@burbankpipefittings.example';   // .example is nobody's: no real business is named here
  for (const design of DESIGNS) test(`home and Contact [${design}]`, async ({ page }) => {
    // the design's own sample pages, with the name and the email in the places that show them, as the renderer writes them today
    const file = (path: string) => readFileSync(join(__dirname, '..', 'presence', 'golden', `${design}-1.0.0`, path)), head = fitHeadline(NAME, esc(NAME));
    const named = (html: string) => html.replace('</head>', `<style>${BLOCK_CSS}</style></head>`)
      .replace(/(<h1 data-pr="identity\.business_name")[^>]*>[\s\S]*?<\/h1>/, (_m, tag) => `${tag}${head.on}>${head.words}</h1>`)
      .replace(/(<span class="brand-name">)[\s\S]*?(<\/span>)/, (_m, open, close) => open + cellWords(NAME, esc) + close)
      .replace(/(<footer class="site">[\s\S]*?<h2>)[\s\S]*?(<\/h2>)/, (_m, open, close) => open + cellWords(NAME, esc) + close)
      .replace(/(<a href="mailto:[^"]*">)\s*(?:<span>)?[^<]*@[\s\S]*?(<\/a>)/g, (_m, open, close) => `${open}<span>${cellWords(MAIL, esc)}</span>${close}`);
    await page.route(`${SHOP}/**`, (route) => route.fulfill({ status: 404, body: '' }));
    await page.route(`${SHOP}/img/**`, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    await page.route(`${SHOP}/assets/site.css`, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: file('assets/site.css') }));
    for (const path of ['/', '/contact/']) await page.route(SHOP + path, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: named(file(`${path.slice(1)}index.html`).toString()) }));
    for (const path of ['/contact/', '/']) {
      await page.goto(SHOP + path);
      await expect(page.locator('footer.site h2').first()).toHaveText(NAME);
      expect(await page.locator('a[href^="mailto:"]', { hasText: MAIL }).count()).toBeGreaterThan(0);
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width} wide`).toBeLessThanOrEqual(width);
      }
    }
    const headline = () => page.locator('h1').evaluate((h) => {
      const word = document.createRange(); word.selectNodeContents(h.querySelector('span') || h);
      const lines = new Set([...word.getClientRects()].map((r) => Math.round(r.top))).size, t = word.getBoundingClientRect(), box = h.parentElement!.getBoundingClientRect();
      return { words: h.textContent, lines, inside: t.left >= box.left - 1 && t.right <= box.right + 1, size: parseFloat(getComputedStyle(h.querySelector('span') || h).fontSize), own: parseFloat(getComputedStyle(h).fontSize) };
    });
    const phone = await headline();
    expect(phone, 'on a phone the whole name is on one line').toMatchObject({ words: NAME, lines: 1, inside: true });
    expect(phone.size, '…and still the biggest words there').toBeGreaterThan(20);
    await page.setViewportSize({ width: 1280, height: 900 });
    const wide = await headline();
    expect(wide, 'on a computer it is on one line too').toMatchObject({ words: NAME, lines: 1, inside: true });
    if (await page.locator('.hero.wrap, .hero-grid.solo').count()) expect(wide.size, '…at nearly the design’s own size, where the column has the room').toBeGreaterThan(wide.own * .9);
  });
});
