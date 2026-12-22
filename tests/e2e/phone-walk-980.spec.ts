import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { APP_PAGES } from './helpers/app-pages';
import { pinClock, WALK_NOW } from './helpers/clock';
import { previewHtml } from './helpers/editor';
import { closeMenus, longNames, misfits, pressMenu } from './helpers/fit-walk';
import { DOORS, EVERY, INSIDE, INSIDE_PAGES, OPENED, OWNER, OWNER_PAGES, PAGE_DATA, PORTAL_API, PORTAL_VIEWS, STUDIO } from './phone-walk-980.fixtures';

// ── Builder item 980, the walk (Dec 22 2026): every page fits every phone ──
// Account slid off a phone's screen for as long as a to-do was due, and no test saw it: the ones that look at
// buttons scroll them into view first. This one opens every page of the app (the studio's, one client's, a business
// owner's own), of the client's portal and of the doors to both, with names as long as real ones get, at the four
// widths phones come in.
// It fails when the page slides sideways, when a button or a link is partly off the screen or cut with no way to
// scroll to the rest, or when a button's words run out of it (helpers/fit-walk.ts). Every menu a button
// opens and every box a page carries is opened and held to the same. A new page is walked from the day it is made;
// no page and no button is excused.

type Api = Record<string, unknown>;
/** Four phones as Safari shows them with its bars up: a Pro Max, a 15, an SE, and an SE set to Larger Text. The page is
 *  looked at on all four; its menus and its boxes are opened on the 15 and on the smallest, or the walk passes its minute. */
const PHONES = [[430, 740, false], [393, 660, true], [375, 550, false], [320, 460, true]] as const;
/** Two frames on, with every movement at its end. */
const drawn = (page: Page) => page.evaluate(async () => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const a of document.getAnimations()) try { a.finish(); } catch (_) { /* a spinner has no end */ }
});

async function open(page: Page, at: string, context: Api, api: Api) {
  // the names a page shows are made long; who is signed in, and what they may do, stays as it is
  await installApp(page, { api: { ...longNames(EVERY(context)), ...longNames(api), '/portal/context': context } as never });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill(previewHtml));   // the site inside the editor
  await page.goto(at);
  await settled(page);
}

/** What doesn’t fit: on the page as it stands, with each of its menus open, and in each box it carries. */
async function walk(page: Page): Promise<string[]> {
  // a page that couldn't read its data has nothing on it to look at
  expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/(couldn|wouldn|didn)’t (load|be read|be drawn)/);
  const boxes = await page.evaluate(() => Array.from(document.querySelectorAll('dialog:not([open])')).map((d, i) => d.id || (d.id = `walk-box-${i}`)));
  const wrong: string[] = [];
  for (const [width, height, opens] of PHONES) {
    const look = async (within: string, where = '') => { for (const f of await misfits(page, within)) if (!wrong.some((w) => w.endsWith(`${width} wide: ${f}`))) wrong.push(`${where}${width} wide: ${f}`); };
    await page.setViewportSize({ width, height });
    await drawn(page);
    await look('body');
    if (!opens) continue;
    for (let n = 0; n < 12; n++) {
      const name = await pressMenu(page, n);
      if (name === null) break;
      await drawn(page);
      await look('body', `the menu “${name}”, `);
      await closeMenus(page);
    }
    for (const id of boxes) {
      const shows = await page.evaluate((id) => {
        const d = document.getElementById(id) as HTMLDialogElement | null;
        if (!d) return false;
        d.showModal();
        for (const a of document.getAnimations()) try { a.finish(); } catch (_) { /* a spinner has no end */ }
        return d.getBoundingClientRect().width > 2 && !!d.querySelector('button, a, input');
      }, id);
      if (shows) await look(`[id="${id}"]`, `the box #${id}, `);
      await page.evaluate((id) => (document.getElementById(id) as HTMLDialogElement | null)?.close(), id);
    }
  }
  return wrong;
}

test.describe('980: every page fits every phone', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name === 'tablet', 'a phone’s widths');
    await page.setViewportSize({ width: PHONES[0][0], height: PHONES[0][1] });
    await pinClock(page, WALK_NOW);
    // two-step sign-in is off: the pretend sign-in doesn't know the question, and its row said it couldn't load
    await page.addInitScript(() => {
      let lib: unknown;
      Object.defineProperty(window, 'supabase', { configurable: true, get: () => lib, set: (v: { createClient: () => { auth: Record<string, unknown> } }) => {
        lib = { ...v, createClient: () => { const c = v.createClient(); c.auth.mfa = { listFactors: async () => ({ data: { all: [], totp: [] }, error: null }) }; return c; } };
      } });
    });
  });

  for (const file of APP_PAGES()) test(`the studio’s ${file}`, async ({ page }) => {
    const p = PAGE_DATA[file] || { api: {} };
    await open(page, p.at || `/${file}`, STUDIO, p.api);
    expect(await walk(page)).toEqual([]);
  });

  for (const p of INSIDE_PAGES) test(`one client’s ${p.at.replace(/\?client=[^#]*/, '')}`, async ({ page }) => {
    await open(page, p.at, INSIDE, p.api);
    expect(await walk(page)).toEqual([]);
  });

  for (const p of OWNER_PAGES) test(`a business owner’s ${p.at}`, async ({ page }) => {
    await open(page, p.at, OWNER, p.api);
    expect(await walk(page)).toEqual([]);
  });

  for (const p of OPENED) test(`opened: ${p.name}`, async ({ page }) => {
    await open(page, p.at, STUDIO, p.api);
    if (p.press) { await page.locator(p.press).first().click(); await settled(page); }
    expect(await walk(page)).toEqual([]);
  });

  const openPortal = async (page: Page, at: string) => {
    await installApp(page, { api: { ...longNames(PORTAL_API), '/portal/context': PORTAL_API['/portal/context'] } as never });
    await page.goto(at);
    await settled(page);
  };
  for (const view of PORTAL_VIEWS) test(`the portal: ${view.replace(/=.*/, '')}`, async ({ page }) => {
    await openPortal(page, `/client.html${view}`);
    expect(await walk(page)).toEqual([]);
  });

  for (const d of DOORS) test(`at the door: ${d.name}`, async ({ page }) => {
    await installApp(page, d.api ? { api: longNames(d.api) as never } : { session: null, api: {} });
    await page.goto(d.at);
    await settled(page);
    expect(await walk(page)).toEqual([]);
  });

  test('the portal’s bar keeps every place on a tablet and a small computer too, however long the studio’s name', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 780 });
    await openPortal(page, '/client.html#home');
    const wrong: string[] = [];
    for (const width of [1024, 810, 744]) {
      await page.setViewportSize({ width, height: 780 });
      await drawn(page);
      for (const f of await misfits(page)) wrong.push(`${width} wide: ${f}`);
    }
    expect(wrong).toEqual([]);
  });
});
