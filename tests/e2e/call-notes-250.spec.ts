import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales item 250 (Dec 2026): rough call notes stay rough no more. After "Log a call" the owner
// types, pastes or dictates rough notes and presses Tidy my notes: a clean note lands in the box
// and one suggested to-do in the next step, its day on a chip. Read it, change anything; nothing
// is saved until Log call, and Undo puts the rough notes back. AI help answers through
// POST /sales/ai/draft { kind: 'notes' } (tests/presence/call_notes_250_test.mjs drives the server
// half); here a stand-in answers it, so no test calls the AI. Both places a call is logged:
// + Create's Log a call (every page) and the Log a call tab on a record.

const NOW = '2026-12-12T20:00:00Z';   // a Saturday; tomorrow is Sun 13, Friday is the 18th, next week starts Mon 14
const D1 = '11111111-1111-4111-8111-111111111111';
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const HOME = {
  '/portal/context': STUDIO_CTX,
  '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: 'All quiet.', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
  '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'owner@example.com', member_id: 'm1' } },
  '/agency/portfolio': { data: [] },
  '/agency/kits': { data: [] },
  '/studio/customers': { data: [] },
  '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 250000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0, overdue_count: 0 } } },
  '/sales/receivables': { data: { items: [], total_cents: 0 } },
  '/sales/my-tasks': { data: { partial: false, total: 0, items: [] } },
};
const ROUGH = 'talked to jane - wants 3 pages not 5. budget 2k. send mockup';
const CLEAN = 'Jane wants three pages instead of five. Her budget is 2k.';
const tidied = (due: string, check: string[] = []) => ({ data: { note: CLEAN, todo: { title: 'Send Jane the mockup', due }, check, cost_cents: 0.4, used_today: 1, day_limit: 50 } });

type Call = { method: string; path: string; body: Record<string, unknown> | null };
/** The sales routes the forms call, answered and kept; AI help answers with `ai` in turn. */
async function salesServer(page: Page, ai: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  await page.route(/\/functions\/v1\/presence\/sales\//, async (route: Route) => {
    const req = route.request(); const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/functions\/v1\/presence/, ''); const method = req.method();
    let body: Record<string, unknown> | null = null; try { body = req.postDataJSON(); } catch { body = null; }
    const reply = (status: number, b: unknown) => { calls.push({ method, path, body }); return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) }); };
    if (method === 'GET' && path === '/sales/deals') return reply(200, { data: [{ id: D1, title: 'Blue Finch — site', stage: 'proposal', contact_id: 'c1', expected_value_cents: 250000, next_step: '', next_step_at: null, updated_at: '2026-11-01T10:00:00Z' }] });
    if (method === 'GET' && path === '/sales/contacts') return reply(200, { data: [{ id: 'c1', name: 'Jane Doe', company: 'Blue Finch', email: 'jane@example.com', updated_at: '2026-11-01T10:00:00Z' }] });
    if (method === 'GET' && path === '/sales/stages') return reply(200, { data: { labels: {} } });
    if (method === 'POST' && path === '/sales/ai/draft') { const a = ai.shift() || { status: 500, body: { error: 'ai_failed', message: 'Couldn’t tidy your notes just now. They’re as you left them.' } }; return reply(a.status, a.body); }
    if (method === 'POST' && /\/activity$/.test(path)) return reply(201, { data: { item: { id: 'ev-1' }, last_contacted_at: NOW, follow_up: body?.follow_up ? { id: 't-1' } : undefined } });
    if (method === 'PATCH' && /^\/sales\/deals\/[0-9a-f-]{36}$/.test(path)) return reply(200, { data: { ok: true } });
    return route.fallback();
  });
  return calls;
}
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
const isPhone = (page: Page) => (page.viewportSize()?.width || 0) < 761;
const dlg = (page: Page) => page.locator('dialog#dds-cr');
async function openCall(page: Page) {
  await page.locator(isPhone(page) ? '#dds-mbar-create' : '#dds-create').click();
  await dlg(page).locator('.cr-item', { hasText: 'Log a call' }).click();
  await expect(dlg(page).locator('#dds-cr-title')).toHaveText('Log a call');
  await dlg(page).locator('#cr-who').fill('finch');
  await dlg(page).locator('#cr-who').press('Enter');
  await expect(dlg(page).locator('#cr-picked')).toContainText('Blue Finch');
}
const nextChips = (page: Page) => dlg(page).locator('[data-chips=nextDue] .cr-chip');

