import { test, expect, Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { settled } from './helpers/app';
import { headerAction } from './helpers/page-header';

// DAM-1 / Architecture v1.0 + SS1 (standards sweep) — the DAM presents as
// "Files" and wears the one page header (builder item 165) with ↻ refresh, a
// persisted Table ⇄ Grid toggle (customers.html .tscroll table), server ?q=
// search behind a REQ_SEQ stale-response guard, and honest per-read states.
const NOW = new Date().toISOString();
const LOGO = { id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', name: 'Logo', kind: 'image', mime: 'image/png', in_use: true, favorite: false, alt_text: 'Company logo', tags: [], collection: 'Brand', brand: true, asset_status: 'approved', state: 'live', bytes: 40000, created_at: NOW };
const CONTRACT = { id: 'cccccccc-3333-4333-8333-cccccccccccc', name: 'Contract', kind: 'document', mime: 'application/pdf', in_use: false, favorite: false, alt_text: 'Contract', tags: [], collection: '', asset_status: 'approved', state: 'approved', bytes: 120000, created_at: '2026-06-01T00:00:00Z',
  // the REAL production shape: client_delivery.ts stamps the media row's metadata
  // (client_upload + the human note) and /assets' present() surfaces the explicit
  // top-level boolean (isClientUpload) — this mock certifies that true contract
  client_upload: true, metadata: { client_upload: true, note: 'Uploaded by the client.' } };

// Files-by-client fixtures: /assets emits client_id/client_name/project_id for a
// file that was DELIVERED on a project linked to a customer (the deliverables →
// service_links → clients join, all on the agency site). LOGO carries none — it
// is the studio's own brand mark.
const RIVERA = { id: 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee', name: 'Kitchen rough-in', kind: 'image', mime: 'image/jpeg', in_use: false, favorite: false, alt_text: 'Kitchen rough-in', tags: [], collection: '', asset_status: 'approved', state: 'approved', bytes: 220000, created_at: '2026-07-01T00:00:00Z',
  client_id: 'c1111111-1111-4111-8111-c11111111111', client_name: 'Rivera Builders', project_id: 'p1111111-1111-4111-8111-p11111111111' };
const POOLE = { id: 'ffffffff-6666-4666-8666-ffffffffffff', name: 'Waiting room', kind: 'image', mime: 'image/jpeg', in_use: false, favorite: false, alt_text: 'Waiting room', tags: [], collection: '', asset_status: 'approved', state: 'approved', bytes: 90000, created_at: '2026-07-02T00:00:00Z',
  client_id: 'c2222222-2222-4222-8222-c22222222222', client_name: 'Poole Dental', project_id: 'p2222222-2222-4222-8222-p22222222222' };
const RIVERA2 = { ...RIVERA, id: 'eeeeeeee-5555-4555-8555-eeeeeeee0002', name: 'Site survey', created_at: '2026-07-03T00:00:00Z' };
const byClientApi = (extra: Record<string, unknown> = {}) => ({
  '/assets/collections': { data: [] },
  '/assets/health': { data: { findings: [] } },
  '/assets': { data: { assets: [LOGO, CONTRACT, RIVERA, RIVERA2, POOLE], total: 5, shown: 5, live_count: 1, policy: 'immediate' }, ...extra },
});

const filesApi = {
  // an upload is given its file's name, answered as routes/assets.ts answers it (builder item 212)
  'PATCH /assets': (sent: Record<string, unknown>) => ({ data: { ok: true, asset: { id: 'uploaded', kind: 'image', state: 'approved', ...sent } } }),
  '/assets/collections': { data: [{ name: 'Brand', count: 1 }] },
  '/assets/health': { data: { findings: [] } },
  '/assets': { data: { assets: [LOGO, CONTRACT], total: 3, shown: 2, live_count: 1, policy: 'immediate' } },
  // the detail read (longest-prefix beats '/assets') — the slide-over's shape
  ['/assets/' + LOGO.id]: { data: { asset: LOGO, usage: [], versions: { has_history: false }, summary: { headline: 'Used as your logo.' } } },
};

// The display default is viewport-driven (small → grid); pin the table BEFORE
// page scripts run so table tests behave the same across all three projects.
// (set only when absent — addInitScript reruns on every navigation, and the
// persistence test needs the user's own toggle choice to survive the reload)
const pinTable = (page: Page) =>
  page.addInitScript(() => { try { if (!localStorage.getItem('dds-display:files')) localStorage.setItem('dds-display:files', 'table'); } catch { /* denied */ } });
const pinGrid = (page: Page) =>
  page.addInitScript(() => { try { localStorage.setItem('dds-display:files', 'grid'); } catch { /* denied */ } });

const LIST_RE = /\/functions\/v1\/presence\/assets(\?|$)/;   // the list read ONLY (not /collections, /health, /:id)
const ok = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('Files (the DAM, customer-facing)', () => {
  test('mounts under the shell with the one page header — zero console errors on boot', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    await expect(page.locator('#dds-shell .dds-nav')).toContainText('Files');
    await expect(page.getByRole('heading', { level: 1, name: 'Files' })).toBeVisible();
    await expect(page.locator('#phLine')).toContainText('2 files · Updated just now');
    const dots = page.locator('header.dds-ph .dds-ph-dots');   // on a phone ↻ waits behind ⋯
    if (await dots.isVisible()) await dots.click();
    await expect(page.locator('#refreshBtn')).toBeVisible();
    if (await dots.isVisible()) await page.keyboard.press('Escape');
    // bold redesign: the kinds sit in one row beside the search (#filters), folders and clients in the strip (.rail)
    await expect(page.locator('#filters')).toContainText('All files');
    await expect(page.locator('#filters')).toContainText('Documents');
    await expect(page.locator('#root')).toContainText('Logo');
    expect(errors).toEqual([]);
  });

  test('speaks Files language — no DAM/asset/media jargon on the page', async ({ page }) => {
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');
    const body = await page.locator('body').innerText();
    expect(body).not.toMatch(/\bDAM\b/);
    expect(body).not.toMatch(/asset library/i);
  });

  test('forwards the scope header (SC-1) on its data calls', async ({ page }) => {
    const CLIENT = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
    let sentScope = '';
    await installApp(page, { api: filesApi });
    await page.route(LIST_RE, (route) => {
      sentScope = route.request().headers()['x-dds-scope-site'] || '';
      return route.fulfill(ok(filesApi['/assets']));
    });
    await page.goto(`/files.html?client=${CLIENT}`);
    await expect(page.locator('#root')).toContainText('Logo');
    expect(sentScope).toBe(CLIENT);
  });

  test('rail: counts for the derivable collections + aria-current on the active one', async ({ page }) => {
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    await expect(page.locator('[data-col="all"]')).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[data-col="all"] .n')).toHaveText('2');
    await expect(page.locator('[data-col="photos"] .n')).toHaveText('1');
    await expect(page.locator('[data-col="documents"] .n')).toHaveText('1');
    await expect(page.locator('[data-col="archive"] .n')).toHaveText('1');   // total 3 − 2 listed
    await expect(page.locator('[data-col="stock"] .n')).toHaveCount(0);      // a browse surface — no count
    await page.locator('[data-col="documents"]').click();
    await expect(page.locator('[data-col="documents"]')).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[data-col="all"]')).not.toHaveAttribute('aria-current', 'true');
  });

  test('table view renders name/kind/size/added/where-used/status columns', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    for (const th of ['Name', 'Kind', 'Size', 'Added', 'Where used']) {
      await expect(table.locator('thead')).toContainText(th);
    }
    await expect(table.locator('thead')).not.toContainText('Status');   // no approval step on this plan — see the status tests below
    const logoRow = table.locator('tbody tr', { hasText: 'Logo' });
    await expect(logoRow).toContainText('Photo');
    await expect(logoRow).toContainText('39 KB');
    await expect(logoRow).toContainText('today');
    await expect(logoRow).toContainText('On your site');
    const docRow = table.locator('tbody tr', { hasText: 'Contract' });
    await expect(docRow).toContainText('PDF');
    await expect(docRow).toContainText('117 KB');
    await expect(docRow).toContainText('Not on your site');
  });

  // STATUS was theatre. asset_status is `not null default 'approved'` and NO
  // upload path ever sets it, so every file was born "Approved" with nobody
  // having approved anything — and under the 'immediate' policy (what a solo
  // studio runs on) there is no approval step to have approved it WITH. The chip
  // now only claims something where the claim can be true.
  test('status: under the immediate policy there is no Approved nobody gave — the column stands down', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    await expect(table.locator('tbody tr', { hasText: 'Contract' })).toBeVisible();
    await expect(table.locator('tbody .sbadge')).toHaveCount(0);
    expect(await table.locator('tbody').innerText()).not.toMatch(/Approved/);
    await expect(table.locator('thead')).not.toContainText('Status');
  });

  test('status: where an approval step DOES exist, the chip is real again', async ({ page }) => {
    await pinTable(page);
    const api = { ...filesApi, '/assets': { data: { ...filesApi['/assets'].data, policy: 'required' } } };
    await installApp(page, { api });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    await expect(table.locator('tbody tr', { hasText: 'Logo' }).locator('.sbadge')).toHaveText('Live');
    await expect(table.locator('tbody tr', { hasText: 'Contract' }).locator('.sbadge')).toHaveText('Approved');
  });

  // An archived file is a real move the owner made, so it brings the column back
  // — and the rows around it, whose status is only the default nobody set, read “—”.
  test('status: Archived brings the column back, and its neighbours read “—”, never Approved', async ({ page }) => {
    await pinTable(page);
    const ARCH = { ...CONTRACT, id: 'dddddddd-4444-4444-8444-dddddddddddd', name: 'Old flyer', state: 'archived', asset_status: 'archived' };
    const api = { ...filesApi, '/assets': { data: { ...filesApi['/assets'].data, assets: [LOGO, ARCH] } } };
    await installApp(page, { api });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    await expect(table.locator('thead')).toContainText('Status');
    await expect(table.locator('tbody tr', { hasText: 'Old flyer' }).locator('.sbadge')).toHaveText('Archived');
    await expect(table.locator('tbody tr', { hasText: 'Logo' }).locator('.sdash')).toHaveText('—');
  });

  // ── Nit A: the Grid tile's Pending badge was NOT gated by the same rule as the
  //    table's Status column, so the two surfaces would have contradicted each
  //    other about the same file the moment a 'pending' row existed. ──────────
  test('grid: the Pending badge obeys the SAME honesty rule as the table\'s Status column', async ({ page }) => {
    await pinGrid(page);
    const PEND = { ...LOGO, id: 'dddddddd-4444-4444-8444-dddddddddd01', name: 'New logo', state: 'pending', asset_status: 'pending', in_use: false };
    let policy = 'immediate';
    await installApp(page, { api: filesApi });
    await page.route(LIST_RE, (route) => route.fulfill(ok({ data: { assets: [PEND], total: 1, shown: 1, policy } })));
    await page.goto('/files.html');
    await expect(page.locator('.grid .tile')).toHaveCount(1);
    // no approval step exists under this plan — a "Pending" badge would claim a
    // step nobody can take, exactly what the table refuses to say
    await expect(page.locator('.grid .badge.pend')).toHaveCount(0);
    policy = 'required';
    await page.reload();
    await expect(page.locator('.grid .badge.pend')).toHaveText('Pending');
  });

  // ── Nit B: a sortable column can VANISH (Status when the plan has no approval
  //    step and nothing is archived; Client when no file belongs to one). The
  //    sort used to fall back to Added incidentally, leaving the header with no
  //    arrow at all. Make the revert explicit and total. ──────────────────────
  test('a sort on a column that VANISHES reverts to Added explicitly — header, order and the line all agree', async ({ page }) => {
    await pinTable(page);
    const ARCH = { ...CONTRACT, id: 'dddddddd-4444-4444-8444-dddddddddddd', name: 'Old flyer', state: 'archived', asset_status: 'archived' };
    await installApp(page, { api: filesApi });
    await page.route(LIST_RE, (route) => {
      const q = new URL(route.request().url()).searchParams.get('q') || '';
      // the search drops the only archived file — Status then has nothing to say
      if (q) return route.fulfill(ok({ data: { assets: [LOGO], total: 2, shown: 1, policy: 'immediate' } }));
      return route.fulfill(ok({ data: { assets: [LOGO, ARCH], total: 2, shown: 2, policy: 'immediate' } }));
    });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    await expect(table.locator('thead')).toContainText('Status');
    await table.locator('[data-sort="state"]').click();
    await expect(table.locator('thead th', { hasText: 'Status' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.locator('#phLine')).toContainText('Sorted by Status — ascending');
    await page.locator('#q').fill('logo');
    await expect(table.locator('thead')).not.toContainText('Status');
    // the revert is REAL, not incidental: Added carries the arrow again and the
    // the header's line describes the order the rows are actually in
    await expect(table.locator('thead th', { hasText: 'Added' })).toHaveAttribute('aria-sort', 'descending');
    await expect(page.locator('#phLine')).toContainText('Sorted by Added — descending');
  });

  // WHERE USED reads exactly four website surfaces (logo, share image, service
  // photo, post hero). Project deliverables are not in that graph, so a file a
  // client sent for a live job could only ever read "Not used" — which sounds
  // like "nobody wants this". The label now says what was actually measured.
  test('where used says what it MEASURED — “Not on your site”, never a bare “Not used”', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    await expect(table.locator('tbody tr', { hasText: 'Contract' })).toContainText('Not on your site');
    expect(await table.locator('tbody').innerText()).not.toMatch(/Not used/);
  });

  // ── Files by client — Eric: "files should be able to be organized and
  //    filtered by client … not all just there at once." ──────────────────────
  test('clients rail: lists each client with a count, plus Studio for the studio\'s own files', async ({ page }) => {
    await installApp(page, { api: byClientApi() });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Kitchen rough-in');
    const rail = page.locator('.rail');
    await expect(rail).toContainText('Clients');
    await expect(rail.locator('[data-client="c1111111-1111-4111-8111-c11111111111"] .n')).toHaveText('2');
    await expect(rail.locator('[data-client="c2222222-2222-4222-8222-c22222222222"] .n')).toHaveText('1');
    await expect(rail.locator('[data-client="studio"] .n')).toHaveText('2');   // LOGO + CONTRACT: never delivered on a linked project
    // sorted by count, descending — the busiest client first
    const labels = await rail.locator('[data-client]:not([data-client=""]):not([data-client="studio"]) .ft b').allInnerTexts();
    expect(labels).toEqual(['Rivera Builders', 'Poole Dental']);
  });

  test('clients rail: picking a client filters the table to that client only', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: byClientApi() });
    await page.goto('/files.html');
    const body = page.locator('.tscroll tbody');
    await expect(body.locator('tr')).toHaveCount(5);
    await page.locator('[data-client="c1111111-1111-4111-8111-c11111111111"]').click();
    await expect(body.locator('tr')).toHaveCount(2);
    await expect(body).toContainText('Kitchen rough-in');
    await expect(body).toContainText('Site survey');
    await expect(body).not.toContainText('Waiting room');
    await expect(body).not.toContainText('Logo');
    await expect(page.locator('[data-client="c1111111-1111-4111-8111-c11111111111"]')).toHaveAttribute('aria-current', 'true');
    // and back to everything
    await page.locator('[data-client=""]').click();
    await expect(body.locator('tr')).toHaveCount(5);
  });

  test('clients rail: “Studio” holds the files that were never delivered on a client project', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: byClientApi() });
    await page.goto('/files.html');
    await page.locator('[data-client="studio"]').click();
    const body = page.locator('.tscroll tbody');
    await expect(body.locator('tr')).toHaveCount(2);
    await expect(body).toContainText('Logo');
    await expect(body).toContainText('Contract');
    await expect(body).not.toContainText('Kitchen rough-in');
  });

  test('clients rail: the client filter composes with a collection — it never replaces it', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: byClientApi() });
    await page.goto('/files.html');
    await page.locator('[data-client="c1111111-1111-4111-8111-c11111111111"]').click();
    await page.locator('[data-col="documents"]').click();
    // Rivera's two files are both photos — a Documents ∧ Rivera view is honestly empty
    await expect(page.locator('#root .empty')).toContainText('Nothing here yet.');
    await page.locator('[data-col="photos"]').click();
    await expect(page.locator('.tscroll tbody tr')).toHaveCount(2);
  });

  test('clients rail: absent entirely when no file belongs to a client (no empty scaffolding)', async ({ page }) => {
    await pinTable(page);   // the Client-column half of this needs the table on every viewport
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');
    await expect(page.locator('.rail')).not.toContainText('Clients');
    await expect(page.locator('[data-client]')).toHaveCount(0);
    await expect(page.locator('.tscroll thead')).not.toContainText('Client');
  });

  test('the table gains a sortable Client column once clients exist — “Studio” for the rest', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: byClientApi() });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    await expect(table.locator('thead')).toContainText('Client');
    await expect(table.locator('tbody tr', { hasText: 'Kitchen rough-in' })).toContainText('Rivera Builders');
    await expect(table.locator('tbody tr', { hasText: 'Logo' })).toContainText('Studio');
    await table.locator('[data-sort="client"]').click();
    await expect(table.locator('thead th', { hasText: 'Client' })).toHaveAttribute('aria-sort', 'ascending');
  });

  // ── F1: never call a client's work "Studio" ────────────────────────────────
  // The cell fell back to 'Studio' while the rail fell back to 'A client', so the
  // two surfaces contradicted each other about the SAME file — and "Studio" is a
  // claim of authorship over a client's work. Reachable with no code change at
  // all: a clients.name that is blank or whitespace, a failed client-names hop
  // (every client file then arrives with client_name ''), or more customers than
  // that hop returns. The distinction is client_id, not the name.
  test('a client file whose NAME we don\'t have is still theirs — never "Studio", and the rail agrees', async ({ page }) => {
    await pinTable(page);
    // exactly what a blank clients.name / a failed hop 3 produces: an id, no name
    const NAMELESS = { ...RIVERA, id: 'eeeeeeee-5555-4555-8555-eeeeeeee0003', name: 'Porch framing', client_name: '' };
    const WHITESPACE = { ...POOLE, id: 'ffffffff-6666-4666-8666-ffffffff0002', name: 'Reception desk', client_name: '   ' };
    await installApp(page, { api: { '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } },
      '/assets': { data: { assets: [LOGO, NAMELESS, WHITESPACE], total: 3, shown: 3, policy: 'immediate' } } } });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    const cell = (row: string) => table.locator('tbody tr', { hasText: row }).locator('td.cli');
    await expect(cell('Porch framing')).toHaveText('A client');
    await expect(cell('Reception desk')).toHaveText('A client');
    // the studio's OWN mark — no client_id at all — is still, correctly, Studio
    await expect(cell('Logo')).toHaveText('Studio');
    // …and the rail says exactly the same thing about the same files
    const rail = page.locator('.rail');
    await expect(rail.locator(`[data-client="${NAMELESS.client_id}"]`)).toContainText('A client');
    await expect(rail.locator(`[data-client="${WHITESPACE.client_id}"]`)).toContainText('A client');
    await expect(rail.locator('[data-client="studio"] .n')).toHaveText('1');
    // and no part of a CLIENT's row calls it the studio's — the title= tooltip included
    for (const row of ['Porch framing', 'Reception desk']) {
      expect(await table.locator('tbody tr', { hasText: row }).innerHTML()).not.toMatch(/Studio/);
    }
  });

  test('the Client column sorts a nameless client by its LABEL — only the studio\'s own files sort last', async ({ page }) => {
    await pinTable(page);
    const NAMELESS = { ...RIVERA, id: 'eeeeeeee-5555-4555-8555-eeeeeeee0004', name: 'Porch framing', client_name: '' };
    await installApp(page, { api: { '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } },
      '/assets': { data: { assets: [LOGO, POOLE, NAMELESS], total: 3, shown: 3, policy: 'immediate' } } } });
    await page.goto('/files.html');
    const table = page.locator('.tscroll table');
    await table.locator('[data-sort="client"]').click();
    // 'A client' < 'Poole Dental' < Studio (which always sorts last)
    expect(await table.locator('tbody td.cli').allInnerTexts()).toEqual(['A client', 'Poole Dental', 'Studio']);
  });

  test('clients rail: past the cap the list collapses behind a More… disclosure', async ({ page }) => {
    const many = Array.from({ length: 11 }, (_, i) => ({
      ...RIVERA, id: `eeeeeeee-5555-4555-8555-eeee0000000${i}`.slice(0, 36), name: `File ${i}`,
      client_id: `c${i}111111-1111-4111-8111-c11111111111`, client_name: `Client ${String.fromCharCode(65 + i)}`,
    }));
    await installApp(page, { api: { '/assets/collections': { data: [] }, '/assets/health': { data: { findings: [] } },
      '/assets': { data: { assets: many, total: many.length, shown: many.length, policy: 'immediate' } } } });
    await page.goto('/files.html');
    await expect(page.locator('.rail')).toContainText('Clients');
    await expect(page.locator('[data-client]:not([data-client=""])')).toHaveCount(8);
    await page.locator('#clientsMore').click();
    await expect(page.locator('[data-client]:not([data-client=""])')).toHaveCount(11);
  });

  test('client-upload provenance: the "by client" chip renders from the server-stamped media marker (A10 sibling)', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    const docRow = page.locator('tbody tr', { hasText: 'Contract' });
    await expect(docRow.locator('.fromclient')).toHaveText('by client');
    const logoRow = page.locator('tbody tr', { hasText: 'Logo' });
    await expect(logoRow.locator('.fromclient')).toHaveCount(0);   // studio uploads carry no chip
  });

  test('sorting: header clicks toggle order with aria-sort; the header’s line names the sort', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    // default: Added, newest first (Logo is newer than Contract)
    await expect(page.locator('th[aria-sort="descending"]')).toContainText('Added');
    await expect(page.locator('tbody tr').first()).toContainText('Logo');
    await expect(page.locator('#phLine')).toContainText('Sorted by Added — descending');
    await page.locator('.thb', { hasText: 'Name' }).click();
    await expect(page.locator('th[aria-sort="ascending"]')).toContainText('Name');
    await expect(page.locator('tbody tr').first()).toContainText('Contract');   // C before L
    await page.locator('.thb', { hasText: 'Name' }).click();
    await expect(page.locator('th[aria-sort="descending"]')).toContainText('Name');
    await expect(page.locator('tbody tr').first()).toContainText('Logo');
  });

  test('Size sorts NUMERICALLY — 700 B < 9 KB < 80 KB (the lexical-regression trap)', async ({ page }) => {
    await pinTable(page);
    // chosen so ANY lexical compare (raw bytes '9216'>'81920'>'700', or the
    // formatted '9 KB'>'80 KB'>'700 B') orders them wrongly — only numeric passes
    const TINY = { ...LOGO, id: 'ffffffff-6666-4666-8666-ffffffffffff', name: 'Tiny', bytes: 700 };
    const NINE = { ...LOGO, id: '99999999-7777-4777-8777-999999999999', name: 'Nine', bytes: 9 * 1024 };
    const EIGHTY = { ...LOGO, id: '88888888-8888-4888-8888-888888888888', name: 'Eighty', bytes: 80 * 1024 };
    await installApp(page, { api: { ...filesApi, '/assets': { data: { assets: [NINE, TINY, EIGHTY], total: 3, shown: 3, policy: 'immediate' } } } });
    await page.goto('/files.html');
    await page.locator('.thb', { hasText: 'Size' }).click();   // first click: largest first
    await expect(page.locator('th[aria-sort="descending"]')).toContainText('Size');
    await expect(page.locator('tbody tr .nm2')).toHaveText(['Eighty', 'Nine', 'Tiny']);
    await page.locator('.thb', { hasText: 'Size' }).click();   // toggle: smallest first
    await expect(page.locator('tbody tr .nm2')).toHaveText(['Tiny', 'Nine', 'Eighty']);
  });

  test('display toggle: persists to localStorage and restores on reload (aria-pressed)', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    await expect(page.locator('.tscroll')).toBeVisible();
    await expect(page.locator('#dispTable')).toHaveAttribute('aria-pressed', 'true');
    await (await headerAction(page, '#dispGrid')).click();
    await expect(page.locator('.grid')).toBeVisible();
    await expect(page.locator('.tscroll')).toHaveCount(0);
    await expect(page.locator('#dispGrid')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('dds-display:files'))).toBe('grid');
    await page.reload();
    await expect(page.locator('.grid')).toBeVisible();   // the choice survived the reload
    await expect(page.locator('#dispGrid')).toHaveAttribute('aria-pressed', 'true');
  });

  test('small screens default to Grid; large screens to Table', async ({ page }) => {
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    const small = (page.viewportSize()?.width || 1280) < 760;
    await expect(page.locator(small ? '.grid' : '.tscroll')).toBeVisible();
  });

  test('search is a server ?q= read and a STALE slower response never paints (REQ_SEQ)', async ({ page }) => {
    await installApp(page, { api: filesApi });
    const stale = { data: { assets: [{ ...LOGO, id: 'dddddddd-4444-4444-8444-dddddddddddd', name: 'StaleResult' }], total: 1, shown: 1, policy: 'immediate' } };
    const fresh = { data: { assets: [{ ...LOGO, id: 'eeeeeeee-5555-4555-8555-eeeeeeeeeeee', name: 'FreshResult' }], total: 1, shown: 1, policy: 'immediate' } };
    const qs: string[] = [];
    await page.route(LIST_RE, async (route) => {
      const q = new URL(route.request().url()).searchParams.get('q') || '';
      qs.push(q);
      if (q === 'slow') { await new Promise((r) => setTimeout(r, 1200)); return route.fulfill(ok(stale)); }
      if (q === 'slowly') return route.fulfill(ok(fresh));
      return route.fulfill(ok(filesApi['/assets']));
    });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');
    await page.locator('#q').fill('slow');           // debounced load #1 — the server answers SLOWLY
    await settled(page, { requests: false });                  // let request #1 depart
    await page.locator('#q').fill('slowly');         // load #2 — answers fast
    await expect(page.locator('#root')).toContainText('FreshResult');
    await settled(page);                 // request #1 resolves late — it must be DROPPED
    await expect(page.locator('#root')).toContainText('FreshResult');
    await expect(page.locator('#root')).not.toContainText('StaleResult');
    expect(qs).toContain('slow');                    // the search really went to the server as ?q=
    expect(qs).toContain('slowly');
  });

  test('stock: a SLOW stock response never paints over the roster after switching away (REQ_SEQ)', async ({ page }) => {
    await installApp(page, { api: filesApi });
    await page.route(/\/functions\/v1\/presence\/stock\/search/, async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      return route.fulfill(ok({ data: { images: [{ id: 's1', thumb: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', alt: 'A stock photo', credit: 'Someone' }], provider: 'Prov', license: { name: 'CC0' } } }));
    });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');
    await page.locator('#moreFilters').click();            // bold redesign: Stock Library waits behind More filters
    await page.locator('[data-col="stock"]').click();     // the stock read departs (slow)
    await page.locator('[data-col="all"]').click();       // the user changes their mind
    await expect(page.locator('#root')).toContainText('Logo');
    await settled(page);                      // the stock response lands late — it must be DROPPED
    await expect(page.locator('#root')).toContainText('Logo');
    await expect(page.locator('#root')).not.toContainText('Add to my files');
  });

  test('failed assets read: couldn’t-load + Try-again refetches in place — never an empty state', async ({ page }) => {
    await installApp(page, { api: filesApi });
    let listCalls = 0;
    await page.route(LIST_RE, (route) => {
      listCalls++;
      if (listCalls === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
      return route.fulfill(ok(filesApi['/assets']));
    });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('We couldn’t load your files just now.');
    await expect(page.locator('#root')).not.toContainText('Nothing here yet');   // failure ≠ empty
    await expect(page.locator('#filters')).toContainText('All files');           // the filters stay
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('#root')).toContainText('Logo');
    expect(listCalls).toBe(2);   // Try-again really refetched
  });

  test('trouble screen: a SUCCESSFUL collections read still shows real rail counts', async ({ page }) => {
    await installApp(page, { api: { ...filesApi, '/assets/collections': { data: [{ name: 'Brand', count: 1 }, { name: 'Templates', count: 4 }] } } });
    await page.route(LIST_RE, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('We couldn’t load your files just now.');
    await expect(page.locator('[data-col="templates"] .n')).toHaveText('4');   // truth that WAS readable renders
    await expect(page.locator('[data-col="downloads"] .n')).toHaveText('0');   // a successful read saying "none" is honest
  });

  test('boot failure with collections ALSO down: the rail shows NO counts at all (no fake zeros)', async ({ page }) => {
    // Pins 68a952f's hardening — reverting the countsOk gate must redden this:
    // an unknown count on the trouble screen is a guess wearing a number's clothes.
    await installApp(page, { api: filesApi });
    await page.route(LIST_RE, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
    await page.route(/\/functions\/v1\/presence\/assets\/collections/, (route) =>
      route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'down' }) }));
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('We couldn’t load your files just now.');
    await expect(page.locator('#filters')).toContainText('Templates');   // the filters themselves stay
    await expect(page.locator('#filters .n')).toHaveCount(0);            // but not a single count — zero would be a lie
  });

  test('↻ refresh soft-fails: a failed refresh keeps the list (leads.html contract)', async ({ page }) => {
    await installApp(page, { api: filesApi });
    let listCalls = 0;
    await page.route(LIST_RE, (route) => {
      listCalls++;
      if (listCalls > 1) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'down' }) });
      return route.fulfill(ok(filesApi['/assets']));
    });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');
    await (await headerAction(page, '#refreshBtn')).click();
    await page.waitForTimeout(300);   // give a wrong implementation time to wipe the page
    await expect(page.locator('#root')).toContainText('Logo');   // list kept
    await expect(page.locator('#root')).not.toContainText('We couldn’t load your files just now.');
    expect(listCalls).toBeGreaterThanOrEqual(2);
  });

  test('collections failure degrades count-less with a notice — assets still render', async ({ page }) => {
    await installApp(page, { api: filesApi });
    await page.route(/\/functions\/v1\/presence\/assets\/collections/, (route) =>
      route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'down' }) }));
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');   // the roster is not held hostage
    await expect(page.locator('.notice')).toContainText('Collection counts aren’t available just now');
    await expect(page.locator('[data-col="templates"] .n')).toHaveCount(0);   // no fake zeros
    await expect(page.locator('[data-col="downloads"] .n')).toHaveCount(0);
  });

  test('403 keeps its distinct not-in-plan message (no generic trouble)', async ({ page }) => {
    await installApp(page, { api: filesApi });
    await page.route(LIST_RE, (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: 'Files aren’t included in your plan.' }) }));
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Not part of your plan yet.');
    await expect(page.locator('#root')).not.toContainText('We couldn’t load your files just now.');
  });

  test('table rows open the slide-over on click and on Enter', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    const row = page.locator('tbody tr', { hasText: 'Logo' });
    await row.click();
    await expect(page.locator('#panel')).toHaveClass(/on/);
    await expect(page.locator('#f-name')).toHaveValue('Logo');
    await page.keyboard.press('Escape');
    await expect(page.locator('#panel')).not.toHaveClass(/on/);
    await row.getByRole('button', { name: 'Open Logo' }).focus();   // builder item 886: the name is the button
    await page.keyboard.press('Enter');
    await expect(page.locator('#panel')).toHaveClass(/on/);
    await expect(page.locator('#f-name')).toHaveValue('Logo');
  });

  test('the checkbox column feeds the bulkbar (with bulk Download)', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    await expect(page.locator('.bulkbar')).toHaveCount(0);   // quiet until something is selected
    await page.locator('input[data-pick]').first().check();
    await expect(page.locator('.bulkbar .cnt')).toHaveText('1 selected');
    await expect(page.locator('[data-bulk="download"]')).toBeEnabled();
    await expect(page.locator('[data-bulk="archive"]')).toBeEnabled();
    await page.locator('#ckAll').check();
    await expect(page.locator('.bulkbar .cnt')).toHaveText('2 selected');
    // selecting a row must NOT have opened the slide-over
    await expect(page.locator('#panel')).not.toHaveClass(/on/);
  });

  test('upload partial failure tells the truth — "Uploaded 1 · 1 failed", never a blanket "Uploaded"', async ({ page }) => {
    await installApp(page, { api: filesApi });
    let uploadCalls = 0;
    await page.route(/\/functions\/v1\/presence\/media\/upload-url/, (route) => {
      uploadCalls++;
      if (uploadCalls === 1) return route.fulfill(ok({ data: { media_id: '11111111-1111-4111-8111-111111111111', upload_url: 'http://127.0.0.1:4173/__e2e_put__', storage_path: 'presence-media/x.png' } }));
      return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'too_large', message: 'Images must be under 10MB.' }) });
    });
    await page.route(/__e2e_put__/, (route) => route.fulfill({ status: 200, body: '' }));   // the storage PUT for the good file
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');
    await page.setInputFiles('#picker', [
      { name: 'one.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
      { name: 'two.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
    ]);
    await expect(page.locator('.dds-toast')).toContainText('Uploaded 1 · 1 failed');
    expect(uploadCalls).toBe(2);
  });

  // The "eight rows all called Photo" bug: only the PDF branch ever wrote a
  // durable metadata.title, so an image's name was whatever alt text happened to
  // hold. Every upload now gets the title — images included.
  test('every upload gets a durable name — an IMAGE is PATCHed with its filename, not only PDFs', async ({ page }) => {
    await installApp(page, { api: filesApi });
    const named: Array<{ id: string; name: string }> = [];
    const MID = '11111111-1111-4111-8111-111111111111';
    await page.route(/\/functions\/v1\/presence\/media\/upload-url/, (route) =>
      route.fulfill(ok({ data: { media_id: MID, upload_url: 'http://127.0.0.1:4173/__e2e_put__', storage_path: 'presence-media/x.png' } })));
    await page.route(/__e2e_put__/, (route) => route.fulfill({ status: 200, body: '' }));
    await page.route(new RegExp('/functions/v1/presence/assets/' + MID + '$'), (route) => {
      const b = JSON.parse(route.request().postData() || '{}');
      if (route.request().method() === 'PATCH') named.push({ id: MID, name: b.name });
      return route.fulfill(ok({ data: { ok: true } }));
    });
    await page.goto('/files.html');
    await expect(page.locator('#root')).toContainText('Logo');
    await page.setInputFiles('#picker', [{ name: 'storefront-at-dusk.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }]);
    await expect(page.locator('.dds-toast')).toContainText('Uploaded 1 file');
    expect(named).toEqual([{ id: MID, name: 'storefront-at-dusk' }]);
  });

  test('a read that removes a selected row PRUNES the selection — bulk never acts on hidden rows', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: filesApi });
    await page.route(LIST_RE, (route) => {
      const q = new URL(route.request().url()).searchParams.get('q') || '';
      if (q) return route.fulfill(ok({ data: { assets: [CONTRACT], total: 3, shown: 1, policy: 'immediate' } }));
      return route.fulfill(ok(filesApi['/assets']));
    });
    await page.goto('/files.html');
    await page.locator(`input[data-pick="${LOGO.id}"]`).check();
    await expect(page.locator('.bulkbar .cnt')).toHaveText('1 selected');
    await page.locator('#q').fill('contract');               // the search removes the selected Logo row
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('.bulkbar')).toHaveCount(0);   // pruned to nothing → the bulkbar goes quiet
    await page.locator('#q').fill('');                       // back to the full roster
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await page.locator('#ckAll').check();
    await expect(page.locator('.bulkbar .cnt')).toHaveText('2 selected');
    await page.locator('#q').fill('contract');
    await expect(page.locator('.bulkbar .cnt')).toHaveText('1 selected');   // the surviving row keeps its selection
  });

  test('search re-renders never destroy the input, its caret POSITION, or focus', async ({ page }) => {
    await installApp(page, { api: filesApi });
    await page.goto('/files.html');
    const q = page.locator('#q');
    await q.click();
    await q.pressSequentially('logo', { delay: 30 });
    await page.keyboard.press('ArrowLeft');   // park the caret INSIDE the value…
    await page.keyboard.press('ArrowLeft');   // …at index 2 (a collapsed selection)
    await settled(page);   // debounce + reload + re-render behind it
    await expect(q).toBeFocused();    // the SAME control still holds focus…
    await expect(q).toHaveValue('logo');   // …the typed value survived the swap…
    // …and so did the caret POSITION — a naive focus()+value restore leaves the
    // caret at the end (index 4) and reddens this
    const caret = await q.evaluate((el) => ({ s: (el as HTMLInputElement).selectionStart, e: (el as HTMLInputElement).selectionEnd }));
    expect(caret).toEqual({ s: 2, e: 2 });
  });
});

