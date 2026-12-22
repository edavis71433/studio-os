import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, daysFrom } from './helpers/clock';

// Builder item 898: in a client's portal one project had two names, and the to-do about the draft pointed at the wrong thing.
//   1. A project named after its web address reads "Your new website" on Home's card and in Messages (item 351), but its own
//      page, the lines under Needs you, an ask's and a to-do's own page and the pick of a project said the address.
//   2. "Review the design draft" offered "Review it" as soon as anything waited for an OK, though no draft was shared.

const NOW = '2026-12-22T18:00:00Z';
const SITE = '11111111-1111-4111-8111-111111111111', SHOP = '22222222-2222-4222-8222-222222222222', ASK = '33333333-3333-4333-8333-333333333333';
const DRAFT = '44444444-4444-4444-8444-444444444444', FILE = '55555555-5555-4555-8555-555555555555';
const ADDRESS = 'juniperfloral.example', NAME = 'Your new website';
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [],
  studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc', cover_url: null, font: 'fraunces' },
  client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true } },
} };
const ask = (over: Record<string, unknown>) => ({ id: ASK, title: 'Menu words', subject_type: 'custom', status: 'pending', summary: 'Do these read well?', content_hash: 'h1', created_at: daysFrom(NOW, -1), ...over });
const REVIEW = { id: 'c3', title: 'Review the design draft', status: 'todo', client_action_required: true, source: 'checklist:client_review', derived: {} };
const WORDS = { id: 't2', title: 'Write a few words about your shop', status: 'todo', client_action_required: true, source: 'manual', derived: {} };
const bundle = (project: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ data: { project: { status: 'active', target_date: null, ...project }, milestones: [], tasks: [WORDS], events: [], deliverables: [], surveys: [{ id: 'sv1', title: 'About your business' }], approvals: [ask({})], progress: { total: 0, done: 0, pct: 0 }, ...over } });

async function open(page: Page, path: string, projects: Array<{ id: string; name: string }>, over: Record<string, unknown> = {}): Promise<void> {
  await pinClock(page, NOW);
  const api: Record<string, unknown> = {
    '/portal/context': CTX, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
    '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: projects.map((p) => ({ status: 'active', target_date: null, ...p })) },
    '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [], retainers: [] } }, '/client/reports': { data: { reports: [] } },
    '/client/support': { data: [{ id: 's1', subject: 'New opening hours', status: 'open', project_id: SITE, created_at: daysFrom(NOW, -3), updated_at: daysFrom(NOW, -2) }] },
    '/client/website-stats': { data: { published: false, month: null, search: null } },
    '/client/surveys/sv1': { data: { survey: { title: 'About your business', questions: [{ key: 'biz', label: 'Your business name', type: 'text' }] }, my_response: null } },
  };
  for (const p of projects) { api[`/client/projects/${p.id}`] = bundle(p, p.id === SITE ? {} : { approvals: [], tasks: [], surveys: [] }); api[`/client/projects/${p.id}/messages`] = { data: [] }; api[`/client/projects/${p.id}/report`] = { data: { summary: null } }; }
  await installApp(page, { api: { ...api, ...over } as never });
  await page.addInitScript(() => { try { localStorage.setItem('dds-portal-welcomed', '1'); } catch (_) { /* */ } });
  await page.goto(path);
}
/** A file shared on the first project: the portal offers Documents once there is something in it. */
const SHARED = { [`/client/projects/${SITE}`]: bundle({ id: SITE, name: ADDRESS }, { deliverables: [{ id: 'd1', title: 'Logo files.zip', status: 'shared', client_visible: true, created_at: daysFrom(NOW, -4) }] }) };
const TWO = [{ id: SITE, name: ADDRESS }, { id: SHOP, name: 'Shop refresh' }];

