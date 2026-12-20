import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// The studio's fixes from the hands-on test of Nov 30 2026. Every name below is made up.
//   560 a brand colour typed in Styles is saved at once (it waited for Build & apply brand kit while
//       the bar said "Everything saved"), and Undo takes it back
//   562 a client site's enquiry marked read on Home stays in the studio's Inbox, waiting for a reply
//   563 a project whose customer has no portal and no email says nobody can see what it shares
//   sales 272 a reply typed in the Inbox, or a message on a record, is there again after another page
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T18:00:00Z'); });
const json = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

// ── 560: the brand colour ────────────────────────────────────────────────────
const BLOCKS = [{ type: 'title', title: 'Fresh bread, every morning', subtitle: 'Baked in Burbank' }];
const META = { blocks: [{ sid: 'title', key: 'block_title', src_index: 0 }], pages: {} };
const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section id="a" data-dds-sid="title" data-dds-key="block_title" data-dds-src="0" class="block"><h2 data-dds-field="title">Fresh bread, every morning</h2></section></main></body></html>';
const EDITOR_API = {
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Juniper Street Bakery' }, location: {} } },
  '/settings': { data: { blocks: BLOCKS, section_meta: META, pages: [] } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#2f5d3a' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/dev/brand-kit': { data: { brand_kit: { logo_media_id: null, primary: '#2f5d3a' } } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
};
async function openStyles(page: Page) {
  await installApp(page, { api: EDITOR_API as never });
  const saves: Array<{ method: string; path: string; body: any }> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    saves.push({ method: req.method(), path, body });
    // the server derives the kit's tokens (lib/brand_kit.ts) and answers them, as routes/dev.ts does
    if (path === '/dev/brand-kit' && req.method() === 'PUT') return route.fulfill(json({ ok: true, brand_kit: body.brand_kit, applied_tokens: { accent: body.brand_kit.primary, accent_dark: '#1f4a2b' } }));
    if (path === '/dev/customization' && req.method() === 'PUT') return route.fulfill(json({ theme_tokens: body.theme_tokens, custom_css: '', custom_html: '' }));
    return route.fulfill(json(body || {}));
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.goto('/presence.html#design');
  await page.frameLocator('#designPreview').locator('#a h2').waitFor();
  await page.evaluate(() => (window as any).openSettingsPanel('styles'));
  await page.locator('#stylesSeg [data-stab="colours"]').click();
  await expect(page.locator('#brandKitCard')).toBeVisible();
  return saves;
}
const undo = async (page: Page) => { const b = page.locator('#btnUndo'); if (await b.isVisible()) await b.click(); else await page.locator('#btnUndoTop').click(); };

test.describe('a brand colour typed in Styles is saved (item 560)', () => {
  test('typed and committed, it saves the kit with that colour, the bar says so, and Undo takes it back', async ({ page }) => {
    const saves = await openStyles(page);
    const kitPuts = () => saves.filter((w) => w.path === '/dev/brand-kit' && w.method === 'PUT').map((w) => w.body.brand_kit.primary);
    const hex = page.locator('#brandKitCard input[type="text"]');
    await hex.fill('#2e6b3f');
    await hex.press('Enter');
    await expect.poll(kitPuts).toEqual(['#2e6b3f']);
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: 'Brand colour saved. Publish to see it live.' }).first()).toBeVisible();
    await expect(hex).toHaveValue('#2e6b3f');
    // one step back: the colours from before, put back
    const undoBtn = (await page.locator('#btnUndo').isVisible()) ? page.locator('#btnUndo') : page.locator('#btnUndoTop');
    await expect(undoBtn).toBeEnabled();
    await undo(page);
    await expect.poll(() => saves.filter((w) => w.path === '/dev/customization' && w.method === 'PUT').map((w) => w.body.theme_tokens)).toEqual([{ accent: '#2f5d3a' }]);
    await expect(hex).toHaveValue('#2f5d3a');
  });
  test('the same colour again saves nothing, and words that aren\'t a colour code are put back with a reason', async ({ page }) => {
    const saves = await openStyles(page);
    const hex = page.locator('#brandKitCard input[type="text"]');
    await hex.fill('#2f5d3a'); await hex.press('Enter');
    await hex.fill('green-ish'); await hex.press('Enter');
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: 'That isn’t a colour code.' }).first()).toBeVisible();
    await expect(hex).toHaveValue('#2f5d3a');
    expect(saves.filter((w) => w.path === '/dev/brand-kit')).toEqual([]);
  });
});

