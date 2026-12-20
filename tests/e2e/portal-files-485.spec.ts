import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, spyRequestBodies, sentBodies } from './helpers/app';

// Builder item 485 (Dec 6 2026): sending files.
//  · Help no longer sends a new client to a Documents tab they don't have: the project and the
//    paperclip in Messages.
//  · The project page takes several files at once; the ones that can't go are named before
//    anything is sent; the rest go to the one project, each under its own name.
//  · Spreadsheets (Excel, Numbers, CSV), slides (PowerPoint, Keynote), Pages, RTF and GIF go;
//    a CSV Windows calls an Excel file goes as a CSV, a .pages with no type as Pages.
//  · How far a big file has got shows on the button and a bar; storage refusing a file for its
//    size says so in plain words.

const PID = '11111111-1111-4111-8111-111111111111';
const STUDIO = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: 'cccccccc-3333-4333-8333-cccccccccccc', cover_url: null, font: 'fraunces' };
const CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true,
  is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0,
  nav: [], studio: STUDIO, client_first_name: 'Pat', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } },
} };
const PROJECT = { id: PID, name: 'Juniper Floral website', status: 'active', target_date: null };
const bundle = { data: { project: PROJECT, milestones: [], tasks: [], events: [], surveys: [], progress: { total: 0, done: 0, pct: 0 }, deliverables: [], approvals: [] } };
const API = {
  '/portal/context': CTX,
  '/portal/feed': { data: { role: 'business_owner', moments: [], notices: [], pending_approvals: [], last_published: null } },
  '/client/notifications': { data: [], unread_count: 0 },
  '/client/projects': { data: [PROJECT] },
  [`/client/projects/${PID}`]: bundle,
  [`/client/projects/${PID}/messages`]: { data: [] },
  [`/client/projects/${PID}/report`]: { data: { summary: null } },
  '/client/documents': { data: { documents: [] } },
  '/client/billing': { data: { invoices: [] } },
  '/client/reports': { data: { reports: [] } },
  '/client/support': { data: [] },
  '/client/faq': { data: { html: '', faq: { items: [] } } },
  '/client/kit': { data: null },
  '/client/portal-pages': { data: { pages: [], links: [] } },
  '/client/website-stats': { data: { published: false, month: null, search: null } },
  '/portal/members': { data: [] },
  '/auth/backup-codes': { data: { remaining: 0, total: 0, created_at: null } },
};
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The three-step upload, answered here: what the page asked for, in order. `put` decides each PUT. */
async function uploads(page: Page, put: (r: Route, n: number) => unknown = (r) => r.fulfill({ status: 200, body: '' })) {
  const asked: Array<{ mime: string; title: string; bytes: number }> = [];
  let puts = 0, recorded = 0;
  await page.route('**/functions/v1/presence/client/projects/*/upload-url', (route) => {
    const b = route.request().postDataJSON(); asked.push(b);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { media_id: 'm' + asked.length, upload_url: `https://storage.example/up/${asked.length}` } }) });
  });
  await page.route('https://storage.example/**', (route) => { puts++; return put(route, puts); });
  await page.route('**/functions/v1/presence/client/projects/*/uploads', (route) => { recorded++; return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'nd' + recorded } }) }); });
  return { asked, puts: () => puts, recorded: () => recorded };
}
async function projectPage(page: Page) {
  await page.goto('/client.html');
  await page.locator(`[data-proj="${PID}"]`).first().click();
  await expect(page.locator('#ffile')).toHaveCount(1);
}