test.describe('898: one project, one name', () => {
  test('Home says it once: the card and every line under Needs you', { tag: '@layout' }, async ({ page }) => {
    await open(page, '/client.html', TWO);
    await expect(page.locator('#needs-body .qrow')).toHaveCount(3);
    await expect(page.locator('[data-proj] h3')).toHaveText([NAME, 'Shop refresh']);
    await expect(page.locator('#needs-body .qrow p')).toHaveText([`${NAME} · Do these read well?`, NAME, NAME]);
    await expect(page.locator('#main')).not.toContainText(ADDRESS);
  });

  test('its own page, and the way back to it', async ({ page }) => {
    await open(page, `/client.html?project=${SITE}`, TWO);
    await expect(page.locator('#main h1')).toHaveText(NAME);
    await expect(page.locator('#main h1')).toBeFocused();   // what a screen reader says on the way in
    await page.locator('[data-survey]').click();
    await expect(page.locator('#sheetBack')).toHaveText(`‹ ${NAME}`);
  });

  test('an ask’s own page and a to-do’s own page', async ({ page }) => {
    await open(page, '/client.html', TWO);
    await page.locator('#needs-body').getByRole('button', { name: 'Open — Menu words' }).click();
    await expect(page.locator('#main h1')).toHaveText('Menu words');
    await expect(page.locator('.sheetmeta')).toHaveText(`Request${NAME}`);
    await page.locator('#sheetBack').click();
    await page.locator('#needs-body').getByRole('button', { name: 'Open — Write a few words about your shop' }).click();
    await expect(page.locator('.sheetmeta')).toHaveText(`To-doFor ${NAME}`);
  });

  test('the pick of a project when they send a file, one file or several', async ({ page }) => {
    await open(page, '/client.html', TWO, SHARED);
    await page.locator('#tabnav [data-tab="documents"]').click();
    const file = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') });
    await page.locator('#ffile').setInputFiles(file('Opening hours.pdf'));
    await expect(page.getByLabel('Which project is this for?').locator('option')).toHaveText([NAME, 'Shop refresh']);
    await page.locator('#fno').click();
    await page.locator('#ffile').setInputFiles([file('One.pdf'), file('Two.pdf')]);
    await expect(page.getByLabel('Which project are these for?').locator('option')).toHaveText([NAME, 'Shop refresh']);
  });

  test('two websites being built each say which one they are, everywhere', async ({ page }) => {
    await open(page, '/client.html', [{ id: SITE, name: ADDRESS }, { id: SHOP, name: 'https://www.junipergifts.example/' }], SHARED);
    const both = [`${NAME} (${ADDRESS})`, `${NAME} (junipergifts.example)`];
    await expect(page.locator('[data-proj] h3')).toHaveText(both);
    await page.locator('#tabnav [data-tab="messages"]').click();
    for (const name of both) await expect(page.locator('#mrows')).toContainText(name);
    await page.locator('#tabnav [data-tab="documents"]').click();
    await page.locator('#ffile').setInputFiles({ name: 'Opening hours.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') });
    await expect(page.getByLabel('Which project is this for?').locator('option')).toHaveText(both);
    await page.goto(`/client.html?project=${SHOP}`);
    await expect(page.locator('#main h1')).toHaveText(both[1]);
  });
});

test.describe('898: “Review the design draft” points at the draft, or says there is none', () => {
  const NONE = 'Your studio will share the draft here for your OK. Nothing to do until then.';
  const withAsks = (approvals: unknown[], over: Record<string, unknown> = {}) => ({ [`/client/projects/${SITE}`]: bundle({ id: SITE, name: ADDRESS }, { tasks: [REVIEW], surveys: [], approvals, ...over }) });
  const todo = (page: Page) => page.locator('#sec-todos .card', { hasText: 'Review the design draft' });

  test('two other things wait for an OK and no draft is shared: it says so, with nothing to press', { tag: '@layout' }, async ({ page }) => {
    await open(page, `/client.html?project=${SITE}`, [TWO[0]], withAsks([ask({}), ask({ id: FILE, title: 'Home page colors' })]));
    await expect(page.locator('#sec-approvals .card')).toHaveCount(2);
    await expect(todo(page)).toContainText(NONE);
    await expect(todo(page).getByRole('button')).toHaveCount(0);
  });

  test('the shared draft opens, though something else waits above it', async ({ page }) => {
    await open(page, `/client.html?project=${SITE}`, [TWO[0]], withAsks([ask({}), ask({ id: DRAFT, title: 'Your website draft', subject_type: 'website', summary: '' })]));
    await expect(todo(page)).toContainText('Your studio marks this one off once you approve it.');
    await todo(page).getByRole('button', { name: 'See the draft' }).click();
    await expect(page.locator('#main h1')).toHaveText('Your website draft');
  });

  test('a draft sent as a file opens too, not the first thing that waits', async ({ page }) => {
    await open(page, `/client.html?project=${SITE}`, [TWO[0]], withAsks([ask({}), ask({ id: DRAFT, title: 'Homepage draft.pdf', subject_type: 'deliverable', subject_id: FILE, summary: '' })], { deliverables: [{ id: FILE, title: 'Homepage draft.pdf', created_at: daysFrom(NOW, -1) }] }));
    await todo(page).getByRole('button', { name: 'See the draft' }).click();
    await expect(page.locator('#main h1')).toHaveText('Homepage draft.pdf');
  });

  for (const [status, words] of [
    ['approved', 'You approved the draft. Your studio marks this one off.'],
    ['changes_requested', 'You asked for a change. The new draft will show up here.'],
  ]) {
    test(`once they have answered it (${status}), it says that, never that a draft is still to come`, async ({ page }) => {
      await open(page, `/client.html?project=${SITE}`, [TWO[0]], withAsks([ask({}), ask({ id: DRAFT, title: 'Your website draft', subject_type: 'website', status, decided_at: daysFrom(NOW, -1) })]));
      await expect(todo(page)).toContainText(words);
      await expect(todo(page)).not.toContainText('Nothing to do until then');
      await expect(todo(page).getByRole('button')).toHaveCount(0);
    });
  }
});