// ── Previews: a private object behind a short-lived signed URL ───────────────
// "The photos in Files that Hettie uploaded are broken in the preview image."
// The detail panel's big preview and the four social crops each rode a signed
// TRANSFORM URL. When that URL can't be served — a transform the store won't
// perform, a source past the transformer's limits, an aged-out token — the
// browser drew its own broken-image glyph beside the alt text, over files that
// were perfectly intact and downloadable. Two things had to change: the preview
// falls back to the SAME object untransformed, and a preview that still can't
// load says so in words. A broken-image glyph is not a state this page can reach.
test.describe('Files — previews of a private object', () => {
  // a real 1×1 PNG: the fallback must actually DECODE, so naturalWidth proves it
  const PNG_1PX = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const TRANSFORM = 'https://sb.e2e.test/storage/v1/object/sign/presence-media/s/a.png?token=T&width=320';
  const ORIGINAL = 'https://sb.e2e.test/storage/v1/object/sign/presence-media/s/a.png?token=T';

  // Hettie's file, in the shape /assets emits for it: a client upload (no
  // width/height — the portal door doesn't measure the image), thumb signed as a
  // transform, thumb_fallback the same object untransformed.
  const HETTIE = {
    id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', name: 'HODLLC Logo', kind: 'image', mime: 'image/png',
    in_use: false, favorite: false, alt_text: '', tags: [], collection: '', asset_status: 'approved',
    state: 'approved', bytes: 17000, created_at: '2026-08-10T00:00:00Z',
    client_upload: true, metadata: { client_upload: true, note: 'Uploaded by the client.' },
    client_id: 'c1111111-1111-4111-8111-c11111111111', client_name: 'Hettie Orange Design',
    project_id: 'p1111111-1111-4111-8111-p11111111111',
    thumb: TRANSFORM,
  };
  const crop = (label: string, w: number, h: number, aspect: string) => ({
    key: label.toLowerCase(), label, purpose: '', aspect, width: w, height: h,
    object_position: '50% 50%', url: `${TRANSFORM}&h=${h}`,
  });
  const previewApi = {
    '/assets/collections': { data: [] },
    '/assets/health': { data: { findings: [] } },
    '/assets': { data: { assets: [HETTIE], total: 1, shown: 1, live_count: 0, policy: 'immediate' } },
    ['/assets/' + HETTIE.id]: { data: {
      asset: HETTIE, usage: [], versions: { has_history: false },
      summary: { headline: '' }, thumb_fallback: ORIGINAL, download_url: ORIGINAL + '&download=logo.png',
    } },
    ['/assets/' + HETTIE.id + '/social']: { data: {
      crops: [crop('Square', 1080, 1080, '1:1'), crop('Portrait', 1080, 1350, '4:5'),
              crop('Story', 1080, 1920, '9:16'), crop('Link preview', 1200, 628, '1.91:1')],
      fallback_url: ORIGINAL, focal: '50% 50%', is_share_image: false,
    } },
    ['/assets/' + HETTIE.id + '/cards']: { data: { cards: [] } },
  };
  const png = (route: import('@playwright/test').Route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX });
  // exactly how a signed transform URL fails when the store can't serve it
  const refuse = (route: import('@playwright/test').Route) => route.fulfill({
    status: 400, contentType: 'application/json',
    body: JSON.stringify({ statusCode: '400', error: 'InvalidRequest', message: 'transform not available' }),
  });
  // every <img> on the page that actually decoded pixels
  const decoded = (page: Page, sel: string) => page.$$eval(sel, (els) =>
    els.map((e) => (e as HTMLImageElement).naturalWidth).filter((w) => w > 0).length);

  test('a client-uploaded photo whose TRANSFORM fails still shows the photo — the fallback resolves', async ({ page }) => {
    const asked: string[] = [];
    await installApp(page, { api: previewApi });
    await page.route('**/storage/v1/**', (route) => {
      const u = route.request().url();
      asked.push(u);
      return u.includes('width=') ? refuse(route) : png(route);   // transform refused, original served
    });
    await page.goto('/files.html');
    await page.getByText('HODLLC Logo').first().click();
    // the big preview ends up on the untransformed original, and it DECODES
    const pv = page.locator('.pv img');
    await expect(pv).toHaveAttribute('src', ORIGINAL);
    await expect.poll(() => decoded(page, '.pv img')).toBe(1);
    await expect(page.locator('.pv .pvfail')).toHaveCount(0);   // no need for the sentence — it recovered
    // the transform WAS tried first: both URLs were requested, in that order
    expect(asked.some((u) => u.includes('width=320'))).toBe(true);
    expect(asked).toContain(ORIGINAL);
  });

  test('the four social sizes render — each falls back to the original rather than a broken glyph', async ({ page }) => {
    await installApp(page, { api: previewApi });
    await page.route('**/storage/v1/**', (route) =>
      route.request().url().includes('&h=') ? refuse(route) : png(route));
    await page.goto('/files.html');
    await page.getByText('HODLLC Logo').first().click();
    await expect(page.locator('#social-slot figure')).toHaveCount(4);
    await expect(page.locator('#social-slot')).toContainText('Square');
    await expect(page.locator('#social-slot')).toContainText('Link preview');
    // all four show real pixels…
    await expect.poll(() => decoded(page, '#social-slot img')).toBe(4);
    // …so none of them fell through to the sentence
    await expect(page.locator('#social-slot .pvfail')).toHaveCount(0);
  });

  test('a genuinely missing object reads as a SENTENCE — never a broken-image glyph', async ({ page }) => {
    await installApp(page, { api: previewApi });
    await page.route('**/storage/v1/**', (route) => route.fulfill({
      status: 404, contentType: 'application/json',
      body: JSON.stringify({ statusCode: '404', error: 'NotFound', message: 'Object not found' }),
    }));
    await page.goto('/files.html');
    await page.getByText('HODLLC Logo').first().click();
    // the big preview says what happened, and says the FILE is still fine
    await expect(page.locator('.pv .pvfail')).toContainText('Preview unavailable');
    await expect(page.locator('.pv .pvfail')).toContainText('Download');
    // each social size says it too — four sentences, not four broken glyphs
    await expect(page.locator('#social-slot .pvfail')).toHaveCount(4);
    await expect(page.locator('#social-slot .pvfail').first()).toHaveText('Preview unavailable');
    // and NOT ONE <img> is left on the page holding a src that failed. This is
    // the assertion that reddens against the old code: it left five of them.
    expect(await page.locator('.pv img, #social-slot img').count()).toBe(0);
  });

  test('a roster thumbnail that cannot load falls back to its icon, not a blank cell', async ({ page }) => {
    await pinGrid(page);
    await installApp(page, { api: previewApi });
    await page.route('**/storage/v1/**', refuse);
    await page.goto('/files.html');
    const thumb = page.locator('.tile .thumb').first();
    await expect(thumb).toBeVisible();
    await expect(thumb.locator('svg')).toHaveCount(1);                    // the placeholder icon took over…
    await expect.poll(() => thumb.evaluate((el) => el.style.backgroundImage)).toBe('');   // …and the dead background is gone
  });

  test('a crop the server could not sign at all is a sentence too — never a silent empty box', async ({ page }) => {
    await installApp(page, {
      api: {
        ...previewApi,
        ['/assets/' + HETTIE.id + '/social']: { data: {
          crops: [{ ...crop('Square', 1080, 1080, '1:1'), url: null }],
          fallback_url: null, focal: '50% 50%', is_share_image: false,
        } },
      },
    });
    await page.route('**/storage/v1/**', png);
    await page.goto('/files.html');
    await page.getByText('HODLLC Logo').first().click();
    await expect(page.locator('#social-slot .pvfail')).toHaveText('Preview unavailable');
  });
});

