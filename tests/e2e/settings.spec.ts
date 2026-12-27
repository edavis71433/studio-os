import { test, expect } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { BUSINESS_KINDS, galleryIndustryKeys } from '../../supabase/functions/presence/lib/design_gallery.ts';

// ── Oct 2026 review: Settings is its own page ────────────────────────────────
// /presence.html#settings landed on the website builder, which waited on its
// whole read wave before it could switch views ("Setting the table…"). The nav
// now points at /settings.html: eight cards that route to where each thing
// already lives, plus the studio profile editable inline (GET/PUT /identity,
// the industry via /settings). The old hash keeps working as a deep link.
const IDENTITY = { data: { site_id: 's1', business_name: 'Davis Digital Studio', email: 'hello@example.com', phone: '', service_area: 'Burbank, CA', tagline: '', description: '', story: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '', updated_at: '2026-10-01T00:00:00Z' } };
// GET /connections answers the GROUPS shape (routes/connections.ts) — the card's
// status read `data.services` for a year and never rendered (studio audit bug 2).
const CONNECTIONS = { data: { edition: 'studio_os', note: '', groups: {
  'Google': [
    { key: 'google_analytics', label: 'Google Analytics', connection: { status: 'connected', health: 'ok' } },
    { key: 'google_search_console', label: 'Search Console', connection: { status: 'connected', health: 'ok' } },
    { key: 'google_business_profile', label: 'Business Profile', connection: { status: 'expired', health: 'attention' } },
  ],
  'Email': [{ key: 'resend', label: 'Email sending', connection: { status: 'disconnected', health: 'unknown' } }],
} } };
const API = {
  '/identity': IDENTITY,
  '/settings': { data: { industry_key: 'generic' } },
  '/connections': CONNECTIONS,
  '/commerce/subscription': { data: { plan: 'studio', plan_name: 'Studio', status: 'active', can_manage_billing: true, current_period_end: '2026-11-03T00:00:00Z', in_grace: false, has_service_billing: false } },
};
const CLIENT = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
/** An agency member drilled into a client — the shell's context carries scope.name (what the "Viewing client" bar shows). */
const SCOPED_CTX = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS',
  edition_features: ALL_FEATURES, is_agency: true, is_operator: false, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV,
  scope: { site_id: CLIENT, name: 'Marlow’s Kitchen' },
} };
const AGENCY_CTX = { data: { ...SCOPED_CTX.data, scope: undefined } };

