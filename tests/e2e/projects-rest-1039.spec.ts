import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { animationsDone, installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { smallTargets, say } from './helpers/tap-walk';

// Builder item 1039 (Dec 27 2026), what follows a project that is hidden or deleted, on the pages:
//  · Delete on a page left open after a teammate deleted the project said "so it wasn't deleted"; it was.
//  · Hide and Delete never said that a message waits for an answer, and it goes from Needs reply with the project.
//  · Undo on the green message was 4.2 to 1 on its own button.
//  · A link that leads to nobody any more opened an empty record.
//  · In the portal: a project named "v2.0" read "Your new website", and a read that failed on our side said
//    "That project isn't available."
// Made-up names only.
test.afterEach(async ({ page }) => { await settled(page).catch(() => { /* the test's own failure */ }); });

const NOW = '2026-12-27T18:00:00Z';
const P = (n: number) => `10390000-0000-4000-8000-00000000000${n}`;
const NAME = 'Juniper Floral website', SITE = P(1), OTHER = P(2);
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const door = (path: string) => (u: URL) => u.pathname.endsWith('/functions/v1/presence' + path);
type Sent = [method: string, path: string, body: unknown];
type Waits = { messages: number; newest: string } | null;
const toast = (page: Page, words: string) => page.locator('.dds-toast', { hasText: words });
const ask = (page: Page) => page.locator('dialog.dds-dlg');
async function serious(page: Page) {
  await settled(page); await animationsDone(page);   // the record's tip fades in: measured half way, its button read as faint
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}

/** The studio's Projects, stood in: `waiting` is what the client sent that nobody has answered. */
async function studio(page: Page, waiting: Waits = null) {
  const rows = [
    { id: SITE, name: NAME, status: 'active', client_visible: true, client_id: 'c-juniper', deal_id: null, start_date: null, target_date: null, updated_at: '2026-12-20T00:00:00Z' },
    { id: OTHER, name: 'Harbor Dental refresh', status: 'active', client_visible: true, client_id: 'c-harbor', deal_id: null, start_date: null, target_date: null, updated_at: '2026-12-19T00:00:00Z' },
  ];
  const sent: Sent[] = [], gone = new Set<string>();
  const api: Record<string, unknown> = {
    '/projects': () => ({ data: rows.filter((r) => !gone.has(r.id)), is_studio_view: true }), '/projects/progress': { data: {} },
    '/studio/customers': { data: [{ client_id: 'c-juniper', name: 'Juniper Floral Co.', person_name: 'Ivy Chen', customer_site_id: 's1', status: 'active' }] },
    '/sales/customers/c-juniper': { data: { client_id: 'c-juniper', business_name: 'Juniper Floral Co.', portal: { state: 'joined', email: 'ivy@juniper.example' } } }, '/support': { data: [] },
  };
  for (const r of rows) {
    const at = '/projects/' + r.id;
    api['GET ' + at] = () => ({ data: { project: r, milestones: [], tasks: [], approvals: [], events: [], checklist: [], steps: [], step_count: { done: 0, total: 0, pct: 0 }, deliverables: [], is_studio_view: true } });
    api[at + '/report'] = { data: { summary: {} } }; api['GET ' + at + '/messages'] = { data: [] }; api[at + '/client-messages'] = { data: [], customer: null }; api[at + '/asks'] = { data: [] };
    api[at + '/contents'] = { data: { files: 0, asks: 0, messages: waiting ? waiting.messages : 0, steps: 0, invoices: 0, waiting } };
    api['PATCH ' + at] = (b: Record<string, unknown>) => { sent.push(['PATCH', at, b]); Object.assign(r, b); return { data: r }; };
    api['DELETE ' + at] = () => { sent.push(['DELETE', at, null]); gone.add(r.id); return { data: { deleted: true, id: r.id, name: r.name, days: 30 } }; };
  }
  await pinClock(page, NOW);
  await installApp(page, { api: api as never });
  await page.goto('/projects.html?project=' + SITE);
  await expect(page.locator('#dtitle')).toHaveText(NAME);
  return { sent, gone };
}
async function pick(page: Page, words: string) { await page.locator('#projMore > summary').click(); await page.locator('#projMore').getByRole('button', { name: words }).click(); }

test('1039: a project a teammate deleted meanwhile is said to be gone, and leaves the page @touch', async ({ page }) => {
  const { sent, gone } = await studio(page);
  gone.add(SITE);
  for (const at of [`/projects/${SITE}/contents`, `/projects/${SITE}`]) await page.route(door(at), (r) => r.fulfill(json({ error: 'not_found' }, 404)));
  await pick(page, 'Delete project');
  await expect(toast(page, `“${NAME}” was deleted already. For 30 days it’s in Recently deleted.`)).toBeVisible();
  await expect(page.locator('#detailWrap')).toBeHidden();
  await expect(page.locator(`#list [data-id="${OTHER}"]`)).toBeVisible();
  await expect(page.locator(`#list [data-id="${SITE}"]`)).toHaveCount(0);
  await expect(ask(page)).toHaveCount(0);
  expect(sent).toEqual([]);
});

test('a project of the studio’s own keeps its name in whole words, with its buttons under it when there is no room beside @touch', async ({ page }) => {
  await studio(page);
  const own = { id: OTHER, name: 'Harbor Bakery website', status: 'active', client_visible: true, client_id: null, deal_id: null, start_date: null, target_date: null, updated_at: '2026-12-19T00:00:00Z' };
  await page.route(door('/projects/' + OTHER), (r) => r.fulfill(json({ data: { project: own, milestones: [], tasks: [], approvals: [], events: [], checklist: [], steps: [], step_count: { done: 0, total: 0, pct: 0 }, deliverables: [], is_studio_view: true } })));
  await page.goto('/projects.html?project=' + OTHER);
  await expect(page.locator('#dtitle')).toHaveText(own.name);
  await expect(page.locator('#renameProj')).toBeVisible();
  // it was squeezed to a few letters a line beside them on a tablet: six lines for three words
  const lines = await page.locator('#dtitle').evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
  expect(lines).toBeLessThanOrEqual(2);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, 'nothing runs off the side').toBeLessThanOrEqual(0);
});

