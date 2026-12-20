import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Simpler studio workflows from the hands-on test of Nov 30 2026. Every name below is made up.
//   568 a client site's enquiry is answered in the studio Inbox, sent the way that site's Messages sends it
//   573 plain words: a project's tasks, the booking clock, the clients on Sharing and access
//   sales 274 a customer's page shows Good to know whichever way the customer was made
//   sales 281 Settings' Notifications is one table, and its lower parts still load without a scroll
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T18:00:00Z'); });
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
const toast = (page: Page, text: string) => page.locator('.dds-toast, .toast').filter({ hasText: text }).first();

// ── 568 ──
const S1 = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', C1 = 'cccccccc-1111-4111-8111-cccccccccccc';
const studioCtx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const enquiry = { id: 'e1', site_id: S1, client_id: C1, customer_name: 'Alder Plumbing', form_kind: 'contact', name: 'Live Visitor', email: 'live@example.test', phone: '',
  message: 'Our sink drips. Can you come Tuesday?', status: 'new', created_at: '2026-11-29T19:36:00Z', replies: [], note: null, files: [], waits: true, converted: false, customer: false };

test.describe('a client site’s enquiry is answered in the studio Inbox (item 568)', () => {
  test('Reply sends on that site, as its own Messages does, and it stops waiting for a reply', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': studioCtx, '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null, client_messages: [], enquiries: [] } },
      '/forms/inbox': { data: { submissions: [], unread: 0 } }, '/notifications': { data: [], unread_count: 0 },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {}, client_sites: [] } },
      '/agency/site-enquiries': { data: { enquiries: [enquiry], more: false } },
    } as never });
    const sent: Array<{ path: string; body: any; scope: string | null }> = [];
    await page.route('**/functions/v1/presence/forms/inbox/**', (route: Route) => {
      const req = route.request();
      if (req.method() !== 'POST') return route.fallback();
      sent.push({ path: new URL(req.url()).pathname.replace(/^.*\/presence/, ''), body: req.postDataJSON(), scope: req.headers()['x-dds-scope-site'] || null });
      return route.fulfill(json({ ok: true }));
    });
    await page.goto('/inbox.html');
    await page.locator('#rows .row', { hasText: 'Live Visitor' }).click();
    const pane = page.locator('#rpane');
    await expect(pane.getByLabel('Reply to Live Visitor')).toHaveValue(/^Hi Live,/);
    await expect(pane).toContainText('sent by email as Alder Plumbing');
    await pane.getByLabel('Reply to Live Visitor').fill('Hi Live, Tuesday at 10 works for us.');
    await pane.getByRole('button', { name: 'Send reply' }).click();
    await expect(toast(page, 'Sent to live@example.test. Their answer comes back to Alder Plumbing’s Messages.')).toBeVisible();
    expect(sent).toEqual([{ path: '/forms/inbox/e1/reply', body: { body: 'Hi Live, Tuesday at 10 works for us.' }, scope: S1 }]);
    await expect(pane).toContainText('It has been answered.');
    await expect(pane).toContainText('Hi Live, Tuesday at 10 works for us.');
    await expect(page.locator('#vseg [data-vchip="needs"] .n')).toHaveText('0');
  });
});

// ── 573: the project's task words ──
const P1 = 'bbbbbbbb-0000-4000-8000-000000000573';
test.describe('a project’s tasks in plain words (item 573)', () => {
  test('Waiting on them, In progress, and a date in words (items 573, 810)', async ({ page }) => {
    await installApp(page, { api: { '/studio/customers': { data: [] }, '/support': { data: [] } } as never });
    const proj = { id: P1, name: 'Spring refresh', status: 'on_hold', client_visible: true, client_id: null, target_date: '2026-12-20' };
    await page.route((u) => /\/presence\/projects(\/|$)/.test(u.pathname), (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
      if (path === '/projects') return route.fulfill(json([proj]));
      if (path === '/projects/progress') return route.fulfill(json({}));
      if (path === `/projects/${P1}/report`) return route.fulfill(json({ summary: { progress: { done: 0, total: 2, pct: 0 }, pending_approvals: 0 } }));
      if (path === `/projects/${P1}`) return route.fulfill(json({ project: proj, is_studio_view: true, milestones: [], deliverables: [], approvals: [],
        tasks: [{ id: 't1', title: 'Send us your logo', status: 'todo', client_visible: true, client_action_required: true, due_date: '2026-12-05', derived: {} }, { id: 't2', title: 'Check the menu', status: 'in_progress', client_visible: false, client_action_required: false, derived: {} }] }));
      return route.fulfill(json([]));
    });
    await page.goto(`/projects.html?project=${P1}`);
    // builder item 810: one progress list, each step with who does it and where it stands, in plain words
    const logo = page.locator('#stepList .step', { hasText: 'Send us your logo' });
    await expect(logo.locator('.own')).toHaveText('Client');
    await expect(logo.locator('.sstate')).toHaveText('Waiting on them');
    await expect(logo.locator('.s')).toContainText('due Dec 5, 2026');
    await expect(page.locator('#stepList .step', { hasText: 'Check the menu' }).locator('.sstate')).toHaveText('In progress');
    await expect(page.locator('.rec-sub .pill')).toHaveText('On hold');
  });
});