// ── 562: a client site's enquiry stays in the studio's Inbox ─────────────────
const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', C1 = 'cccccccc-1111-4111-8111-cccccccccccc';
const studioCtx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const EMPTY_FEED = { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, client_messages: [], enquiries: [] } };
const needsYou = { data: { rows: [], more: 0, rest: [], total: 0, empty_line: 'Nothing needs you.', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } };
const enquiry = (over: Record<string, unknown>) => ({ id: 'e1', site_id: S1, client_id: C1, customer_name: 'Alder Plumbing', form_kind: 'contact', name: 'Live Visitor', email: 'live@example.test', phone: '',
  message: 'Our sink drips. Can you come Tuesday?', status: 'read', created_at: '2026-11-29T19:36:00Z', replies: [], note: null, files: [], waits: true, converted: false, customer: false, ...over });
async function studioInbox(page: Page, enquiries: unknown[]) {
  await installApp(page, { api: {
    '/portal/context': studioCtx, '/portal/feed': EMPTY_FEED, '/forms/inbox': { data: { submissions: [], unread: 0 } }, '/notifications': { data: [], unread_count: 0 },
    '/agency/needs-you': needsYou, '/agency/site-enquiries': { data: { enquiries, more: false } },
  } as never });
  await page.goto('/inbox.html');
}

test.describe('a client site’s enquiry stays in the studio’s Inbox until someone replies (item 562)', () => {
  test('marked read on Home (and so off Home’s list), it is still here, its words in view, waiting for a reply', async ({ page }) => {
    await studioInbox(page, [enquiry({})]);
    const row = page.locator('#rows .row', { hasText: 'Live Visitor' });
    await expect(row).toContainText('Alder Plumbing');
    await expect(row).toContainText('Our sink drips. Can you come Tuesday?');
    await expect(row.locator('.rchip')).toHaveText('Message · Read');
    await expect(page.locator('#lmeta')).toContainText('1 waiting for a reply');
    await expect(page.locator('#vseg [data-vchip="needs"] .n')).toHaveText('1');
    await expect(page.locator('#vseg [data-vchip="enquiries"] .n')).toHaveText('1');
    await row.click();
    const pane = page.locator('#rpane');
    await expect(pane).toContainText('Enquiry on Alder Plumbing’s website');
    await expect(pane).toContainText('Our sink drips. Can you come Tuesday?');
    await expect(pane).toContainText('It waits for a reply until someone answers it.');
    await expect(pane.getByRole('link', { name: /Open in Alder Plumbing’s Inbox/ })).toHaveAttribute('href', `/inbox.html?client=${S1}#enquiries?sel=lead:e1`);   // item 568: the Reply is here now; the rest of its tools are there
  });
  test('once replied to, it leaves Needs reply and stays under Enquiries, with what was sent', async ({ page }) => {
    await studioInbox(page, [enquiry({ status: 'replied', waits: false, replies: [{ body: 'Tuesday at 10 works.', at: '2026-11-29T20:00:00Z' }] })]);
    await expect(page.locator('#vseg [data-vchip="needs"] .n')).toHaveText('0');
    await page.locator('#vseg [data-vchip="enquiries"]').click();
    const row = page.locator('#rows .row', { hasText: 'Live Visitor' });
    await expect(row.locator('.rchip')).toHaveText('Message · Replied');
    await row.click();
    await expect(page.locator('#rpane')).toContainText('Tuesday at 10 works.');
    await expect(page.locator('#rpane')).toContainText('It has been answered.');
  });
});

