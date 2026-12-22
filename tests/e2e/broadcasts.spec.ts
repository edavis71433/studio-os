import { test, expect, Page } from '@playwright/test';
import { installApp } from './helpers/app';

// ── SS4 — Broadcasts console polish ──────────────────────────────────────────
// Pins the slice's contract:
//   1. the L bug — a SAVED DRAFT REOPENS into the composer after a reload
//      (Edit draft → composer filled, next preview PATCHes instead of POSTing
//      a duplicate draft)
//   2. history is a real list: .lhead meta + rows drill in to status · audience ·
//      counts · the delivered body in a sandboxed iframe
//   3. ↻ soft refresh NEVER reloads the document; failure keeps the list + toast
//   4. boot reads run in PARALLEL (D6) with per-read failure honesty — one read
//      failing degrades its section with a notice, the rest survives
//   5. stale-response guard (REQ_SEQ) — a slow earlier read never paints over a
//      newer one
//   6. styled dialogs — no native confirm()/prompt() on cancel/send/assist
//
// Fixture shapes mirror supabase/functions/presence/routes/broadcasts.ts:
//   GET /broadcasts            → { data: { broadcasts: [row…] } }  (list rows carry NO body)
//   GET /broadcasts/segments   → { data: { segments: [{key,label,description,count}] } }
//   GET /broadcasts/:id        → { data: { broadcast, audience_label, recipient_count,
//                                          suppressed_count, preview_subject, preview_html } }

const D_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'; // draft
const S_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb'; // scheduled
const T_ID = 'cccccccc-3333-4333-8333-cccccccccccc'; // sent

const SEGS = { data: { segments: [
  { key: 'contacts', label: 'All contacts', description: 'Everyone saved in your contacts.', count: 12 },
  { key: 'enquiries', label: 'All website enquiries', description: 'Everyone who has messaged you through your website.', count: 8 },
  { key: 'enquiries_30d', label: 'Recent enquiries (30 days)', description: 'People who enquired through your website in the last month.', count: 3 },
] } };

const ROW_DRAFT = { id: D_ID, subject: 'July opening hours', audience: 'contacts', status: 'draft', scheduled_at: null, sent_at: null, recipient_count: null, sent_count: null, skipped_count: null, failed_count: null, created_at: '2026-07-18T09:00:00Z' };
// A scheduled row must sit in the FUTURE relative to the run: Reschedule
// prefills this time, and the page refuses to send a prefilled time that has
// already passed ("Pick a time in the future"). A literal date went stale once
// the calendar overtook it, so it is computed per run — 30 days out, on the hour.
const SCHED_AT = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 30 * 86_400_000).toISOString();
const ROW_SCHED = { id: S_ID, subject: 'Weekend tasting event', audience: 'enquiries', status: 'scheduled', scheduled_at: SCHED_AT, sent_at: null, recipient_count: 8, sent_count: null, skipped_count: null, failed_count: null, created_at: '2026-07-15T09:00:00Z' };
const ROW_SENT = { id: T_ID, subject: 'June recap', audience: 'contacts', status: 'sent', scheduled_at: null, sent_at: '2026-06-30T10:00:00Z', recipient_count: 46, sent_count: 42, skipped_count: 3, failed_count: 1, created_at: '2026-06-30T09:00:00Z' };
const LIST = { data: { broadcasts: [ROW_DRAFT, ROW_SCHED, ROW_SENT] } };