test('1039: Hide says first that their message waits, and leaves it be unless you go on @touch', async ({ page }) => {
  const { sent } = await studio(page, { messages: 1, newest: '2026-12-20T18:00:00Z' });
  await pick(page, 'Hide from the client');
  await expect(ask(page).locator('.dlg-t')).toHaveText(`Hide “${NAME}” from the client?`);
  await expect(ask(page)).toContainText('Their message from Dec 20 waits for an answer. While it’s hidden you can’t write back on it, and it leaves Needs reply in your Inbox.');
  if (test.info().project.name !== 'desktop-chromium') expect(say(await smallTargets(page, 'dialog.dds-dlg'))).toBe('');
  expect(await serious(page)).toEqual([]);
  await ask(page).getByRole('button', { name: 'Keep it shown' }).click();
  await expect(ask(page)).toHaveCount(0);
  expect(sent).toEqual([]);
  await pick(page, 'Hide from the client');
  await ask(page).getByRole('button', { name: 'Hide it' }).click();
  await expect(toast(page, 'Hidden from the client.')).toBeVisible();
  expect(sent).toEqual([['PATCH', '/projects/' + SITE, { client_visible: false }]]);
});

test('1039: nothing waits, nothing is asked; when that can’t be read, it says so', async ({ page }) => {
  const { sent } = await studio(page);
  const contents = door(`/projects/${SITE}/contents`);
  await page.route(contents, (r) => r.fulfill(json({ error: 'read_failed' }, 502)));
  await pick(page, 'Hide from the client');
  await expect(ask(page)).toContainText('We couldn’t check just now whether something they sent waits for an answer. While it’s hidden you can’t write back on it.');
  await ask(page).getByRole('button', { name: 'Keep it shown' }).click();
  await page.unroute(contents);
  await pick(page, 'Hide from the client');
  await expect(toast(page, 'Hidden from the client.')).toBeVisible();
  await expect(ask(page)).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test('1039: Delete says what waits, before what is on it', async ({ page }) => {
  const { sent } = await studio(page, { messages: 3, newest: '2026-12-20T18:00:00Z' });
  await pick(page, 'Delete project');
  await expect(ask(page)).toContainText('3 messages from them wait for an answer. It leaves Needs reply in your Inbox with the project. On it: 3 messages. None of that is deleted: messages stay on their page.');
  await ask(page).getByRole('button', { name: 'Cancel' }).click();
  expect(sent).toEqual([]);
});

for (const look of ['light', 'dark'] as const) {
  test(`1039: Undo on a message reads easily, pressed or not, in the ${look} look`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: look });
    await studio(page);
    await pick(page, 'Hide from the client');
    const undo = toast(page, 'Hidden from the client.').getByRole('button', { name: 'Undo' });
    const ratio = () => undo.evaluate((b) => {
      const n = (c: string) => (c.match(/[\d.]+/g) || []).map(Number);
      const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
      const at = n(getComputedStyle(b.closest('.dds-toast')!).backgroundColor), own = n(getComputedStyle(b).backgroundColor), a = own.length > 3 ? own[3] : 1;
      const l = [lum(at.slice(0, 3).map((v, i) => v * (1 - a) + own[i] * a)), lum(n(getComputedStyle(b).color))].sort((x, y) => y - x);
      return (l[0] + 0.05) / (l[1] + 0.05);
    });
    await expect(undo).toBeVisible();
    expect(await ratio()).toBeGreaterThanOrEqual(4.5);
    await undo.hover();
    await expect.poll(ratio).toBeGreaterThanOrEqual(4.5);
  });
}

