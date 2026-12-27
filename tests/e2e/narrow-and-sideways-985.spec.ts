import { test, expect, type Page } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock, WALK_NOW } from './helpers/clock';
import { drawn, misfits } from './helpers/fit-walk';
import { EVERY, INSIDE, INSIDE_PAGES, PAGE_DATA, PORTAL_API, STUDIO } from './phone-walk-980.fixtures';

// ── Builder item 985 (Dec 22 2026): narrow phones, a phone held sideways, and two notes at once ──
//  1  the row of choices on Analytics and on Changes ran past a phone 360 wide or less, and the page slid sideways
//  2  on a customer's page at 320 the Note tab ended past the edge
//  3  a phone held sideways is wide enough for the computer's menu, and 340 tall: its list of places had no height left
//  4  two notes within three seconds were drawn on top of each other
//  5  on Customers the menu of views opened from a button beside the title and ended past the edge
// The names are invented.

type Api = Record<string, unknown>;
const open = async (page: Page, at: string, context: Api, api: Api) => {
  await installApp(page, { api: { ...EVERY(context), ...api, '/portal/context': context } as never });
  await page.goto(at);
  await settled(page);
};
// a short word still needs room for a finger: 44 across, like every other button
const thin = (page: Page, buttons: string) => page.locator(buttons).evaluateAll((all) => all.map((b) => ({ words: (b.textContent || '').trim(), wide: b.getBoundingClientRect().width })).filter((b) => b.wide && b.wide < 43.5).map((b) => `“${b.words}” is ${Math.round(b.wide)} across`));
test.beforeEach(async ({ page }) => { await pinClock(page, WALK_NOW); });

test.describe('985: a narrow phone', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name === 'tablet', 'a phone’s widths'); });
  const analytics = INSIDE_PAGES.find((p) => p.at.startsWith('/analytics.html'))!;
  // the last number: the narrowest phone on which the row's last words show as it stands, before anybody slides it
  for (const [name, at, context, api, row, whole] of [
    ['Analytics: the four periods', analytics.at, INSIDE, analytics.api, '#period', 340],
    ['Changes: who made them', '/changes.html', STUDIO, PAGE_DATA['changes.html'].api, '.lhd .seg', 320],
    ['A customer’s page: Email, Message, Log a call, To-do and Note', PAGE_DATA['crm.html'].at!, STUDIO, PAGE_DATA['crm.html'].api, '.composer-tabs', 320],
  ] as const) {
    test(`${name}, inside its column at 360, 340 and 320`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await open(page, at, context, api);
      await expect(page.locator(`${row} button`).last()).toBeVisible();
      const wrong: string[] = [];
      for (const width of [360, 340, 320]) {
        await page.setViewportSize({ width, height: 740 });
        await drawn(page);
        for (const f of await misfits(page, row)) wrong.push(`${width} wide: ${f}`);
        for (const f of await thin(page, `${row} button`)) wrong.push(`${width} wide: ${f}`);
        const cut = await page.locator(row).evaluate((strip) => {
          const words = document.createRange(), card = strip.closest('.card');
          words.selectNodeContents(Array.from(strip.querySelectorAll('button')).pop()!);
          const end = words.getBoundingClientRect().right, edge = Math.min(strip.getBoundingClientRect().right, card ? card.getBoundingClientRect().right : window.innerWidth), one = getComputedStyle(strip.querySelector('button')!);
          return { by: Math.round(end - edge), why: `they end at ${Math.round(end)}, the row at ${Math.round(edge)}; ${one.fontSize} letters, ${one.paddingLeft} beside them, ${getComputedStyle(strip).columnGap} between, ${document.fonts.check(`500 ${one.fontSize} Inter`) ? '' : 'not '}in the app’s own font` };
        });
        if (cut.by > 0 && width >= whole) wrong.push(`${width} wide: the last words are cut by ${cut.by} px: ${cut.why}`);
      }
      expect(wrong).toEqual([]);
    });
  }
  test('a short word in a row of choices keeps its room: Projects, Customers and Files', async ({ page }) => {
    const wrong: string[] = [];
    await page.setViewportSize({ width: 360, height: 740 });
    for (const file of ['projects.html', 'customers.html', 'files.html']) {
      await open(page, PAGE_DATA[file].at || `/${file}`, STUDIO, PAGE_DATA[file].api);
      if (!(await page.locator('.seg button:visible').count())) await page.locator('.dds-ph-dots:visible').click();   // on a phone they are behind the three dots
      await expect(page.locator('.seg button:visible').first()).toBeVisible();
      for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        await drawn(page);
        for (const f of await thin(page, '.seg button')) wrong.push(`${file}, ${width} wide: ${f}`);
      }
      await page.setViewportSize({ width: 360, height: 740 });
    }
    expect(wrong).toEqual([]);
  });
  test('the Inbox’s choices stand on two or three lines, and the row’s round corners cut none of them', async ({ page }) => {
    await open(page, PAGE_DATA['inbox.html'].at || '/inbox.html', STUDIO, PAGE_DATA['inbox.html'].api);
    await expect(page.locator('#vseg button')).toHaveCount(7);
    const wrong: string[] = [];
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 740 });
      await drawn(page);
      for (const f of await page.locator('#vseg').evaluate((row) => {
        const round = (el: Element, r: DOMRect) => Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
        const R = row.getBoundingClientRect(), its = round(row, R);
        return Array.from(row.querySelectorAll('button')).flatMap((b) => {
          const r = b.getBoundingClientRect(), own = round(b, r), left = r.left - R.left, right = R.right - r.right, top = r.top - R.top, foot = R.bottom - r.bottom;
          // how far the button's round end reaches past the row's, corner by corner
          const past = Math.max(...[[left, top], [right, top], [left, foot], [right, foot]].map(([x, y]) => [its - own - x, its - own - y]).map(([x, y]) => (x > 0 && y > 0 ? Math.hypot(x, y) + own - its : 0)));
          return past > 1 ? [`“${(b.textContent || '').trim()}” by ${past.toFixed(1)}`] : [];
        });
      })) wrong.push(`${width} wide: ${f}`);
    }
    expect(wrong).toEqual([]);
  });
});

