import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 909: a customer whose last day has passed was still treated as one. Their record said
// "Finish their website and publish it.", Customers said Active beside Ended, the portal preview left out
// the closing words, and an update to Your customers still went to them.
// Hermetic; every name is made up. The server's side is in tests/presence/customer_ending_262_test.mjs.
const CID = 'cccccccc-9090-4909-8909-cccccccccccc', PINE = 'cccccccc-9091-4909-8909-cccccccccccc', S1 = 'eeeeeeee-9090-4909-8909-eeeeeeeeeeee';
const AT = '2026-12-23T18:00:00Z';
const noWider = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const job = (chore: string, title: string, words: string) => ({ step: 'golive', done: ['enquiry', 'proposal', 'agreement', 'deposit', 'build'], state: 'todo', key: `golive:leaving:${chore}`, title, words: `Your work together ended Dec 21. ${words}`, button: { label: 'See their leaving list', act: 'open_leaving' }, after: [], note_stage: null, value_cents: 0 });
const PROFILE = (next_job: unknown) => ({ data: {
  client_id: CID, business_name: 'Oak Street Bakery', person: { name: 'Rosa Diaz', email: 'rosa@oak.example', company: 'Oak Street Bakery' }, next_job,
  website: { state: 'ours', site_id: S1, address: null, live: false, state_words: 'Not live yet', last_published_at: null, in_trash: false },
  portal: { state: 'joined', email: 'rosa@oak.example', invited_at: '2026-11-02T00:00:00Z', seen_at: '2026-11-20T00:00:00Z' },
  offers: { create_website: false, invite: false, invite_again: false, delete: true, can_manage_sites: true },
} });
const step = (key: string, title: string, done: boolean, how: string) => ({ key, title, done, none: false, words: done ? 'Done.' : 'Not yet.', buttons: done ? [] : [{ how, label: `Do ${key}` }] });
const LIST = (done: string[]) => ({ data: { ending: { last_day: '2026-12-21', last_day_words: 'Monday, December 21', portal_until: null, started_at: AT, started_by: 'owner@example.com' }, status: { key: 'ended', words: 'Ended Dec 21' },
  steps: [step('report', 'Report and reminders off', done.includes('report'), 'off'), step('pack', 'Hand-over pack sent', done.includes('pack'), 'by_hand')], left: 2 - done.length, today: '2026-12-23' } });

