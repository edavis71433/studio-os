import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 448: Settings, Client portal, "Pages for your clients". "Add a file" listed every client's files by name
// only, newest first, so one wrong press put one client's file on a page the others open in their portal, and the page
// was saved without a word. The studio's own files come first now, its clients' wait behind a press with each one's
// name, and a page with a client's file that somebody else sees is saved only with a yes to that file.

const NOW = '2026-12-27T20:00:00Z';
const HARBOR = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', JUNIPER = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const P1 = '11111111-aaaa-4aaa-8aaa-111111111111';
const f = (n: number) => `f1111111-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PRICE = f(1), PLAN = f(2), MENU = f(3), GUIDE = f(4), LOST = f(5);
const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const AGENCY_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, attention_stale: false, scope: null,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV,
} };
type Item = { kind: string; label: string; media_id?: string };
const STORE = (items: Item[] = [], who: unknown = 'all') => ({
  pages: [{ id: P1, title: 'Welcome guide', words: 'How we’ll work together', items, who, home: false, updated_at: '2026-12-10T12:00:00Z' }], links: [],
  clients: [{ site_id: HARBOR, name: 'Harbor Dental' }, { site_id: JUNIPER, name: 'Juniper Kitchen' }],
  limits: { pages: 20, links: 6, items: 12, title: 80, words: 5000 }, can_edit: true,
});
// whose each file is, as the server answers it for the people who see the page (tests/presence/page_files_448_test.mjs)
// `lost`: sales item 518, a copy whose original is gone, so nobody can tell whose it is
const FILES = (who: string, lost = false) => {
  const of = (id: string, name: string, owners: string[], customer: string) => {
    const sees = who === 'all' ? null : who.split(','), whose = sees && sees.every((s) => owners.includes(s)) ? 'theirs' : 'other';
    return { id, name, bytes: 2048, whose, customer, ...(owners.length > 1 ? { others: owners.length - 1 } : {}) };
  };
  const all = [{ id: PRICE, name: 'Price list', bytes: 2048, whose: 'studio' }, of(PLAN, 'Floor plan', [HARBOR], 'Harbor Dental'), of(MENU, 'Winter menu', [JUNIPER], 'Juniper Kitchen'), of(GUIDE, 'Care guide', [HARBOR, JUNIPER], 'Harbor Dental')];
  return { more: false, files: [...all.filter((x) => x.whose === 'theirs'), ...all.filter((x) => x.whose === 'studio'), ...all.filter((x) => x.whose === 'other'), ...(lost ? [{ id: LOST, name: 'Old sketch (copy)', bytes: 2048, whose: 'unknown' }] : [])] };
};
type Sent = { body: Record<string, any> };
async function studio(page: Page, o: { items?: Item[]; who?: unknown; files?: (who: string) => ReturnType<typeof json>; lost?: boolean } = {}) {
  await pinClock(page, NOW);
  await installApp(page, { api: { '/portal/context': AGENCY_CTX, '/identity': { data: { site_id: 'own', business_name: 'Bright Studio', email: 'hello@bright.example' } }, '/settings': { data: { industry_key: 'salon' } }, '/agency/nav': { data: { hidden: [], choices: [], can_edit: true } } } });
  const sent: Sent[] = [], asked: string[] = [];
  await page.route(/\/presence\/agency\/portal\/pages(\?|$)/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (q.get('files') !== '1') return r.fulfill(json(200, { data: STORE(o.items, o.who) }));
    asked.push(String(q.get('who')));
    return r.fulfill(o.files ? o.files(String(q.get('who'))) : json(200, { data: FILES(String(q.get('who')), o.lost) }));
  });
  await page.route(/\/presence\/agency\/portal\/pages\/[^/?]+$/, (r) => {
    const b = r.request().postDataJSON() as Record<string, any>; sent.push({ body: b });
    const list = FILES(b.who === 'all' ? 'all' : b.who.join(','), o.lost).files, yes = new Set(b.other_files_ok || []);
    const ask = (b.items as Item[]).filter((i) => i.kind === 'file').map((i) => list.find((x) => x.id === i.media_id)!).filter((x) => (x.whose === 'other' || x.whose === 'unknown') && !yes.has(x.id)).map((x) => (x.whose === 'unknown' ? { id: x.id, name: x.name, customer: 'somebody', unknown: true } : x));
    if (ask.length) return r.fulfill(json(409, { error: 'other_customer_file', files: ask, message: 'Not saved.' }));
    return r.fulfill(json(200, { data: { pages: [{ ...STORE().pages[0], ...b }], links: [] } }));
  });
  await page.goto('/settings.html#portalPages');
  await expect(page.locator('#portalPages')).toBeVisible();
  return { sent, asked };
}
const newPage = async (page: Page) => {
  await page.getByRole('button', { name: 'New page' }).click();
  const dlg = page.getByRole('dialog', { name: 'New page' });
  await dlg.getByLabel('Title').fill('How we work');
  return dlg;
};
const question = (page: Page) => page.locator('dialog.ask-yes');

// builder item 1228: Enter while typing a link pressed the page's own Save, and the page was saved without the link
test('Enter in Add a link adds the link, and saves nothing', async ({ page }) => {
  const { sent } = await studio(page);
  const dlg = await newPage(page), link = dlg.locator('#pgAdd');
  await dlg.getByRole('button', { name: 'Add a link' }).click();
  await link.getByLabel('Name').fill('Our menu');
  await page.keyboard.press('Enter');
  await expect(link.getByLabel('Address')).toBeFocused();   // the name is in, and the address is what is missing
  await page.keyboard.type('https://menu.example');
  await page.keyboard.press('Enter');
  await expect(dlg.locator('#pgItems li')).toContainText(['Our menu']);
  await expect(link).toBeHidden();
  await expect(dlg.getByRole('button', { name: 'Add a link' })).toBeFocused();
  expect(sent).toEqual([]);
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => sent.map((s) => s.body.items)).toEqual([[{ kind: 'link', label: 'Our menu', url: 'https://menu.example' }]]);
});

test('the look’s own words are spelled the American way, like the rest', async ({ page }) => {
  await studio(page);
  await expect(page.locator('#portalLookRow')).toContainText('Your color and logo come from your website’s brand.');
  await expect(page.locator('body')).not.toContainText(/colour/i);
});

test.describe('sales item 448 — whose file goes on a page for your clients', () => {
  test('your own files first; your clients’ files wait behind a press, each with its client’s name @layout', async ({ page }) => {
    const { asked } = await studio(page);
    const dlg = await newPage(page);
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    const list = dlg.locator('#pgFileList');
    await expect(list.locator('[data-file]')).toHaveText(['Price list']);
    await expect(list).toContainText('Your own files');
    await expect(list).not.toContainText('Floor plan');
    const press = list.getByRole('button', { name: 'Show your clients’ files (3)' });
    await expect(press).toHaveAttribute('aria-expanded', 'false');
    await press.click();
    await expect(list.getByRole('button', { name: 'Hide your clients’ files (3)' })).toBeFocused();
    await expect(list.getByRole('button', { name: 'Floor plan Harbor Dental’s file' })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Winter menu Juniper Kitchen’s file' })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Care guide Harbor Dental’s and 1 other client’s file' })).toBeVisible();
    expect(asked).toEqual(['all']);
    // it fits the dialog at every width, and nothing is cut at its side
    const wide = await dlg.evaluate((d) => ({ over: d.scrollWidth - d.clientWidth, list: d.querySelector('#pgFileList')!.scrollWidth - d.querySelector('#pgFileList')!.clientWidth }));
    expect(wide).toEqual({ over: 0, list: 0 });
    await list.getByRole('button', { name: 'Floor plan Harbor Dental’s file' }).click();
    await expect(dlg.locator('#pgItems li')).toHaveText([/Floor plan\s*Harbor Dental’s file\s*Remove/]);
    await expect(dlg.getByRole('button', { name: 'Add a file' })).toBeFocused();
  });

  test('a client’s file on a page for all is asked about before it is saved; a no saves nothing, a yes to it does @touch', async ({ page }) => {
    const { sent } = await studio(page);
    const dlg = await newPage(page);
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    await dlg.getByRole('button', { name: 'Show your clients’ files (3)' }).click();
    await dlg.getByRole('button', { name: 'Floor plan Harbor Dental’s file' }).click();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    const q = question(page);
    await expect(q).toContainText('This is Harbor Dental’s file');
    await expect(q).toContainText('All your clients see this page and could open “Floor plan”. Save it anyway?');
    await q.getByRole('button', { name: 'Don’t save' }).click();
    await expect(dlg.locator('#pgErr')).toHaveText('Not saved. Take that file off the page, or change who sees it.');
    await expect(dlg.getByLabel('Title')).toHaveValue('How we work');
    expect(sent.length).toBe(1);
    expect(sent[0].body.other_files_ok).toBeUndefined();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await question(page).getByRole('button', { name: 'Save it anyway' }).click();
    await expect(dlg).toBeHidden();
    await expect(page.getByText('Saved. It’s at the top of their Ask page.')).toBeVisible();
    expect(sent.length).toBe(3);
    expect(sent[2].body).toEqual({ title: 'How we work', words: '', items: [{ kind: 'file', label: 'Floor plan', media_id: PLAN }], who: 'all', home: false, other_files_ok: [PLAN] });
  });

  test('a page for one client: their files first, and saved without a question; opened to one more client, it asks', async ({ page }) => {
    const { sent, asked } = await studio(page);
    const dlg = await newPage(page);
    await dlg.getByLabel('Chosen clients').check();
    await dlg.getByLabel('Harbor Dental').check();
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    const list = dlg.locator('#pgFileList');
    await expect(list.locator('.pgph')).toHaveText(['Harbor Dental’s files', 'Your own files']);
    await expect(list.locator('[data-file]')).toHaveText(['Floor plan', 'Care guideHarbor Dental’s and 1 other client’s file', 'Price list']);
    await expect(list.getByRole('button', { name: 'Show other clients’ files (1)' })).toBeVisible();
    // who sees the page changes while the list is open: the list goes with it
    await dlg.getByLabel('Juniper Kitchen').check();
    await expect(list.locator('.pgph')).toHaveText(['Files all of them have', 'Your own files']);
    await expect(list.getByRole('button', { name: 'Show other clients’ files (2)' })).toBeVisible();
    await dlg.getByLabel('Juniper Kitchen').uncheck();
    await expect(list.locator('.pgph')).toHaveText(['Harbor Dental’s files', 'Your own files']);
    expect(asked).toEqual([HARBOR, `${HARBOR},${JUNIPER}`, HARBOR]);
    await list.getByRole('button', { name: 'Floor plan', exact: true }).click();
    await expect(dlg.locator('#pgItems li')).toContainText('Harbor Dental’s file');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    expect(sent.length).toBe(1);
    expect(sent[0].body.who).toEqual([HARBOR]);
    expect('other_files_ok' in sent[0].body).toBe(false);

    const again = await newPage(page);
    await again.getByLabel('Chosen clients').check();
    await again.getByLabel('Harbor Dental').check();
    await again.getByRole('button', { name: 'Add a file' }).click();
    await again.getByRole('button', { name: 'Floor plan', exact: true }).click();
    await again.getByLabel('Juniper Kitchen').check();
    await again.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(question(page)).toContainText('Harbor Dental and Juniper Kitchen see this page and could open “Floor plan”. Save it anyway?');
  });

  test('two clients’ files are both named; only the yes sends them, and “see it as a client” waits for it too', async ({ page }) => {
    const { sent } = await studio(page, { items: [{ kind: 'file', label: 'Floor plan', media_id: PLAN }, { kind: 'file', label: 'Winter menu', media_id: MENU }, { kind: 'file', label: 'Price list', media_id: PRICE }] });
    await page.locator(`[data-edit-page="${P1}"]`).click();
    const dlg = page.getByRole('dialog', { name: 'Welcome guide' });
    // a page kept from before says whose each of its files is as soon as it opens
    await expect(dlg.locator('#pgItems li .pgwhose')).toHaveText(['Harbor Dental’s file', 'Juniper Kitchen’s file', '']);
    await dlg.getByRole('button', { name: 'Save and see it as a client' }).click();
    const q = question(page);
    await expect(q).toContainText('These are your clients’ files');
    await expect(q).toContainText('“Floor plan” is Harbor Dental’s file. “Winter menu” is Juniper Kitchen’s file. All your clients see this page and could open them. Save it anyway?');
    await page.keyboard.press('Escape');
    await expect(dlg.locator('#pgErr')).toHaveText('Not saved. Take those files off the page, or change who sees it.');
    await expect(dlg).toBeVisible();
    expect(page.url()).toContain('/settings.html');
    await dlg.getByRole('button', { name: 'Remove Winter menu' }).click();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(question(page)).toContainText('This is Harbor Dental’s file');
    await question(page).getByRole('button', { name: 'Save it anyway' }).click();
    await expect(dlg).toBeHidden();
    expect(sent[sent.length - 1].body.other_files_ok).toEqual([PLAN]);
  });

  test('a copy nobody can tell the owner of waits with your clients’, says so, and is asked about before the page is saved', async ({ page }) => {
    const { sent } = await studio(page, { lost: true });
    const dlg = await newPage(page);
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    const list = dlg.locator('#pgFileList');
    await expect(list.locator('[data-file]')).toHaveText(['Price list']);
    await list.getByRole('button', { name: 'Show files that may be your clients’ (4)' }).click();
    await expect(list.locator('.pgph')).toHaveText(['Your own files', 'Your clients’ files', 'We can’t tell whose these are']);
    await list.getByRole('button', { name: 'Old sketch (copy)', exact: true }).click();
    await expect(dlg.locator('#pgItems li')).toHaveText([/Old sketch \(copy\)\s*We can’t tell whose this is\s*Remove/]);
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    const q = question(page);
    await expect(q).toContainText('We can’t tell whose file this is');
    await expect(q).toContainText('It may be a client’s. All your clients see this page and could open “Old sketch (copy)”. Save it anyway?');
    await q.getByRole('button', { name: 'Don’t save' }).click();
    await expect(dlg.locator('#pgErr')).toHaveText('Not saved. Take that file off the page, or change who sees it.');
    // with one it knows beside it, each is said in its own words
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    await list.getByRole('button', { name: 'Show files that may be your clients’ (4)' }).click();
    await list.getByRole('button', { name: 'Floor plan Harbor Dental’s file' }).click();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(question(page)).toContainText('These may be your clients’ files');
    await expect(question(page)).toContainText('We can’t tell whose “Old sketch (copy)” is. “Floor plan” is Harbor Dental’s file. All your clients see this page and could open them. Save it anyway?');
    await question(page).getByRole('button', { name: 'Save it anyway' }).click();
    await expect(dlg).toBeHidden();
    expect(sent[sent.length - 1].body.other_files_ok).toEqual([LOST, PLAN]);
  });

  test('a long list of long names: every file and whose it is can be read, on the smallest phone too @layout', async ({ page }) => {
    const long = (n: number) => ({ id: f(100 + n), name: `Before and after photos of the front window, evening light, version ${n}`, bytes: 2048 });
    const files = [...Array.from({ length: 6 }, (_, i) => ({ ...long(i), whose: 'studio' })), ...Array.from({ length: 6 }, (_, i) => ({ ...long(20 + i), whose: 'other', customer: 'Harbor Dental and Family Orthodontics' })),
      { id: f(140), name: 'Winter_menu_final_final_with_the_new_prices_and_the_holiday_hours_added.pdf', bytes: 2048, whose: 'unknown' }];
    await studio(page, { files: () => json(200, { data: { more: false, files } }) });
    const dlg = await newPage(page);
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    await dlg.getByRole('button', { name: 'Show files that may be your clients’ (7)' }).click();
    await expect(dlg.locator('#pgFileList [data-file]')).toHaveCount(13);
    // no line is drawn over the next one, and no words stand outside their own line or the list
    const wrong = () => dlg.locator('#pgFileList').evaluate((list) => [...list.children].filter((el) => {
      const words = document.createRange(); words.selectNodeContents(el);
      const w = words.getBoundingClientRect(), box = el.getBoundingClientRect(), next = el.nextElementSibling?.getBoundingClientRect(), edge = list.getBoundingClientRect();
      return w.bottom > box.bottom + 1 || w.top < box.top - 1 || w.right > edge.right + 1 || (next && w.bottom > next.top + 1);
    }).map((el) => el.textContent));
    expect(await wrong()).toEqual([]);
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) expect(await dlg.locator('#pgFileList button').evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().height < 44).length)).toBe(0);
    const size = page.viewportSize()!;
    if (size.width < 768) { await page.setViewportSize({ width: 320, height: size.height }); expect(await wrong()).toEqual([]); }
  });

  test('looking for a file by name finds the others’ too, and Enter there doesn’t save the page', async ({ page }) => {
    const { sent } = await studio(page);
    const dlg = await newPage(page);
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    const find = dlg.getByRole('searchbox', { name: 'Find a file in your Files' });
    await find.fill('plan');
    await expect(dlg.locator('#pgFileList')).toContainText('None of your own files has that name.');
    await expect(dlg.getByRole('button', { name: 'Show your clients’ files (1)' })).toBeVisible();
    await find.press('Enter');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Show your clients’ files (1)' }).click();
    await expect(dlg.getByRole('button', { name: 'Floor plan Harbor Dental’s file' })).toBeVisible();
    expect(sent.length).toBe(0);
  });

  test('when whose they are can’t be read, no file is offered, and it says how to try again', async ({ page }) => {
    let up = false;
    await studio(page, { files: (who) => (up ? json(200, { data: FILES(who) }) : json(502, { error: 'read_failed' })) });
    const dlg = await newPage(page);
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    const list = dlg.locator('#pgFileList');
    await expect(list).toHaveText('Your Files couldn’t load just now. Press Add a file to try again.');
    up = true;
    await dlg.getByRole('button', { name: 'Add a file' }).click();
    await expect(list.locator('[data-file]')).toHaveText(['Price list']);
  });
});
