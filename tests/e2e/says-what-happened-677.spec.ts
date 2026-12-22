import { test, expect, type Page } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES, settled } from './helpers/app';
import { pinClock } from './helpers/clock';

// ── Builder 677 (review Dec 13): four places that said something was done without looking ──
// F254 Ask for access said "It waits here" when the note of it hadn't saved.
// F250 Settings said "Your sign-in page has its picture" over the message that it hadn't saved.
// F221 Make an image said "Discarded." without looking at the answer.
// F220 a question on Connections that never arrived was answered "I don't have anything measured on that yet",
//      and so was every other one: the page read a field the server never sends.
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const context = (over: Record<string, unknown>) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, scope: null, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'agency', upsell: null, ...over } });

test.describe('Builder 677 (F254): Ask for access, when the note of it didn’t save', () => {
  const asked = (asks: number) => ({ domain: 'brightbakery.example', status: 'asked', company: 'Namecheap', invite: 'hello@studio.example', to: 'owner@brightbakery.example', asked_at: '2026-11-10T10:00:00Z', last_asked_at: '2026-11-10T10:00:00Z', asks, asked_by: 'eric@studio.example' });
  const ROW = { domain: 'brightbakery.example', site_id: 's1', name: 'Bright Bakery', own: false, status: 'partly', status_words: 'Waiting on records', tone: 'warn', days_left: 200, provider: 'Namecheap', expires_at: '2027-06-19T00:00:00Z', checked_at: '2026-11-15T12:00:00Z', record: 'ok', padlock_until: null, checks: [], dns_host: '', lock: true, warnings: [], registered_at: null, renews: 'unknown', renews_confirmed_at: null };
  const VIEW = { to: 'owner@brightbakery.example', to_name: 'Bright Bakery', studio: 'Davis Digital Studio', subject: 'Give Davis Digital Studio access to brightbakery.example’s records', text: 'Hello,', steps: ['Sign in to Namecheap.'], company: 'Namecheap', called: 'Share Access', exact: true, caveat: '', studio_note: 'Needs a Namecheap account.', asks: 'email', sign_in: 'https://ap.www.namecheap.com/', invite_ok: true };

  async function sheet(page: Page, before: ReturnType<typeof asked> | null) {
    await pinClock(page, '2026-11-15T18:00:00Z');
    let sent = 0;
    await installApp(page, { api: { '/portal/context': context({ nav: STUDIO_LEVEL_NAV }), '/agency/domains': { data: { domains: [{ ...ROW, access: before ? { status: 'asked', since: before.asked_at } : null }], builtin: [] }, partial: false } } });
    await page.route(/\/functions\/v1\/presence\/agency\/domains\/[^/]+(\/access)?$/, (route) => {
      if (route.request().method() === 'GET') return route.fulfill(json({ data: { ...ROW, dns_host_full: '', statuses: ['active'], records: [], all_checks: [], history: [], forwards: [], mail: { words: '' },
        where: { registrar: 'Namecheap', dns_host: '', records_at: { company: 'Namecheap', sign_in: 'https://ap.www.namecheap.com/', path: 'Domain List' }, renew_at: null },
        notes: { account: '', renews: 'unknown', renews_confirmed_at: null, note: '', updated_by: null, updated_at: null }, access: before, access_companies: ['Namecheap', 'Another company'], access_invite: 'hello@studio.example', can_manage: true } }));
      if (route.request().postDataJSON()?.preview) return route.fulfill(json({ data: VIEW }));
      sent++;
      return route.fulfill(json({ data: { ...VIEW, noted: false } }));   // the email went, the note didn't save
    });
    await page.goto('/domains.html');
    await page.locator('tr[data-domain="brightbakery.example"] [data-detail]').click();
    await page.locator('#dpanel .dp-acc [data-acc="ask"]').click();
    await page.locator('dialog#accDlg[open]').getByRole('button', { name: 'Send to owner@brightbakery.example' }).click();
    await expect(page.locator('dialog#accDlg[open]')).toHaveCount(0);
    expect(sent).toBe(1);
  }
  const WORDS = 'Sent to owner@brightbakery.example. The note of it didn’t save, so this page doesn’t show it. There’s no need to send it again.';

  test('a first ask: the page says it went and wasn’t noted, never that it waits here', async ({ page }) => {
    await sheet(page, null);
    await expect(page.locator('#dpMsg')).toHaveText(WORDS);
    await expect(page.locator('#dpanel .dp-acc [data-acc="ask"]')).toBeFocused();   // the keyboard is on the card, not lost with the sheet
    // two lines of it, so it starts under the heading like the rest, not against the panel's edge
    expect(await page.evaluate(() => { const words = document.createRange(); words.selectNodeContents(document.getElementById('dpMsg')!); return words.getBoundingClientRect().left - document.getElementById('dpTitle')!.getBoundingClientRect().left; })).toBeCloseTo(0, 0);
  });
  test('asked again: the earlier ask stays on the page', async ({ page }) => {
    await sheet(page, asked(1));
    await expect(page.locator('#dpMsg')).toHaveText(WORDS);
    await expect(page.locator('#dpanel .dp-acc h3')).toHaveText('Waiting for access');
    await expect(page.locator('tr[data-domain="brightbakery.example"] .acc')).toHaveText('Access: asked Nov 10');
  });
});