test.describe('Builder item 909: a customer who has left', () => {
  test.beforeEach(async ({ page }) => { await pinClock(page, AT); });

  test('their record: the next step is the next chore on their leaving list, and it moves on when one is done', async ({ page }) => {
    let pressed = false;
    await installApp(page, { api: {
      '/crm/record': { data: { identity: { contact_id: null, deal_id: null, client_id: CID, customer_site_id: null, project_id: null }, header: { name: 'Oak Street Bakery', person: 'Rosa Diaz', company: 'Oak Street Bakery', email: 'rosa@oak.example', phone: '', status: 'customer' }, highlights: {}, sections: { overview: false, messages: true, deal: false, delivery: false, details: false }, default_tab: 'details', canonical: { key: 'contact', value: '' }, related_projects: [], related_deals: [] } },
      '/crm/activity': { data: { items: [], upcoming: [], project_id: null, deal_id: null, reply_to: null, reply_support_to: null } },
      '/sales/stages': { data: { chances: {} } },
      [`/sales/customers/${CID}/ending`]: LIST([]),
    } });
    await page.route(`**/functions/v1/presence/sales/customers/${CID}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROFILE(pressed ? job('pack', 'Send their hand-over pack.', 'Not sent yet.') : job('report', 'Turn off their report and reminders.', 'Both are on.'))) }));
    await page.route(`**/functions/v1/presence/sales/customers/${CID}/ending/report`, (r) => { pressed = true; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST(['report'])) }); });
    await page.goto(`/crm.html?client_id=${CID}`);
    await expect(page.locator('#nxTitle')).toHaveText('Turn off their report and reminders.');
    await expect(page.locator('#jcard')).toContainText('Your work together ended Dec 21.');
    await expect(page.locator('.rec-sub .statuschip')).toHaveText('Ended Dec 21');
    await expect(page.locator('#endT')).toBeVisible();
    await page.getByRole('button', { name: 'See their leaving list' }).click();
    await expect(page.locator('#endT')).toBeFocused();
    await page.locator('[data-end-step="report"]').click();
    await expect(page.locator('#nxTitle')).toHaveText('Send their hand-over pack.');
    await noWider(page);
  });

  test('Customers: Ended Dec 21 in place of Active, and they aren’t among the active ones', async ({ page }) => {
    const c = (client_id: string, name: string, ending?: unknown) => ({ client_id, name, business_name: name, person_name: '', email: 'x@y.example', project_id: null, project_name: name, status: 'active', customer_site_id: null, open_support: 0, project_count: 1, ...(ending ? { ending } : {}) });
    await installApp(page, { api: { '/studio/customers': { data: [c(CID, 'Oak Street Bakery', { key: 'ended', words: 'Ended Dec 21', last_day: '2026-12-21' }), c(PINE, 'Pine Florist')] } } });
    await page.goto('/customers.html');
    const row = page.locator(`[data-row="${CID}"]`);
    await expect(row.locator('.fact.end')).toHaveText('Ended Dec 21');
    await expect(row.locator('.pill')).toHaveCount(0);
    await expect(page.locator(`[data-row="${PINE}"] .pill`)).toHaveText('active');
    await noWider(page);
    expect(await page.evaluate(() => { const w = window as unknown as { __x?: unknown }; void w; return (0, eval)('[CUSTOMERS.filter(c=>matchView("active",c)).map(c=>c.name),CUSTOMERS.filter(c=>matchView("done",c)).map(c=>c.name)]'); })).toEqual([['Pine Florist'], ['Oak Street Bakery']]);
  });

  test('an update to Your customers leaves past ones out unless ticked', async ({ page }) => {
    await installApp(page, { api: {
      '/broadcasts': { data: { broadcasts: [] } },
      '/broadcasts/segments': { data: { segments: [{ key: 'customers', label: 'Your customers', description: 'Everyone you work for now, from your Customers page.', count: 5, past: 2, past_key: 'customers_all', past_count: 7 }, { key: 'contacts', label: 'All contacts', description: 'Everyone saved in your contacts.', count: 12 }] } },
    } });
    await page.goto('/broadcasts.html');
    await expect(page.locator('#pastToo')).toHaveCount(0);
    await page.locator('[data-seg="customers"]').click();
    const tick = page.getByRole('checkbox', { name: 'Send it to 2 past customers too' });
    await expect(tick).not.toBeChecked();
    await expect(page.locator('#sendUpdate')).toContainText('Send to 5 people');
    await tick.check();
    await expect(page.locator('#sendUpdate')).toContainText('Send to 7 people');
    await expect(page.locator('#pastToo')).toBeFocused();
    await expect(page.locator('[data-seg="customers"]')).toHaveAttribute('aria-pressed', 'true');
    const size = await page.locator('.pasttoo').boundingBox();
    expect(size!.height).toBeGreaterThanOrEqual(44);
    const made = page.waitForRequest((r) => r.method() === 'POST' && /\/presence\/broadcasts$/.test(new URL(r.url()).pathname));
    await page.locator('#subj').fill('New hours');
    await page.locator('#bodytx').fill('We open at nine.');
    await page.locator('#preview').click();
    expect((await made).postDataJSON().audience).toBe('customers_all');
    await noWider(page);
    await page.locator('[data-seg="contacts"]').click();
    await expect(page.locator('#pastToo')).toHaveCount(0);
  });

  for (const state of ['read_only', 'closed'] as const) {
    test(`the portal preview shows what they see: ${state}`, async ({ page }) => {
      await installApp(page, { api: {
        '/portal/context': { data: { site_role: 'business_owner', capabilities: ['view_all'], studio: null, client_first_name: 'Rosa', portal: { off: [], welcome: '', home_off: [] }, edition: 'presence', site_live: true, is_agency: false, is_operator: false, is_managed_client: true, sees_full_workspace: true, is_client_portal: false, landing: '/client.html', scope: null, attention_count: 0, attention_stale: false, studio_requests: [], businesses: [], business: null, nav: [],
          portal_phase: { state, ...(state === 'read_only' ? { ended: '2026-12-21', until: '2027-01-20' } : {}), studio_name: 'Bright Studio', studio_email: 'hello@studio.example' }, preview: { site_id: S1, name: 'Oak Street Bakery', email: 'rosa@oak.example' } } },
        '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
        '/client/notifications': { data: [], unread_count: 0 }, '/client/projects': { data: [] }, '/client/documents': { data: { documents: [] } }, '/client/billing': { data: { invoices: [] } }, '/client/reports': { data: { reports: [] } }, '/client/support': { data: [] }, '/client/faq': { data: { html: '', faq: { items: [] } } }, '/client/kit': { data: null },
      } });
      await page.goto(`/client.html?preview=${S1}`);
      await expect(page.locator('#pvbar')).toContainText('Oak Street Bakery');
      if (state === 'read_only') await expect(page.locator('#endedBar')).toContainText('Your work with Bright Studio has ended. Your portal stays open until Wednesday, January 20');
      else {
        await expect(page.getByRole('heading', { name: 'This portal has closed.' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);   // it would sign the studio out
      }
      await noWider(page);
    });
  }
});
