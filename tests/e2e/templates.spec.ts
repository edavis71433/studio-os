import { test, expect, Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { MAX_LAYOUT_MEDIA } from '../../supabase/functions/presence/lib/site_limits.ts';

// The fixtures' dates are fixed in 2026, so the clock is too: from January a page adds the
// year to them, and the checks below say "Nov 9" (builder item 108).
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-15T18:00:00Z'); });

// Builder list item 166 (Nov 10 review, file 05 finding 13): starter kits could be saved
// but never seen, renamed or removed. The Templates tab on Sites lists every template
// and starter kit. The fixtures are GET /agency/kits's real shape (agency/routes.ts):
// { data: [{ id, name, industry_key, created_from_site, created_by, created_at, from_name,
// brings, kind, summary? }], can_manage }; tests/presence/kits_manage_test.mjs pins it.
const KITS = [
  { id: 'k1', name: 'Realty — three pages', industry_key: 'realty', created_from_site: 's1', created_by: 'owner@studio.example', created_at: '2026-11-10T00:00:00Z', from_name: 'Maple & Main Realty',
    brings: { offerings: 2, faqs: 1, voice: true, colors: true }, kind: 'template', summary: { pages: 3, sections: 14, photos: 9 } },
  { id: 'k2', name: 'Florist starter', industry_key: 'florist', created_from_site: 's9', created_by: 'pat@studio.example', created_at: '2026-11-02T00:00:00Z', from_name: '',
    brings: { offerings: 6, faqs: 4, voice: true, colors: true }, kind: 'kit' },
];
const ctx = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'agency', upsell: null } };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function openTemplates(page, kits: unknown[] = KITS, over: Record<string, unknown> = {}) {
  const writes: Array<{ method: string; path: string; body: unknown }> = [];
  await installApp(page, { api: { '/portal/context': ctx } });
  await page.route(/\/functions\/v1\/presence\/agency\/kits(\/[^/]+)?$/, async (route: Route) => {
    const method = route.request().method(), path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
    if (method === 'GET') return route.fulfill(json({ data: kits, can_manage: true, ...over }));
    const body = route.request().postDataJSON();
    writes.push({ method, path, body });
    if (method === 'PATCH') return route.fulfill(json({ data: { id: path.split('/')[3], name: String(body.name).trim() } }));
    return route.fulfill(json({ data: { ok: true, photos_removed: 0 } }));
  });
  await page.goto('/templates.html');
  return { writes };
}

// The server stopped on the way: it may have done all of it, some of it or nothing
const STOPPED = [
  { status: 504, contentType: 'text/html', body: '<h1>Gateway time-out</h1>' },
  json({ message: 'Function failed due to not having enough compute resources' }, 546),
  json({ error: 'server_error', message: 'Something went wrong on our side — please try again in a moment.' }, 500),
];
const LOST = 'We lost the connection, so we can’t tell ';

