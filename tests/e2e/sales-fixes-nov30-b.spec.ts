import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, onAsk, ALL_FEATURES, STUDIO_LEVEL_NAV } from './helpers/app';
import { pinClock } from './helpers/clock';

// Sales items from the full hands-on test of Nov 30 2026, the rest of the fix-first ones:
//   268  adding a person whose email is already saved says whose it is, and offers Open them,
//        Add these details to them, or Use another email (Contacts and Add a customer)
//   269  an agreement drafted while they choose says so; after they accept, an older draft is Out of date
//   270  the agreement's Effective date is the studio's day (the deal read names its zone)
//   271  a merge labels Keep and Set aside with Swap; the one set aside is in Recently deleted, with Restore
//   273  the client's page reads the proposal's own headline, never the deal's title
// Every name, address and number is made up.

type Body = Record<string, any>;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const STUDIO_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/agency.html', attention_count: 0, nav: STUDIO_LEVEL_NAV, plan_key: 'presence', upsell: null, scope: null,
} };
const ERIC = { id: 'ct-268', name: 'Eric Test', email: 'eric.test@example.com', phone: '', phone2: '', company: '', job_title: '', tags: ['client'], updated_at: '2026-11-01T00:00:00Z' };

// ── 268 on Contacts ──
async function contactsWorld(page: Page) {
  const posts: Body[] = [];
  await installApp(page, { api: { '/portal/context': STUDIO_CTX } });
  await page.route(/\/functions\/v1\/presence\/sales\/contacts(\?.*)?$/, (route: Route) => {
    const r = route.request();
    if (r.method() !== 'POST') return route.fulfill(json({ data: [ERIC], total: 1, limit: 100, offset: 0 }));
    const b = r.postDataJSON(); posts.push(b);
    if (b.same_email === 'ask') return route.fulfill(json({ error: 'email_taken', match: ERIC, message: 'This email belongs to Eric Test.' }, 409));
    if (b.same_email === 'add') return route.fulfill(json({ data: { ...ERIC, phone: b.phone, company: b.company }, deduped: true, added: ['phone', 'company', 'tags'], kept: ['name'] }));
    return route.fulfill(json({ data: { id: 'new-1', ...b } }, 201));
  });
  await page.route(/\/functions\/v1\/presence\/sales\/contacts\/ct-268$/, (route: Route) => route.fulfill(json({ data: { contact: { ...ERIC, address: {}, found_via: '', custom: {} }, deals: [], timeline: [], custom_fields: [] } })));
  await page.goto('/contacts.html');
  await page.locator('#new').click();
  const dlg = page.locator('#newDlg');
  await dlg.locator('#c-name').fill('Proposal Tester');
  await dlg.locator('#c-email').fill('eric.test@example.com');
  await dlg.locator('#c-phone').fill('(818) 555-0170');
  await dlg.locator('#c-company').fill('Tester Co');
  await dlg.locator('#c-add').click();
  return { posts, dlg, same: page.locator('#dupeDlg') };
}