// ── Oct 2026 review (0131): client-private files ──────────────────────────────
// A file a client sent the studio can be private to that client: out of the
// shared library views (All files, Photos, Documents…) and the site picker,
// shown only under that client's filter, in the "Client-private" collection and
// on their record. The switch in the detail panel writes PATCH /assets/:id
// { client_private } — the same route the details form uses.
const PRIVATE = { ...POOLE, id: 'ffffffff-6666-4666-8666-ffffffff0009', name: 'Login credentials', client_private: true, created_at: '2026-07-04T00:00:00Z' };
const privApi = () => ({
  ...byClientApi(),
  '/assets': { data: { assets: [LOGO, CONTRACT, RIVERA, RIVERA2, POOLE, PRIVATE], total: 6, shown: 6, live_count: 1, policy: 'immediate' } },
  ['/assets/' + PRIVATE.id]: { data: { asset: PRIVATE, usage: [], versions: { has_history: false }, summary: { headline: '' } } },
  ['/assets/' + POOLE.id]: { data: { asset: POOLE, usage: [], versions: { has_history: false }, summary: { headline: '' } } },
  ['/assets/' + LOGO.id]: { data: { asset: LOGO, usage: [], versions: { has_history: false }, summary: { headline: 'Used as your logo.' } } },
});