test.describe('Tidy my notes in + Create’s Log a call (sales item 250)', () => {
  test('rough notes become a clean note and a suggested to-do with its day; nothing is saved until Log call', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: HOME });
    const calls = await salesServer(page, [{ status: 200, body: tidied('2026-12-22') }, { status: 200, body: tidied('2026-12-18') }]);
    await page.goto('/agency.html');
    await openCall(page);
    const notes = dlg(page).locator('#cr-notes');
    await notes.fill(ROUGH);
    const tidy = dlg(page).getByRole('button', { name: 'Tidy my notes' });
    await expect(tidy).toBeVisible();
    await expect(dlg(page).locator('#cr-ai .ai-hint')).toHaveText('AI help · about 1¢');
    await tidy.click();
    await expect(notes).toHaveValue(CLEAN);
    await expect(dlg(page).locator('#cr-next')).toHaveValue('Send Jane the mockup');
    // Dec 22 is none of the three chips, so it gets a chip of its own, pressed
    await expect(nextChips(page)).toHaveText(['Tomorrow', 'Friday', 'Next week', 'Tue, Dec 22']);
    await expect(nextChips(page).last()).toHaveAttribute('aria-pressed', 'true');
    await expect(dlg(page).locator('.ai-band')).toContainText('Tidied by AI from your notes, with a suggested to-do. Read it and change anything. Nothing is saved until you press Log call.');
    expect(writes(calls)).toEqual(['POST /sales/ai/draft']);   // only the ask: no call, no next step
    // the ask itself, by its path: a read can land after it on a tablet or a phone
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/sales/ai/draft').map((c) => c.body)).toEqual([{ who: 'Jane Doe', what: 'call', deal: D1, kind: 'notes', notes: ROUGH, today: '2026-12-12' }]);
    // Undo: the rough notes, the empty next step and the Tomorrow chip come back
    await dlg(page).locator('.ai-band').getByRole('button', { name: 'Undo' }).click();
    await expect(notes).toHaveValue(ROUGH);
    await expect(dlg(page).locator('#cr-next')).toHaveValue('');
    await expect(nextChips(page)).toHaveText(['Tomorrow', 'Friday', 'Next week']);
    await expect(nextChips(page).first()).toHaveAttribute('aria-pressed', 'true');
    // again: a Friday to-do presses Friday; then Log call saves the tidied words and the step
    await tidy.click();
    await expect(notes).toHaveValue(CLEAN);
    await expect(dlg(page).locator('[data-chips=nextDue] .cr-chip.on')).toHaveText('Friday');
    await dlg(page).locator('.cr-go').click();
    await expect(dlg(page)).toBeHidden();
    expect(writes(calls)).toEqual(['POST /sales/ai/draft', 'POST /sales/ai/draft', `POST /sales/deals/${D1}/activity`, `PATCH /sales/deals/${D1}`]);
    expect(calls.find((c) => c.path.endsWith('/activity'))!.body).toEqual({ kind: 'call', body: CLEAN });
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ next_step: 'Send Jane the mockup', next_step_at: '2026-12-18' });
  });

  test('a number the notes never had is named to check; off, empty and Try again say so in words', async ({ page }) => {
    await pinClock(page, NOW);
    await installApp(page, { api: HOME });
    const calls = await salesServer(page, [
      { status: 409, body: { error: 'ai_off', message: 'AI help is off. Switch it on in Settings, under Goal and AI help. It costs about 1¢ each time you press Draft or Sum up.', can_switch: true } },
      { status: 200, body: tidied('', ['2,500']) },
      { status: 200, body: { data: { note: 'Jane wants three pages.', todo: null, check: [] } } },
    ]);
    await page.goto('/agency.html');
    await openCall(page);
    const tidy = dlg(page).getByRole('button', { name: 'Tidy my notes' });
    await tidy.click();   // nothing typed yet: said, and nothing asked
    await expect(dlg(page).locator('.ai-band')).toHaveText('Type, paste or dictate your notes first, then press Tidy my notes.');
    await expect(dlg(page).locator('#cr-notes')).toBeFocused();
    expect(writes(calls)).toEqual([]);
    await dlg(page).locator('#cr-notes').fill(ROUGH);
    await tidy.click();   // off: the server's own words, with the way to Settings for the owner
    await expect(dlg(page).locator('.ai-band')).toContainText('AI help is off. Switch it on in Settings');
    await expect(dlg(page).locator('.ai-band a', { hasText: 'Open Settings' })).toHaveAttribute('href', '/settings.html?client=#goal');
    await expect(dlg(page).locator('#cr-notes')).toHaveValue(ROUGH);
    await tidy.click();   // on: a number the notes never had is named
    await expect(dlg(page).locator('.ai-band')).toContainText('Check 2,500: it isn’t in your notes.');
    await expect(dlg(page).locator('[data-chips=nextDue] .cr-chip.on')).toHaveText('Tomorrow');   // no day said: the chip stays as it was
    await dlg(page).locator('.ai-band').getByRole('button', { name: 'Try again' }).click();   // asks again from the rough notes
    await expect(dlg(page).locator('#cr-notes')).toHaveValue('Jane wants three pages.');
    await expect(dlg(page).locator('#cr-next')).toHaveValue('');   // the last suggestion came off; this answer has none
    expect(calls.filter((c) => c.path === '/sales/ai/draft').map((c) => c.body?.notes)).toEqual([ROUGH, ROUGH, ROUGH]);
    expect(writes(calls).filter((w) => w !== 'POST /sales/ai/draft')).toEqual([]);
  });
});