const DRAFT_DETAIL = { data: {
  broadcast: { ...ROW_DRAFT, site_id: 'site-1', body: 'Hi {{first_name}},\n\nWe are open late all of July.', updated_at: '2026-07-18T09:00:00Z', created_by: 'owner@example.com' },
  audience_label: 'All contacts', recipient_count: 11, suppressed_count: 1,
  preview_subject: 'July opening hours', preview_html: '<html><body><p>Hi there,</p><p>We are open late all of July.</p></body></html>',
} };
const SCHED_DETAIL = { data: {
  broadcast: { ...ROW_SCHED, site_id: 'site-1', body: 'Join us Saturday.', updated_at: '2026-07-15T09:00:00Z', created_by: 'owner@example.com' },
  audience_label: 'All website enquiries', recipient_count: 8, suppressed_count: 0,
  preview_subject: 'Weekend tasting event', preview_html: '<html><body><p>Join us Saturday.</p></body></html>',
} };
const SENT_DETAIL = { data: {
  broadcast: { ...ROW_SENT, site_id: 'site-1', body: 'June was busy.', updated_at: '2026-06-30T10:00:00Z', created_by: 'owner@example.com' },
  audience_label: 'All contacts', recipient_count: 46, suppressed_count: 3,
  preview_subject: 'June recap', preview_html: '<html><body><p>June was busy.</p></body></html>',
} };

const API = {
  '/broadcasts': LIST,
  '/broadcasts/segments': SEGS,
  ['/broadcasts/' + D_ID]: DRAFT_DETAIL,
  ['/broadcasts/' + S_ID]: SCHED_DETAIL,
  ['/broadcasts/' + T_ID]: SENT_DETAIL,
  '/broadcasts/draft-assist': { data: { subject: 'Summer menu is here', body: 'Hi {{first_name}}, come try the new dishes.', note: 'A starting point.' } },
};

const isListGet = (u: string, m: string) => m === 'GET' && /\/presence\/broadcasts$/.test(new URL(u).pathname);

/** Track any use of the NATIVE dialogs — the page must never call them. */
async function trapNativeDialogs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __nativeDialogs: string[] };
    w.__nativeDialogs = [];
    window.confirm = () => { w.__nativeDialogs.push('confirm'); return true; };
    window.prompt = () => { w.__nativeDialogs.push('prompt'); return 'x'; };
  });
}
const nativeDialogs = (page: Page) => page.evaluate(() => (window as unknown as { __nativeDialogs?: string[] }).__nativeDialogs || []);