test.describe('Settings page', () => {
  test('the shell’s Settings link points at the page, and the page loads in one go', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/settings.html');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    // Oct 2026 nav cut: Settings is a plain item at the foot of the sidebar (the gear went with the cut)
    await expect(page.locator('.dds-nav a[data-href="/settings.html"]')).toHaveAttribute('href', '/settings.html');
    // the fourteen areas (Automations joined in Oct 2026 — benchmark item 6; Deal stages and Calendar joined in
    // the Nov 2026 bold redesign; Recently deleted in sales item 83; Goal and AI help in sales item 94; Sign-in
    // and security in builder item 191), each a link to where the thing lives
    const cards = page.locator('#cards .setcard');
    await expect(cards).toHaveCount(17);   // sales item 168: On every invoice; sales item 299: Your data; builder item 794: Someone asks about their data
    await expect(page.locator('[data-card="yourdata"]')).toHaveAttribute('href', '#yourData');
    await expect(page.locator('[data-card="goal"]')).toHaveAttribute('href', '#goal');
    await expect(page.locator('[data-card="security"]')).toHaveAttribute('href', '#security');
    await expect(page.locator('[data-card="deleted"]')).toHaveAttribute('href', '/recently-deleted.html');
    await expect(page.locator('[data-card="stages"]')).toHaveAttribute('href', '#stages');
    await expect(page.locator('[data-card="calendar"]')).toHaveAttribute('href', '/connections.html#calSec');
    await expect(page.locator('[data-card="auto"]')).toHaveAttribute('href', '#automations');
    await expect(page.locator('[data-card="team"]')).toHaveAttribute('href', '/sharing.html');
    await expect(page.locator('[data-card="connections"]')).toHaveAttribute('href', '/connections.html');
    await expect(page.locator('[data-card="dev"]')).toHaveAttribute('href', '/developer.html');
    await expect(page.locator('[data-card="money"]')).toHaveAttribute('href', '/pipeline.html?services=1');
    await expect(page.locator('[data-card="domains"]')).toHaveAttribute('href', '/presence.html#domain');
    await expect(page.locator('[data-card="billing"]')).toHaveAttribute('href', '#billing');   // inline now — never the builder's Business view
    // the profile form is pre-filled from /identity — no second load, no loadline
    await expect(page.locator('#f-name')).toHaveValue('Davis Digital Studio');
    await expect(page.locator('#f-area')).toHaveValue('Burbank, CA');
    await expect(page.locator('#f-industry')).toHaveValue('generic');
    await expect(page.locator('#main')).not.toContainText('Setting the table');
    // quick statuses, never blockers (bug 7: the card names what is connected)
    await expect(page.locator('[data-card="connections"] .st')).toContainText('1 needs attention · 2 connected — Google Analytics, Search Console');
    await expect(page.locator('[data-card="billing"] .st')).toContainText('Studio · Active');
  });

  // builder item 1192: a site made as a bakery in + New site read "General / other" here, and picking anything put that over it
  test('the kind of business is the one saved, from the same list + New site offers', async ({ page }) => {
    await installApp(page, { api: { ...API, '/settings': { data: { industry_key: 'bakery' } } } });
    await page.goto('/settings.html');
    const box = page.locator('#f-industry');
    await expect(box).toHaveValue('bakery');
    await expect(box.locator('option:checked')).toHaveText('Bakery');
    await expect(box.locator('option')).toHaveCount(galleryIndustryKeys().length);
    await expect(box.locator('optgroup')).toHaveCount(BUSINESS_KINDS.length);
  });
  test('a kind no list has is shown by its own name', async ({ page }) => {
    await installApp(page, { api: { ...API, '/settings': { data: { industry_key: 'dog_walking' } } } });
    await page.goto('/settings.html');
    await expect(page.locator('#f-industry option:checked')).toHaveText('Dog walking');
    await expect(page.locator('#f-industry')).toHaveValue('dog_walking');
  });

  // Builder item 165 (one way to save): no Save pill. Each box saves when you leave it, with only
  // its own field, and the kind of business when it's picked; a tick says so beside its label.
  test('each box saves when you leave it: PUT /identity with that field, PUT /settings for the kind of business', async ({ page }) => {
    const puts: Array<{ path: string; body: unknown }> = [];
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/**', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      puts.push({ path: new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body: route.request().postDataJSON() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...IDENTITY.data, business_name: 'DDS', industry_key: 'web_design' } }) });
    });
    await page.goto('/settings.html');
    await expect(page.locator('#f-name')).toHaveValue('Davis Digital Studio');
    await expect(page.locator('#profileSave')).toHaveCount(0);
    await expect(page.locator('#profileHint')).toHaveText('Changes save as you go.');
    await page.locator('#f-name').fill('DDS');
    await page.locator('#f-name').press('Tab');
    await expect(page.locator('#fs-f-name')).toHaveText('Saved');
    await page.locator('#f-phone').fill('555-0100');
    await page.locator('#f-phone').press('Enter');                  // Enter saves the box you're in
    await expect(page.locator('#fs-f-phone')).toHaveText('Saved');
    const opts = await page.locator('#f-industry option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    const pick = opts.includes('web_design') ? 'web_design' : opts[1];
    await page.locator('#f-industry').selectOption(pick);
    await expect(page.locator('#fs-f-industry')).toHaveText('Saved');
    expect(puts).toEqual([
      { path: '/identity', body: { business_name: 'DDS' } },
      { path: '/identity', body: { phone: '555-0100' } },
      { path: '/settings', body: { industry_key: pick } },
    ]);
    await expect(page.locator('#subline')).toContainText('DDS');
  });

  // ── studio audit 2026-10, change 5: the plan lives on Settings ──────────────
  test('a self-serve plan: the inline section reads plan · status · renews, and Manage billing POSTs /commerce/portal then follows Stripe’s url', async ({ page }) => {
    await pinClock(page, '2026-11-16T12:00:00Z');   // "renews Nov 3" is this year's (builder item 101: a day in another year says its year)
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/commerce/portal', (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { url: '/help.html?from=billing-portal' } }) })
      : route.fallback());
    await page.goto('/settings.html');
    const sec = page.locator('#billing');
    await expect(sec).toBeVisible();
    await expect(sec.getByRole('heading', { level: 2, name: 'Your plan' })).toBeVisible();   // item 166: "Plan" alone for the studio's own subscription
    await expect(page.locator('#planLine')).toHaveText('Studio · Active · renews Nov 3');
    await expect(page.locator('#planLimits')).toHaveCount(0);          // not an agency: no limits line
    await expect(page.locator('#planTeam')).toHaveCount(0);            // self-serve: the button, not the sentence
    const btn = page.locator('#manageBilling');
    await expect(btn).toHaveText('Manage billing');
    await expect(page.locator('#plan button')).toHaveCount(1);         // ONE action
    const posted = page.waitForRequest((r) => r.method() === 'POST' && /\/commerce\/portal$/.test(new URL(r.url()).pathname));
    await btn.click();
    expect((await posted).postDataJSON()).toEqual({});
    await expect(page).toHaveURL(/\/help\.html\?from=billing-portal/);
  });

  test('the Agency plan: the limits line from /agency/limits, no button, and the sentence that changes go through our team', async ({ page }) => {
    await pinClock(page, '2026-11-16T12:00:00Z');   // "renews Nov 3" is this year's (builder item 101: a day in another year says its year)
    const seen: string[] = [];
    page.on('request', (r) => { if (/\/functions\/v1\/presence\//.test(r.url())) seen.push(new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '')); });
    await installApp(page, { api: { ...API, '/portal/context': AGENCY_CTX,
      '/commerce/subscription': { data: { plan: 'agency', plan_name: 'Agency', status: 'active', can_manage_billing: false, current_period_end: '2026-11-03T00:00:00Z', in_grace: false, has_service_billing: true } },
      '/agency/limits': { data: { seats: { used: 1, limit: 3 }, sites: { used: 4, limit: 10 } } },
    } });
    await page.goto('/settings.html');
    await expect(page.locator('#planLine')).toHaveText('Agency · Active · renews Nov 3');
    await expect(page.locator('#planLimits')).toHaveText('4 of 10 sites · 1 of 3 seats');   // builder item 764: counted as Sites and + New site count them
    await expect(page.locator('#plan button')).toHaveCount(0);
    await expect(page.locator('#planTeam')).toContainText('Changes to your Agency plan go through our team.');
    await expect(page.locator('#planTeam a')).toHaveAttribute('href', /^mailto:support@davisdigitalstudio\.com\?subject=/);
    await expect(page.locator('#billing .aside')).toContainText('billed separately');
    await expect(page.locator('[data-card="billing"] .st')).toHaveText('Agency · Active');
    expect(seen).toContain('/agency/limits');
    expect(seen).not.toContain('/agency/usage');   // the Usage page's own read, which waits on the host
  });

  // builder item 764 (F507): the limits are the owner's; a count that failed is said, never left out or shown as a number
  test('the Agency plan: limits that couldn’t be read are said, and the team still counts its own seats', async ({ page }) => {
    await installApp(page, { api: { ...API, '/portal/context': AGENCY_CTX,
      '/commerce/subscription': { data: { plan: 'agency', plan_name: 'Agency', status: 'active', can_manage_billing: false } },
      '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'eric@brightstudio.example', member_id: 'm-1' } },
      '/agency/members': { data: [{ id: 'm-1', email: 'eric@brightstudio.example', role: 'owner', status: 'active', created_at: '2026-01-10T00:00:00Z' }] },
    } });
    await page.route((u) => u.pathname.endsWith('/presence/agency/limits'), (route) => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'read_failed', message: 'We couldn’t count your seats and sites just now. Try again in a moment.' }) }));
    await page.goto('/settings.html#billing');
    await expect(page.locator('#planLine')).toHaveText('Agency · Active');
    await expect(page.locator('#planLimits')).toHaveText('We couldn’t count your sites and seats just now.');
    await expect(page.locator('#seats')).toHaveText('1 seat');
  });

  test('a paused plan keeps the page’s own words and offers Update payment', async ({ page }) => {
    await installApp(page, { api: { ...API, '/commerce/subscription': { data: { plan: 'studio', plan_name: 'Studio', status: 'paused', can_manage_billing: true, current_period_end: '2026-11-03T00:00:00Z', in_grace: true } } } });
    await page.goto('/settings.html');
    await expect(page.locator('#planLine')).toContainText('Studio · Paused — payment needs attention');
    await expect(page.locator('#planLine')).toContainText('a payment didn’t go through — your site stays up while you fix it');
    await expect(page.locator('#planLine')).not.toContainText('renews');
    await expect(page.locator('#manageBilling')).toHaveText('Update payment');
    await expect(page.locator('[data-card="billing"] .st')).toHaveClass(/warn/);
  });

  test('the Plan & billing card opens the inline section; #billing deep-links to it', async ({ page }) => {
    await pinClock(page, '2026-11-16T12:00:00Z');   // "renews Nov 3" is this year's (builder item 101: a day in another year says its year)
    await installApp(page, { api: API });
    await page.goto('/settings.html');
    await page.locator('[data-card="billing"]').click();
    await expect(page.locator('#billing')).toBeVisible();
    await expect(page).toHaveURL(/settings\.html$/);                   // handled on the page, no hash hop
    await page.goto('/settings.html#billing');
    await expect(page.locator('#billing')).toBeVisible();
    await expect(page.locator('#planLine')).toHaveText('Studio · Active · renews Nov 3');
  });

  test('Domain & email: platform staff get the same desk as anyone — drilled in, the client\'s', async ({ page }) => {
    // final pass (Nov 8, F10): the operator's card used to go to the platform Health Center
    // (sales review B12); now it is the site in scope's own desk, and the platform view is a
    // staff card of its own at studio level only
    await installApp(page, { api: { ...API, '/portal/context': { data: { ...SCOPED_CTX.data, is_operator: true } } } });
    await page.goto('/settings.html?client=' + CLIENT);
    await expect(page.locator('[data-card="domains"]')).toHaveAttribute('href', /\/presence\.html.*client=.*#domain|\/presence\.html#domain.*client=/);
    await expect(page.locator('[data-card="domains"]')).toContainText('Put your site on your own domain');
    await expect(page.locator('[data-card="domains_all"]')).toHaveCount(0);
  });

  // ── scope honesty while drilled in (?client=) ───────────────────────────────
  test('drilled into a client, the page says whose settings these are and every card either carries the client or says it leaves them', async ({ page }) => {
    const seen: Array<[string, string]> = [];
    page.on('request', (r) => { if (/\/functions\/v1\/presence\//.test(r.url())) seen.push([new URL(r.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), r.headers()['x-dds-scope-site'] || '']); });
    await installApp(page, { api: { ...API, '/portal/context': SCOPED_CTX, '/identity': { data: { ...IDENTITY.data, business_name: 'Marlow’s Kitchen' } } } });
    await page.goto('/settings.html?client=' + CLIENT);
    // the title and the heading name the client; the profile section says it is theirs
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings — Marlow’s Kitchen');
    await expect(page).toHaveTitle('Settings — Marlow’s Kitchen — Studio OS');
    await expect(page.locator('#profileHead')).toHaveText('Marlow’s Kitchen’s profile');
    await expect(page.locator('#profileNote')).toContainText('These are Marlow’s Kitchen’s details, not your studio’s');
    await expect(page.locator('[data-card="studio"] b')).toHaveText('Marlow’s Kitchen’s profile');
    await expect(page.locator('#f-name')).toHaveValue('Marlow’s Kitchen');
    await expect(page.locator('label[for="f-name"]')).toHaveText('Business name');
    await expect(page.locator('label[for="f-area"]')).toHaveText('Where they work from');
    // the cards that act on a site carry the client
    await expect(page.locator('[data-card="team"]')).toHaveAttribute('href', '/sharing.html?client=' + CLIENT);
    await expect(page.locator('[data-card="connections"]')).toHaveAttribute('href', '/connections.html?client=' + CLIENT);
    await expect(page.locator('[data-card="notify"]')).toHaveAttribute('href', '#notify');   // item 126: a studio's Notifications is a part of this page, for this client's site
    await expect(page.locator('[data-card="domains"]')).toHaveAttribute('href', '/presence.html?client=' + CLIENT + '#domain');
    for (const k of ['team', 'connections', 'notify', 'domains']) await expect(page.locator(`[data-card="${k}"]`)).not.toHaveAttribute('data-noscope', /./);
    // the developer tools are the studio's: the card stays unscoped and says so
    await expect(page.locator('[data-card="dev"]')).toHaveAttribute('href', '/developer.html');
    await expect(page.locator('[data-card="dev"]')).toHaveAttribute('data-noscope', '1');
    await expect(page.locator('[data-card="dev"] b')).toHaveText('Your studio’s developer tools');
    await expect(page.locator('[data-card="dev"]')).toContainText('leaves the client');
    // the studio's own plan never shows inside a client
    await expect(page.locator('[data-card="billing"]')).toHaveCount(0);
    await expect(page.locator('#billing')).toBeHidden();
    await expect(page.locator('[data-card="connections"] .st')).toContainText('1 needs attention · 2 connected — Google Analytics, Search Console');
    expect(seen.map(([p]) => p)).not.toContain('/commerce/subscription');
    expect(seen.map(([p]) => p)).not.toContain('/agency/limits');
    expect(seen.filter(([p, scope]) => p === '/identity' && scope !== CLIENT)).toEqual([]);   // the profile read IS the client's
  });

  // builder list item 54 (Nov 2026): a studio hides the menu areas it doesn't use
  test('item 54 — Your menu: a switch per area, saved as you flip it; a failed save flips back; never inside a client or for an owner', async ({ page }) => {
    const CHOICES = [
      { key: 'sites', label: 'Sites', what: 'Every client’s website as a card, and their domains.' }, { key: 'inbox', label: 'Inbox', what: 'Messages.' },
      { key: 'customers', label: 'Customers', what: 'Your customers.' }, { key: 'pipeline', label: 'Pipeline', what: 'Deals.' },
      { key: 'projects', label: 'Projects', what: 'Work.' }, { key: 'files', label: 'Files', what: 'Photos.' },
    ];
    const puts: unknown[] = [];
    let fail = false;
    await installApp(page, { api: { ...API, '/portal/context': AGENCY_CTX } });
    await page.route(/\/functions\/v1\/presence\/agency\/nav$/, (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON(); puts.push(body);
        if (fail) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save.' }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { hidden: body.hidden, choices: CHOICES } }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { hidden: ['files'], choices: CHOICES } }) });
    });
    await page.goto('/settings.html');
    await expect(page.locator('[data-card="menu"]')).toHaveAttribute('href', '#menu');
    await page.locator('[data-card="menu"]').click();
    const sec = page.locator('#menu');
    await expect(sec).toBeVisible();
    await expect(sec.locator('[role="switch"]')).toHaveCount(6);
    await expect(sec.locator('#sw-menu-files')).toHaveAttribute('aria-checked', 'false');      // hidden reads as off
    await expect(sec.locator('#sw-menu-sites')).toHaveAttribute('aria-checked', 'true');
    await expect(sec).toContainText('Home and Settings always stay');
    await sec.locator('#sw-menu-pipeline').click();
    await expect(sec.locator('#sw-menu-pipeline')).toHaveAttribute('aria-checked', 'false');
    await expect(sec.locator('#fs-menu-pipeline')).toHaveText('Saved');   // builder item 165: the tick beside it…
    await expect(sec).toContainText('The menu changes the next time a page opens.');   // …and the note says when
    expect(puts).toEqual([{ hidden: ['files', 'pipeline'] }]);
    await sec.locator('#sw-menu-files').click();                                                   // back on
    await expect.poll(() => puts[1]).toEqual({ hidden: ['pipeline'] });   // the save leaves after the click, not with it
    await expect(sec.locator('#sw-menu-files')).toHaveAttribute('aria-checked', 'true');
    fail = true;
    await sec.locator('#sw-menu-sites').click();
    await expect(sec.locator('#fs-menu-sites')).toContainText('Couldn’t save');
    await expect(sec.locator('#sw-menu-sites')).toHaveAttribute('aria-checked', 'true');       // flipped back
    fail = false;
    await sec.locator('#fs-menu-sites').getByRole('button', { name: 'Try again' }).click();   // and Try again flips it again
    await expect(sec.locator('#sw-menu-sites')).toHaveAttribute('aria-checked', 'false');
    await expect(sec.locator('#fs-menu-sites')).toHaveText('Saved');
    // inside a client there is no such card; a plain owner has none either
    await installApp(page, { api: { ...API, '/portal/context': SCOPED_CTX } });
    await page.goto(`/settings.html?client=${CLIENT}`);
    await expect(page.locator('#cards .setcard').first()).toBeVisible();
    await expect(page.locator('[data-card="menu"]')).toHaveCount(0);
    await installApp(page, { api: API });
    await page.goto('/settings.html');
    await expect(page.locator('#cards .setcard').first()).toBeVisible();
    await expect(page.locator('[data-card="menu"]')).toHaveCount(0);
  });

  // builder list item 59 (Nov 2026): what clients see of this studio, on the Studio profile card
  test('item 59 — the Studio profile shows the name and logo clients see, and where to change the logo; never inside a client', async ({ page }) => {
    await installApp(page, { api: { ...API, '/portal/context': AGENCY_CTX, '/brand/studio': { data: { name: 'Marlow & Co', logo_url: 'https://store.example/sign/logo.png', accent: '#8c3b2e', is_default: false } } } });
    await page.route('https://store.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
    await page.goto('/settings.html');
    const look = page.locator('#studioLook');
    await expect(look).toBeVisible();
    await expect(look.locator('#studioLookName')).toHaveText('Marlow & Co');
    await expect(look.locator('#studioLookLogo')).toHaveAttribute('src', 'https://store.example/sign/logo.png');
    await expect(look.locator('#studioLookMark')).toBeHidden();
    await expect(look).toContainText('To change the logo, open Files');
    await expect(look.getByRole('link', { name: 'Files' })).toHaveAttribute('href', '/presence.html#media');   // builder item 913: the page whose photos have Set as logo
    // no logo yet: the initial on the studio's colour, and how to add one
    await installApp(page, { api: { ...API, '/portal/context': AGENCY_CTX, '/brand/studio': { data: { name: 'Harbor Dental', logo_url: null, accent: '#2f5d8a', is_default: false } } } });
    await page.goto('/settings.html');
    await expect(look.locator('#studioLookMark')).toHaveText('H');
    await expect(look.locator('#studioLookLogo')).toBeHidden();
    await expect(look).toContainText('Add a logo in Files');
    await expect(look.getByRole('link', { name: 'Files' })).toHaveAttribute('href', '/presence.html#media');
    // inside a client the studio's own look is not shown
    await installApp(page, { api: { ...API, '/portal/context': SCOPED_CTX, '/brand/studio': { data: { name: 'X', logo_url: null, accent: '', is_default: false } } } });
    await page.goto(`/settings.html?client=${CLIENT}`);
    await expect(page.locator('#cards .setcard').first()).toBeVisible();
    await expect(page.locator('#studioLook')).toBeHidden();
  });

  // builder list item 58 (Nov 2026): the monthly report email to a client, set once per client
  test('item 58 — Monthly report: inside a client only; the switch saves as it flips; the line saves; a preview goes to you; a failed save flips back', async ({ page }) => {
    const puts: unknown[] = []; let previews = 0; let fail = false;
    let state: Record<string, unknown> = { enabled: false, note: '', last_month: null as string | null, last_result: null, tries: null, blocked: null, updated_by: null, updated_at: null, note_max: 600, next_month: '2026-11' };
    await installApp(page, { api: { ...API, '/portal/context': SCOPED_CTX } });
    await page.route(/\/functions\/v1\/presence\/report\/monthly(\/preview)?$/, (route) => {
      const m = route.request().method();
      if (m === 'POST') { previews++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { sent_to: 'eric@example.com' } }) }); }
      if (m === 'PUT') {
        const body = route.request().postDataJSON(); puts.push(body);
        if (fail) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'write_failed', message: 'That didn’t save.' }) });
        if (body.enabled === true && state.blocked) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'cannot_send', blocked: state.blocked, message: 'It can’t go out: there’s no email on their record. Add their email on their record, then switch it on.' }) });
        state = { ...state, ...body }; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: state }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: state }) });
    });
    await page.goto(`/settings.html?client=${CLIENT}`);
    await expect(page.locator('[data-card="report"]')).toHaveAttribute('href', '#report');
    await page.locator('[data-card="report"]').click();
    const sec = page.locator('#report');
    await expect(sec).toBeVisible();
    await expect(sec.locator('#sw-report')).toHaveAttribute('aria-checked', 'false');
    await expect(sec.locator('#reportLast')).toHaveText('');
    await sec.locator('#sw-report').click();
    await expect(sec.locator('#sw-report')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.dds-toast').last()).toContainText('On. The first report goes out on the 4th to 6th of next month.');
    await expect(sec.locator('#reportLast')).toContainText('Nothing sent yet');
    expect(puts).toEqual([{ enabled: true }]);
    await sec.locator('#report-note').fill('Thanks for a great month!');
    await sec.locator('#report-note').press('Tab');                 // builder item 165: the line saves when it's left
    await expect(sec.locator('#fs-report-note')).toHaveText('Saved');
    expect(puts[1]).toEqual({ note: 'Thanks for a great month!' });
    await sec.locator('#reportPreview').click();
    await expect(sec.locator('#reportMsg')).toContainText('Sent to eric@example.com');
    expect(previews).toBe(1);
    fail = true;
    await sec.locator('#sw-report').click();
    await expect(page.locator('.dds-toast').last()).toContainText('That didn’t save.');
    await expect(sec.locator('#sw-report')).toHaveAttribute('aria-checked', 'true');          // flipped back
    // a month already sent is named, from what happened, not the bare mark
    fail = false; state = { ...state, last_month: '2026-10', last_result: { month: '2026-10', status: 'sent', reason: null, at: '2026-11-01T00:15:00Z' } };
    await page.goto(`/settings.html?client=${CLIENT}`);
    await expect(page.locator('#reportLast')).toContainText('Last sent: the October 2026 report.');
    await expect(page.locator('#reportWarn')).toBeHidden();
    // Nov 10 review: a month skipped says why
    state = { ...state, last_result: { month: '2026-10', status: 'skipped', reason: 'unsubscribed', at: '2026-11-01T00:15:00Z' } };
    await page.goto(`/settings.html?client=${CLIENT}`);
    await expect(page.locator('#reportLast')).toHaveText('The October 2026 report wasn’t sent: they unsubscribed from emails.');
    // a client with no email: the card warns, and switching on is refused and flips back
    state = { ...state, enabled: false, last_result: null, blocked: 'no_email' };
    await page.goto(`/settings.html?client=${CLIENT}`);
    await expect(page.locator('#reportWarn')).toBeVisible();
    await expect(page.locator('#reportWarn')).toHaveText('This client can’t get the report: there’s no email on their record. Add their email on their record.');
    await page.locator('#sw-report').click();
    await expect(page.locator('.dds-toast').last()).toContainText('It can’t go out: there’s no email on their record.');
    await expect(page.locator('#sw-report')).toHaveAttribute('aria-checked', 'false');
    state = { ...state, blocked: null };
    // at the studio level there is no such card
    await installApp(page, { api: { ...API, '/portal/context': AGENCY_CTX } });
    await page.goto('/settings.html');
    await expect(page.locator('#cards .setcard').first()).toBeVisible();
    await expect(page.locator('[data-card="report"]')).toHaveCount(0);
  });

  test('cards a plan or role does not include are left out; the billing card is owner-only', async ({ page }) => {
    const ctx = { data: {
      site_role: 'business_owner', edition: 'presence', edition_key: 'cms_only', edition_name: 'CMS', edition_features: ['website', 'forms'],
      is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish'],
      landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
    } };
    await installApp(page, { api: { ...API, '/portal/context': ctx } });
    await page.goto('/settings.html?client=' + CLIENT);
    await expect(page.locator('[data-card="studio"]')).toBeVisible();
    await expect(page.locator('[data-card="domains"]')).toBeVisible();
    await expect(page.locator('[data-card="team"]')).toHaveCount(0);        // no client_portal / invite
    await expect(page.locator('[data-card="connections"]')).toHaveCount(0); // no 'connected'
    await expect(page.locator('[data-card="dev"]')).toHaveCount(0);
    await expect(page.locator('[data-card="billing"]')).toHaveCount(0);     // scoped into a client: never the studio's own billing
  });

  test('the old /presence.html#settings deep link still opens the builder’s Business view — and before the data lands', async ({ page }) => {
    const PRESENCE_API = {
      '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Marlow’s Kitchen' }, location: {} } },
      '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
      '/media': { data: [] }, '/settings': { data: {} }, '/health': { data: {} }, '/notes': { data: [] },
      '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'e2e-draft-hash' } },
      '/moments': { data: [] }, '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false, updated_at: null, updated_by: null } },
      '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
    };
    await installApp(page, { api: PRESENCE_API });
    // hold the slowest read of the wave: the page must NOT sit on Today's loadline meanwhile
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/media*', async (route) => { await held; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) }); });
    await page.goto('/presence.html#settings');
    await expect(page.locator('#view-business')).toBeVisible();
    await expect(page.locator('#view-today')).toBeHidden();
    release();
    await expect(page.locator('#view-business')).toBeVisible();
  });
});

test.describe('Closing the account lives on Settings', () => {
  test('two presses to ask, and it can be canceled', async ({ page }) => {
    await installApp(page, { api: API });
    const posts: string[] = [];
    await page.route('**/functions/v1/presence/commerce/delete-*', (route) => {
      posts.push(new URL(route.request().url()).pathname.split('/').pop()!);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { completes_within_days: 14, message: 'Canceled.' } }) });
    });
    await page.goto('/settings.html#billing');
    await page.locator('#deleteCard summary').click();
    const ask = page.locator('#deleteAsk'), cancel = page.locator('#deleteCancel');
    await expect(cancel).toBeHidden();
    await ask.click();
    await expect(ask).toContainText('Are you sure?');
    expect(posts).toEqual([]);
    await ask.click();
    await expect(ask).toHaveText('Scheduled. Completes in 14 days');
    await expect(ask).toBeDisabled();
    await expect(cancel).toBeVisible();
    await cancel.click();
    await expect(ask).toHaveText('Request deletion');
    await expect(ask).toBeEnabled();
    await expect(cancel).toBeHidden();
    expect(posts).toEqual(['delete-request', 'delete-cancel']);
  });
  test('what upgrading adds is on the plan card', async ({ page }) => {
    const ctx = (AGENCY_CTX as any).data;
    await installApp(page, { api: { ...API, '/portal/context': { data: { ...ctx, upsell: { name: 'Studio OS', monthly: 99, gains: ['relationship'], gives_up: ['managed_service'] } } } } });
    await page.goto('/settings.html#billing');
    const line = page.locator('#planUpsell');
    await expect(line).toContainText('Studio OS (from $99/mo) adds Customers & Pipeline.');
    await expect(line).toContainText('switches off our managed service');
    await expect(line.getByRole('link', { name: /Ask about upgrading/ })).toHaveAttribute('href', /^mailto:/);
  });
});

