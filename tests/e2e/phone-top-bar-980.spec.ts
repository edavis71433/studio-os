import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled, ALL_FEATURES, STUDIO_NAV, STUDIO_LEVEL_NAV, CLIENT_NAV, type Answer } from './helpers/app';
import { AGENCY_API } from './tap-targets-98.fixtures';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// ── Builder item 980 (Dec 22 2026): the bar at the top fits every phone ──
// A to-do due today or late puts a chip in the bar. The search kept its 150px and the name its full
// width, so nothing gave way: on a 390px phone the last button, Account, began at 408 and ended at 452,
// off the screen, and with it Sign out, Switch studio, notifications, light or dark and What's new.
// The bar scrolls nowhere, so there was no way to reach it. These draw the bar with everything in it at
// once (nine to-dos and more, unread news, something new, a long name) on every phone width in use, and
// hold each button to three rules: wholly on the screen, 44 points to press, nothing over it.
// The made-up businesses are invented.

const WIDTHS = [320, 360, 375, 390, 393, 402, 430, 440];   // 320: a phone set to larger text in Display Zoom
const WIDER = [500, 568, 667, 744];                       // half an iPad, a small phone on its side, an iPad mini upright: the same bar
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', OTHER = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const LONG = 'Whitcombe & Featherstonehaugh Landscape Architecture and Garden Design';
const phone = () => test.skip(!/mobile/.test(test.info().project.name), 'a phone’s bar: the wider screens have the sidebar');

test.beforeEach(async ({ page }) => { await pinClock(page); });   // the to-dos are late, and the news is new, on every day this runs
const ymd = (n: number) => daysFrom(PINNED_NOW, n).slice(0, 10);
const DUE = { data: { partial: false, total: 14, items: Array.from({ length: 14 }, (_, i) => ({
  kind: 'deal_task', id: `t${i}`, parent_id: OTHER, title: `Send the revised quote, part ${i + 1}`, due: ymd(i < 11 ? -2 : 0), context: LONG, href: `/pipeline.html?deal=${OTHER}`, blocked: false, later: false, order: null,
})) } };
const base = (AGENCY_API as Record<string, { data: Record<string, unknown> }>)['/portal/context'].data;
const ctx = (over: Record<string, unknown> = {}) => ({ data: { ...base, edition_features: ALL_FEATURES, attention_count: 23, nav: STUDIO_LEVEL_NAV, ...over } });
const NEEDS = (AGENCY_API as Record<string, { data: Record<string, unknown> }>)['/agency/needs-you'];
const API = (over: Record<string, unknown> = {}) => ({ ...AGENCY_API, '/agency/needs-you': { data: { ...NEEDS.data, total: 23 } }, '/sales/my-tasks': DUE, '/portal/context': ctx(), ...over }) as unknown as Record<string, Answer>;
/** something new in What's new, so its button and dot are up where the bar draws them */
const news = (page: Page) => page.route(/\/whats-new\.json(\?.*)?$/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: [{ id: 'x', date: ymd(0), who: ['studio', 'owner'], title: 'Something new', sentence: 'It changed.', show: '/today.html' }] }) }));

/** Every visible control of these bars that is off the screen, cut, too small for a finger, or covered. */
const faults = (page: Page, bars: string) => page.evaluate((bars) => {
  const out: string[] = [], vw = document.documentElement.clientWidth, vh = innerHeight;
  const name = (el: Element) => (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.id).replace(/\s+/g, ' ').trim().slice(0, 40) || el.tagName;
  for (const bar of Array.from(document.querySelectorAll(bars))) for (const el of Array.from(bar.querySelectorAll('a[href], button, [role="button"], input'))) {
    // inside a client the brand's link covers its mark too, so its box is the brand's
    const r = (el.id === 'dds-scope-exit' ? el.closest('.dds-brand')! : el).getBoundingClientRect(), cs = getComputedStyle(el);
    if (!r.width || cs.visibility === 'hidden' || el.closest('[hidden]')) continue;
    const at = `${Math.round(r.left)} to ${Math.round(r.right)} of ${vw}`;
    if (r.left < -0.5 || r.right > vw + 0.5 || r.top < -0.5 || r.bottom > vh + 0.5) { out.push(`"${name(el)}" is off the screen: ${at}`); continue; }
    // cut by a box around it that doesn't scroll
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX === 'visible') continue;
      const c = p.getBoundingClientRect();
      if (r.left < c.left - 0.5 || r.right > c.right + 0.5) out.push(`"${name(el)}" is cut: ${at}, inside ${Math.round(c.left)} to ${Math.round(c.right)}`);
    }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const probes: Array<[string, number, number]> = [['its middle', cx, cy], ['above', cx, cy - 21], ['below', cx, cy + 21], ['left', cx - 21, cy], ['right', cx + 21, cy]];
    const missed = probes.filter(([, x, y]) => { const hit = document.elementFromPoint(x, y); return !hit || !(el === hit || el.contains(hit)); }).map(([w]) => w);
    if (missed.length) out.push(`"${name(el)}" (${Math.round(r.width)}x${Math.round(r.height)}) doesn’t take a finger: ${missed.join(', ')}`);
  }
  return out;
}, bars);
/** The words that are drawn cut off, in the parts of the bar whose words must be whole. */
const cutWords = (page: Page, sel: string) => page.evaluate((sel) => Array.from(document.querySelectorAll(sel)).filter((el) => (el as HTMLElement).offsetWidth && el.scrollWidth > el.clientWidth + 1).map((el) => `${el.id || el.className}: ${el.scrollWidth} in ${el.clientWidth}`), sel);
/** Larger text: iOS makes every font this much bigger and leaves the boxes their size. */
const largerText = (page: Page, by: number) => page.evaluate((by) => {
  const els = Array.from(document.querySelectorAll('#dds-shell, #dds-shell *, #dds-mbar, #dds-mbar *')) as HTMLElement[];
  const sizes = els.map((el) => parseFloat(getComputedStyle(el).fontSize));
  els.forEach((el, i) => { el.style.fontSize = by === 1 ? '' : sizes[i] * by + 'px'; });
}, by);