test.describe('268: an email someone already has is said out loud, never quietly folded in', () => {
  test('Contacts: it names whose email it is; Add these details to them says what went on and what stayed', async ({ page }) => {
    const { posts, same } = await contactsWorld(page);
    await expect(same).toBeVisible();
    await expect(same.locator('h3')).toHaveText('This email belongs to Eric Test');
    await expect(same).toContainText('eric.test@example.com is saved on Eric Test.');
    await expect(same.getByRole('button', { name: 'Add as new anyway' })).toHaveCount(0);
    expect(posts[0]).toMatchObject({ name: 'Proposal Tester', email: 'eric.test@example.com', same_email: 'ask' });
    await same.getByRole('button', { name: 'Add these details to them' }).click();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1]).toMatchObject({ name: 'Proposal Tester', email: 'eric.test@example.com', phone: '(818) 555-0170', company: 'Tester Co', same_email: 'add' });
    const t = page.locator('.dds-toast').filter({ hasText: 'Added to Eric Test' });
    await expect(t).toHaveText(/Added to Eric Test: the phone, company and tags\. Their own name stayed\./);
    await expect(t).not.toHaveClass(/err/);
    await expect(page.locator('#newDlg')).toBeHidden();
  });

  test('Contacts: Use another email goes back with everything typed, in the email box', async ({ page }) => {
    const { posts, dlg, same } = await contactsWorld(page);
    await same.getByRole('button', { name: 'Use another email' }).click();
    await expect(same).toBeHidden();
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('#c-email')).toBeFocused();
    await expect(dlg.locator('#c-name')).toHaveValue('Proposal Tester');
    await expect(dlg.locator('#c-phone')).toHaveValue('(818) 555-0170');
    await expect(dlg.locator('#c-company')).toHaveValue('Tester Co');
    expect(posts).toHaveLength(1);
  });

  test('Contacts: Open carries their name, and opens them', async ({ page }) => {
    const { posts, same } = await contactsWorld(page);
    await same.getByRole('button', { name: 'Open Eric Test' }).click();
    await page.waitForURL(/\/crm\.html\?contact=ct-268&tab=details/);   // their own record, as the button says
    expect(posts).toHaveLength(1);
  });

  // ── 268 on Add a customer ──
  async function customerWorld(page: Page, answer?: Body) {
    const saves: Body[] = [], posts: Body[] = [];
    await installApp(page, { api: {
      '/studio/customers': { data: [] },
      'POST /sales/customers': (b: Body) => { saves.push(b); return answer || { data: { client_id: 'abababab-0000-4000-8000-000000000268', mode: 'save', saved: true } }; },
      'POST /sales/contacts': (b: Body) => { posts.push(b); return { data: { ...ERIC, phone: b.phone }, deduped: true, added: ['phone', 'company'].filter((k) => (k === 'phone' ? b.phone : b.company)), kept: ['name'] }; },
    } });
    return { saves, posts };
  }
  test('Add a customer: the same email offers Open them, Add these details or Use another email, never Add as new', async ({ page }) => {
    const { saves, posts } = await customerWorld(page);
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/people/check'), (route: Route) => route.fulfill(json({ data: { matches: [{ id: ERIC.id, name: 'Eric Test', email: ERIC.email, reasons: ['same email'], score: 1 }] } })));
    await page.goto('/customers.html');
    await page.locator('#addCust').click();
    await page.locator('#cu-name').fill('Proposal Tester');
    await page.locator('#cu-biz').fill('Tester Co');
    await page.locator('#cu-email').fill(ERIC.email);   // builder item 484: one box, an email or a phone
    await page.locator('#cu-submit').click();
    const same = page.locator('#cust-same');
    await expect(same.locator('h3')).toHaveText('This email belongs to Eric Test');
    await expect(same.getByRole('button', { name: 'Add as new anyway' })).toHaveCount(0);
    await expect(same.getByRole('link', { name: 'Open Eric Test' })).toHaveAttribute('href', `/crm.html?contact=${ERIC.id}`);
    // Use another email: back, with what was typed, in the email box
    await same.getByRole('button', { name: 'Use another email' }).click();
    await expect(page.locator('#cu-email')).toBeFocused();
    await expect(page.locator('#cu-biz')).toHaveValue('Tester Co');
    await page.locator('#cu-submit').click();
    await same.getByRole('button', { name: 'Add these details to them' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toMatchObject({ email: ERIC.email, name: 'Proposal Tester', company: 'Tester Co', same_email: 'add' });
    expect(posts[0].phone).toBeUndefined();
    const done = page.locator('#cust-done');
    await expect(done.locator('h3')).toHaveText('Added to Eric Test');
    await expect(done).toContainText('Added to Eric Test: the business name. Their own name stayed.');
    await expect(done.getByRole('link', { name: 'Open Eric Test' })).toHaveAttribute('href', `/crm.html?contact=${ERIC.id}`);
    expect(saves).toEqual([]);   // no customer was made from another customer's email
  });

  test('Add a customer: if the server says the email is another customer’s, the box names them and so does Open', async ({ page }) => {
    await customerWorld(page, { data: { mode: 'save', connected: true, created: false, client_id: 'abababab-0000-4000-8000-000000000268', name: 'Eric Test' } });
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/people/check'), (route: Route) => route.fulfill(json({ data: { matches: [] } })));
    await page.goto('/customers.html');
    await page.locator('#addCust').click();
    await page.locator('#cu-name').fill('Proposal Tester');
    await page.locator('#cu-email').fill(ERIC.email);
    await page.locator('#cu-submit').click();
    const done = page.locator('#cust-done');
    await expect(done.locator('h3')).toHaveText('This email belongs to Eric Test');
    await expect(done).toContainText('Eric Test is already your customer, so nothing new was made');
    await expect(done.getByRole('link', { name: 'Open Eric Test' })).toBeVisible();
    await expect(done.getByRole('link', { name: 'Open their profile' })).toHaveCount(0);
  });
});