test.describe('item 485 — sending files', () => {
  test('the project page takes several files at once: the ones that can’t go are named, the rest go, each under its own name', async ({ page }) => {
    await installApp(page, { api: API });
    await spyRequestBodies(page);
    let release: (() => void) | null = null;
    const up = await uploads(page, async (r, n) => { if (n === 1) await new Promise<void>((res) => { release = res; }); return r.fulfill({ status: 200, body: '' }); });
    await projectPage(page);
    await expect(page.locator('#ffile')).toHaveAttribute('multiple', '');
    await page.locator('#ffile').setInputFiles([
      { name: 'Shopfront.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('jpg-bytes') },
      { name: 'Menu prices.xlsx', mimeType: XLSX, buffer: Buffer.from('xlsx-bytes') },
      { name: 'setup.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') },
    ]);
    await expect(page.locator('#fsend .fsel')).toHaveText('2 files');
    await expect(page.locator('#fsend .fmany li')).toHaveText(['Shopfront.jpg', 'Menu prices.xlsx']);
    await expect(page.locator('#fsend .fbad')).toContainText('setup.exe can’t go: That kind of file can’t be sent here.');
    await expect(page.locator('#fgo')).toHaveText('Send 2 files to your studio');
    expect(up.asked).toEqual([]);   // nothing is sent before they press Send
    await page.locator('#fgo').click();
    // while the first one goes up: which one, and the bar
    await expect(page.locator('#fgo')).toHaveText(/^Sending 1 of 2…/);
    await expect(page.locator('#fprogress')).toBeVisible();
    await expect.poll(() => release !== null).toBe(true);
    release!();
    await expect(page.locator('#toast')).toContainText('2 files sent to your studio ✓');
    expect(up.asked.map((a) => [a.mime, a.title])).toEqual([['image/jpeg', 'Shopfront.jpg'], [XLSX, 'Menu prices.xlsx']]);
    expect(up.recorded()).toBe(2);
    const sent = (await sentBodies(page)).filter((b) => b.method === 'PUT');
    expect(sent.map((b) => b.body.toString())).toEqual(['jpg-bytes', 'xlsx-bytes']);   // the bytes are the picked files', through the progress-aware upload
  });

  test('one file shows how far it has got, and storage refusing it for its size says so', async ({ page }) => {
    await installApp(page, { api: API });
    await uploads(page, (r) => r.fulfill({ status: 413, contentType: 'application/json', body: JSON.stringify({ statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' }) }));
    await projectPage(page);
    await page.locator('#ffile').setInputFiles([{ name: 'Walkthrough.mov', mimeType: 'video/quicktime', buffer: Buffer.from('ftyp-mov') }]);
    await expect(page.locator('#ftitle')).toHaveValue('Walkthrough.mov');
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('That file is too big for your studio’s storage just now. Send a smaller copy, or share a link to it in Messages.');
    await expect(page.locator('#fgo')).toHaveText('Send to your studio');   // ready to try again
    await expect(page.locator('#fprogress')).toBeHidden();
  });

  test('spreadsheets, slides, Pages, RTF and GIF go, each as its own kind, whatever the browser calls it', async ({ page }) => {
    await installApp(page, { api: API });
    const up = await uploads(page);
    await projectPage(page);
    const accept = (await page.locator('#ffile').getAttribute('accept')) || '';
    for (const e of ['.xlsx', '.xls', '.csv', '.numbers', '.pptx', '.ppt', '.key', '.pages', '.rtf', '.gif']) expect(accept.split(',')).toContain(e);
    await page.locator('#ffile').setInputFiles([
      { name: 'Prices.csv', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('Dish,Price') },   // Windows with Excel calls a .csv this
      { name: 'Story.pages', mimeType: '', buffer: Buffer.from('PK') },                                   // a Mac hands Pages over with no type
      { name: 'Letter.rtf', mimeType: 'text/rtf', buffer: Buffer.from('{\\rtf1}') },
      { name: 'Pitch.key', mimeType: '', buffer: Buffer.from('PK') },
      { name: 'Logo.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') },
    ]);
    await expect(page.locator('#fsend .fsel')).toHaveText('5 files');
    await expect(page.locator('#fsend .fbad')).toHaveCount(0);
    await page.locator('#fgo').click();
    await expect(page.locator('#toast')).toContainText('5 files sent to your studio ✓');
    expect(up.asked.map((a) => a.mime)).toEqual(['text/csv', 'application/vnd.apple.pages', 'application/rtf', 'application/vnd.apple.keynote', 'image/gif']);
  });

  test('Ask sends them to Home’s Send a file, their project and the paperclip, never a Documents tab they may not have', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/client.html');
    await page.locator('#tabnav [data-tab="ask"]').click();
    const answer = page.locator('#main').getByText('On Home, press Send a file. Or open your project and press Choose a file, or press the paperclip in Messages. You can pick several files at once.', { exact: false });
    await expect(answer).toHaveCount(1);
    await expect(page.locator('#main')).not.toContainText('Open Documents and press Send a file');
    await expect(page.locator('#main')).toContainText('spreadsheets (Excel, Numbers or CSV)');
  });
});