test.describe('Templates (builder list item 166)', () => {
  test('every template and starter kit: what it brings, where it came from, a third tab on Sites', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openTemplates(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Templates' })).toBeVisible();
    await expect(page.locator('#phLine')).toHaveText('1 template · 1 starter kit');   // builder item 165: the header's line; item 198: the built-in designs join it when they load
    await expect(page.locator('.dds-ph-tabs a')).toHaveText(['Sites', 'Domains', 'Templates', 'Usage', 'Changes']);   // items 210 and 215: the Usage and Changes tabs
    await expect(page.locator('.dds-ph-tabs a[aria-current="page"]')).toHaveText('Templates');
    const rows = page.locator('.krow');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator('.kchip')).toHaveText('Template');
    await expect(rows.nth(0).locator('.kb')).toHaveText('3 pages · 14 sections · 9 photos, plus 2 services · 1 FAQ · voice and colors');
    await expect(rows.nth(0).locator('.kf')).toHaveText('From Maple & Main Realty · Saved Nov 10 by owner@studio.example');
    await expect(rows.nth(1).locator('.kchip')).toHaveText('Starter kit');
    await expect(rows.nth(1).locator('.kb')).toHaveText('6 services · 4 FAQs · voice and colors');
    await expect(rows.nth(1).locator('.kf')).toHaveText('From a site no longer in your list · Saved Nov 2 by pat@studio.example');
    expect(errors).toEqual([]);
  });

  // builder item 512: a template also says what its set-up holds (GET /agency/kits sends it in numbers)
  test('a template with its set-up says what that holds, after its pages and services', async ({ page }) => {
    const withSetup = { ...KITS[0], id: 'k3', name: 'Plumbers', setup: { forms: 2, booking_types: 3, booking_on: true, followups: true, review_ask: true, switches_on: 3, todo_lists: 1, project_templates: 2, proposals: 1 } };
    await openTemplates(page, [withSetup, KITS[1]]);
    const rows = page.locator('.krow');
    await expect(rows.nth(0).locator('.kb')).toHaveText('3 pages · 14 sections · 9 photos, plus 2 services · 1 FAQ · voice and colors, and its set-up: 2 forms · 3 booking types · follow-ups · the review ask · 1 to-do list · 2 project checklists · 1 proposal template');
    await expect(page.locator('#savedH + .intro')).toContainText('On a new site its follow-ups and booking stay off until you turn them on.');
  });

  test('Rename in place: Save sends the new name, Escape leaves it as it was', async ({ page }) => {
    const t = await openTemplates(page);
    await page.getByRole('button', { name: 'Rename Florist starter' }).click();
    const input = page.locator('#kn-k2');
    await expect(input).toBeFocused();
    await input.fill('Florist — setup only');
    await page.keyboard.press('Escape');
    await expect(page.locator('.krow').nth(1).locator('b')).toHaveText('Florist starter');
    expect(t.writes).toHaveLength(0);
    await page.getByRole('button', { name: 'Rename Florist starter' }).click();
    await page.locator('#kn-k2').fill('  Florist — setup only ');
    await page.locator('#kn-k2').press('Enter');
    await expect(page.locator('.krow').nth(1).locator('b')).toHaveText('Florist — setup only');
    await expect(page.locator('.dds-toast', { hasText: 'Renamed “Florist — setup only”.' })).toBeVisible();
    expect(t.writes).toEqual([{ method: 'PATCH', path: '/agency/kits/k2', body: { name: 'Florist — setup only' } }]);
  });

  test('Remove asks with a second press, then the row goes', async ({ page }) => {
    const t = await openTemplates(page);
    const remove = page.getByRole('button', { name: 'Remove Realty — three pages' });
    await remove.click();
    await expect(page.locator('[data-remove="k1"]')).toHaveText('Remove Realty — three pages? Press again');
    expect(t.writes).toHaveLength(0);
    await page.locator('[data-remove="k1"]').click();
    await expect(page.locator('.krow')).toHaveCount(1);
    await expect(page.locator('.dds-toast', { hasText: 'Removed “Realty — three pages”. Sites already started from it keep everything they got.' })).toBeVisible();
    expect(t.writes.map((w) => `${w.method} ${w.path}`)).toEqual(['DELETE /agency/kits/k1']);
  });

  // Only an answer that says so means that nothing was changed
  test('Rename, Remove and Update without an answer never say that nothing changed', async ({ page }) => {
    await openTemplates(page);
    let answer: Parameters<Route['fulfill']>[0] | null = null;
    await page.route(/\/agency\/kits\/k1(\/refresh)?$/, (r) => (answer ? r.fulfill(answer) : r.abort()));
    const said = page.locator('.dds-toast .t').last();
    for (answer of [null, ...STOPPED]) {
      await page.locator('[data-edit="k1"]').click();
      await page.locator('#kn-k1').fill('Realty');
      await page.locator('#kn-k1').press('Enter');
      await expect(said).toHaveText(LOST + 'whether it saved. Press Save again.');
      await page.locator('#kn-k1').press('Escape');
      await page.locator('[data-remove="k1"]').click();
      await page.locator('[data-remove="k1"]').click();
      await expect(said).toHaveText(LOST + 'whether “Realty — three pages” was removed. Reload this page to see.');
      await page.locator('[data-refresh="k1"]').click();
      await page.locator('[data-refresh="k1"]').click();
      await expect(said).toHaveText(LOST + 'whether “Realty — three pages” was updated. Update it again to be sure.');
    }
    // the server's own word that nothing was kept stands
    answer = json({ error: 'write_failed', message: 'That didn’t save. The template is as it was.' }, 502);
    await page.locator('[data-refresh="k1"]').click();
    await page.locator('[data-refresh="k1"]').click();
    await expect(said).toHaveText('That didn’t save. The template is as it was.');
  });

  test('nothing saved yet says where to save one; a view-only seat sees no buttons', async ({ page }) => {
    await openTemplates(page, []);
    await expect(page.getByText('No templates or starter kits yet.')).toBeVisible();
    await expect(page.locator('.center a[href="/sites.html"]')).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a view-only seat sees the list without Rename or Remove', async ({ page }) => {
    await openTemplates(page, KITS, { can_manage: false });
    await expect(page.locator('.krow')).toHaveCount(2);
    await expect(page.locator('[data-edit], [data-remove]')).toHaveCount(0);
  });

  test('phone width: rows stack and fit, buttons are a full-size tap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openTemplates(page);
    const row = page.locator('.krow').first();
    const box = await row.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
    const b = await row.locator('[data-edit]').boundingBox();
    expect(b && b.height >= 44).toBe(true);
    const chip = await row.locator('.kchip').boundingBox();   // a label, not a tap target: the shell's 44px rule for .chip must not reach it
    expect(chip && chip.height < 30).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});