test.describe('SS4 — broadcasts console', () => {

  test('sales item 353: the foot of the page says when an update goes, not that nothing goes by itself (the welcome email does)', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    const foot = page.locator('footer');
    await expect(foot).toContainText('An update goes only when you send it or schedule it. Everyone can unsubscribe with one tap.');
    await expect(foot).not.toContainText('on its own');
  });

  test('the L bug — a saved draft reopens into the composer after a reload, and previews PATCH it (no duplicate POST)', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    // a duplicate draft-create would be a POST to the bare /broadcasts path
    const creates: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/presence\/broadcasts$/.test(new URL(r.url()).pathname)) creates.push(r.url()); });
    // the saved draft (as after any reload: DRAFT is gone, only the list row remains)
    const row = page.locator('.bc').filter({ hasText: 'July opening hours' });
    await row.getByRole('button', { name: 'Edit draft' }).click();
    // the composer is the draft again — subject, body, audience
    await expect(page.locator('#subj')).toHaveValue('July opening hours');
    await expect(page.locator('#bodytx')).toHaveValue(/open late all of July/);
    await expect(page.locator('#bodytx')).toHaveValue(/^Hi \[First name\],/);   // sales item 208: a saved draft's code reads as its words
    await expect(page.locator('[data-seg="contacts"]')).toHaveAttribute('aria-pressed', 'true');
    // and previewing UPDATES the same draft (ensureDraft must PATCH, not POST)
    const patched = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/broadcasts/' + D_ID));
    await page.getByRole('button', { name: /Preview/ }).click();
    await patched;
    await expect(page.locator('#stage')).toContainText('Preview & send');
    expect(creates).toHaveLength(0);
  });

  test('a successful send clears the composer — the next Preview cannot POST a twin draft of a SENT broadcast', async ({ page }) => {
    await installApp(page, { api: { ...API, ['/broadcasts/' + D_ID + '/send']: { data: { status: 'sent', sent_count: 5, skipped_count: 0, failed_count: 0, recipient_count: 5 } } } });
    await page.goto('/broadcasts.html');
    // a resurrected draft-create would be a POST to the bare /broadcasts path
    const creates: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/presence\/broadcasts$/.test(new URL(r.url()).pathname)) creates.push(r.url()); });
    // open the saved draft into the composer and take it to the send stage
    await page.locator('.bc').filter({ hasText: 'July opening hours' }).getByRole('button', { name: 'Edit draft' }).click();
    await expect(page.locator('#subj')).toHaveValue('July opening hours');
    await page.getByRole('button', { name: /Preview/ }).click();
    await expect(page.locator('#stage')).toContainText('Preview & send');
    await page.locator('#send').click();
    const dlg = page.locator('dialog[open]');
    // Nov 30 hands-on test: the last check says who it goes to, by number and by name
    await expect(dlg).toContainText('Send to 11 people now?');
    await expect(dlg).toContainText('It goes to “All contacts”. An email can’t be unsent.');
    const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/broadcasts/' + D_ID + '/send'));
    await dlg.getByRole('button', { name: 'Send now' }).click();
    await sent;
    // the composer is genuinely empty again — the send CONSUMED the draft; the
    // regression re-created it from the still-populated form during load()
    await expect(page.locator('#subj')).toHaveValue('');
    await expect(page.locator('#bodytx')).toHaveValue('');
    // the audience went with the draft: the next update picks again (Nov 30 hands-on test)
    await expect(page.locator('[data-seg="contacts"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#sendUpdate')).toHaveText('Pick who gets it');
    // and a fresh Preview on the empty composer creates NOTHING on the server
    await page.getByRole('button', { name: /Preview/ }).click();
    await expect(page.locator('#whoNeed')).toHaveText('Pick who gets it first.');
    await page.locator('[data-seg="contacts"]').click();
    await page.getByRole('button', { name: /Preview/ }).click();
    await expect(page.getByText('Add a subject line first.')).toBeVisible();
    expect(creates).toHaveLength(0);
  });

  test('history header carries honest .lhead meta and rows render the production list shape', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    // count · last sent · updated — the meta line of a real list
    const meta = page.locator('#bcMeta');
    await expect(meta).toContainText('3 updates');
    await expect(meta).toContainText('last sent');
    await expect(meta).toContainText('Updated just now');
    // rows show honest per-status facts from the list shape
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toContainText('42 sent · 3 skipped · 1 failed');
    await expect(page.locator('.bc').filter({ hasText: 'Weekend tasting event' })).toContainText('Scheduled for');
    await expect(page.locator('.bc').filter({ hasText: 'July opening hours' }).locator('.st')).toHaveText('Draft');   // sales item 353: the status in words
  });

  test('a sent row drills in: audience · counts · failed note · the delivered body in a sandboxed iframe', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    const row = page.locator('.bc').filter({ hasText: 'June recap' });
    await row.getByRole('button', { name: /June recap/ }).click();
    const detail = row.locator('.bcdetail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('All contacts');
    await expect(detail).toContainText('42 sent');
    // failed_count > 0 → the honest failed line
    await expect(detail).toContainText(/1 address couldn.t be reached/);
    // the delivered body renders in a SANDBOXED srcdoc iframe (no scripts run)
    const frame = detail.locator('iframe');
    await expect(frame).toHaveAttribute('sandbox', '');
    await expect(frame).toHaveAttribute('srcdoc', /June was busy/);
    // toggling closed works and the toggle is an aria-expanded disclosure
    await expect(row.getByRole('button', { name: /June recap/ })).toHaveAttribute('aria-expanded', 'true');
  });

  test('a scheduled row keeps Cancel and gains Reschedule', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    const row = page.locator('.bc').filter({ hasText: 'Weekend tasting event' });
    await expect(row.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Reschedule' }).click();
    // the send stage opens in schedule mode with the datetime visible
    await expect(page.locator('#stage')).toContainText('Preview & send');
    await expect(page.locator('#when')).toBeVisible();
    await expect(page.locator('#send')).toHaveText('Reschedule');
  });

  test('builder item 938: one that is waiting for some people says who has it, and so does Cancel', async ({ page }) => {
    const wait = { ...ROW_SCHED, scheduled_at: new Date(Date.now() - 20 * 60_000).toISOString(), recipient_count: 3, sent_count: 2, failed_count: 0 };
    let row = { ...wait };
    await installApp(page, { api: { ...API, [`POST /broadcasts/${S_ID}/cancel`]: { data: { ok: true, status: 'canceled', sent_count: 2 } } } });
    await page.route(/\/functions\/v1\/presence\/broadcasts(\?|$)/, (r) => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { broadcasts: [row, ROW_SENT] } }) }) : r.fallback());
    await page.goto('/broadcasts.html');
    const bc = page.locator('.bc').filter({ hasText: 'Weekend tasting event' });
    await expect(bc).toContainText('2 people have it, 1 waiting. We try again every 15 minutes');
    await expect(bc).not.toContainText('Scheduled for');
    await bc.getByRole('button', { name: 'Cancel', exact: true }).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('2 people have it already. Nobody else will get it.');
    await expect(dlg).not.toContainText('It won’t go out');
    row = { ...wait, status: 'canceled' };
    await dlg.getByRole('button', { name: 'Cancel it' }).click();
    await expect(page.locator('body')).toContainText('Canceled. 2 people have it already.');
    await expect(bc).toContainText('Canceled · 2 people got it first');
  });

  test('sending a drilled-open row closes its panel — no empty detail left visible', async ({ page }) => {
    await installApp(page, { api: { ...API, ['/broadcasts/' + S_ID + '/send']: { data: { status: 'scheduled' } } } });
    await page.goto('/broadcasts.html');
    const row = page.locator('.bc').filter({ hasText: 'Weekend tasting event' });
    await row.getByRole('button', { name: /Weekend tasting event/ }).click();
    await expect(row.locator('.bcdetail')).toBeVisible();
    await expect(row.locator('.bcdetail')).toContainText('All website enquiries');
    // reschedule the drilled-open row (schedule mode, prefilled future time) and send
    await row.getByRole('button', { name: 'Reschedule' }).click();
    await expect(page.locator('#send')).toHaveText('Reschedule');
    const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/broadcasts/' + S_ID + '/send'));
    await page.locator('#send').click();
    await sent;
    // the send invalidated the drill-in — its panel must CLOSE, not linger visibly empty
    await expect(page.locator('.bc').filter({ hasText: 'Weekend tasting event' })).toBeVisible();
    await expect(page.locator('#d-' + S_ID)).toBeHidden();
    await expect(page.locator('.bcdetail:not([hidden])')).toHaveCount(0);
  });

  test('↻ refresh soft-fails: the list survives + a toast — the document NEVER reloads', async ({ page }) => {
    await installApp(page, { api: API });
    let calls = 0;
    await page.route((u) => isListGet(u.href, 'GET'), (route) => {
      calls++;
      if (calls === 1) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST) });
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
    });
    await page.goto('/broadcasts.html');
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    // a marker that only survives if the document is never reloaded
    await page.evaluate(() => { (window as unknown as { __noReload?: boolean }).__noReload = true; });
    await page.getByRole('button', { name: /Refresh/ }).click();
    await expect(page.getByText(/Couldn.t refresh just now/).first()).toBeVisible();
    // the last good list is still on screen and the document never navigated
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  });

  test('a notice Try again is a SOFT retry — the other section keeps its last-good render if its read hiccups', async ({ page }) => {
    await installApp(page, { api: API });
    let segCalls = 0, listCalls = 0;
    await page.route((u) => /\/broadcasts\/segments$/.test(u.pathname), (route) => {
      segCalls++;
      if (segCalls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SEGS) });
    });
    await page.route((u) => isListGet(u.href, 'GET'), (route) => {
      listCalls++;
      if (listCalls === 1) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST) });
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
    });
    await page.goto('/broadcasts.html');
    await expect(page.locator('#segNotice')).toBeVisible();
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    await page.locator('#segNotice').getByRole('button', { name: 'Try again' }).click();
    // segments recover…
    await expect(page.locator('[data-seg="contacts"]')).toBeVisible();
    // …and history KEEPS its last-good rows even though ITS read failed this time
    // (a hard retry would swap the whole history card for the bcNotice)
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    await expect(page.locator('#bcNotice')).toHaveCount(0);
  });

  test('↻ refresh drops the drill-in cache — an open row re-reads fresh counts instead of freezing them for the session', async ({ page }) => {
    await installApp(page, { api: API });
    let detCalls = 0;
    await page.route((u) => u.pathname.endsWith('/broadcasts/' + T_ID), (route) => {
      detCalls++;
      const d = JSON.parse(JSON.stringify(SENT_DETAIL));
      if (detCalls > 1) d.data.broadcast.sent_count = 43;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) });
    });
    await page.goto('/broadcasts.html');
    await page.locator('.bc').filter({ hasText: 'June recap' }).getByRole('button', { name: /June recap/ }).click();
    await expect(page.locator('.bc').filter({ hasText: 'June recap' }).locator('.bcdetail')).toContainText('42 sent');
    await page.getByRole('button', { name: /Refresh/ }).click();
    // the successful list refresh invalidated the cache: the open row re-read and shows fresh counts
    await expect(page.locator('.bc').filter({ hasText: 'June recap' }).locator('.bcdetail')).toContainText('43 sent');
  });

  test('✨ assist merges the proposal — a subject-only response never blanks a typed body', async ({ page }) => {
    // routes/broadcasts.ts draft-assist may return subject-only or body-only
    // (each cleaned independently; only both-empty is an error) — the composer
    // must take what was proposed and KEEP what the owner already typed.
    await installApp(page, { api: { ...API, '/broadcasts/draft-assist': { data: { subject: 'Summer menu is here', body: '', note: 'A starting point.' } } } });
    await page.goto('/broadcasts.html');
    await page.locator('#bodytx').fill('My hand-typed body that must survive.');
    await page.getByRole('button', { name: /Help me write it/ }).click();
    const dlg = page.locator('dialog[open]');
    await dlg.locator('input').fill('summer menu');
    await dlg.getByRole('button', { name: 'Draft it' }).click();
    await expect(page.locator('#subj')).toHaveValue('Summer menu is here');
    await expect(page.locator('#bodytx')).toHaveValue('My hand-typed body that must survive.');
  });

  test('D6 — boot reads run in PARALLEL: the list read is issued while segments is still in flight', async ({ page }) => {
    await installApp(page, { api: API });
    let releaseSegs!: () => void;
    const segsHeld = new Promise<void>((r) => { releaseSegs = r; });
    await page.route((u) => /\/broadcasts\/segments$/.test(u.pathname), async (route) => {
      await segsHeld;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SEGS) });
    });
    // sequential boot (the old page) awaits segments first — the list request
    // would never be issued while segments hangs, and this wait times out
    const listSeen = page.waitForRequest((r) => isListGet(r.url(), r.method()), { timeout: 5000 });
    await page.goto('/broadcasts.html');
    await listSeen;
    releaseSegs();
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
  });

  test('per-read honesty — segments failing degrades the audience card with a notice; history still renders', async ({ page }) => {
    await installApp(page, { api: API });
    await page.route((u) => /\/broadcasts\/segments$/.test(u.pathname), (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/broadcasts.html');
    // NOT the full-screen trouble: the composer + history survive
    await expect(page.locator('#subj')).toBeVisible();
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    const notice = page.locator('#segNotice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(/lists couldn.t load/);
    await expect(notice.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  test('per-read honesty — the history read failing keeps the composer and shows an in-card notice with Try again', async ({ page }) => {
    await installApp(page, { api: API });
    let listCalls = 0;
    await page.route((u) => isListGet(u.href, 'GET'), (route) => {
      listCalls++;
      if (listCalls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST) });
    });
    await page.goto('/broadcasts.html');
    // composer + segments survive the list failure
    await expect(page.locator('#subj')).toBeVisible();
    await expect(page.locator('[data-seg="contacts"]')).toBeVisible();
    const notice = page.locator('#bcNotice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(/couldn.t load/);
    // and Try again recovers in place — no navigation
    await page.evaluate(() => { (window as unknown as { __noReload?: boolean }).__noReload = true; });
    await notice.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  });

  test('composer text survives a ↻ re-render — load() never eats what is typed', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    await page.locator('#subj').fill('Typed subject under way');
    await page.locator('#bodytx').fill('A body the owner is mid-typing.');
    // mark the CURRENT render so we can prove the refresh re-rendered the page
    await page.evaluate(() => document.getElementById('bcMeta')!.setAttribute('data-stale', '1'));
    await page.getByRole('button', { name: /Refresh/ }).click();
    await expect(page.locator('#bcMeta[data-stale]')).toHaveCount(0);   // the re-render happened…
    // …and the composer still holds every keystroke (syncDraftFromForm-in-load)
    await expect(page.locator('#subj')).toHaveValue('Typed subject under way');
    await expect(page.locator('#bodytx')).toHaveValue('A body the owner is mid-typing.');
  });

  test('REQ_SEQ — a slow earlier refresh never paints over a newer one', async ({ page }) => {
    await installApp(page, { api: API });
    const stale = { data: { broadcasts: [{ ...ROW_SENT, id: T_ID, subject: 'STALE list' }] } };
    const fresh = { data: { broadcasts: [{ ...ROW_SENT, id: T_ID, subject: 'FRESH list' }] } };
    let calls = 0;
    let staleDone!: () => void;
    const staleLanded = new Promise<void>((r) => { staleDone = r; });
    await page.route((u) => isListGet(u.href, 'GET'), async (route) => {
      calls++;
      if (calls === 1) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST) });
      if (calls === 2) {
        await new Promise((r) => setTimeout(r, 700));
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stale) });
        staleDone();
        return;
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fresh) });
    });
    await page.goto('/broadcasts.html');
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    const refresh = page.getByRole('button', { name: /Refresh/ });
    await refresh.click();   // slow request (goes stale)
    await refresh.click();   // newer request (must win)
    await expect(page.locator('.bc').filter({ hasText: 'FRESH list' })).toBeVisible();
    await staleLanded;       // the slow response has now resolved…
    await expect(page.locator('.bc').filter({ hasText: 'STALE list' })).toHaveCount(0);   // …and was discarded
    await expect(page.locator('.bc').filter({ hasText: 'FRESH list' })).toBeVisible();
  });

  test('styled dialog on Cancel — a <dialog>, never native confirm()', async ({ page }) => {
    await trapNativeDialogs(page);
    await installApp(page, { api: { ...API, [`POST /broadcasts/${S_ID}/cancel`]: { data: { ok: true, status: 'canceled' } } } });
    await page.goto('/broadcasts.html');
    const row = page.locator('.bc').filter({ hasText: 'Weekend tasting event' });
    await row.getByRole('button', { name: 'Cancel', exact: true }).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText(/Cancel this scheduled/);
    const posted = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/broadcasts/' + S_ID + '/cancel'));
    await dlg.getByRole('button', { name: 'Cancel it' }).click();
    await posted;
    expect(await nativeDialogs(page)).toHaveLength(0);
  });

  test('styled dialog on ✨ assist — a <dialog> with an input, never native prompt()', async ({ page }) => {
    await trapNativeDialogs(page);
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    await page.getByRole('button', { name: /Help me write it/ }).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toBeVisible();
    await dlg.locator('input').fill('The summer menu is live');
    const asked = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/broadcasts/draft-assist'));
    await dlg.getByRole('button', { name: 'Draft it' }).click();
    await asked;
    await expect(page.locator('#subj')).toHaveValue('Summer menu is here');
    expect(await nativeDialogs(page)).toHaveLength(0);
  });

  test('boot is quiet: one h1, aria-pressed segments, zero console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    await expect(page.locator('.bc').filter({ hasText: 'June recap' })).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('[data-seg]')).toHaveCount(3);
    for (const seg of await page.locator('[data-seg]').all()) {
      expect(await seg.getAttribute('aria-pressed')).toMatch(/^(true|false)$/);
    }
    // visual refresh: breadcrumb · the list picker shows label, description and
    // count per row · the composer carries Preview, Send update and the toolbar
    const crumbs = page.getByRole('navigation', { name: 'Where this page is' });   // builder item 165: the one page header's trail
    await expect(crumbs.getByRole('link', { name: 'Inbox' })).toHaveAttribute('href', '/inbox.html');   // sales review item 25: it opens from the Inbox, so the crumb says Inbox (it said Customers while the menu lit Inbox)
    await expect(page.locator('header.dds-ph h1')).toHaveText('Send an update');
    const contacts = page.locator('[data-seg="contacts"]');
    await expect(contacts).toContainText('All contacts');
    await expect(contacts.locator('.d')).toHaveText('Everyone saved in your contacts.');
    await expect(contacts.locator('.n')).toHaveText('12 people');
    // Nov 30 hands-on test: a fresh page picks nobody, and says so
    await expect(page.locator('[data-seg][aria-pressed="true"]')).toHaveCount(0);
    await expect(page.locator('#whoNeed')).toHaveText('Nobody is picked yet, so nothing can be sent.');
    await expect(page.getByRole('button', { name: /Preview/ })).toBeVisible();
    await expect(page.locator('#sendUpdate')).toHaveText('Pick who gets it');
    // bold redesign: once picked, the send button says how many it goes to; the fill-ins are chips
    await contacts.click();
    await expect(page.locator('[data-seg="contacts"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#whoNeed')).toHaveCount(0);
    await expect(page.locator('#sendUpdate')).toHaveText('Send to 12 people');
    await expect(page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button')).toHaveCount(4);
    await expect(page.getByRole('group', { name: 'Add to your message' }).getByRole('button')).toHaveText(['+ First name', '+ Business', '+ Booking link', '+ Image']);
    expect(errors).toEqual([]);
  });

  test('Send update takes the composer to the SAME Preview & send stage — nothing goes out from the composer', async ({ page }) => {
    await installApp(page, { api: { ...API, '/broadcasts': { data: { id: D_ID } } } });
    // the list GET must still answer with rows while the bare-path POST creates the draft
    await page.route((u) => isListGet(u.href, 'GET'), (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST) })
        : route.fallback());
    await page.goto('/broadcasts.html');
    const sends: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/send$/.test(new URL(r.url()).pathname)) sends.push(r.url()); });
    await page.locator('#subj').fill('Autumn hours');
    await page.locator('#bodytx').fill('Hi {{first_name}}, we close early on Sundays now.');
    await page.locator('[data-seg="contacts"]').click();   // Nov 30 hands-on test: nobody is picked until the studio picks
    await expect(page.locator('#subj')).toHaveValue('Autumn hours');   // picking keeps what was typed
    const created = page.waitForRequest((r) => r.method() === 'POST' && /\/presence\/broadcasts$/.test(new URL(r.url()).pathname));
    await page.locator('#sendUpdate').click();   // "Send to 12 people" — the same road as before
    await created;
    await expect(page.locator('#stage')).toContainText('Preview & send');
    await expect(page.locator('#send')).toBeFocused();           // the next press is the real one
    expect(sends).toHaveLength(0);                                // …and it has NOT happened
  });

  test('Nov 30 hands-on test: a fresh page picks nobody, and Preview, Schedule and Send wait for a pick', async ({ page }) => {
    await installApp(page, { api: { ...API, '/broadcasts': { data: { id: D_ID } } } });
    await page.route((u) => isListGet(u.href, 'GET'), (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST) })
        : route.fallback());
    await page.goto('/broadcasts.html');
    const posts: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' || r.method() === 'PATCH') posts.push(new URL(r.url()).pathname); });
    await page.locator('#subj').fill('Autumn hours');
    await page.locator('#bodytx').fill('We close early on Sundays now.');
    await expect(page.locator('#sendUpdate')).toHaveText('Pick who gets it');
    for (const id of ['#sendUpdate', '#preview', '#schedule']) {
      await page.locator(id).click();
      await expect(page.locator('#whoNeed')).toHaveText('Pick who gets it first.');
      await expect(page.locator('[data-seg]').first()).toBeFocused();   // it moves to the choices
      await expect(page.locator('#stage')).toBeEmpty();
    }
    expect(posts).toEqual([]);   // nothing was saved or sent
    await page.locator('[data-seg="contacts"]').click();
    await expect(page.locator('#sendUpdate')).toHaveText('Send to 12 people');
    await page.locator('#sendUpdate').click();
    await expect(page.locator('#stage')).toContainText('11 people will get this · All contacts');
    await page.locator('#send').click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Send to 11 people now?');
    await expect(dlg).toContainText('It goes to “All contacts”.');
    await dlg.getByRole('button', { name: 'Cancel' }).click();   // the second check can still say no
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    expect(posts.filter((p) => /\/send$/.test(p))).toEqual([]);
  });

  test('the formatting bar writes the markdown the email renderer understands, and a fill-in chip lands at the caret', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/broadcasts.html');
    const body = page.locator('#bodytx');
    await body.fill('open late');
    await body.evaluate((el) => { const t = el as HTMLTextAreaElement; t.setSelectionRange(0, t.value.length); });
    await page.getByRole('button', { name: 'Bold' }).click();
    await expect(body).toHaveValue('**open late**');
    await body.evaluate((el) => { const t = el as HTMLTextAreaElement; t.setSelectionRange(t.value.length, t.value.length); });
    await page.getByRole('button', { name: 'Italic' }).click();
    await expect(body).toHaveValue('**open late***italic text*');
    await body.fill('Hi ');
    await body.evaluate((el) => { const t = el as HTMLTextAreaElement; t.setSelectionRange(3, 3); });
    await page.getByRole('button', { name: '+ First name' }).click();
    await expect(body).toHaveValue('Hi [First name]');               // sales item 208: the words, drawn as a chip, never the code
    await expect(page.locator('#bodyHl mark')).toHaveText(['[First name]']);
    await expect(body).toBeFocused();                               // the caret stays in the message, ready for more
    await body.fill('first\nsecond');
    await body.evaluate((el) => { const t = el as HTMLTextAreaElement; t.setSelectionRange(0, t.value.length); });
    await page.getByRole('button', { name: 'Bulleted list' }).click();
    await expect(body).toHaveValue('- first\n- second');
    await body.fill('our menu');
    await body.evaluate((el) => { const t = el as HTMLTextAreaElement; t.setSelectionRange(0, t.value.length); });
    await page.getByRole('button', { name: 'Link', exact: true }).click();   // exact: “+ Booking link” is a chip now
    await expect(body).toHaveValue('[our menu](https://)');
    // the toolbar edits reach the draft state the ✨/preview paths read (an input event fires)
    await page.locator('[data-seg="enquiries"]').click();          // a re-render reads DRAFT back into the form
    await expect(body).toHaveValue('[our menu](https://)');
  });

  test('no history yet → the calm empty state inside the Recent updates card', async ({ page }) => {
    await installApp(page, { api: { ...API, '/broadcasts': { data: { broadcasts: [] } } } });
    await page.goto('/broadcasts.html');
    await expect(page.locator('#bcMeta')).toContainText('0 updates');
    await expect(page.locator('.empty')).toContainText('Nothing sent yet — your first update will show up here.');
    await expect(page.locator('.bc')).toHaveCount(0);
  });
});
