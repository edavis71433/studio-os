import { test, expect, Route, Page } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, settled } from './helpers/app';

// Builder item 550: the records screen. For a domain whose records the studio runs, the Domain &
// email sheet lists every record and adds, changes and removes them (routes/dns_records.ts, its
// shapes here). An email record and the website's own ask first, in plain words. A domain kept at
// its own domain company keeps the short words, with no screen. Fixtures from domain-sheet.spec.ts.
const PRESENCE_API = {
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
  '/media': { data: [] }, '/settings': { data: {} }, '/health': { data: {} }, '/notes': { data: [] },
  // GET /changes returns an OBJECT (routes/room.ts handleChanges) — renderRecent
  // reads data.changes.length, so an array-shaped fixture throws in the page.
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'e2e-draft-hash' } },
  '/moments': { data: [] },
  // routes newer page code calls on boot / #design — real shapes from the routes:
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: ['accent', 'accent_soft', 'accent_dark', 'soft', 'ink', 'bg', 'radius', 'font_display', 'font_body', 'spacing_scale', 'font_scale'], can_edit_css: false, updated_at: null, updated_by: null } },
  '/schedule': { data: { scheduled: [] } },
  '/content-library': { data: [] },
};
const ctx = (features: string[]) => ({ data: {
  site_role: 'business_owner', edition: 'presence', edition_key: features.includes('business_moments') ? 'studio_os' : 'cms_only',
  edition_name: features.includes('business_moments') ? 'Studio OS' : 'CMS', edition_features: features,
  is_agency: false, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'],
  landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} });


const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const FOUNDATIONS = (records: unknown[] = []) => ({ data: {
  domain: { name: 'bistro.example', sentence: 'Your address is bistro.example.' },
  dns: { record_count: records.length, records, sentence: records.length ? `${records.length} records answer for bistro.example right now.` : 'Nothing to read yet.' },
  ssl: { state: 'pending', sentence: 'The security certificate is being arranged.' },
  email: { has_mail: false, spf: false, dmarc: false, sentence: 'No email runs on this domain — nothing to protect.' },
  hosting: { managed: true, sentence: 'Hosted here.' },
} });
const BASE = { ...PRESENCE_API, '/portal/context': ctx(ALL_FEATURES), '/foundations': FOUNDATIONS(), '/foundations/plans': { data: [] }, '/launch': { data: { launched: false, sentence: 'Getting there.', items: [] } } };
const ATTACHED = { data: { custom_domain: 'bistro.example', health: 'ok', message: '', netlify_subdomain: 'bistro.netlify.app',
  dns: { ok: true, expected_apex_ip: ['75.2.60.5'], expected_cname: 'presence-s1.sites.studio.example' }, ssl: { state: 'issued' } } };
const RECORDS = [
  { type: 'A', name: 'bistro.example', value: '75.2.60.5', ttl: 3600, plain: 'Points bistro.example at your website’s server.', guarded: 'site' },
  { type: 'CNAME', name: 'www.bistro.example', value: 'presence-s1.sites.studio.example', ttl: 3600, plain: 'Makes www.bistro.example follow presence-s1.sites.studio.example.', guarded: 'site' },
  { type: 'MX', name: 'bistro.example', value: 'mx1.mail.example', priority: 10, ttl: 3600, plain: 'Tells the internet where email for bistro.example should be delivered.', guarded: 'mx' },
];
const WORDS = FOUNDATIONS(RECORDS.map((r) => ({ type: r.type, name: r.name, value: r.value, plain: r.plain })));

async function openSheet(page: Page, runs: boolean, answer: Record<string, unknown> = {}) {
  const sent: Array<Record<string, unknown>> = [];
  await installApp(page, { api: { ...BASE, '/foundations': WORDS, '/foundations/domain': ATTACHED } });
  await page.route(/\/functions\/v1\/presence\/foundations\/records$/, (route: Route) => {
    if (route.request().method() === 'GET') return route.fulfill(json(runs ? { data: { runs: true, domain: 'bistro.example', records: RECORDS } } : { data: { runs: false, why: 'not_here', domain: 'bistro.example' } }));
    const b = route.request().postDataJSON(); sent.push(b);
    if (b.action === 'remove' && b.record?.type === 'MX' && b.confirm !== true) return route.fulfill(json({ error: 'confirm', guarded: 'mx', message: 'This record delivers the domain’s email. Changed wrongly, email stops arriving.' }, 409));
    return route.fulfill(json({ data: { ok: true, action: b.action, ...answer } }));
  });
  await page.goto('/presence.html#domain');
  return sent;
}