test('1039: a customer’s address that leads to nobody any more says where to look @touch', async ({ page }) => {
  await pinClock(page, NOW);
  await installApp(page, { api: { '/crm/record': { data: { identity: { contact_id: null, deal_id: null, client_id: null, customer_site_id: null, project_id: null, person_id: null }, header: { name: '', company: '', email: '', phone: '', status: '' }, highlights: {}, sections: { overview: false, messages: false, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [] } }, '/sales/stages': { data: { labels: {}, chances: {} } } } as never });
  await page.goto(`/crm.html?project=${SITE}&tab=messages`);
  const main = page.locator('#main');
  await expect(main.getByRole('heading', { name: 'This isn’t here any more.' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Recently deleted' })).toHaveAttribute('href', /\/recently-deleted\.html/);
  await expect(main.getByRole('link', { name: 'Go to Customers' })).toHaveAttribute('href', /\/customers\.html/);
  await expect(main).not.toContainText('Prospect');
  expect(await serious(page)).toEqual([]);
});

// ═══ the portal ═══
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'],
  is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'],
  landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc' },
  client_first_name: 'Pat', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
} };
async function portal(page: Page) {
  const list = [{ id: SITE, name: 'v2.0', status: 'active', target_date: null }, { id: OTHER, name: 'juniperfloral.example', status: 'active', target_date: null }];
  await pinClock(page, NOW);
  const api: Record<string, unknown> = {
    '/portal/context': CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: list },
    '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [] } }, '/client/reports': { data: { reports: [] } }, '/client/support': { data: [] },
    '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null }, '/client/portal-pages': { data: { pages: [], links: [] } },
    '/client/website-stats': { data: { published: false, month: null, search: null } }, '/portal/members': { data: [] },
  };
  for (const p of list) {
    api[`/client/projects/${p.id}`] = { data: { project: p, milestones: [], tasks: [], events: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], surveys: [], approvals: [] } };
    api[`/client/projects/${p.id}/messages`] = { data: [] }; api[`/client/projects/${p.id}/report`] = { data: { summary: null } };
  }
  await installApp(page, { api: api as never });
  await page.goto('/client.html');
  await expect(page.locator(`[data-proj="${SITE}"]`)).toBeVisible();
}

test('1039: in the portal a project named "v2.0" keeps its name; one named after its address doesn’t', async ({ page }) => {
  await portal(page);
  await expect(page.locator(`[data-proj="${SITE}"] h3`)).toHaveText('v2.0');
  await expect(page.locator(`[data-proj="${OTHER}"] h3`)).toHaveText('Your new website');
});

test('1039: a read that fails says we couldn’t load it; only a project that isn’t theirs "isn’t available"', async ({ page }) => {
  await portal(page);
  let answer = json({ error: 'read_failed', message: 'x' }, 502);
  await page.route(door(`/client/projects/${SITE}`), (r) => r.fulfill(answer));
  await page.locator(`[data-proj="${SITE}"]`).click();
  await expect(page.locator('#main')).toContainText('We couldn’t load this project just now');
  await expect(page.getByText('That project isn’t available.')).toHaveCount(0);
  await page.locator('#projBack').click();
  await expect(page.locator(`[data-proj="${SITE}"]`)).toBeVisible();
  answer = json({ error: 'not_found' }, 404);
  await page.locator(`[data-proj="${SITE}"]`).click();
  await expect(page.getByText('That project isn’t available.')).toBeVisible();
});
