import { test, expect, Page } from '@playwright/test';
import { installApp } from './helpers/app';

// Pitch packs (Semrush review, sales item 113): building one from a Prospects
// row, and the public pitch.html the prospect is sent. Hermetic; names made up.

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const saved = (over: Record<string, unknown> = {}) => ({
  id: P1, business_name: 'Old Diner', phone: '(818) 555-0101', website: 'https://old-diner.example',
  address: '2 Main St, Burbank, CA 91501', industry: 'Diner', site_health: 'dated', score: 65,
  status: 'New', search_query: 'diners in Burbank', source: 'Google Maps', notes: null, deal_id: null,
  created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z', health_word: 'Not made for phones',
  pack_status: null, pack_url: null, ...over,
});

// sales item 119: the public read carries scores and names only — no reasons, no notes
const PACK = {
  business_name: 'Old Diner', town: 'Burbank', industry: 'Diner',
  you: { name: 'Old Diner', domain: 'old-diner.example', no_site: false, summary: { overall: 41, label: 'Needs work', top_issues: ['No phone number above the fold', 'Images slow the first view', 'Missing page titles'] } },
  rivals: [
    { name: 'Shiny Dental', summary: { overall: 82, label: 'Strong', top_issues: [] } },
    { name: 'Brand New Bakery', summary: { overall: 74, label: 'Strong', top_issues: [] } },
  ],
  ai: { summary: { overall: 35, label: 'Rarely mentioned', top_issues: [] } },
  built_at: '2026-11-10T19:00:00Z',
  brand: { name: 'Davis Digital Studio', logo_url: null, accent: '#5b3fa0' },
  report_base: 'https://tools.example',
};