test.describe('985: the menu of views stays on the screen', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name === 'tablet', 'a phone’s widths'); });
  for (const [name, file, button, menu] of [['Customers', 'customers.html', '#viewBtn', '#viewMenu'], ['Contacts', 'contacts.html', '#viewBtn', '#viewMenu'], ['Pipeline', 'pipeline.html', '#pvBtn', '#pvMenu']] as const) {
    test(`${name}: whole, whether its button sits beside the title or under it`, async ({ page }) => {
      await page.setViewportSize({ width: 430, height: 780 });
      await open(page, `/${file}`, STUDIO, PAGE_DATA[file].api);
      const wrong: string[] = [];
      for (const width of [430, 412, 393, 375, 360, 320]) {
        await page.setViewportSize({ width, height: 780 });
        if (!(await page.locator(menu).isVisible())) await page.locator(button).click();
        await expect(page.locator(menu)).toBeVisible();
        await drawn(page);
        for (const f of await misfits(page)) wrong.push(`${width} wide: ${f}`);
      }
      expect(wrong).toEqual([]);
    });
  }
});

test.describe('985: a phone held sideways', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name === 'tablet', 'a phone’s sizes'); });
  /** The places and buttons in the menu that a finger can't bring into the window, or that something covers. */
  const outOfReach = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('#dds-shell a[href], #dds-shell button')).filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').filter((b) => {
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect(), on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !(on && b.contains(on) && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0);
  }).map((b) => (b.getAttribute('aria-label') || b.innerText || b.id).replace(/\s+/g, ' ').trim().slice(0, 40)));

  test('every place in the menu can be reached, and the first ones show at once', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 340 });
    await open(page, '/agency.html', STUDIO, PAGE_DATA['agency.html'].api);
    await expect(page.locator('html')).toHaveClass(/dds-side/);
    for (const [width, height] of [[844, 340], [932, 400], [780, 460]]) {
      await page.setViewportSize({ width, height });
      await drawn(page);
      await page.locator('#dds-shell').evaluate((b) => { b.scrollTop = 0; });
      const home = (await page.locator('#dds-shell .dds-nav .it').first().boundingBox())!;
      expect(home.y + home.height, `Home shows at ${width} by ${height}`).toBeLessThanOrEqual(height);
      expect(await outOfReach(page), `out of reach at ${width} by ${height}`).toEqual([]);
    }
    // a computer's window keeps its menu as it was: the foot stays put and only the list slides
    await page.setViewportSize({ width: 1280, height: 640 });
    await drawn(page);
    expect(await page.locator('#dds-shell').evaluate((b) => getComputedStyle(b).overflowY)).toBe('visible');
    expect(await outOfReach(page), 'out of reach at 1280 by 640').toEqual([]);
  });

  /** Tells Chrome the phone has a notch: 59 points on either side, as an iPhone's Safari says when it is held sideways. */
  const NOTCH = 59;
  const notch = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { left: NOTCH, right: NOTCH, bottom: 21 } } as never);
  };

  test('the menu and the page keep clear of the notch, on either side', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'only Chrome can be told there is a notch');
    await notch(page, 844, 340);
    await open(page, '/agency.html', STUDIO, PAGE_DATA['agency.html'].api);
    const at = await page.evaluate(() => {
      const box = (e: Element) => e.getBoundingClientRect(), menu = Array.from(document.querySelectorAll('#dds-shell a[href], #dds-shell button')).filter((b) => b.getClientRects().length);
      const main = document.querySelector('#main')!, column = box(document.querySelector('#dds-shell')!);
      return { menu: Math.min(...menu.map((b) => box(b).left)), gap: box(main).left - column.right, end: box(main).right };
    });
    expect(at.menu, 'the menu’s words start past the notch').toBeGreaterThanOrEqual(NOTCH);
    expect(at.gap, 'the page starts past the menu').toBeGreaterThanOrEqual(0);
    expect(at.end, 'and ends before a notch on the right').toBeLessThanOrEqual(844 - NOTCH);
  });

  test('so do the client’s portal and its bar', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'only Chrome can be told there is a notch');
    await notch(page, 932, 400);
    await installApp(page, { api: PORTAL_API as never });
    await page.goto('/client.html#home');
    await settled(page);
    const at = await page.evaluate(() => {
      // what is read and pressed: the dark band behind the welcome runs from edge to edge on purpose
      const all = Array.from(document.querySelectorAll('.tabnav-inner a, .tabnav-inner button, #main h1, #main h2, #main p, #main a, #main button')).filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 2);
      return { n: all.length, from: Math.min(...all.map((r) => r.left)), to: Math.max(...all.map((r) => r.right)) };
    });
    expect(at.n).toBeGreaterThan(3);
    expect(at.from).toBeGreaterThanOrEqual(NOTCH);
    expect(at.to).toBeLessThanOrEqual(932 - NOTCH);
  });

  test('the account box, the bell’s list and Create fit it too', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 340 });
    await open(page, '/agency.html', STUDIO, PAGE_DATA['agency.html'].api);
    for (const [way, box, last] of [['#dds-profile', '.dds-pop.open', 'text=Sign out'], ['#dds-bell', '.dds-pop.open', 'text=Clear'], ['#dds-create', 'dialog#dds-cr', '.cr-item >> nth=-1']] as const) {
      await page.locator(way).click();
      await expect(page.locator(box)).toBeVisible();
      await page.locator(box).locator(last).scrollIntoViewIfNeeded();
      await expect(page.locator(box).locator(last)).toBeInViewport({ ratio: 1 });
      expect(await misfits(page, box), `the box ${way} opens`).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator(box)).toBeHidden();
    }
  });
});