const CID = 'ffffffff-6666-4666-8666-ffffffffffff';
const CONTACT_RECORD = { data: {
  identity: { contact_id: CID, deal_id: null, client_id: null, customer_site_id: null, project_id: null },
  header: { name: 'Jordan Ellis', company: 'Larkspur Kitchen', email: 'jordan@example.com', phone: '(555) 010-2468', status: 'contact' },
  highlights: {}, sections: { overview: false, details: true, deal: false, delivery: false }, default_tab: 'details', canonical: { key: 'contact', value: CID },
} };

test.describe('Tidy my notes on a record’s Log a call (sales item 250)', () => {
  test('the clean note fills the box, the to-do fills Follow up on with its words; Log call saves them', async ({ page }) => {
    await pinClock(page, NOW);
    const sent: Call[] = [];
    const ai = [{ status: 200, body: tidied('2026-12-18') }];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': CONTACT_RECORD, '/crm/activity': { data: { items: [], upcoming: [] } } } });
    await page.route((u) => u.pathname.includes('/functions/v1/presence/') && /\/sales\/(ai\/draft|people\/activity)$/.test(u.pathname), (route: Route) => {
      const r = route.request(); if (r.method() === 'GET') return route.fallback();
      const s = { method: r.method(), path: new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body: r.postDataJSON?.() ?? null };
      sent.push(s);
      if (s.path === '/sales/ai/draft') { const a = ai.shift()!; return route.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) }); }
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { item: { id: 'pe-1' }, last_contacted_at: NOW, follow_up: { id: 't-1' } } }) });
    });
    await page.goto(`/crm.html?contact=${CID}&tab=activity`);
    await page.locator('#composer [data-ct="logcall"]').click();
    await expect(page.locator('#composer .fu-what')).toBeHidden();   // the to-do's words wait for a suggestion
    await page.locator('#logBody').fill(ROUGH);
    await page.locator('#composer').getByRole('button', { name: 'Tidy my notes' }).click();
    await expect(page.locator('#logBody')).toHaveValue(CLEAN);
    await expect(page.locator('#logFollow')).toHaveValue('2026-12-18');
    await expect(page.locator('#logFollowWhat')).toHaveValue('Send Jane the mockup');
    await expect(page.locator('#composer .fu-what')).toBeVisible();
    await expect(page.locator('#composer .ai-band')).toContainText('Nothing is saved until you press Log call.');
    expect(sent.map((s) => s.path)).toEqual(['/sales/ai/draft']);
    expect(sent[0].body).toMatchObject({ kind: 'notes', notes: ROUGH, who: 'Jordan Ellis', what: 'call', contact: CID });
    // the owner changes the words, then logs it: the call and its to-do, as they left them
    await page.locator('#logFollowWhat').fill('Send Jordan the mockup');
    await page.locator('#logGo').click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].path).toBe('/sales/people/activity');
    expect(sent[1].body).toMatchObject({ kind: 'call', body: CLEAN, contact_id: CID, follow_up: '2026-12-18', follow_up_title: 'Send Jordan the mockup' });
    await expect(page.locator('#composer .fu-what')).toBeHidden();   // the next log starts clean
  });

  test('Undo puts the rough notes and Follow up on back as they were', async ({ page }) => {
    await pinClock(page, NOW);
    const ai = [{ status: 200, body: tidied('') }];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/crm/record': CONTACT_RECORD, '/crm/activity': { data: { items: [], upcoming: [] } }, 'POST /sales/ai/draft': () => ai.shift()!.body } });
    await page.goto(`/crm.html?contact=${CID}&tab=activity`);
    await page.locator('#composer [data-ct="logcall"]').click();
    await page.locator('#logBody').fill(ROUGH);
    await page.locator('#composer').getByRole('button', { name: 'Tidy my notes' }).click();
    await expect(page.locator('#logBody')).toHaveValue(CLEAN);
    await expect(page.locator('#logFollow')).toHaveValue('2026-12-13');   // no day said: tomorrow, there to change
    await page.locator('#composer .ai-band').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('#logBody')).toHaveValue(ROUGH);
    await expect(page.locator('#logFollow')).toHaveValue('');
    await expect(page.locator('#composer .fu-what')).toBeHidden();
  });
});