test.describe('Pitch pack — build and share (item 113)', () => {
  test('a pack builds piece by piece and hands back its link', async ({ page }) => {
    await installApp(page);
    let builds = 0;
    await page.route('**/functions/v1/presence/sales/prospects**', async (route) => {
      const m = route.request().method();
      const path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
      const ok = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      const NOTES = ['The AI check: The AI check isn’t switched on for this platform, so the pack leaves it out.'];
      if (/\/pack$/.test(path) && m === 'POST') {
        builds++;
        return ok({ data: { state: builds >= 3 ? 'ready' : 'building', done: Math.min(builds, 4), total: 4, share_url: builds >= 3 ? `/pitch.html?t=${TOKEN}` : null, business_name: 'Old Diner', notes: builds >= 3 ? NOTES : [] } });
      }
      if (path === '/sales/prospects' && m === 'GET') return ok({ data: [saved(builds >= 3 ? { pack_status: 'ready', pack_url: `/pitch.html?t=${TOKEN}`, pack_notes: NOTES } : {})] });
      return ok({ data: {} });
    });
    await page.goto('/prospects.html');
    const row = page.locator('.saved-row').first();
    await row.getByRole('button', { name: 'Pitch pack' }).click();
    const dlg = page.locator('#packDlg');
    await expect(dlg).toContainText('one link you can send them');
    await dlg.getByRole('button', { name: 'Build it' }).click();
    await expect(dlg).toContainText('The link below is public but unguessable');
    await expect(dlg.getByRole('link', { name: 'Open the pack' })).toHaveAttribute('href', `/pitch.html?t=${TOKEN}`);
    // sales item 119: what the pack left out is told to the studio, here, not on the public page
    await expect(dlg.locator('.pnotes')).toContainText('What the pack couldn’t check');
    await expect(dlg.locator('.pnotes')).toContainText('isn’t switched on');
    expect(builds).toBe(3);
    await dlg.getByRole('button', { name: 'Close' }).click();
    await expect(row.getByRole('link', { name: 'Open pack' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Pitch pack', exact: true })).toHaveCount(0);
    await expect(row.locator('.pnotes')).toContainText('only you see these');
    await expect(row.getByRole('button', { name: /^Rebuild the pitch pack/ })).toBeVisible();
  });

  test('item 119: Rebuild starts a finished pack over, and the sent link keeps working', async ({ page }) => {
    await installApp(page);
    const bodies: unknown[] = [];
    await page.route('**/functions/v1/presence/sales/prospects**', async (route) => {
      const m = route.request().method();
      const path = new URL(route.request().url()).pathname.replace(/^.*\/presence/, '');
      const ok = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      if (/\/pack$/.test(path) && m === 'POST') {
        bodies.push(JSON.parse(route.request().postData() || '{}'));
        const ready = bodies.length >= 2;
        return ok({ data: { state: ready ? 'ready' : 'building', done: ready ? 4 : 0, total: 4, share_url: ready ? `/pitch.html?t=${TOKEN}` : null, business_name: 'Old Diner', notes: [] } });
      }
      if (path === '/sales/prospects' && m === 'GET') return ok({ data: [saved({ pack_status: 'ready', pack_url: `/pitch.html?t=${TOKEN}`, pack_notes: [] })] });
      return ok({ data: {} });
    });
    await page.goto('/prospects.html');
    const row = page.locator('.saved-row').first();
    await expect(row.locator('.pnotes')).toHaveCount(0);   // nothing left out: no notes box
    await row.getByRole('button', { name: /^Rebuild the pitch pack/ }).click();
    const dlg = page.locator('#packDlg');
    await expect(dlg).toContainText('The link you already sent keeps working');
    await dlg.getByRole('button', { name: 'Rebuild it' }).click();
    await expect(dlg).toContainText('The link below is public but unguessable');
    expect(bodies[0]).toEqual({ rebuild: true });   // the first call starts it over…
    expect(bodies[1]).toEqual({});                  // …the rest carry on building
  });

  test('a half-built pack offers to carry on', async ({ page }) => {
    await installApp(page, { api: { '/sales/prospects': { data: [saved({ pack_status: 'building' })] } } });
    await page.goto('/prospects.html');
    await page.locator('.saved-row').first().getByRole('button', { name: 'Finish the pack' }).click();
    await expect(page.locator('#packDlg').getByRole('button', { name: 'Carry on building' })).toBeVisible();
  });

  test('the build box is its own file, asked for on the first press: when it can’t load the page says so, and the next press tries again', async ({ page }) => {
    let tries = 0;
    await installApp(page, { api: { '/sales/prospects': { data: [saved({ pack_status: 'building' })] } } });
    await page.route('**/prospects-pack.js', (r) => (++tries === 1 ? r.abort() : r.continue()));
    await page.goto('/prospects.html');
    const press = page.locator('.saved-row').first().getByRole('button', { name: 'Finish the pack' });
    await expect(press).toBeVisible();
    expect(tries).toBe(0);
    await press.click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'The pitch pack didn’t open. Check your connection and try again.' }).first()).toBeVisible();
    await expect(page.locator('#packDlg')).toBeHidden();
    await press.click();
    await expect(page.locator('#packDlg').getByRole('button', { name: 'Carry on building' })).toBeVisible();
    await page.locator('#pk-close').click();
    await expect(page.locator('#packDlg')).toBeHidden();
    await press.click();
    await expect(page.locator('#packDlg')).toBeVisible();
    expect(tries).toBe(2);
  });

  test('the public pitch page shows the comparison, the fixes and the AI result', async ({ page }) => {
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: PACK }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('How Old Diner’s web presence compares in Burbank');
    await expect(page.locator('.col.you')).toContainText('This is you');
    await expect(page.locator('.col.you .score')).toHaveText('41');
    await expect(page.locator('.col').nth(1)).toContainText('Shiny Dental');
    await expect(page.locator('.col').nth(1)).toContainText('82');
    await expect(page.locator('.col').nth(2)).toContainText('74');
    await expect(page.getByRole('heading', { name: 'What we’d fix first on your site' })).toBeVisible();
    await expect(page.locator('ul.iss li')).toHaveCount(3);
    await expect(page.getByRole('heading', { name: 'When people ask AI for a recommendation' })).toBeVisible();
    await expect(page.locator('.aiscore')).toContainText('35');
    await expect(page.locator('.sub').first()).toContainText('your score beside two nearby businesses');
    await expect(page.locator('.foot')).toContainText('Prepared by Davis Digital Studio');
    await expect(page.locator('.foot')).toContainText('Opening this page is counted');   // review 2 of Prospects, 12
    await expect(page.getByRole('button', { name: 'Print / save as PDF' })).toBeVisible();
  });
  test('review 2 of Prospects, 12: the privacy page names the report among what counts as opened', async ({ page }) => {
    await page.goto('/privacy.html');
    await expect(page.getByText('proposal, agreement, invoice or website report I sent you a link to counts as opened when you open its page')).toBeVisible();
  });
  test('sales item 354: a plain date and real plurals, in front of a prospect', async ({ page }) => {
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...PACK, industry: 'Bakery' } }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.locator('.foot')).toContainText('Nov 10, 2026');   // was "2026-11-10"
    await expect(page.locator('.foot')).not.toContainText('2026-11-10');
    await expect(page.locator('.sub').first()).toContainText('(bakeries and neighbors)');   // was "bakerys"
    await expect(page.locator('.aiwrap')).toContainText('asked for bakeries in Burbank');
  });

  test('item 119: what wasn’t checked is left out, in the prospect’s words, never the studio’s', async ({ page }) => {
    const thin = { ...PACK, you: { name: 'Old Diner', domain: null, no_site: true, summary: null }, rivals: [{ name: 'Shiny Dental', summary: null }], ai: null };
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: thin }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.locator('.col.you')).toContainText('No website found');
    await expect(page.locator('.col').nth(1)).toContainText('Not checked this time');
    await expect(page.getByRole('heading', { name: 'About your website' })).toBeVisible();
    await expect(page.locator('body')).toContainText('We couldn’t find a website for Old Diner');
    await expect(page.getByRole('heading', { name: 'When people ask AI for a recommendation' })).toHaveCount(0);
    await expect(page.locator('.sub').first()).toContainText('your score beside a nearby business');
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/whole story|budget|switched on|[Rr]ebuild|your list/);
  });

  test('item 119: with no rivals checked, the page compares nothing it doesn’t have', async ({ page }) => {
    const alone = { ...PACK, rivals: [] };
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: alone }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.locator('.col')).toHaveCount(1);
    await expect(page.locator('.cols.n1')).toBeVisible();
    await expect(page.locator('.sub').first()).not.toContainText('nearby');
  });

  test('item 211: how fast it shows on a phone, theirs from Google beside what ours weigh', async ({ page }) => {
    const timed = { ...PACK, you: { ...PACK.you, summary: { ...PACK.you.summary, phone_lcp_ms: 4630, phone_lcp_status: 'poor' } }, ours: { typical_kb: 30, limit_kb: 100 } };
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: timed }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    const card = page.locator('section.card').filter({ has: page.getByRole('heading', { name: 'How fast it shows on a phone' }) });
    await expect(card).toContainText('On a phone, the main part of your homepage takes 4.6 seconds to show. Google counts over 4 seconds as slow.');
    await expect(card).toContainText('A page we build weighs about 30 kB, and a phone downloads at most 100 kB for one, fonts included, before photos, so it shows quickly.');   // builder item 743: the number a prospect could measure
    // without Google's time (an older pack, or the check didn't run): only ours, never a made-up number
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: PACK }) }));
    await page.reload();
    const plain = page.locator('section.card').filter({ has: page.getByRole('heading', { name: 'How fast it shows on a phone' }) });
    await expect(plain).toContainText('A page we build weighs about 30 kB');
    await expect(plain).not.toContainText('seconds to show');
  });

  // sales item 253: a look is counted after a few seconds in front of a person who scrolls or touches it, never the studio's own
  const looks = async (page: Page, before?: () => void) => {
    const seen: string[] = [];
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    if (before) await page.addInitScript(before);
    await page.clock.install();
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}**`, (r) => {
      if (r.request().method() === 'POST') { seen.push(new URL(r.request().url()).pathname.replace(/^.*\/presence/, '') + '|' + (r.request().postData() || '')); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{}}' }); }
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: PACK }) });
    });
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Old Diner');
    return seen;
  };
  test('sales item 253: a real look tells the studio once, and sends nothing about the visitor', async ({ page }) => {
    const seen = await looks(page);
    await page.clock.runFor(60_000);
    expect(seen).toEqual([]);   // review of this branch, 8: a mail scanner in an ordinary browser opens it and never touches it
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.clock.runFor(5000);
    expect(seen).toEqual([]);   // …or scrolls it by script
    await page.dispatchEvent('body', 'touchstart');
    await page.clock.runFor(5000);
    expect(seen).toEqual([]);   // …or makes a touch up
    await page.keyboard.press('PageDown');
    await expect.poll(() => seen).toEqual([`/sales/pack/${TOKEN}/seen|`]);
    await page.clock.runFor(60_000);
    await page.keyboard.press('PageDown');
    expect(seen.length).toBe(1);
  });
  test('sales item 253: a touch straight away waits until the page has been in front of them a few seconds', async ({ page }, testInfo) => {
    const seen = await looks(page);
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(20, 300); else await page.mouse.wheel(0, 200);
    await page.clock.runFor(1500);
    expect(seen).toEqual([]);   // closed straight away is not a look
    await page.clock.runFor(2500);
    await expect.poll(() => seen).toEqual([`/sales/pack/${TOKEN}/seen|`]);
  });
  test('sales item 253: the studio’s own look isn’t counted, signed in or on a browser it has used', async ({ page }) => {
    const seen = await looks(page, () => localStorage.setItem('dds-studio-here', '1'));
    await page.keyboard.press('PageDown');
    await page.clock.runFor(10_000);
    await page.evaluate(() => { localStorage.removeItem('dds-studio-here'); });
    expect(seen).toEqual([]);
  });
  test('sales item 253: the prospect’s row says how often they looked, and marks this browser as the studio’s', async ({ page }) => {
    await installApp(page, { api: { '/sales/prospects': { data: [
      saved({ pack_status: 'ready', pack_url: `/pitch.html?t=${TOKEN}`, pack_views: 2, pack_last_viewed_at: '2026-12-18T20:00:00Z' }),
      saved({ id: P2, business_name: 'Fresh Fades', pack_status: 'ready', pack_url: `/pitch.html?t=${TOKEN}`, pack_views: 0, pack_last_viewed_at: null }),
    ] } } });
    await page.goto('/prospects.html');
    await expect(page.locator(`.saved-row[data-id="${P1}"]`)).toContainText('Preview opened twice');
    await expect(page.locator(`.saved-row[data-id="${P1}"]`)).toContainText('Dec 18');
    await expect(page.locator(`.saved-row[data-id="${P2}"]`)).not.toContainText('Preview opened');
    expect(await page.evaluate(() => localStorage.getItem('dds-studio-here'))).toBe('1');
  });

  test('review of 255, 9: packs that couldn’t be read say so, and a row doesn’t offer to make a new one', async ({ page }) => {
    await installApp(page, { api: { '/sales/prospects': { packs_unread: true, data: [saved({ pack_status: 'unread', pack_url: null })] } } });
    await page.goto('/prospects.html');
    await expect(page.getByText('We couldn’t read your pitch packs just now.')).toBeVisible();
    const row = page.locator(`.saved-row[data-id="${P1}"]`);
    await expect(row).toBeVisible();
    await expect(row.locator('[data-pack]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Read them again' }).click();
    await expect(page.getByText('We couldn’t read your pitch packs just now.')).toBeVisible();
  });

  test('a dead or rebuilt link says so kindly, and what to do', async ({ page }) => {
    await page.route('**/functions/v1/presence/sales/pack/**', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found' }) }));
    await page.goto('/pitch.html?t=deadbeefdeadbeefdeadbeefdeadbeef');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('This link doesn’t work any more');
    await expect(page.getByText('ask for a fresh link')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);   // asking again would never help
  });

  // builder list item 200 (review file 06, finding 62): a weak signal is not a dead link
  test('no answer says to check the connection, the link still works, and Try again loads it', async ({ page }) => {
    let fail = true;
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => fail ? r.abort('internetdisconnected') : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: PACK }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('We couldn’t load your report just now');
    await expect(page.getByText('The link is still good.')).toBeVisible();
    await expect(page.getByText('fresh link')).toHaveCount(0);
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('How Old Diner’s web presence compares');
  });

  test('a failure on our side is not a dead link either', async ({ page }) => {
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable', message: 'The report couldn’t load just now. Try again in a moment.' }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('We couldn’t load your report just now');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  test('a prospect name with markup stays text on the public page', async ({ page }) => {
    const sneaky = { ...PACK, business_name: '<img src=x onerror=alert(1)> Diner', you: { ...PACK.you, name: '<img src=x>' } };
    await page.route(`**/functions/v1/presence/sales/pack/${TOKEN}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: sneaky }) }));
    await page.goto(`/pitch.html?t=${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('<img src=x onerror=alert(1)> Diner');
  });
});