test.describe('985: two notes at once', () => {
  type Note = [words: string, kind?: string, button?: string];
  /** Says the notes one after another, and answers with what is on the screen, read from the top down: the words, how far
      up the lowest one sits, whether two of them touch, and whether one is off the screen. */
  const say = (page: Page, notes: Note[]) => page.evaluate((notes) => {
    const w = window as unknown as { ddsToast: (m: string, k?: string, a?: unknown) => void };
    document.querySelectorAll('.dds-toast').forEach((t) => t.remove());
    for (const [words, kind, button] of notes) w.ddsToast(words, kind, button ? { label: button, onClick() {} } : undefined);
    const at = Array.from(document.querySelectorAll('.dds-toast')).map((t) => ({ words: t.querySelector('.t')!.textContent, r: t.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top);
    return { words: at.map((a) => a.words), low: Math.round(window.innerHeight - at[at.length - 1].r.bottom), touching: at.some((a, i) => i > 0 && at[i - 1].r.bottom > a.r.top), off: at.some((a) => a.r.top < 0 || a.r.bottom > window.innerHeight) };
  }, notes);

  test('a plain one said a while ago goes; two said together stay, and so does a failure or a note with a button', async ({ page }) => {
    await open(page, '/agency.html', STUDIO, PAGE_DATA['agency.html'].api);
    const fine = { low: (await say(page, [['Archived.', 'ok', 'Undo']])).low, touching: false, off: false };   // where one sits that is said alone
    // said in one breath (Undo that opens another page says why, and then what it took back): both are there, read in the order they were said
    expect(await say(page, [['Cedar Garage archived.'], ['Cedar Garage restored.']])).toEqual({ words: ['Cedar Garage archived.', 'Cedar Garage restored.'], ...fine });
    // one with a button keeps the place it has when it is said alone, and the plain one makes room: lifted, it stayed up there for its 20 seconds, over a menu's own buttons on a phone
    expect(await say(page, [['Now editing: About'], ['Page “Contact” deleted', 'ok', 'Undo']])).toEqual({ words: ['Now editing: About', 'Page “Contact” deleted'], ...fine });
    // two before it stay to be read, not a tower of them (Undo pressed five times over)
    expect(await say(page, [['One.'], ['Two.'], ['Three.'], ['Four.', 'ok', 'Undo']])).toEqual({ words: ['Two.', 'Three.', 'Four.'], ...fine });
    expect(await say(page, [['One.'], ['Two.'], ['Three.'], ['Four.'], ['Five.']])).toEqual({ words: ['Three.', 'Four.', 'Five.'], ...fine });
    // what was under way goes when its answer comes
    expect(await say(page, [['Replacing hero.jpg…'], ['Photo replaced.']])).toEqual({ words: ['Photo replaced.'], ...fine });
    // said a while apart: the older one goes
    await say(page, [['Cedar Garage archived.']]);
    await page.waitForFunction(() => (document.querySelector('.dds-toast') as Element & { old?: boolean }).old);
    // read in the same breath: waited for, the older one goes by itself after its 3.2 seconds
    expect(await page.evaluate(() => { (window as unknown as { ddsToast: (m: string) => void }).ddsToast('Cedar Garage restored.'); return Array.from(document.querySelectorAll('.dds-toast .t')).map((t) => t.textContent); })).toEqual(['Cedar Garage restored.']);
    expect(await say(page, [['Cedar Garage archived.'], ['That didn’t save.', 'err']])).toEqual({ words: ['Cedar Garage archived.', 'That didn’t save.'], ...fine });
    // what went wrong stays to be read, above whatever is said after it: the newest note is always the lowest
    expect(await say(page, [['That didn’t save.', 'err'], ['Cedar Garage archived.'], ['Cedar Garage restored.']])).toEqual({ words: ['That didn’t save.', 'Cedar Garage archived.', 'Cedar Garage restored.'], ...fine });
    expect(await say(page, [['That didn’t delete.', 'err'], ['Page “Contact” deleted', 'ok', 'Undo']])).toEqual({ words: ['That didn’t delete.', 'Page “Contact” deleted'], ...fine });
    // many of them climb, and the last thing said stays on the screen, in the usual place
    const many = await say(page, [...Array.from({ length: 12 }, (_, i): Note => [`photo-${i + 1}-from-the-summer-market.jpg didn’t upload. It’s larger than the 10 MB a photo can be.`, 'err']), ['3 of 15 photos added.']]);
    expect([many.words.length, many.words[12], many.low, many.touching]).toEqual([13, '3 of 15 photos added.', fine.low, false]);
    // Undo stays to be pressed where it is
    expect(await say(page, [['Archived.', 'ok', 'Undo'], ['Cedar Garage archived.'], ['Cedar Garage restored.']])).toEqual({ words: ['Cedar Garage archived.', 'Cedar Garage restored.', 'Archived.'], ...fine });
    // Undo keeps its place among failures too, and the rest sit above it in the order they were said
    expect(await say(page, [['That didn’t save.', 'err'], ['Archived.', 'ok', 'Undo'], ['The list couldn’t be read.', 'err'], ['Cedar Garage restored.']])).toEqual({ words: ['That didn’t save.', 'The list couldn’t be read.', 'Cedar Garage restored.', 'Archived.'], ...fine });
    // pressed again, the same failure is said once, not in a pile
    expect(await say(page, [['That didn’t save.', 'err'], ['That didn’t save.', 'err'], ['That didn’t save.', 'err']])).toEqual({ words: ['That didn’t save.'], ...fine });
    // and a note still shows, and goes by itself
    await say(page, [['Cedar Garage restored.']]);
    await expect(page.locator('.dds-toast.show .t')).toHaveText('Cedar Garage restored.');
    await expect(page.locator('.dds-toast')).toHaveCount(0);
  });
});