// ── 269 on the deal page ──
const DEAL = '26926926-9269-4269-8269-269269269269';
const PROP = '26926926-1111-4111-8111-269269269269', CON = '26926926-3333-4333-8333-269269269269';
const SAM = { id: 'ct-269', name: 'Sam Lee', email: 'sam@example.org', phone: '', company: 'Juniper Floral', notes: '' };
const CHOICE_PAGE = { v: 1, design: 'photo', cover: { title: 'A new site for Juniper Floral' }, sections: [{ id: 's1', kind: 'price', title: '', body: '', who: '', live_by: '', items: [] }],
  price: { lines: [], addons: [], packages: [
    { id: 'p1', name: 'Starter', blurb: '', cents: 240000, points: [], badge: '', starts: false },
    { id: 'p2', name: 'Standard', blurb: '', cents: 380000, points: [], badge: '', starts: true },
    { id: 'p3', name: 'Full', blurb: '', cents: 560000, points: [], badge: '', starts: false },
  ] } };
const pageProposal = (over: Body = {}) => ({ id: PROP, title: 'A new site for Juniper Floral', status: 'sent', version: 1, sent_at: '2026-11-30T06:44:50Z', decided_at: null, expires_at: '2099-01-01T00:00:00Z', line_items: [{ label: 'Standard', qty: 1, unit_cents: 380000 }], subtotal_cents: 380000, total_cents: 380000, page: CHOICE_PAGE, ...over });
const draftAgreement = (over: Body = {}) => ({ id: CON, title: 'Service agreement', body: 'We build the site for $3,800.', status: 'draft', signer_name: '', signed_at: null, version: 1, terms_snapshot: {}, created_at: '2026-11-30T06:46:00Z', ...over });
function deal269(over: Body = {}) {
  const deal = { id: DEAL, title: 'Juniper Floral site', stage: 'proposal', expected_value_cents: 480000, expected_close: null, next_step: null, next_step_at: null, notes: '', contact_id: SAM.id, converted_client_id: null, retainer: null, lost_reason: '' };
  return {
    '/sales/deals': { data: [{ ...deal, source: 'manual', updated_at: '2026-11-30T06:50:00Z' }] },
    [`/sales/deals/${DEAL}`]: { data: { deal, contact: SAM, proposals: [], contracts: [], events: [], invoices: [], last_contacted_at: null, timeline: [], estimates: [], recurring: [], deposit_next: null, ...over } },
    [`/sales/deals/${DEAL}/tasks`]: { data: [] },
    '/sales/summary': { data: { total: 1, open: { count: 1, value_cents: 480000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [] } },
    '/sales/contacts': { data: [{ ...SAM, updated_at: '2026-11-30T06:50:00Z' }] },
    '/sales/templates': { data: [] }, '/sales/services': { data: [] },
    '/sales/receivables': { data: { items: [], total_cents: 0 } },
    '/identity': { data: { business_name: 'Example Studio' } },
  };
}

test.describe('269: an agreement drafted while they choose says so, and never offers a Send the server refuses', () => {
  test('while they choose: the card says they choose first, offers no agreement, and the draft waits', async ({ page }) => {
    await installApp(page, { api: deal269({ proposals: [pageProposal()], contracts: [draftAgreement({ waits: { error: 'choose_first', message: 'They choose first.' } })] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator('#conWait')).toHaveText('They choose first. You’ll draft the agreement after they accept, priced from what they chose.');
    await expect(page.locator('#addCon')).toBeHidden();
    await expect(page.locator(`[data-send-contract="${CON}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-con-wait="${CON}"]`)).toHaveText('Written before they chose, so it waits. You’ll make it again after they accept.');
  });

  test('after they accept: an older draft reads Out of date, and Make it again removes it and opens a new one', async ({ page }) => {
    const deletes: string[] = [];
    const accepted = pageProposal({ status: 'accepted', decided_at: '2026-11-30T06:49:35Z', line_items: [{ label: 'Full', qty: 1, unit_cents: 560000 }], total_cents: 560000 });
    let contracts: Body[] = [draftAgreement({ waits: { error: 'agreement_before_choice', message: 'This agreement was written before they chose.' } })];
    const api = deal269({ proposals: [accepted] }) as Body;
    api[`/sales/deals/${DEAL}`] = () => (deal269({ proposals: [accepted], contracts }) as Body)[`/sales/deals/${DEAL}`];   // read afresh after the delete
    await installApp(page, { api: { ...api, [`DELETE /sales/contracts/${CON}`]: () => { deletes.push(CON); contracts = []; return { data: { ok: true } }; } } });
    await onAsk(page, () => true);
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    const row = page.locator('.lr', { has: page.locator(`[data-remake-con="${CON}"]`) });
    await expect(row).toContainText('Out of date: make it again from their choice');
    await expect(page.locator(`[data-send-contract="${CON}"]`)).toHaveCount(0);
    await page.locator(`[data-remake-con="${CON}"]`).click();
    await expect.poll(() => deletes).toEqual([CON]);
    await expect(page.locator('#conForm textarea')).toBeVisible();
    await expect(page.locator('#conWait')).toHaveCount(0);
  });

  test('a server from before the rule: the page works it out from the dates, the same way', async ({ page }) => {
    const accepted = pageProposal({ status: 'accepted', decided_at: '2026-11-30T06:49:35Z' });
    await installApp(page, { api: deal269({ proposals: [accepted], contracts: [draftAgreement(), draftAgreement({ id: '26926926-4444-4444-8444-269269269269', created_at: '2026-11-30T07:10:00Z' })] }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    await expect(page.locator(`[data-remake-con="${CON}"]`)).toBeVisible();
    await expect(page.locator('[data-send-contract="26926926-4444-4444-8444-269269269269"]')).toBeVisible();   // written after they chose: it goes as it is
  });
});

// ── 270 on the deal page: the agreement's Effective date is the studio's day ──
test.describe('270: an agreement is dated on the studio’s day, not London’s', () => {
  const late = '2026-11-30T06:30:00Z';   // 10:30 PM on Nov 29 in Burbank
  const agreementBody = async (page: Page) => {
    await page.locator('#addCon').click();
    const body = page.locator('#conForm textarea');
    await expect.poll(async () => (await body.inputValue()).length, { timeout: 7000 }).toBeGreaterThan(10000);
    return body.inputValue();
  };
  test('the studio in Burbank, at 10:30 PM on Nov 29: November 29', async ({ page }) => {
    await pinClock(page, late);
    const api = deal269({ studio_tz: 'America/Los_Angeles' }) as Body;
    await installApp(page, { api });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    expect(await agreementBody(page)).toContain('Effective date: November 29, 2026');
  });
  test('a studio in New York at the same moment: November 30', async ({ page }) => {
    await pinClock(page, late);
    await installApp(page, { api: deal269({ studio_tz: 'America/New_York' }) });
    await page.goto(`/pipeline.html?deal=${DEAL}&dtab=billing`);
    expect(await agreementBody(page)).toContain('Effective date: November 30, 2026');
  });
});

// ── 271: a merge says which one stays, and the one set aside can be found again ──
test.describe('271: a merge says which contact is kept, and the one set aside is in Recently deleted', () => {
  const KEEPER = { id: 'ct-keep', name: 'Merge Keeper', email: 'keeper@example.com', phone: '(818) 555-0101', phone2: '', company: '', job_title: '', address: '', found_via: '', tags: [] };
  const KEEPR = { id: 'ct-keepr', name: 'Merge Keepr', email: '', phone: '818-555-0101', phone2: '', company: 'Keepr Co', job_title: '', address: '', found_via: '', tags: [] };
  const dry = (keep: Body, other: Body) => ({ data: { dry_run: true, keep, other, result: {}, moves: { history: 1 }, partial: false } });
  test('the two sides read Keep and Set aside, and Swap keeps the other one', async ({ page }) => {
    const people = [{ ...KEEPER, updated_at: '2026-11-30T06:20:00Z', possible_duplicate_of: { id: KEEPR.id, name: KEEPR.name, why: 'same phone number' } }, { ...KEEPR, updated_at: '2026-11-30T06:19:00Z', possible_duplicate_of: { id: KEEPER.id, name: KEEPER.name, why: 'same phone number' } }];
    await installApp(page, { api: { '/portal/context': STUDIO_CTX, '/sales/contacts': { data: people, total: 2 } } });
    const asked: string[] = [];
    await page.route(/\/functions\/v1\/presence\/sales\/contacts\/ct-keepr?\/merge$/, (route: Route) => {
      const keepId = new URL(route.request().url()).pathname.split('/').slice(-2)[0];
      asked.push(keepId);
      return route.fulfill(json(keepId === KEEPER.id ? dry(KEEPER, KEEPR) : dry(KEEPR, KEEPER)));
    });
    await page.goto('/contacts.html');
    if ((page.viewportSize()?.width || 0) <= 760) await page.locator('#dispCards').click().catch(() => {});
    await page.locator(`[data-merge="${KEEPER.id}"]`).first().click();
    const dlg = page.locator('#mergeDlg');
    await expect(dlg.locator('#mgKeepL')).toHaveText('Keep');
    await expect(dlg.locator('#mgAwayL')).toHaveText('Set aside');
    await expect(dlg.locator('.mh').nth(0)).toContainText('Merge Keeper');
    await expect(dlg.locator('.mh').nth(1)).toContainText('Merge Keepr');
    await expect(dlg).toContainText('Merge Keepr is set aside for 30 days.');
    await dlg.getByRole('button', { name: 'Swap: keep Merge Keepr instead' }).click();
    await expect.poll(() => asked).toEqual([KEEPER.id, KEEPR.id]);
    await expect(dlg.locator('.mh').nth(0)).toContainText('Merge Keepr');
    await expect(dlg.locator('.mh').nth(1)).toContainText('Merge Keeper');
    await expect(dlg).toContainText('Merge Keeper is set aside for 30 days.');
    await expect(dlg.getByRole('button', { name: 'Swap: keep Merge Keeper instead' })).toBeFocused();
  });

  test('Recently deleted lists the one set aside, says into whom, and Restore undoes the merge', async ({ page }) => {
    const unmerges: string[] = [];
    await installApp(page, { api: {
      '/portal/context': STUDIO_CTX,
      '/sales/deleted': { data: { days: 30, customers: [], deals: [], contacts: [], todos: [], logs: [], merged: [{ id: KEEPR.id, name: 'Merge Keepr', email: '', company: 'Keepr Co', deleted_at: '2026-11-30T06:21:00Z', into_id: KEEPER.id, into_name: 'Merge Keeper' }], partial: [] } },
      [`POST /sales/contacts/${KEEPR.id}/unmerge`]: () => { unmerges.push(KEEPR.id); return { data: { unmerged: true, id: KEEPR.id, name: 'Merge Keepr' } }; },
    } });
    await page.goto('/recently-deleted.html');
    const row = page.locator(`[data-row="contact:${KEEPR.id}"]`);
    await expect(row).toContainText('Merge Keepr');
    await expect(row).toContainText('set aside when merged into Merge Keeper');
    await expect(page.locator('[data-show="contact"] .n')).toHaveText('1');
    await row.getByRole('button', { name: 'Restore Merge Keepr' }).click();
    await expect.poll(() => unmerges).toEqual([KEEPR.id]);
    await expect(page.locator('.dds-toast').filter({ hasText: 'Merge Keepr is back in Contacts, on their own again, with what moved to Merge Keeper.' })).toBeVisible();
    await expect(row).toHaveCount(0);
  });
});

// ── 273: the client reads the proposal's own headline, never the deal's title ──
test.describe('273: the client’s page never shows the deal’s own title', () => {
  const TOKEN = 'Zmxvdw.abc273';
  const AGREEMENT = { id: 'k-273', title: 'Service agreement', body: 'A deposit is due at signing.', content_hash: 'h273', status: 'sent', signed_at: null, signer_name: null };
  const serveFlow = (page: Page, data: Body) => page.route('**/functions/v1/presence/**', (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (route.request().method() === 'GET' && path.startsWith('/sales/p/')) return route.fulfill(json({ data: { kind: 'flow', brand: { name: 'Test Studio', accent: '#5b3fa0' }, deal: { id: 'd-273', title: 'Smith, cheap' }, deposit: null, ...data } }));
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  test('after they accept a page proposal, the agreement step reads its headline', async ({ page }) => {
    const accepted = { id: 'p-273', title: 'A new website for Tester Co', status: 'accepted', currency: 'usd', terms: '', line_items: [{ label: 'Full site', qty: 1, unit_cents: 560000 }], page: { ...CHOICE_PAGE, cover: { title: 'A new website for Tester Co' }, chosen: { package: 'p3', addons: [], at: '2026-11-30T06:49:35Z' } } };
    await serveFlow(page, { proposal: accepted, contract: AGREEMENT });
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('h1')).toHaveText('Agreement · A new website for Tester Co');
    await expect(page.locator('body')).not.toContainText('Smith, cheap');
  });
  test('a plain proposal with no title of its own says whose proposal it is', async ({ page }) => {
    const plain = { id: 'p-274', title: 'Proposal', status: 'sent', expired: false, currency: 'usd', terms: '', line_items: [{ label: 'Website', qty: 1, unit_cents: 120000 }] };
    await serveFlow(page, { proposal: plain, contract: { id: 'k-273', title: 'Service agreement', status: 'sent', locked: true } });
    await page.goto(`/sign.html?t=${TOKEN}`);
    await expect(page.locator('h1')).toHaveText('Your proposal from Test Studio');
    await expect(page.locator('body')).not.toContainText('Smith, cheap');
  });
});