// ── Four switches, not a workflow builder (benchmark 2026-10, item 6) ─────────
// Acknowledge new enquiries · remind unpaid invoices −7/due/+N · nudge me on a
// quiet deal · ask for a review N days after a project is done (list item 29) —
// each default off, each showing the exact sentence it sends, each
// saving itself to /settings the moment it is flipped. Plus the per-stage
// "stale after" (item 13). The studio's own; never shown while scoped.
test.describe('Settings — automations', () => {
  const SAVED = { industry_key: 'generic', auto_ack_enquiries: true, invoice_reminders: true, invoice_remind_after_days: 5, deal_nudges: false, deal_nudge_days: 7, stage_stale_days: { proposal: 7 } };
  /** record every PUT and answer it the way the route does: the whole row, with the patch applied */
  const puts = async (page: import('@playwright/test').Page, base: Record<string, unknown>) => {
    const out: Array<{ path: string; body: Record<string, unknown> }> = [];
    const row = { ...base };
    await page.route('**/functions/v1/presence/**', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      const body = route.request().postDataJSON();
      out.push({ path: new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), body });
      Object.assign(row, body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...row } }) });
    });
    return out;
  };

  test('the card opens the section: the recipes and seven switches, all off by default (and the one that already goes, on), each with the sentence it will send', async ({ page }) => {
    await installApp(page, { api: API });
    await page.goto('/settings.html');
    await page.locator('[data-card="auto"]').click();
    await expect(page.locator('#automations')).toBeVisible();
    await expect(page.locator('#automations [role="switch"]')).toHaveCount(8);   // sales item 87 added three, 390 the document reminder
    await expect(page.locator('#recipes [data-recipe]')).toHaveCount(6);
    await expect(page.locator('#recipes [data-recipe-on]')).toHaveCount(6);       // none on yet
    for (const id of ['sw-ack', 'sw-inv', 'sw-deal', 'sw-rev', 'sw-fu', 'sw-inv2', 'sw-exp']) await expect(page.locator('#' + id)).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#say-ack')).toHaveText('Thanks for getting in touch — we’ve got your message, and we’ll get back to you as soon as we can.');
    await expect(page.locator('#say-inv')).toContainText('Just a friendly nudge: the invoice for $1,250.00 is still open.');
    await expect(page.locator('#say-deal')).toHaveText('Nothing has happened on this deal for 3 days. The proposal is with them. They haven’t opened it yet. You’ll be told when they answer. A short note from you can help.');
    await expect(page.locator('#n-inv')).toHaveValue('2');
    await expect(page.locator('#n-deal')).toHaveValue('3');
    await expect(page.locator('#say-rev')).toContainText('If you have a moment, we’d love a quick review — it really helps.');
    await expect(page.locator('#n-rev')).toHaveValue('3');
  });

  test('the review switch: flipping it and changing its days each save just that field', async ({ page }) => {
    await installApp(page, { api: { ...API, '/settings': { data: { ...SAVED, review_requests: false, review_request_after_days: 3 } } } });
    const sent = await puts(page, { ...SAVED, review_requests: false, review_request_after_days: 3 });
    await page.goto('/settings.html#automations');
    await expect(page.locator('#sw-rev')).toHaveAttribute('aria-checked', 'false');
    await page.locator('#sw-rev').click();
    await expect(page.locator('#sw-rev')).toHaveAttribute('aria-checked', 'true');
    await page.locator('#n-rev').fill('5');
    await expect(page.locator('#n-rev-echo')).toHaveText('5');
    await page.locator('#n-rev').press('Tab');
    await expect.poll(() => sent.map((p) => p.body)).toEqual([{ review_requests: true }, { review_request_after_days: 5 }]);
  });

  test('a slow answer to the switch never puts the old number back in the sentence while a new one is typed', async ({ page }) => {
    await installApp(page, { api: { ...API, '/settings': { data: { ...SAVED, review_requests: false, review_request_after_days: 3 } } } });
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/functions/v1/presence/settings', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      await held;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...SAVED, review_requests: true, review_request_after_days: 3 } }) });
    });
    await page.goto('/settings.html#automations');
    await page.locator('#sw-rev').click();
    await page.locator('#n-rev').fill('5');
    await expect(page.locator('#n-rev-echo')).toHaveText('5');
    release();
    await expect(page.locator('#fs-row-rev')).toHaveText('Saved');   // builder item 165: the tick under the row's title
    await expect(page.locator('#n-rev')).toHaveValue('5');
    await expect(page.locator('#n-rev-echo')).toHaveText('5');
  });

  test('a saved row paints on; flipping a switch PUTs just that field and the sentence follows N', async ({ page }) => {
    await installApp(page, { api: { ...API, '/settings': { data: SAVED } } });
    const sent = await puts(page, SAVED);
    await page.goto('/settings.html#automations');
    await expect(page.locator('#sw-ack')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#sw-inv')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#sw-deal')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#n-inv')).toHaveValue('5');
    await expect(page.locator('#n-inv-echo')).toHaveText('5');
    await expect(page.locator('#say-deal')).toHaveText('Nothing has happened on this deal for 7 days. The proposal is with them. They haven’t opened it yet. You’ll be told when they answer. A short note from you can help.');
    await expect(page.locator('#st-proposal')).toHaveValue('7');
    await expect(page.locator('#st-lead')).toHaveValue('');
    await page.locator('#sw-deal').click();
    await expect(page.locator('#sw-deal')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#fs-row-deal')).toHaveText('Saved');   // builder item 165: beside what changed, not a passing toast
    await page.locator('#sw-inv').click();
    await expect.poll(() => sent.length).toBe(2);
    await page.locator('#n-deal').fill('10');
    await page.locator('#n-deal').press('Tab');
    await expect(page.locator('#say-deal')).toHaveText('Nothing has happened on this deal for 10 days. The proposal is with them. They haven’t opened it yet. You’ll be told when they answer. A short note from you can help.');
    await expect.poll(() => sent.length).toBe(3);
    await page.locator('#st-lead').fill('21');
    await page.locator('#st-lead').press('Tab');
    await expect.poll(() => sent.map((p) => p.body)).toEqual([
      { deal_nudges: true },
      { invoice_reminders: false },
      { deal_nudge_days: 10 },
      { stage_stale_days: { proposal: 7, lead: 21 } },
    ]);
    expect(sent.every((p) => p.path === '/settings')).toBe(true);
  });

  test('a refused save flips the switch back and says so beside it, with Try again', async ({ page }) => {
    let fail = true, tries = 0;
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/settings', (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      tries++;
      return fail ? route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"write_failed","message":"That didn’t save — nothing was changed. Please try again."}' })
        : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: route.request().postDataJSON() }) });
    });
    await page.goto('/settings.html#automations');
    await page.locator('#sw-ack').click();
    const said = page.locator('#fs-row-ack');
    await expect(said).toContainText('Couldn’t save');           // builder item 165: said in the row
    await expect(page.locator('#sw-ack')).toHaveAttribute('aria-checked', 'false');
    fail = false;
    await said.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('#sw-ack')).toHaveAttribute('aria-checked', 'true');
    await expect(said).toHaveText('Saved');
    expect(tries).toBe(2);
  });

  // builder item 165: the words you type are never thrown away by a save that didn't go
  test('own words whose save didn’t go stay in the box, marked, with Try again', async ({ page }) => {
    let fail = true;
    const sent: unknown[] = [];
    await installApp(page, { api: API });
    await page.route('**/functions/v1/presence/settings', (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      sent.push(route.request().postDataJSON());
      return fail ? route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"write_failed"}' })
        : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: route.request().postDataJSON() }) });
    });
    await page.goto('/settings.html#automations');
    const box = page.locator('#w-ack');
    await box.fill('Thanks — we’ll call you back today.');
    await box.press('Tab');
    await expect(page.locator('#fs-w-ack')).toContainText('Couldn’t save');
    await expect(box).toHaveValue('Thanks — we’ll call you back today.');
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    await page.locator('#sw-deal').click();                       // another save repaints the card…
    await expect(page.locator('#fs-row-deal')).toContainText('Couldn’t save');
    await expect(box).toHaveValue('Thanks — we’ll call you back today.');   // …and the words stay
    fail = false;
    await page.locator('#fs-w-ack').getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('#fs-w-ack')).toHaveText('Saved');
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    expect(sent.filter((b) => (b as Record<string, unknown>).auto_ack_message !== undefined)).toEqual([{ auto_ack_message: 'Thanks — we’ll call you back today.' }, { auto_ack_message: 'Thanks — we’ll call you back today.' }]);
  });

  test('drilled into a client the studio’s switches stay out of sight; their website’s two replies show', async ({ page }) => {
    await installApp(page, { api: { ...API, '/portal/context': SCOPED_CTX } });
    await page.goto('/settings.html?client=' + CLIENT + '#automations');
    await expect(page.locator('[data-card="auto"]')).toHaveCount(0);
    await expect(page.locator('[data-card="replies"]')).toBeVisible();   // sales item 87
    await expect(page.locator('#automations')).toBeVisible();
    await expect(page.locator('#sw-ack')).toBeVisible();
    await expect(page.locator('#sw-fu')).toBeVisible();
    for (const id of ['sw-inv', 'sw-deal', 'sw-rev', 'sw-exp']) await expect(page.locator('#' + id)).toBeHidden();
    await expect(page.locator('#recipes [data-recipe]')).toHaveCount(2);
    await expect(page.locator('#stages')).toBeHidden();
  });
});
// ── Oct 2026 studio audit, change 6: the agency's TEAM lives on Settings ──────
// /agency/members existed with no page (the only way to add a seat was an
// operator-only route). Agency members at studio level get a Team card and an
// inline section: the seats, every member with a role, invite / change role /
// remove for owners and admins. Never on a client's settings; never for a plain
// studio owner (who has no agency).
test.describe('Settings — the agency team', () => {
  // the REAL /agency/me shape — agency · role · plan · branding · email · member_id
  // (routes.ts). The page knows its own row from email or member_id; the shape is
  // pinned server-side by tests/presence/agency_members_guard_test.mjs, so a server
  // that stopped returning them fails there, not silently here.
  const ME = { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, email: 'eric@brightstudio.example', member_id: 'm-1' } };
  const MEMBERS = { data: [
    { id: 'm-1', email: 'eric@brightstudio.example', role: 'owner', status: 'active', created_at: '2026-01-10T00:00:00Z' },
    { id: 'm-2', email: 'sam@brightstudio.example', role: 'designer', status: 'active', created_at: '2026-06-01T00:00:00Z' },
  ] };
  const LIMITS = { data: { seats: { used: 2, limit: 3 }, sites: { used: 3, limit: 10 } } };
  const teamApi = { ...API, '/portal/context': AGENCY_CTX, '/agency/me': ME, '/agency/members': MEMBERS, '/agency/limits': LIMITS,
    '/commerce/subscription': { data: { plan: 'agency', plan_name: 'Agency', status: 'active', can_manage_billing: false } } };

  test('an owner sees the Team card, the seats, every member with a role select, and the invite form', async ({ page }) => {
    await installApp(page, { api: teamApi });
    await page.goto('/settings.html');
    const card = page.locator('[data-card="agency_team"]');
    await expect(card).toContainText('Team');
    await expect(card.locator('.st')).toHaveText('2 on the team');
    // the client-portal card is retitled for an agency: it is about the CLIENTS, not the team
    await expect(page.locator('[data-card="team"] b')).toHaveText('Sharing & access');
    await card.click();
    await expect(page.locator('#team')).toBeVisible();
    await expect(page.locator('#seats')).toHaveText('2 of 3 seats');
    const rows = page.locator('#people .member');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('eric@brightstudio.example');
    await expect(rows.nth(0)).toContainText('Owner · you');           // your own row: no controls on yourself
    await expect(rows.nth(0).locator('select, button')).toHaveCount(0);
    await expect(rows.nth(1).locator('select[data-role]')).toHaveValue('designer');
    await expect(rows.nth(1).getByRole('button', { name: 'Remove' })).toBeVisible();
    await expect(page.locator('#inviteForm')).toBeVisible();
    await expect(page.locator('#inv-role option')).toHaveCount(7);     // every role but owner
    await expect(page.locator('#inv-role')).toHaveValue('account_manager');
  });

  test('Invite POSTs /agency/members {email, role}; the new member joins the list and the count moves', async ({ page }) => {
    await installApp(page, { api: teamApi });
    await page.route('**/functions/v1/presence/agency/members', (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'm-3', email: 'jo@brightstudio.example', role: 'support', status: 'active', emailed: true } }) })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MEMBERS) }));
    await page.goto('/settings.html#team');
    await expect(page.locator('#planLimits')).toHaveText('3 of 10 sites · 2 of 3 seats');   // drawn before the invite, so it has to follow it
    await page.locator('#inv-email').fill('jo@brightstudio.example');
    await page.locator('#inv-role').selectOption('support');
    const posted = page.waitForRequest((r) => r.method() === 'POST' && /\/agency\/members$/.test(new URL(r.url()).pathname));
    await page.locator('#inviteBtn').click();
    expect((await posted).postDataJSON()).toEqual({ email: 'jo@brightstudio.example', role: 'support' });
    await expect(page.locator('.dds-toast')).toContainText('Invited — they get an email with a sign-in link.');
    await expect(page.locator('#people .member')).toHaveCount(3);
    await expect(page.locator('#people .member').nth(2)).toContainText('jo@brightstudio.example');
    await expect(page.locator('[data-card="agency_team"] .st')).toHaveText('3 on the team');
    await expect(page.locator('#seats')).toHaveText('3 of 3 seats');   // builder item 764: here and on the plan's line
    await expect(page.locator('#planLimits')).toHaveText('3 of 10 sites · 3 of 3 seats');
    await expect(page.locator('#inv-email')).toHaveValue('');
  });

  test('a role change PATCHes /agency/members/:id; Remove is a two-press action that PATCHes status revoked', async ({ page }) => {
    await installApp(page, { api: teamApi });
    const patches: Array<{ path: string; body: unknown }> = [];
    await page.route('**/functions/v1/presence/agency/members/*', (route) => {
      patches.push({ path: new URL(route.request().url()).pathname.replace(/^.*\/presence/, ''), body: route.request().postDataJSON() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { id: 'm-2', email: 'sam@brightstudio.example', ...(route.request().postDataJSON() as object) } }) });
    });
    await page.goto('/settings.html#team');
    await page.locator('select[data-role="m-2"]').selectOption('account_manager');
    await expect(page.locator('#fs-m-m-2')).toHaveText('Saved');   // builder item 165: beside the role it changed
    const remove = page.locator('#people .member').nth(1).getByRole('button', { name: /Remove/ });
    await remove.click();                                               // arms
    await expect(remove).toContainText('Press again');
    expect(patches).toHaveLength(1);                                    // nothing sent yet
    await remove.click();                                               // fires
    await expect(page.locator('#people .member').nth(1)).toHaveClass(/revoked/);
    await expect(page.locator('#people .member').nth(1)).toContainText('removed');
    await expect(page.locator('#seats')).toHaveText('1 of 3 seats');
    await expect(page.locator('#people .member').nth(1).getByRole('button', { name: 'Restore' })).toBeVisible();
    expect(patches).toEqual([
      { path: '/agency/members/m-2', body: { role: 'account_manager' } },
      { path: '/agency/members/m-2', body: { status: 'revoked' } },
    ]);
  });

  // Post-merge review of #47: the "no controls on your own row" guard read an email
  // /agency/me never returned, so in production an owner could demote or remove
  // themselves. /agency/me now returns email + member_id, and the server refuses the
  // caller's own row and the last owner with a plain-words 409 the page shows.
  test('your own row is known by member_id alone; a refused change shows the server’s words and the row stays as it was', async ({ page }) => {
    const twoOwners = { data: [MEMBERS.data[0], { ...MEMBERS.data[1], role: 'owner' }] };
    await installApp(page, { api: { ...teamApi, '/agency/members': twoOwners,
      '/agency/me': { data: { agency: 'Bright Studio', role: 'owner', plan: 'agency', branding: {}, member_id: 'm-1' } } } });   // no email: the id is enough
    const patches: unknown[] = [];
    await page.route('**/functions/v1/presence/agency/members/*', (route) => {
      patches.push(route.request().postDataJSON());
      return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'last_owner', message: 'The team needs at least one owner. Make someone else an owner first.' }) });
    });
    await page.goto('/settings.html#team');
    const rows = page.locator('#people .member');
    await expect(rows.nth(0)).toContainText('Owner · you');
    await expect(rows.nth(0).locator('select, button')).toHaveCount(0);                 // matched by member_id, no email needed
    // a refused role change: beside it, the server's sentence (item 165); the select goes back
    const sel = page.locator('select[data-role="m-2"]');
    await expect(sel).toHaveValue('owner');
    await sel.selectOption('designer');
    await expect(page.locator('#fs-m-m-2')).toHaveText('Couldn’t save. The team needs at least one owner. Make someone else an owner first.');
    await expect(sel).toHaveValue('owner');
    await expect(sel).toBeEnabled();
    // a refused removal: the row is NOT marked removed and Remove is usable again
    const remove = rows.nth(1).getByRole('button', { name: /Remove/ });
    await remove.click(); await remove.click();
    await expect(page.locator('.dds-toast').last()).toContainText('The team needs at least one owner.');
    await expect(rows.nth(1)).not.toHaveClass(/revoked/);
    await expect(rows.nth(1)).not.toContainText('removed');
    await expect(remove).toBeEnabled();
    expect(patches).toEqual([{ role: 'designer' }, { status: 'revoked' }]);
  });

  test('a designer sees the team read-only; a plain studio owner has no Team card; a drilled-in operator has none either', async ({ page }) => {
    await installApp(page, { api: { ...teamApi, '/agency/me': { data: { ...ME.data, role: 'designer', email: 'sam@brightstudio.example' } } } });
    await page.goto('/settings.html#team');
    await expect(page.locator('#people .member')).toHaveCount(2);
    await expect(page.locator('#people select')).toHaveCount(0);
    await expect(page.locator('#people button')).toHaveCount(0);
    await expect(page.locator('#inviteForm')).toBeHidden();
    // no agency → no Team card (the default STUDIO context)
    await installApp(page, { api: API });
    await page.goto('/settings.html');
    await expect(page.locator('[data-card="studio"]')).toBeVisible();
    await expect(page.locator('[data-card="agency_team"]')).toHaveCount(0);
    await expect(page.locator('[data-card="team"] b')).toHaveText('Team & access');
    // drilled into a client → the client's settings never show the studio's team
    await installApp(page, { api: { ...teamApi, '/portal/context': SCOPED_CTX } });
    await page.goto('/settings.html?client=' + CLIENT);
    await expect(page.locator('[data-card="studio"]')).toBeVisible();
    await expect(page.locator('[data-card="agency_team"]')).toHaveCount(0);
    await expect(page.locator('#team')).toBeHidden();
  });
});