// ── 573: who sees which clients, by name ──
test.describe('Sharing and access names each client, never the host’s address (item 573)', () => {
  test('a client with its own address shows it; one without says where it stands', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': studioCtx,
      '/agency/sites': { data: [
        { site_id: S1, name: 'Alder Plumbing', domain: 'alderplumbing.example', address: 'https://alderplumbing.example', state_words: 'Live' },
        { site_id: 'dddddddd-1111-4111-8111-dddddddddddd', name: 'Greenleaf Gardens', domain: null, address: 'https://presence-0d213dadac01.netlify.app', state_words: 'Not live yet' },
      ] } } as never });
    await page.goto('/sharing.html');
    const list = page.locator('#pickList');
    await expect(list.locator('.rowitem', { hasText: 'Alder Plumbing' }).locator('.d')).toHaveText('alderplumbing.example');
    await expect(list.locator('.rowitem', { hasText: 'Greenleaf Gardens' }).locator('.d')).toHaveText('Not live yet');
    await expect(list).not.toContainText('netlify.app');
  });
});

// ── sales 274: Good to know on a customer's page ──
test.describe('a customer’s page shows Good to know (sales item 274)', () => {
  test('even when the record has nothing to sum up yet', async ({ page }) => {
    const PERSON = 'c0000000-0000-4000-8000-000000000274', CUST = 'cccccccc-0000-4000-8000-000000000274';
    await installApp(page, { api: {
      '/crm/record': { data: { identity: { contact_id: PERSON, deal_id: null, client_id: CUST, customer_site_id: null, project_id: null, person_id: PERSON }, header: { name: 'Walk Test Customer', person: 'Wren Walker', email: '', phone: '(818) 555-0100', status: 'customer' }, highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: true }, default_tab: 'details', canonical: { key: 'contact', value: null } } },
      '/crm/activity': { data: { items: [], upcoming: [], reply_to: null, reply_support_to: null } },
      [`/sales/contacts/${PERSON}`]: { data: { contact: { id: PERSON, name: 'Wren Walker', company: 'Walk Test Customer', email: '', phone: '(818) 555-0100', good_to_know: 'Calls after 3.' }, custom_fields: [], deals: [] } },
    } as never });
    await page.goto(`/crm.html?client_id=${CUST}`);
    await expect(page.locator('.gtk .gtk-t').first()).toHaveText('Calls after 3.');
  });
});

// ── sales 281: Settings ──
const SETTINGS_CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, attention_stale: false, scope: null,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV } };
test.describe('Settings loads as you go, and Notifications is one table (sales item 281)', () => {
  test('one table with its columns named once; the lower parts come in without a scroll', async ({ page }) => {
    await installApp(page, { api: { '/portal/context': SETTINGS_CTX,
      '/identity': { data: { site_id: 'own', business_name: 'Brightline Studio', email: 'hello@brightline.example' } }, '/settings': { data: {} },
      '/agency/nav': { data: { hidden: [], choices: [], can_edit: true } },
      '/agency/notify': { data: { sites: [{ site_id: S1, name: 'Alder Plumbing', on: true, dashboard: true, email: false }, { site_id: 'dddddddd-1111-4111-8111-dddddddddddd', name: 'Greenleaf Gardens', on: false, dashboard: true, email: true }], can_edit: true } },
    } as never });
    await page.goto('/settings.html');
    const part = page.locator('#notify');
    await expect(part).toBeVisible({ timeout: 10_000 });   // asked for once the first screen settled, scrolled to or not
    await expect(part.locator('table.ntable thead th')).toHaveText(['Site', 'On Home and in the bell', 'By email', 'Email the client if it’s down']);
    await expect(part.locator('.nhow')).toHaveCount(1);
    const alder = part.locator(`tr[data-notify-site="${S1}"]`);
    await expect(alder.getByRole('switch', { name: 'Alder Plumbing' })).toHaveAttribute('aria-checked', 'true');
    await expect(alder.getByRole('checkbox', { name: 'By email' })).not.toBeChecked();
    await expect(part.locator('tr', { hasText: 'Greenleaf Gardens' }).locator('.nstate')).toHaveText('Off');
    await expect(part.locator('tr', { hasText: 'Greenleaf Gardens' }).getByRole('checkbox', { name: 'By email' })).toBeDisabled();
  });
});