/** Every message the page has shown, in order: one that came and went was still said. */
const listen = (page: Page) => page.addInitScript(() => {
  const all: string[] = (window as any).__heard = [];
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n instanceof HTMLElement && n.classList.contains('dds-toast')) all.push(n.querySelector('.t')?.textContent || ''); }))).observe(document, { childList: true, subtree: true });
});
const NO_CONNECTION = 'We couldn’t reach Studio OS. Check your connection and try again.';   // the app's one line for it (shell-kit.js)
const heard = (page: Page) => page.evaluate(() => (window as any).__heard as string[]);

test.describe('Builder 677 (F250): the sign-in page’s picture', () => {
  const PIC = { id: '44444444-4444-4444-8444-444444444444', alt_text: 'The shop front', thumb: 'https://pictures.example/t.jpg', width: 1200, height: 800 };
  const PORTAL = { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' }, look: { cover_media_id: null, heading_font: 'fraunces' }, clients: [], parts: [], cards: [], welcome_max: 500, can_edit: true };
  async function settings(page: Page, files: 'read' | 'fault') {
    const save = { ok: false };
    await listen(page);
    await installApp(page, { api: { '/portal/context': context({}), '/agency/portal': { data: PORTAL }, '/agency/portal/overview': { data: { address: 'https://app.example/portal.html?studio=x', slug: '', counts: {}, clients: [], setup: [], can_edit: true } }, '/media': { data: [PIC] }, '/brand/studio': { data: { name: 'Marlow & Co', cover_url: 'https://pictures.example/cover.jpg' } } } });
    await page.route('https://pictures.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.alloc(0) }));
    if (files === 'fault') await page.route((u) => /\/presence\/media$/.test(u.pathname), (r) => r.fulfill(json({ error: 'read_failed' }, 502)));
    await page.route('**/functions/v1/presence/agency/portal', (r) => {
      if (r.request().method() !== 'PUT') return r.fallback();
      return save.ok ? r.fulfill(json({ data: { ...PORTAL, look: r.request().postDataJSON().look } })) : r.fulfill(json({ error: 'write_failed' }, 502));
    });
    await page.goto('/settings.html#portalParts');
    await expect(page.locator('#portalLookRow')).toBeVisible();
    return save;
  }
  test('a picture that didn’t save is never "Your sign-in page has its picture"', async ({ page }) => {
    const save = await settings(page, 'read');
    await page.locator('#portalCoverPick').click();
    await page.locator('[data-cover]').click();
    await expect.poll(() => heard(page)).toContain('That didn’t save. It’s as it was.');
    await settled(page);   // the untrue one came right after it, over it
    expect(await heard(page)).toEqual(['That didn’t save. It’s as it was.']);
    save.ok = true;
    await page.locator('#portalCoverPick').click();
    await page.locator('[data-cover]').click();
    await expect.poll(() => heard(page)).toContain('Your sign-in page has its picture.');
  });
  test('Files that couldn’t be read are not "No photos in your Files yet"', async ({ page }) => {
    await settings(page, 'fault');
    await page.locator('#portalCoverPick').click();
    await expect(page.locator('#portalCoverGrid')).toHaveText('Your Files wouldn’t load just now. Close this and try again.');
  });
});

test.describe('Builder 677 (F221): Discard on Make an image', () => {
  const IMG = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="30"><rect width="80" height="30" fill="#b9471f"/></svg>');
  const PLAN = { id: 'p9', kind: 'hero', title: 'Patio', summary: 'Two takes on the patio.', status: 'proposed', variations: [{ id: 'a', preview_url: IMG }, { id: 'b', preview_url: IMG }] };
  const KINDS = { data: { available: true, kinds: [{ kind: 'hero', label: 'Page banner', purpose: 'The wide image across the top of a page.', width: 1600, height: 900, aspect: '16:9' }] } };

  test('it says "Discarded." only when it was; Approve says Files, where it went', async ({ page }) => {
    let out: 'dropped' | 'fault' | '' = 'dropped';
    await listen(page);
    await installApp(page, { api: { '/visual/kinds': KINDS, '/visual/plans': { data: [] } } });
    await page.route('**/functions/v1/presence/visual/generate', (r) => r.fulfill(json({ data: PLAN })));
    await page.route('**/functions/v1/presence/visual/plans/p9/decide', (r) => {
      if (out === 'dropped') return r.abort('connectionreset');
      if (out === 'fault') return r.fulfill(json({ error: 'server_error' }, 500));
      return r.fulfill(json({ data: { status: r.request().postDataJSON().decision === 'approve' ? 'stored' : 'abandoned' } }));
    });
    await page.goto('/visual-studio.html');
    const make = async () => { await page.locator('[data-kind="hero"]').click(); await page.locator('#subject').fill('The patio at golden hour.'); await page.locator('#go').click(); await expect(page.locator('#options .opt')).toHaveCount(2); };
    const discard = async () => { await page.locator('[data-discard]').click(); await page.locator('dialog[open]').getByRole('button', { name: 'Discard' }).click(); };
    await make();
    await discard();
    await expect.poll(() => heard(page)).toContain(NO_CONNECTION);
    await expect(page.locator('#options .opt')).toHaveCount(2);
    out = 'fault';
    await discard();
    await expect.poll(() => heard(page)).toContain('That didn’t go through, so your options are still here. Try again.');
    expect(await heard(page)).not.toContain('Discarded.');
    await expect(page.locator('#options .opt')).toHaveCount(2);
    out = '';
    await discard();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Discarded.' })).toBeVisible();
    await expect(page.locator('#options')).toHaveCount(0);
    await make();
    await page.locator('#options .opt').first().getByRole('button', { name: 'Approve' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Saved to your Files.' })).toBeVisible();
  });
});

test.describe('Builder 677 (F220): a question about connecting', () => {
  const NOTHING = 'I don’t have anything measured on that yet';
  const LISTING = { key: 'google_business_profile', label: 'your Google listing', purpose: 'How often people find you on Google.', reads: ['calls and visits'], approval: 'You approve access on Google.', availability: 'Read-only', connection: { status: 'disconnected', health: 'unknown', last_sync_at: null, connected_at: null, reason: '' }, data: null };
  async function ask(page: Page, says: { answer: 'answered' | 'dropped' | 'fault' }) {
    let asked = 0, letGo: () => void = () => {};
    const held = new Promise<void>((done) => { letGo = done; });
    await installApp(page, { api: { '/connections': { data: { note: '', groups: { 'Being found': [LISTING] } } } } });   // the question box comes with the services
    await page.route('**/functions/v1/presence/concierge/ask', async (r) => {
      asked++; await held;
      if (says.answer === 'dropped') return r.abort('connectionreset');
      if (says.answer === 'fault') return r.fulfill(json({ error: 'server_error' }, 500));
      return r.fulfill(json({ data: { verb: 'explain', answer: 'Your Google listing brings most of your calls.', topic: null, actions: [], grounded: true, low_confidence: false, sources: [], source_labels: ['Your Google listing'] } }));   // the fields routes/concierge.ts sends
    });
    await page.goto('/connections.html');
    await page.locator('#cq').fill('Why would I connect my Google listing?');
    return { letGo: () => letGo(), count: () => asked };
  }

  test('one that never arrived, or met a fault, says so, and the question stays to send again', async ({ page }) => {
    const says: { answer: 'answered' | 'dropped' | 'fault' } = { answer: 'dropped' };
    const q = await ask(page, says); q.letGo();
    await page.locator('#cask').click();
    await expect(page.locator('#cans')).toHaveText(NO_CONNECTION);
    await expect(page.locator('#cq')).toHaveValue('Why would I connect my Google listing?');
    says.answer = 'fault';
    await page.locator('#cask').click();
    await expect.poll(q.count).toBe(2);
    await expect(page.locator('#cask')).toHaveText('Ask');
    await expect(page.locator('#cans')).toHaveText('That didn’t send. Try again.');
    await expect(page.locator('#cans')).not.toContainText(NOTHING);
  });
  test('one that was answered shows the answer, and Enter while it is on its way sends no second one', async ({ page }) => {
    const q = await ask(page, { answer: 'answered' });
    await page.locator('#cq').press('Enter');
    await expect(page.locator('#cans')).toHaveText('Thinking about your presence…');
    await page.locator('#cq').press('Enter');
    await page.locator('#cq').press('Enter');
    q.letGo();
    await expect(page.locator('#cans')).toHaveText('Your Google listing brings most of your calls.');
    expect(q.count()).toBe(1);
  });
});