// ── Wave 2 doors (Oct 2026 studio audit bug 7): the Connections card always says what is connected ──
test.describe('Settings — the Connections card status', () => {
  test('nothing connected → "Nothing connected yet" (never a blank card)', async ({ page }) => {
    await installApp(page, { api: { ...API, '/connections': { data: { edition: 'studio_os', note: '', groups: {
      'Google': [{ key: 'google_analytics', label: 'Google Analytics', connection: { status: 'disconnected', health: 'unknown' } }],
    } } } } });
    await page.goto('/settings.html');
    await expect(page.locator('[data-card="connections"] .st')).toContainText('Nothing connected yet');
  });
  test('many connected → the count, the first two names, and how many more', async ({ page }) => {
    await installApp(page, { api: { ...API, '/connections': { data: { edition: 'studio_os', note: '', groups: {
      'Google': [
        { key: 'google_analytics', label: 'Google Analytics', connection: { status: 'connected', health: 'ok' } },
        { key: 'google_search_console', label: 'Search Console', connection: { status: 'connected', health: 'ok' } },
        { key: 'google_business_profile', label: 'Business Profile', connection: { status: 'connected', health: 'ok' } },
      ],
    } } } } });
    await page.goto('/settings.html');
    await expect(page.locator('[data-card="connections"] .st')).toContainText('3 connected — Google Analytics, Search Console +1');
  });
});