async function walk(page: Page, bars: string, where: string, widths = [...WIDTHS, ...WIDER]) {
  const wrong: string[] = [];
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 780 });
      for (const f of await faults(page, bars)) wrong.push(`${where}, ${width} wide, ${scheme}: ${f}`);
      for (const f of await cutWords(page, '#dds-due, #dds-ctxbar .acts a, #dds-ctxbar .acts button')) wrong.push(`${where}, ${width} wide, ${scheme}: the words are cut, ${f}`);
    }
  }
  return wrong;
}

test.describe('980: the bar at the top fits every phone', () => {
  test.beforeEach(phone);

  test('a studio with to-dos due, unread news and something new', async ({ page }) => {
    await news(page);
    await installApp(page, { api: API() });
    await page.goto('/agency.html');
    await expect(page.locator('#dds-due')).toBeVisible();
    await expect(page.locator('#dds-due .dn')).toHaveText('9+');
    await expect(page.locator('#dds-bell .dot')).toHaveText('9+');
    expect(await walk(page, '#dds-shell, #dds-mbar', 'studio')).toEqual([]);
  });

  test('inside a client with a long name', async ({ page }) => {
    await news(page);
    await installApp(page, { api: API({ '/portal/context': ctx({ nav: CLIENT_NAV, scope: { site_id: CLIENT, name: LONG } }) }) });
    await page.goto(`/files.html?client=${CLIENT}`);
    await expect(page.locator('#dds-due')).toBeVisible();
    await expect(page.locator('#dds-ctxbar')).toBeVisible();
    expect(await walk(page, '#dds-shell, #dds-mbar', 'inside a client')).toEqual([]);
    await expect(page.locator('#dds-ctxbar strong')).toHaveText(LONG);   // the name gives way with an ellipsis, its words still there to read out
  });

  test('someone with two businesses, one with a long name', async ({ page }) => {
    await news(page);
    const businesses = [{ site_id: CLIENT, name: LONG, role: 'business_staff', role_words: 'Staff', current: true, default: true }, { site_id: OTHER, name: 'Juniper Floral Co.', role: 'business_owner', role_words: 'Co-owner', current: false, default: false }];
    const nav = [...STUDIO_NAV.slice(0, 2), { key: 'todos', label: 'To-dos', items: [{ key: 'todos', label: 'To-dos', href: '/todos.html' }] }, ...STUDIO_NAV.slice(2)];
    await installApp(page, { api: { '/sales/my-tasks': DUE, '/portal/context': { data: { ...base, is_agency: false, site_role: 'business_staff', landing: '/today.html', attention_count: 23, nav, scope: null, businesses, business: businesses[0] } } } as never });
    await page.goto('/today.html');
    await expect(page.locator('#dds-due')).toBeVisible();
    await expect(page.locator('#dds-ctxbar.biz')).toBeVisible();
    expect(await walk(page, '#dds-shell, #dds-mbar', 'two businesses')).toEqual([]);
  });

  test('the website editor, whose bar has Menu and Ask for help too', async ({ page }) => {
    await news(page);
    await installApp(page, { api: API({
      '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1, custom_domain: 'marlows.example' }, identity: { business_name: LONG }, location: {} } },
      '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/settings': { data: {} }, '/notes': { data: [] },
      '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
      '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, updated_at: null, updated_by: null } },
    }) });
    await page.goto('/presence.html');
    await expect(page.locator('#dds-due')).toBeVisible();
    await expect(page.locator('#dds-waffle')).toBeVisible();
    expect(await walk(page, '#dds-shell', 'the editor')).toEqual([]);
  });

  test('the client’s portal: the bell and every tab', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: LONG, logo_url: null, accent: '#5b3fa0', is_default: false, site_id: OTHER }, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: 'within one business day', hours: '' } } } },
      '/client/notifications': { data: Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, kind: 'message', title: `A new message, number ${i + 1}`, created_at: daysFrom(PINNED_NOW, -4), read_at: null })), unread_count: 12 },
      '/client/projects': { data: [] }, '/client/billing': { data: { invoices: [{ id: 'i1', name: 'Deposit', number: '#0001', amount: 500, status: 'open', due_date: '2099-07-20', pay_url: 'https://pay.example/i1' }], summary: { open_count: 1, paid_count: 0 } } },
      '/client/documents': { data: { documents: [] } }, '/client/reports': { data: { reports: [] } }, '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null }, '/client/ask': { data: { on: false } },
      '/client/portal-pages': { data: { pages: [{ id: 'p1', title: 'How we work together from start to finish' }], links: [{ label: 'Book a call', kind: 'url', url: 'https://example.com/book' }] } },
      '/client/website-stats': { data: { published: false, month: null, search: null } }, '/client/website-thumb': { data: null }, '/client/book': { data: { site_id: OTHER, open: false } }, '/portal/members': { data: [] },
    } as never });
    await page.goto('/client.html');
    await expect(page.locator('#navbell')).toBeVisible();
    await expect(page.locator('#navbell .badge')).toHaveText('9+');
    await expect(page.locator('#navmore')).toBeVisible();
    expect(await walk(page, '#tabnav .cb-tabs, #tabnav .cb-right', 'the portal', WIDTHS)).toEqual([]);   // its own bar: tabs at the foot under 720px
  });

  test('with larger text', async ({ page }) => {
    await news(page);
    await installApp(page, { api: API({ '/portal/context': ctx({ nav: CLIENT_NAV, scope: { site_id: CLIENT, name: LONG } }) }) });
    await page.goto(`/files.html?client=${CLIENT}`);
    await expect(page.locator('#dds-due')).toBeVisible();
    const wrong: string[] = [];
    for (const by of [1.25, 1.5]) for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 780 });
      await largerText(page, by);
      for (const f of await faults(page, '#dds-shell > *:not(#dds-ctxbar), #dds-mbar')) wrong.push(`text ${by} times, ${width} wide: ${f}`);
      await largerText(page, 1);
    }
    expect(wrong).toEqual([]);
  });

  test('Account opens and reaches Sign out, the search opens, and the to-dos open, on the narrowest and a common phone', async ({ page }) => {
    await news(page);
    await installApp(page, { api: API() });
    await page.goto('/agency.html');
    await expect(page.locator('#dds-due')).toBeVisible();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 660 });
      await page.locator('#dds-profile').tap();
      const menu = page.locator('.dds-pop.open[aria-label="Account menu"]');
      await expect(menu).toBeVisible();
      await menu.getByText('Sign out').scrollIntoViewIfNeeded();
      await expect(menu.getByText('Sign out')).toBeInViewport({ ratio: 1 });
      await expect(menu.getByText('What’s new')).toHaveCount(1);   // the bar has no room for its button here
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await page.locator('#dds-search').tap();
      await expect(page.locator('.dds-palette input')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('.dds-palette input')).toBeHidden();
      await page.locator('#dds-due').tap();
      await expect(page.getByRole('dialog', { name: 'Due today' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Due today' })).toBeHidden();
    }
  });

  // Account was the only way to Sign out, notifications, light or dark, What's new, the tour and Support, so
  // losing its button lost them all. The phone's Menu has the same door now: one Account, the same box.
  test('Menu has Account too, so everything behind it has two ways in', async ({ page }) => {
    await news(page);
    const studios = [{ agency_id: CLIENT, name: LONG, role_words: 'Owner', current: true }, { agency_id: OTHER, name: 'Juniper Floral Co.', role_words: 'Staff', current: false }];
    await installApp(page, { api: API({ '/portal/context': ctx({ studios }) }) });
    await page.goto('/agency.html');
    await expect(page.locator('#dds-due')).toBeVisible();
    const sheet = page.locator('#dds-drawer'), box = page.locator('.dds-pop.open[aria-label="Account menu"]');
    const way = sheet.getByRole('button', { name: 'Account', exact: true });
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 660 });
      await page.locator('#dds-mbar-menu').tap();
      await expect(way).toBeVisible();
      await sheet.locator('.dsheet').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
      expect(await faults(page, '#dds-drawer .dsheet > button')).toEqual([]);
      const b = (await way.boundingBox())!, h = (await sheet.locator('.dh').evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; }));
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.x, 'clear of the word Menu').toBeGreaterThan(h + 8);
      await way.tap();
      await expect(sheet).toBeHidden();
      await expect(box).toBeVisible();
      for (const words of ['Switch studio', 'Juniper Floral Co.', /^Appearance: /, 'Show me around', 'What’s new', 'Support', 'Sign out']) {
        const row = box.getByText(words).first();
        await row.scrollIntoViewIfNeeded();
        await expect(row).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press('Escape');
      await expect(box).toHaveCount(0);
      await expect(page.locator('#dds-profile')).toBeFocused();   // the same box, so Escape gives its own button back
    }
  });

  test('the search says Search wherever the whole word fits, and never half of it', async ({ page }) => {
    await news(page);
    for (const due of [true, false]) {
      await installApp(page, { api: API(due ? {} : { '/sales/my-tasks': { data: { items: [], total: 0, partial: false } } }) });
      await page.goto('/agency.html');
      await expect(page.locator('#dds-bell')).toBeVisible();
      await settled(page);
      if (due) await expect(page.locator('#dds-due')).toBeVisible(); else await expect(page.locator('#dds-due')).toBeHidden();
      const seen: Record<number, string> = {};
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 780 });
        seen[width] = await page.evaluate(() => {
          const box = document.getElementById('dds-search')!, b = box.getBoundingClientRect();
          const word = box.querySelectorAll('span')[1] as HTMLElement, w = word.getBoundingClientRect();
          if (!w.width) return 'icon';
          return w.left >= b.left && w.right <= b.right + 0.5 ? 'word' : `cut: ${Math.round(w.left)} to ${Math.round(w.right)} in ${Math.round(b.left)} to ${Math.round(b.right)}`;
        });
      }
      for (const width of WIDTHS) expect(seen[width], `${due ? 'to-dos due' : 'nothing due'}, ${width} wide`).toMatch(/^(icon|word)$/);
      expect(seen[390]).toBe('word');   // the common phones keep the word, to-dos due or not
    }
  });

  test('the name is whole or its mark alone, and the count is drawn the same on a client’s Home', async ({ page }) => {
    await news(page);
    const chips: string[] = [];
    // a client's Home has a card of its own named .dn, which drew the count as a box hanging out of the bar
    for (const path of ['/files.html', '/today.html']) {
      await installApp(page, { api: API({ '/portal/context': ctx({ nav: CLIENT_NAV, scope: { site_id: CLIENT, name: LONG } }) }) });
      await page.goto(`${path}?client=${CLIENT}`);
      await expect(page.locator('#dds-due .dn')).toHaveText('9+');
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 780 });
        const m = await page.evaluate(() => {
          const brand = document.querySelector('.dds-brand')!.getBoundingClientRect(), words = document.getElementById('dds-scope-exit')!.getBoundingClientRect(), mark = document.querySelector('.dds-brand .mark')!.getBoundingClientRect();
          const drawn = words.top < brand.bottom - 1, dn = document.querySelector('#dds-due .dn')!.getBoundingClientRect(), chip = document.getElementById('dds-due')!.getBoundingClientRect();
          return { markWhole: mark.left >= brand.left && mark.right <= brand.right && mark.top >= brand.top && mark.bottom <= brand.bottom, nameWhole: !drawn || words.right <= brand.right + 0.5, inChip: dn.top >= chip.top && dn.bottom <= chip.bottom, chip: `${Math.round(chip.width)}x${Math.round(chip.height)}` };
        });
        expect(m, `${path}, ${width} wide`).toMatchObject({ markWhole: true, nameWhole: true, inChip: true });
        chips.push(m.chip);
      }
    }
    expect([...new Set(chips)]).toHaveLength(1);
  });

  test('the bar reads well in light and in dark', async ({ page }) => {
    await news(page);
    await installApp(page, { api: API({ '/portal/context': ctx({ nav: CLIENT_NAV, scope: { site_id: CLIENT, name: LONG } }) }) });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/files.html?client=${CLIENT}`);
      await expect(page.locator('#dds-due')).toBeVisible();
      await settled(page);
      const { violations } = await new AxeBuilder({ page }).include('#dds-shell').withRules(['color-contrast', 'button-name', 'link-name']).analyze();
      expect(violations.flatMap((v) => v.nodes.map((n) => `${scheme}: ${v.id} ${n.target}`))).toEqual([]);
    }
  });
});