// ── 563: what a project shares with a customer who can't see it ──────────────
const P1 = 'bbbbbbbb-0000-4000-8000-000000000563', CUST = 'cccccccc-0000-4000-8000-000000000563';
async function project(page: Page, portal: { state: string; email: string }) {
  await installApp(page, { api: {
    '/studio/customers': { data: [{ client_id: CUST, name: 'Walk Test Customer', email: '', status: 'active' }] }, '/support': { data: [] },
    [`/sales/customers/${CUST}`]: { data: { client_id: CUST, business_name: 'Walk Test Customer', portal: { ...portal, invited_at: null, seen_at: null }, website: { state: 'none' }, offers: { invite: portal.state === 'none' } } },
  } as never });
  const proj = { id: P1, name: 'Spring refresh', status: 'active', client_visible: true, client_id: CUST, target_date: '2026-12-20' };
  await page.route((u) => /\/presence\/projects(\/|$)/.test(u.pathname), (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
    if (path === '/projects') return route.fulfill(json([proj]));
    if (path === '/projects/progress') return route.fulfill(json({}));
    if (path === `/projects/${P1}/report`) return route.fulfill(json({ summary: { progress: { done: 0, total: 2, pct: 0 }, pending_approvals: 1, shared_files: 1 } }));
    if (path === `/projects/${P1}/surveys`) return route.fulfill(json([{ id: 'sv1', title: 'How are we doing?', status: 'active' }]));
    // builder item 810: what was asked, as one list
    if (path === `/projects/${P1}/asks`) return route.fulfill(json([
      { id: 'a1', kind: 'file', title: 'Homepage draft', state: 'waiting', overdue: false, due_date: null, asked_at: '2026-11-29T18:00:00Z', answered_at: null, answer: '', file_id: 'd1' },
      { id: 'sv1', kind: 'survey', title: 'How are we doing?', state: 'waiting', overdue: false, due_date: null, asked_at: '2026-11-28T18:00:00Z', answered_at: null, answer: '', answers: 0 },
    ]));
    if (path === `/projects/${P1}`) return route.fulfill(json({ project: proj, is_studio_view: true, milestones: [],
      tasks: [{ id: 't1', title: 'Send us your logo', status: 'todo', client_visible: true, client_action_required: true, due_date: '2026-12-05', derived: {} }, { id: 't2', title: 'Our own check', status: 'todo', client_visible: false, client_action_required: false, derived: {} }],
      deliverables: [{ id: 'd1', title: 'Homepage draft', status: 'shared', note: '' }], approvals: [{ id: 'a1', title: 'Homepage draft', status: 'pending', subject_type: 'deliverable', subject_id: 'd1' }] }));
    return route.fulfill(json([]));
  });
  await page.goto(`/projects.html?project=${P1}`);
  await expect(page.locator('#dtitle')).toHaveText('Spring refresh');
}

test.describe('a project says when its customer can’t see what it shares (item 563)', () => {
  test('no portal and no email: one note with Invite them, the tile, and a tag beside each shared thing', async ({ page }) => {
    await project(page, { state: 'none', email: '' });
    const note = page.locator('#unseenNote');
    await expect(note).toContainText('Walk Test Customer hasn’t been invited to their portal and has no email on file, so they can’t see the steps, files or anything you ask them here yet.');   // builder item 810: steps and asks
    await expect(note.getByRole('link', { name: 'Invite them' })).toHaveAttribute('href', `/crm.html?client_id=${CUST}&invite=1`);
    await expect(page.locator('.hl', { hasText: 'Waiting on them' })).toContainText('They can’t see it yet');
    await expect(page.locator('#stepList .step', { hasText: 'Send us your logo' }).locator('.tag.unseen')).toHaveText('They can’t see it yet');
    await expect(page.locator('#stepList .step', { hasText: 'Our own check' }).locator('.tag.unseen')).toHaveCount(0);
    await expect(page.locator('#dlList .item', { hasText: 'Homepage draft' }).locator('.tag.unseen')).toHaveCount(1);
    await expect(page.locator('#askList .ask', { hasText: 'Homepage draft' }).locator('.tag.unseen')).toHaveCount(1);
    await expect(page.locator('#askList .ask', { hasText: 'How are we doing?' }).locator('.tag.unseen')).toHaveCount(1);
  });
  test('a customer with an email, or in their portal, sees no such note', async ({ page }) => {
    await project(page, { state: 'none', email: 'owner@walk.example' });
    await expect(page.locator('.hl', { hasText: 'Waiting on them' })).toBeVisible();
    await expect(page.locator('#unseenNote')).toHaveCount(0);
    await expect(page.locator('.tag.unseen')).toHaveCount(0);
  });
});