// ── Sales review item 38 (Nov 2026): name the four open deal stages ──────────
test.describe('Settings — deal stage names', () => {
  const STAGES = { data: { labels: { lead: 'New lead', qualified: 'Qualified', proposal: 'Proposal sent', contract: 'Agreement out', won: 'Won', lost: 'Not a fit' }, custom: {}, defaults: {} } };
  // builder item 165: a name saves when its box is left (no Save stage names button)
  test('rename two stages: each saves through /sales/stages when it is left, and the boxes beside them follow', async ({ page }) => {
    let sent: unknown = null;
    await installApp(page, { api: { ...API, '/sales/stages': STAGES } });
    await page.route('**/functions/v1/presence/sales/stages', (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      sent = route.request().postDataJSON();
      // the server keeps the names it was sent (a blank one goes back to its usual name)
      const names = (sent as { names: Record<string, string> }).names, custom: Record<string, string> = {};
      for (const [k, v] of Object.entries(names)) if (v) custom[k] = v;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { labels: { ...STAGES.data.labels, ...custom }, custom } }) });
    });
    await page.goto('/settings.html#automations');
    await expect(page.locator('#stageGrid')).toBeVisible();
    await expect(page.getByLabel('Your name for New lead')).toHaveValue('');
    await expect(page.locator('#stageGrid .c-name input')).toHaveCount(4);               // Won and Not a fit keep their names
    await page.getByLabel('Your name for New lead').fill('Enquiry');
    await page.getByLabel('Your name for New lead').press('Tab');
    await expect(page.locator('#fs-stage-lead')).toHaveText('Saved');
    await page.getByLabel('Your name for Proposal sent').fill('Quote sent');
    await page.getByLabel('Your name for Proposal sent').press('Tab');
    await expect(page.locator('#fs-stage-proposal')).toHaveText('Saved');
    await expect.poll(() => sent).toEqual({ names: { lead: 'Enquiry', qualified: '', proposal: 'Quote sent', contract: '' } });
    // the chance and stalled boxes in those rows say the new names to a screen reader
    await expect(page.getByLabel('Chance a deal at Enquiry closes, in percent')).toHaveCount(1);
    await expect(page.getByLabel('Stale after days — Quote sent')).toHaveCount(1);
  });
});