test.describe('the records screen (builder item 550)', () => {
  test('a domain the studio runs: every record, each with Change and Remove, in place of the short words', async ({ page }) => {
    await openSheet(page, true);
    const screen = page.locator('[data-records-screen="on"]');
    await expect(screen).toContainText('You run bistro.example’s records here.');
    await expect(screen.locator('.recs-row')).toHaveCount(3);
    await expect(screen.locator('.recs-row').nth(1)).toContainText('CNAME www → presence-s1.sites.studio.example');
    await expect(screen.locator('.recs-row').nth(2)).toContainText('MX @ → 10 mx1.mail.example');
    await expect(page.locator('[data-record-words]')).toHaveCount(0);   // the short words gave way
    await expect(screen.getByRole('button', { name: 'Remove the MX record for @' })).toBeVisible();
    await settled(page);
  });

  test('removing the email record asks first, saying what stops, and goes ahead on the second press', async ({ page }) => {
    const sent = await openSheet(page, true);
    const screen = page.locator('[data-records-screen="on"]');
    await screen.getByRole('button', { name: 'Remove the MX record for @' }).click();
    await expect(screen.locator('.recs-ask')).toContainText('This record delivers the domain’s email. Changed wrongly, email stops arriving. Go ahead?');
    await screen.getByRole('button', { name: 'Yes, go ahead' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[0]).toEqual({ action: 'remove', record: { type: 'MX', name: '@', value: 'mx1.mail.example', priority: 10, ttl: 3600 } });
    expect(sent[1]).toEqual({ action: 'remove', record: { type: 'MX', name: '@', value: 'mx1.mail.example', priority: 10, ttl: 3600 }, confirm: true });
    await expect(page.locator('.dds-toast', { hasText: 'Removed.' })).toBeVisible();
    await settled(page);   // the sheet reads itself again after a change; those reads finish here
  });

  test('adding a record, and changing one picked from the list', async ({ page }) => {
    const sent = await openSheet(page, true);
    const screen = page.locator('[data-records-screen="on"]');
    const form = screen.getByRole('form', { name: 'Add a record' });
    await form.getByLabel('Kind of record').selectOption('TXT');
    await form.getByLabel('Value').fill('google-site-verification=abc123');
    await form.getByRole('button', { name: 'Add the record' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ action: 'add', record: { type: 'TXT', name: '@', value: 'google-site-verification=abc123' } });
    await screen.getByRole('button', { name: 'Change the CNAME record for www' }).click();
    await expect(form.getByLabel('Value')).toHaveValue('presence-s1.sites.studio.example');
    await form.getByLabel('Value').fill('other.host.example');
    await form.getByRole('button', { name: 'Save the change' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual({ action: 'change', was: { type: 'CNAME', name: 'www', value: 'presence-s1.sites.studio.example', ttl: 3600 }, record: { type: 'CNAME', name: 'www', value: 'other.host.example' } });
    await settled(page);
  });

  // Builder item 677 (finding F22): the change is live, but our own list of the domain's records couldn't be read or saved
  test('a change that is live but isn’t on our own list says so, and isn’t called plain “Added.”', async ({ page }) => {
    const said = 'Added, and it’s live. But we couldn’t save it to our list of this domain’s records. Add it again in a few minutes to put it there.';
    const sent = await openSheet(page, true, { noted: false, message: said });
    const form = page.locator('[data-records-screen="on"]').getByRole('form', { name: 'Add a record' });
    await form.getByLabel('Kind of record').selectOption('TXT');
    await form.getByLabel('Value').fill('google-site-verification=abc123');
    await form.getByRole('button', { name: 'Add the record' }).click();
    const toast = page.locator('.dds-toast .t');
    await expect(toast).toHaveText([said]);
    await expect(page.locator('.dds-toast.err')).toHaveCount(1);   // "!", and it stays up longer
    expect(sent.length).toBe(1);
    await settled(page);
  });

  test('a domain being connected points www at the site’s name on the studio’s domain, and says ALIAS can carry the root', async ({ page }) => {
    const H = 'presence-s1.sites.studio.example';
    const pending = { data: { ...ATTACHED.data, health: 'dns_pending', dns: { ok: false, expected_apex_ip: ['75.2.60.5'], expected_cname: H, hosting_name: H },
      records: [{ type: 'A', host: '@', name: 'bistro.example', value: '75.2.60.5' }, { type: 'CNAME', host: 'www', name: 'www.bistro.example', value: H }] } };
    await installApp(page, { api: { ...BASE, '/foundations': WORDS, '/foundations/domain': pending, '/foundations/records': { data: { runs: false, why: 'off', domain: 'bistro.example' } } } });
    await page.goto('/presence.html#domain');
    await expect(page.locator('.dnsrec[data-rec="CNAME www"]')).toContainText(H);
    await expect(page.locator('[data-step="alias"]')).toHaveText(`If your domain company offers an ALIAS or ANAME record, use one for @ with the value ${H} in place of the A record. Then a move of hosting needs nothing from you.`);
    await settled(page);
  });

  test('a domain kept at its own domain company keeps the short words, with no screen', async ({ page }) => {
    await openSheet(page, false);
    await expect(page.locator('[data-record-words]')).toBeVisible();
    await expect(page.locator('[data-records-screen]')).toHaveCount(0);
    await settled(page);
  });

  test('Download everything I own says when the survey answers couldn’t be read, never "all in there" (review of builder 863)', async ({ page }) => {
    for (const [answers, said] of [[null, /the answers to “How did it go\?” couldn’t be read just now/], [[], /all in there/]] as const) {
      await installApp(page, { api: { ...BASE, '/foundations': WORDS, '/foundations/domain': ATTACHED, '/foundations/records': { data: { runs: false, why: 'not_here', domain: 'bistro.example' } }, '/export': { data: { format: 'studio-os-export/1', project_survey_answers: answers } } } });
      await page.goto('/presence.html#domain');
      await page.reload();
      await page.getByRole('button', { name: 'Download everything I own' }).click();
      await expect(page.getByText(said).first()).toBeVisible();
    }
  });
});