// ── sales 272: unsent words come back ─────────────────────────────────────────
test.describe('a reply typed and not sent is there on return (sales item 272)', () => {
  test('in the Inbox: typed into an enquiry’s reply, then Home and back, the words are in the box', async ({ page }) => {
    await installApp(page);
    await page.goto('/inbox.html');
    await page.locator('#rows .row', { hasText: 'Sam Rivera' }).first().click();
    const box = page.locator('#leadBody');
    await expect(box).toBeVisible();
    await box.fill('Hi Sam, we can come Tuesday at 10.');
    await page.goto('/today.html');
    await page.goto('/inbox.html');
    await page.locator('#rows .row', { hasText: 'Sam Rivera' }).first().click();
    await expect(page.locator('#leadBody')).toHaveValue('Hi Sam, we can come Tuesday at 10.');
    // another conversation's box doesn't get them (on a phone or tablet the pane covers the list: back first)
    const back = page.locator('#paneBack');
    if (await back.isVisible()) await back.click();
    await page.locator('#rows .row', { hasText: 'Dana Lee' }).first().click();
    await expect(page.locator('#leadBody')).not.toHaveValue('Hi Sam, we can come Tuesday at 10.');
  });
  test('…and once sent, they don’t come back', async ({ page }) => {
    await installApp(page, { api: { 'POST /forms/inbox/l1/reply': { data: { ok: true } } } });
    await page.goto('/inbox.html');
    await page.locator('#rows .row', { hasText: 'Sam Rivera' }).first().click();
    await page.locator('#leadBody').fill('Hi Sam, booked for Tuesday.');
    await page.locator('#leadSend').click();
    await expect(page.locator('.dds-toast, .toast').filter({ hasText: 'Sent to sam@example.com' }).first()).toBeVisible();
    await page.goto('/today.html');
    await page.goto('/inbox.html');
    await page.locator('#rows .row', { hasText: 'Sam Rivera' }).first().click();
    await expect(page.locator('#leadBody')).not.toHaveValue('Hi Sam, booked for Tuesday.');
  });
  test('on a customer’s record: a message typed, then another page and back, is still in its box', async ({ page }) => {
    const SITE = 'cccccccc-3333-4333-8333-cccccccccccc', CID = 'ffffffff-6666-4666-8666-ffffffffffff', PROJECT = 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee';
    await installApp(page, { api: {
      '/crm/record': { data: { identity: { contact_id: CID, deal_id: null, client_id: 'cl-1', customer_site_id: SITE, project_id: PROJECT }, header: { name: 'Harbor Lane Bakery', person: 'Ana Ruiz', company: 'Harbor Lane Bakery', email: 'ana@harbor.example', phone: '', status: 'customer' }, highlights: {}, sections: { overview: true, messages: true, deal: false, delivery: false, details: true }, default_tab: 'overview', canonical: { key: 'client', value: SITE } } },
      '/crm/activity': { data: { items: [], upcoming: [], reply_to: `/projects/${PROJECT}/messages`, reply_support_to: null } },
      [`/sales/contacts/${CID}`]: { data: { contact: { id: CID, name: 'Ana Ruiz', company: 'Harbor Lane Bakery', email: 'ana@harbor.example', phone: '' }, custom_fields: [], deals: [] } },
    } as never });
    await page.goto(`/crm.html?client=${SITE}`);
    await page.locator('#msgBody').fill('Ana, the new photos are in.');
    await page.goto('/today.html');
    await page.goto(`/crm.html?client=${SITE}`);
    await expect(page.locator('#msgBody')).toHaveValue('Ana, the new photos are in.');
  });
});
