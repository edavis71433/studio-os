import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { PAGE_PROPOSAL } from './helpers/proposal-page-fixture';
import { pinClock } from './helpers/clock';

// Sales items 293 and 294, the client's link and the deal page (Nov 30 test). The server half is
// tests/presence/link_looks_293_294_test.mjs.
// 293 a browser signed in to Studio OS sends its sign-in when it reads the link, so the server can
//     tell the studio's own look from the client opening it.
// 294 deleting a deal with a proposal out says first that it will be withdrawn; the link then says
//     "This proposal is closed. Contact …", with the studio's email, not that it isn't working.
// Fake data only.

const TOKEN = 'Zmxvdw.abc123';
const flow = (over: Record<string, unknown> = {}) => ({ data: {
  kind: 'flow', brand: { name: 'Brightline Studio', accent: '#22306B' }, deal: { id: 'd-1', title: 'Corner Café website' },
  proposal: PAGE_PROPOSAL, proposal_pending: false, contract: null, contract_pending: false, contract_withdrawn: false, deposit: null,
  ask: { email: 's***@example.com', needs_email: false }, client: { name: 'Sam Lee', business: 'Corner Café' }, ...over,
} });
async function serve(page: Page, view: () => unknown) {
  const seen: Array<string | null> = [];
  await page.route('**/functions/v1/presence/**', (route) => {
    if (route.request().method() === 'GET') seen.push(route.request().headers()['x-dds-user-jwt'] || null);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(view()) });
  });
  return seen;
}

test.beforeEach(async ({ page }) => { await pinClock(page); });

test.describe('293: the link says when the studio is the one looking', () => {
  test('a browser signed in to Studio OS sends its sign-in with the read', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('sb-qksstlqzbhesadrrofgn-auth-token', JSON.stringify({ access_token: 'studio-owner-jwt', expires_at: Math.floor(Date.now() / 1000) + 3600 })); });
    const seen = await serve(page, () => flow());
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-title')).toBeVisible();
    expect(seen[0]).toBe('studio-owner-jwt');
  });

  // Dec 7 live check: a real browser never sent it. Studio OS pages keep their sign-in under 'dds-portal-auth'
  // (shell-kit.js), not supabase-js's default 'sb-' key the first test seeds. Here the pages' own library writes it
  test('a real Studio OS sign-in, written by the pages’ own client under dds-portal-auth, goes with the read', async ({ page }) => {
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const jwt = enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc({ sub: 'studio-owner', aud: 'authenticated', role: 'authenticated', email: 'owner@example.com', exp: 4102444800 }) + '.sig';
    await page.route('**/auth/v1/user**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'studio-owner', aud: 'authenticated', role: 'authenticated', email: 'owner@example.com' }) }));
    const seen = await serve(page, () => flow());
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-title')).toBeVisible();
    expect(seen[0]).toBeNull();   // signed out: nothing goes
    await page.addScriptTag({ url: '/vendor/supabase-js-2.45.4.js' });
    const stored = await page.evaluate(async (t) => {
      const sb = (window as unknown as { supabase: { createClient: (u: string, k: string, o: unknown) => { auth: { setSession: (s: unknown) => Promise<{ error: { message: string } | null }> } } } }).supabase
        .createClient('https://qksstlqzbhesadrrofgn.supabase.co', 'anon-key', { auth: { storageKey: 'dds-portal-auth', persistSession: true, autoRefreshToken: false } });
      const { error } = await sb.auth.setSession({ access_token: t, refresh_token: 'r1' });
      return error ? 'error: ' + error.message : !!localStorage.getItem('dds-portal-auth');
    }, jwt);
    expect(stored).toBe(true);
    await page.reload();
    await expect(page.locator('.pp-title')).toBeVisible();
    expect(seen[seen.length - 1]).toBe(jwt);
  });

  test('a browser with no sign-in, or an expired one, sends none', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('sb-qksstlqzbhesadrrofgn-auth-token', JSON.stringify({ access_token: 'old-jwt', expires_at: Math.floor(Date.now() / 1000) - 60 })); });
    const seen = await serve(page, () => flow());
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-title')).toBeVisible();
    expect(seen[0]).toBeNull();
  });
});

test.describe('294: a closed proposal says so, and whom to ask', () => {
  test('a deleted deal’s link: closed, with the studio’s name and email', async ({ page }) => {
    await serve(page, () => flow({ closed: true, withdrawn: true, studio_email: 'hello@brightline.example', proposal: null }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    const note = page.locator('#step-choose');
    await expect(note.getByRole('heading', { name: 'This proposal is closed' })).toBeVisible();
    await expect(note).toContainText('Contact Brightline Studio at hello@brightline.example if you have questions.');
    await expect(note.getByRole('link', { name: 'hello@brightline.example' })).toHaveAttribute('href', 'mailto:hello@brightline.example');
    await expect(page.locator('body')).not.toContainText('isn’t working');
  });

  test('a withdrawn proposal names the studio and its email where Accept was', async ({ page }) => {
    await serve(page, () => flow({ proposal: { ...PAGE_PROPOSAL, status: 'withdrawn', studio_email: 'hello@brightline.example' } }));
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('.pp-state')).toHaveText('This proposal is closed. Contact Brightline Studio at hello@brightline.example if you have questions.');
  });

  test('deleting a deal with a proposal out says so before, by name', async ({ page }) => {
    const DEAL = 'dddddddd-9999-4999-8999-dddddddddddd';
    await installApp(page, { api: {
      '/sales/deals': { data: [{ id: DEAL, title: 'Corner Café website', stage: 'proposal', source: 'manual', expected_value_cents: 390000, expected_close: null, contact_id: 'ct-1', converted_client_id: null, updated_at: '2026-11-30T00:00:00Z', next_step: null, next_step_at: null }] },
      [`/sales/deals/${DEAL}`]: { data: {
        deal: { id: DEAL, title: 'Corner Café website', stage: 'proposal', expected_value_cents: 390000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: 'ct-1', converted_client_id: null, retainer: null },
        contact: { id: 'ct-1', name: 'Sam Lee', email: 'sam@example.com', phone: '', company: 'Corner Café', notes: '' },
        proposals: [{ id: 'p-1', title: 'Website', status: 'sent', version: 1, line_items: [{ label: 'Website', qty: 1, unit_cents: 390000 }], subtotal_cents: 390000, sent_at: '2026-11-29T00:00:00Z', expires_at: '2026-12-29T00:00:00Z' }],
        contracts: [], events: [], invoices: [], estimates: [], recurring: [], last_contacted_at: null, timeline: [],
      } },
      [`/sales/deals/${DEAL}/tasks`]: { data: [] }, '/sales/contacts': { data: [] }, '/sales/templates': { data: [] }, '/sales/services': { data: [] },
      '/sales/receivables': { data: { items: [], total_cents: 0 } }, '/identity': { data: { business_name: 'Brightline Studio' } },
    } as never });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await page.locator('#delDeal').click();
    await expect(page.getByText('Sam Lee’s proposal is out with them. Deleting withdraws it, and their link will say it’s closed.', { exact: false })).toBeVisible();
  });
});