test.describe('Files — client-private files (0131)', () => {
  test('a private file is out of All files and Photos, and in the Client-private collection', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: privApi() });
    await page.goto('/files.html');
    const body = page.locator('.tscroll tbody');
    await expect(body.locator('tr')).toHaveCount(5);
    await expect(body).not.toContainText('Login credentials');
    await expect(page.locator('#phLine')).toContainText('1 private to a client');
    const filters = page.locator('#filters');
    await expect(filters.locator('[data-col="all"] .n')).toHaveText('5');
    await expect(filters.locator('[data-col="photos"] .n')).toHaveText('4');
    await expect(filters.locator('[data-col="private"] .n')).toHaveText('1');
    await page.locator('#moreFilters').click();   // bold redesign: Client-private waits behind More filters
    await page.locator('[data-col="private"]').click();
    await expect(body.locator('tr')).toHaveCount(1);
    await expect(body).toContainText('Login credentials');
    await expect(body.locator('.lock')).toContainText('Private to Poole Dental');
  });

  test('under that client’s filter the private file is there, with the 🔒 chip; under another client it is not', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: privApi() });
    await page.goto('/files.html');
    const body = page.locator('.tscroll tbody');
    await page.locator('[data-client="c2222222-2222-4222-8222-c22222222222"]').click();
    await expect(body.locator('tr')).toHaveCount(2);
    await expect(body).toContainText('Login credentials');
    await expect(body).toContainText('Waiting room');
    await expect(page.locator('.rail [data-client="c2222222-2222-4222-8222-c22222222222"] .n')).toHaveText('2');
    await page.locator('[data-client="c1111111-1111-4111-8111-c11111111111"]').click();
    await expect(body).not.toContainText('Login credentials');
  });

  test('the detail panel’s switch PATCHes client_private — and only a client’s file offers it', async ({ page }) => {
    let patched: { path: string; body: unknown } | null = null;
    await pinTable(page);
    await installApp(page, { api: privApi() });
    await page.route('**/functions/v1/presence/assets/**', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      patched = { path: new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body: route.request().postDataJSON() };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) });
    });
    await page.goto('/files.html');
    // Poole's "Waiting room" — a client's file: the switch is offered, off
    await page.locator('tr[data-open="' + POOLE.id + '"]').click();
    const sw = page.locator('#panel #f-private');
    await expect(sw).toBeVisible();
    await expect(sw).not.toBeChecked();
    await expect(page.locator('#panel .switch')).toHaveClass(/off/);
    await sw.check();
    await expect(page.locator('.dds-toast')).toContainText('Private to this client');
    expect(patched).toEqual({ path: '/assets/' + POOLE.id, body: { client_private: true } });
    await expect(page.locator('#panel #f-private-note')).toContainText('Only shows under Poole Dental');
    // Escape closes the panel (the × can sit under the phone's top bar once the
    // switch has scrolled the panel — the close path is the same closeDetail())
    await page.keyboard.press('Escape');
    // the studio's own logo — no client, no switch
    await page.locator('tr[data-open="' + LOGO.id + '"]').click();
    await expect(page.locator('#panel #f-name')).toHaveValue(LOGO.name);
    await expect(page.locator('#panel #f-private')).toHaveCount(0);
  });

  test('a pre-0131 database answers the switch honestly', async ({ page }) => {
    await pinTable(page);
    await installApp(page, { api: privApi() });
    await page.route('**/functions/v1/presence/assets/**', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'needs_migration', message: 'Private files need the 0131 database update first — nothing was changed.' }) });
    });
    await page.goto('/files.html');
    await page.locator('tr[data-open="' + POOLE.id + '"]').click();
    const sw = page.locator('#panel #f-private');
    // click, not check(): the page reverts the switch as soon as the 503 lands,
    // which under WebKit can beat check()'s own "did it change?" verification
    await sw.click();
    await expect(page.locator('.dds-toast')).toContainText('0131 database update');
    await expect(sw).not.toBeChecked();   // the switch falls back — nothing was changed
  });
});