// Builder item 512, part two: a template is updated from the site it was saved from, and its
// changes are sent to the sites made from it only as ticked (agency/kit_send.ts). The fixtures
// are GET /agency/kits/:id/changes's real shape; tests/presence/kit_send_512_test.mjs pins it.
test.describe('Templates: update from its site, and send changes (builder item 512)', () => {
  const T = { ...KITS[0], id: 'k1', name: 'Plumbers', from_name: 'Copper Line Plumbing', sites: 2 };
  const CHANGES = { data: { id: 'k1', name: 'Plumbers', sites: [
    { site_id: 's-ridge', name: 'Ridge Plumbing Co', made_at: '2026-11-12T00:00:00Z', changes: [
      { key: 'form:#quote', kind: 'update', label: 'The “Get a quote” form on Home', template: ['Get a quote: 3 questions', 'Your name (needed)', 'Email (needed)', 'Phone'], site: ['Get a quote: 2 questions', 'Your name (needed)', 'Email (needed)'], seen: 'p1', sendable: true },
      { key: 'followups:auto_ack_message', kind: 'gone', label: 'The reply to a new enquiry', template: null, site: ['“Thanks for writing.”'], seen: 'p2', sendable: false },
    ] },
    { site_id: 's-hill', name: 'Hill Drains', made_at: '2026-11-13T00:00:00Z', changes: [
      { key: 'form:#quote', kind: 'theirs', label: 'The “Get a quote” form on Home', template: ['Get a quote: 3 questions'], site: ['Ask Hill Drains for a price: 2 questions'], seen: 'p3', sendable: true, reach: true },
    ] },
    { site_id: 's-oak', name: 'Oak Pipes', made_at: '2026-11-14T00:00:00Z', changes: [] },
  ] } };
  // said, and in front of everything else where it stands: a press would land on it
  async function seen(where, words: string) { await expect(where).toHaveText(words); await where.click({ trial: true }); }
  async function openWithSend(page, sendReply: unknown = { data: { sent: 1, refused: 1, results: [{ site_id: 's-ridge', key: 'form:#quote', ok: true, label: 'x' }, { site_id: 's-hill', key: 'form:#quote', ok: false, why: 'changed', label: 'x' }] } }) {
    const t = await openTemplates(page, [T, KITS[1]]);
    const sends: Array<{ path: string; body: unknown }> = [];
    await page.route(/\/functions\/v1\/presence\/agency\/kits\/[^/]+\/(refresh|changes|send)$/, async (route: Route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
      if (route.request().method() === 'GET') return route.fulfill(json(CHANGES));
      sends.push({ path, body: route.request().postDataJSON() });
      if (path.endsWith('/refresh')) return route.fulfill(json({ data: { id: 'k1', name: 'Plumbers', summary: { pages: 4, sections: 16, photos: 9 }, setup: { forms: 1, booking_types: 1, booking_on: true, followups: true, review_ask: false, switches_on: 1, todo_lists: 1, project_templates: 0, proposals: 0 }, sites: 2 } }));
      return route.fulfill(json(sendReply));
    });
    return { ...t, sends };
  }

  test('Update from its site asks twice, then shows what it holds now', async ({ page }) => {
    const t = await openWithSend(page);
    const b = page.getByRole('button', { name: 'Update from Copper Line Plumbing' });
    await b.click();
    await expect(page.locator('[data-refresh="k1"]')).toHaveText('Update from Copper Line Plumbing as it is now? Press again');   // item 634: the row names the template
    expect(t.sends).toHaveLength(0);
    await page.locator('[data-refresh="k1"]').click();
    await expect(page.locator('.krow').first().locator('.kb')).toHaveText('4 pages · 16 sections · 9 photos, plus 2 services · 1 FAQ · voice and colors, and its set-up: 1 form · 1 booking type · follow-ups · 1 to-do list');
    expect(t.sends.map((s) => s.path)).toEqual(['/agency/kits/k1/refresh']);
    await expect(page.locator('.dds-toast')).toContainText('Updated “Plumbers” from Copper Line Plumbing. The 2 sites made from it have their own copies until you send changes.');
  });

  // builder item 1190: a template takes 80 photos and files, and says how many stayed behind
  test('a template that couldn’t keep every photo says so on its row and after an update', async ({ page }) => {
    await openTemplates(page, [{ ...KITS[0], summary: { pages: 3, sections: 14, photos: 79, photos_over: 12, photos_failed: 1 } }, KITS[1]]);
    await page.route(/\/functions\/v1\/presence\/agency\/kits\/k1\/refresh$/, (route: Route) => route.fulfill(json({ data: { id: 'k1', name: KITS[0].name, summary: { pages: 3, sections: 14, photos: 80, photos_over: 2 }, skipped: ['a line of the voice (it has a phone number, an email or an address in it)'], sites: 0 } })));
    const line = page.locator('.krow').first().locator('.kb');
    await expect(line).toHaveText('3 pages · 14 sections · 79 photos (13 photos stayed behind), plus 2 services · 1 FAQ · voice and colors');
    await page.getByRole('button', { name: 'Update from Maple & Main Realty' }).click();
    await page.locator('[data-refresh="k1"]').click();
    await expect(line).toContainText('80 photos (2 photos stayed behind)');
    await expect(page.locator('.dds-toast')).toContainText(`Updated “Realty — three pages” from Maple & Main Realty. A template keeps the first ${MAX_LAYOUT_MEDIA} photos and files, so 2 stayed behind. Not kept: a line of the voice (it has a phone number, an email or an address in it).`);
  });

  // builder item 1238: one saved before whole copies holds part of the look, until it is made again once
  test('a template saved before templates kept the whole look says so, until Update', async ({ page }) => {
    const old = [{ ...KITS[0], older: true }, { ...KITS[1], older: true }, { ...KITS[0], id: 'k4', name: 'Gone site', from_name: '', older: true }, { ...KITS[0], id: 'k5', name: 'New one' }];
    await openTemplates(page, old);
    await page.route(/\/functions\/v1\/presence\/agency\/kits\/k1\/refresh$/, (route: Route) => route.fulfill(json({ data: { id: 'k1', name: KITS[0].name, summary: KITS[0].summary, sites: 0 } })));
    const rows = page.locator('.krow'), said = (i: number) => rows.nth(i).locator('.kold');
    await expect(said(0)).toHaveText('Saved before templates kept a site’s whole look and voice. Press Update from Maple & Main Realty once, and it holds all of them.');
    const rest = ' kept a site’s whole look and voice, so a new site gets only part of them.';
    await expect(said(1)).toHaveText('Saved before starter kits' + rest);
    await expect(said(2)).toHaveText('Saved before templates' + rest);
    await expect(said(3)).toHaveCount(0);
    await page.getByRole('button', { name: 'Update from Maple & Main Realty' }).first().click();
    await page.locator('[data-refresh="k1"]').click();
    await expect(page.locator('.dds-toast')).toContainText('Updated “Realty — three pages” from Maple & Main Realty.');
    await expect(said(0)).toHaveCount(0);
    await expect(said(1)).toHaveCount(1);
    // somebody who can only look has no Update to press
    await openTemplates(page, old, { can_manage: false });
    await expect(said(0)).toHaveText('Saved before templates' + rest);
    // on a phone it stays inside its row
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  // builder item 634, seen live on Dec 6: for the 4 seconds Update asks again, the template's name
  // squeezed to one letter a line. The row keeps its layout now: the buttons wrap in their own room.
  test('while Update asks again, the row keeps its layout: the name keeps its width and its one line', async ({ page }) => {
    await openTemplates(page, [{ ...KITS[0], id: 'k7', name: 'Template proof, safe to delete', from_name: 'Greenway Landscaping', sites: 1 }, KITS[1]]);
    const name = page.locator('.krow[data-kit="k7"] .kn b');
    await expect(name).toBeVisible();
    const before = await name.boundingBox();
    await page.getByRole('button', { name: 'Update from Greenway Landscaping' }).click();
    await expect(page.locator('[data-refresh="k7"]')).toHaveText('Update from Greenway Landscaping as it is now? Press again');
    const during = await name.boundingBox();
    expect(during!.height).toBeLessThanOrEqual(before!.height + 1);
    expect(during!.width).toBeGreaterThanOrEqual(before!.width - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('Send changes: each site and change; nothing goes until ticked; a site’s own change is shown and asks twice', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const t = await openWithSend(page);
    await page.getByRole('button', { name: 'Send changes to 2 sites' }).click();
    const dlg = page.locator('#sendDlg');
    await expect(dlg.locator('#sendHead')).toHaveText('Send changes from “Plumbers”');
    await expect(dlg.locator('.sdsite h4')).toHaveText(['Ridge Plumbing Co', 'Hill Drains', 'Oak Pipes']);
    await expect(dlg.locator('.sdsite').nth(2)).toContainText('Nothing to send: it matches the template, or what differs is its own.');
    // the gone one is said, never offered
    await expect(dlg.locator('[data-kind="gone"]')).toContainText('The template no longer has it. This site keeps its copy.');
    await expect(dlg.locator('[data-kind="gone"] input')).toHaveCount(0);
    // a site's own change shows beside the template's
    const theirs = dlg.locator('[data-kind="theirs"]');
    await expect(theirs.locator('.sdpair')).toContainText('On this site now');
    await expect(theirs.locator('.sdpair')).toContainText('Ask Hill Drains for a price: 2 questions');
    await expect(theirs.locator('.sdwhy').first()).toHaveText('Changed on this site too. Ticking it replaces theirs with the template’s.');
    // builder item 1205: a part with a phone number in it says so before it is ticked, to a screen reader too
    const REACH = 'It has a phone number, an email or an address in it. Check that it’s right for this site before you send it.';
    await expect(theirs.getByRole('checkbox')).toHaveAccessibleDescription(`Changed on this site too. Ticking it replaces theirs with the template’s. ${REACH}`);
    await expect(theirs.getByText(REACH)).toBeVisible();
    await expect(dlg.getByText(REACH)).toHaveCount(1);
    await expect(dlg.locator('#sendGo')).toBeDisabled();
    await expect(dlg.locator('#sendCount')).toHaveText('Nothing ticked yet');
    // "every one still as it came" never ticks a site's own change
    await dlg.locator('#sendClean').click();
    await expect(dlg.locator('[data-kind="update"] input')).toBeChecked();
    await expect(theirs.locator('input')).not.toBeChecked();
    await expect(dlg.locator('#sendGo')).toHaveText('Send 1 change');
    await theirs.locator('input').check();
    await expect(dlg.locator('#sendCount')).toHaveText('2 ticked, 1 replaces a site’s own');
    await dlg.locator('#sendGo').click();
    await expect(dlg.locator('#sendGo')).toHaveText('Replace one site’s own change? Press again');
    expect(t.sends).toHaveLength(0);
    await dlg.locator('#sendGo').click();
    await expect(dlg.locator('[data-kind="update"] .sdres')).toHaveText('Sent. It goes live with this site’s next publish.');
    await expect(theirs.locator('.sdres')).toHaveText('Not sent: this site changed it after you looked. Press Look again to see it.');
    expect(t.sends).toHaveLength(1);
    expect(t.sends[0]).toEqual({ path: '/agency/kits/k1/send', body: { changes: [{ site_id: 's-ridge', key: 'form:#quote', seen: 'p1' }, { site_id: 's-hill', key: 'form:#quote', seen: 'p3' }] } });
    await seen(dlg.locator('#sendSaid'), 'Sent 1 change. 1 wasn’t: each says why.');
    // the next tick is a new round: the last one's words go
    await theirs.locator('input').uncheck();
    await expect(dlg.locator('#sendSaid')).toBeEmpty();
    await expect(dlg.locator('[data-kind="update"] input')).toHaveCount(0);   // sent: nothing left to tick
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(page.getByRole('button', { name: 'Send changes to 2 sites' })).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('a sent part whose place on the publish list didn’t save says so, under the part itself', async ({ page }) => {
    await openWithSend(page, { data: { sent: 1, refused: 0, results: [{ site_id: 's-ridge', key: 'form:#quote', ok: true, label: 'x', unlisted: true }] } });
    await page.getByRole('button', { name: 'Send changes to 2 sites' }).click();
    await page.locator('#sendClean').click();
    await page.locator('#sendGo').click();
    await seen(page.locator('#sendDlg [data-kind="update"] .sdres'), 'Sent. It goes live with this site’s next publish. It has a phone number, an email or an address in it, and publishing won’t ask about it, so check it on this site now.');
    await seen(page.locator('#sendSaid'), 'Sent 1 change. 1 needs a look: it says why.');
  });

  // The shared message at the foot of the page lies behind an open window, so nobody could read any of these there
  test('a Send that fails, or whose answer is lost, says so in the window; closed meanwhile, on the page', async ({ page }) => {
    await openWithSend(page);
    let answer: (r: Route) => Promise<void> = (r) => r.fulfill(json({ error: 'not_found', message: 'Not one of your templates.' }, 404));
    await page.route(/\/agency\/kits\/k1\/send$/, (r) => answer(r));
    await page.getByRole('button', { name: 'Send changes to 2 sites' }).click();
    const said = page.locator('#sendSaid'), go = page.locator('#sendGo');
    await page.locator('#sendClean').click();
    await go.click();
    await seen(said, 'Not one of your templates.');
    await expect(go).toHaveText('Send 1 change');
    // builder item 1237: a server that knows that nothing went says so, and is believed
    answer = (r) => r.fulfill(json({ error: 'read_failed', nothing: true, message: 'We couldn’t read that template just now, so nothing was sent. Try again in a moment.' }, 502));
    await go.click();
    await seen(said, 'We couldn’t read that template just now, so nothing was sent. Try again in a moment.');
    answer = (r) => r.abort();
    await go.click();
    await seen(said, 'We lost the connection, so we can’t tell what was sent. Press Look again before sending again.');
    await page.locator('#sendAgain').click();
    await expect(said).toBeEmpty();
    // closed while it is on its way: the answer is said on the page, by the site's name
    let let_go = () => {};
    const wait = new Promise<void>((r) => { let_go = r; });
    answer = async (r) => { await wait; await r.fulfill(json({ data: { sent: 1, refused: 0, results: [{ site_id: 's-ridge', key: 'form:#quote', ok: true, unlisted: true }] } })); };
    await page.locator('#sendClean').click();
    await go.click();
    await expect(go).toHaveText('Sending…');
    await page.locator('#sendX').click();
    let_go();
    await expect(page.locator('.dds-toast .t')).toHaveText('Sent 1 change. What went to Ridge Plumbing Co has a phone number, an email or an address in it, and publishing won’t ask about it, so check it there now.');
    await expect(page.locator('#sendDlg')).toBeHidden();   // nothing lies over it
  });

  // Sites are sent to one after the other: only an answer that says so means that nothing went
  test('an answer that breaks off or comes from a server that stopped never says nothing was sent', async ({ page }) => {
    await openWithSend(page);
    let answer: Parameters<Route['fulfill']>[0];
    await page.route(/\/agency\/kits\/k1\/send$/, (r) => r.fulfill(answer));
    await page.getByRole('button', { name: 'Send changes to 2 sites' }).click();
    for (answer of [{ status: 200, contentType: 'application/json', body: '{"data":{"sent":2,"ref' }, json({ error: 'read_failed', message: 'We couldn’t load everything we needed just now, so we stopped there. Please try again in a moment.' }, 502), ...STOPPED]) {
      await page.locator('#sendAgain').click();
      await page.locator('#sendClean').click();
      await expect(page.locator('#sendSaid')).toBeEmpty();
      await page.locator('#sendGo').click();
      await seen(page.locator('#sendSaid'), 'We lost the connection, so we can’t tell what was sent. Press Look again before sending again.');
    }
  });

  test('a Send whose window was closed and opened for another template is said there, by its name and the sites’', async ({ page }) => {
    await openTemplates(page, [T, { ...T, id: 'k2', name: 'Bakers' }]);
    let let_go = () => {};
    const wait = new Promise<void>((r) => { let_go = r; });
    await page.route(/\/agency\/kits\/k[12]\/(changes|send)$/, async (r) => {
      if (r.request().method() === 'GET') return r.fulfill(json(CHANGES));
      await wait;
      return r.fulfill(json({ data: { sent: 1, refused: 1, results: [{ site_id: 's-ridge', key: 'form:#quote', ok: true, unlisted: true }, { site_id: 's-hill', key: 'form:#quote', ok: false, why: 'changed' }] } }));
    });
    await page.locator('[data-send="k1"]').click();
    await page.locator('#sendClean').click();
    await page.locator('#sendGo').click();
    await page.locator('#sendX').click();
    await page.locator('[data-send="k2"]').click();
    await expect(page.locator('#sendClean')).toBeEnabled();
    let_go();
    await seen(page.locator('#sendSaid'), '“Plumbers”: Sent 1 change. 1 to Hill Drains wasn’t. What went to Ridge Plumbing Co has a phone number, an email or an address in it, and publishing won’t ask about it, so check it there now.');
    await expect(page.locator('#sendBody .sdres')).toHaveCount(0);   // none of it is under this template's own parts
  });

  test('opened anew and sent again: the answer to the first Send leaves the second one on its way', async ({ page }) => {
    await openTemplates(page, [T]);
    const go: Array<() => void> = [];
    await page.route(/\/agency\/kits\/k1\/(changes|send)$/, async (r) => {
      if (r.request().method() === 'GET') return r.fulfill(json(CHANGES));
      const first = !go.length;
      await new Promise<void>((done) => { go.push(done); });
      return r.fulfill(json({ data: { sent: first ? 1 : 0, refused: first ? 0 : 1, results: [{ site_id: 's-ridge', key: 'form:#quote', ok: first, why: first ? undefined : 'changed' }] } }));
    });
    for (const n of [1, 2]) {
      await page.locator('[data-send="k1"]').click();
      await expect(page.locator('#sendClean')).toBeEnabled();
      await page.locator('#sendClean').click();
      await page.locator('#sendGo').click();
      await expect.poll(() => go.length).toBe(n);
      if (n === 1) await page.locator('#sendX').click();
    }
    go[0]();
    await expect(page.locator('#sendSaid')).toHaveText('Sent 1 change.');
    await expect(page.locator('#sendGo')).toHaveText('Sending…');
    await expect(page.locator('#sendGo')).toBeDisabled();
    go[1]();
    await expect(page.locator('#sendSaid')).toHaveText('Nothing was sent: each says why.');
    await expect(page.locator('#sendGo')).toHaveText('Send');
  });

  // builder item 1237: a list that couldn't look up the sites made from a template still leads to them
  test('the sites made from it couldn’t be read: Send changes is there, and looks again', async ({ page }) => {
    await openTemplates(page, [{ ...T, sites: null }, { ...T, id: 'k9', name: 'None yet', sites: 0 }]);
    await page.route(/\/agency\/kits\/k1\/changes$/, (r) => r.fulfill(json(CHANGES)));
    await expect(page.locator('[data-send]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Send changes to its sites' }).click();
    await expect(page.locator('#sendBody h4')).toHaveText(['Ridge Plumbing Co', 'Hill Drains', 'Oak Pipes']);
  });

  test('no site made from it: no Send button; a starter kit has neither', async ({ page }) => {
    await openTemplates(page, [{ ...T, sites: 0 }, KITS[1]]);
    await expect(page.locator('[data-send]')).toHaveCount(0);
    await expect(page.locator('[data-refresh]')).toHaveCount(1);
    await expect(page.locator('.krow').nth(1).locator('[data-refresh], [data-send]')).toHaveCount(0);
  });

  test('phone width: the review fits, with no sideways scroll, and its buttons are a full-size tap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openWithSend(page);
    await page.getByRole('button', { name: 'Send changes to 2 sites' }).click();
    await expect(page.locator('#sendDlg .sdsite')).toHaveCount(3);
    const fits = await page.locator('#sendDlg').evaluate((d) => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().width <= window.innerWidth);
    expect(fits).toBe(true);
    const go = await page.locator('#sendGo').boundingBox();
    expect(go && go.height >= 44).toBe(true);
  });
});
