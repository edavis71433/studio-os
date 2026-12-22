import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { galleryPayload } from '../../supabase/functions/presence/lib/design_gallery.ts';
import { openingsPayload } from '../../supabase/functions/presence/lib/kind_openings.ts';
import { siteVocab, tradeWords } from '../../supabase/functions/presence/lib/industry_vocab.ts';

// Builder items 481, 482 and 483 in + New site.
// 481: a believable first draft took 22 presses and 5 to 12 minutes. The questions (three services, the town, what
//      makes them different) now sit outside the AI tick and go on the site as typed, and the site they make is drawn
//      beside them, page by page, before Create (GET /agency/designs/:slug/draft, a read; nothing is saved).
// 482: a booking page and a blog are ticks in the same sheet.
// 483: for a customer whose New website questionnaire is answered, one press fills the boxes, and the photos they sent
//      take the place of the stand-ins.
// Hermetic: the server's draft is stood in by a small page that repeats what it was asked, so the test reads it back.

const TEMPLATES = [['atelier', 'Atelier'], ['aurora', 'Aurora'], ['business-classic', 'Business Classic'], ['editorial', 'Editorial'],
  ['harbor', 'Harbor'], ['meadow', 'Meadow'], ['restaurant-classic', 'Restaurant Classic'], ['slate', 'Slate']].map(([slug, name]) => ({ slug, name }));
const SITES_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const studioContext = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES,
  is_agency: true, is_operator: false, sees_full_workspace: true, is_client_portal: false,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: SITES_NAV, plan_key: 'agency', upsell: null,
} };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const CID = 'cccccccc-4830-4483-8483-cccccccccccc';
const P1 = 'f1000000-0000-4000-8000-000000004831', P2 = 'f1000000-0000-4000-8000-000000004832';
const TINY = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#888"/></svg>');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Ask = { slug: string; q: Record<string, any> };
async function openSheet(page: Page, opts: { customer?: boolean; answers?: Record<string, unknown> | null; made?: Record<string, unknown> } = {}) {
  const made: Array<Record<string, unknown>> = [], asks: Ask[] = [], drafts: Array<Record<string, unknown>> = [];
  await installApp(page, { api: {
    '/portal/context': studioContext,
    '/agency/sites': { data: [], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90, room: { used: 0, limit: 25, full: false } },
    '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
    '/agency/designs': { data: galleryPayload(TEMPLATES, openingsPayload()) },
    '/agency/kits': { data: [] },
    [`/sales/customers/${CID}`]: { data: { client_id: CID, business_name: 'Ridge Plumbing', person: { name: 'Rae Ridge', email: 'rae@ridge.example' }, website: { state: 'none' }, offers: { create_website: true, invite: true } } },
    [`/agency/customers/${CID}/start-answers`]: { data: opts.answers === undefined ? { found: false, photos: [] } : opts.answers },
  } });
  // the server's draft, stood in: a page saying what it was asked, with a menu. A POST with the answers in its body,
  // never in the address
  await page.route(/\/functions\/v1\/presence\/agency\/designs\/[a-z0-9-]+\/draft(\?|$)/, (route: Route) => {
    const req = route.request(), u = new URL(req.url()), slug = u.pathname.split('/').slice(-2)[0];
    expect(req.method()).toBe('POST');
    expect(u.search).toBe('');
    const q = req.postDataJSON() || {}, about = q.about || {}, make = q.make || {}, photos: string[] = Array.isArray(q.photos) ? q.photos : [];
    asks.push({ slug, q });
    const pages = [{ key: 'home', label: 'Home', path: '/' }, { key: 'services', label: 'Services', path: '/services/' }, { key: 'about', label: 'About', path: '/about/' },
      ...(make.blog ? [{ key: 'updates', label: 'Updates', path: '/updates/' }] : []), { key: 'contact', label: 'Contact', path: '/contact/' },
      ...(make.booking ? [{ key: 'book', label: 'Book a visit', path: '/book-a-visit/' }] : [])];   // path: for the stood-in page's own menu
    if (!pages.some((p) => p.key === q.page)) return route.fulfill(json({ error: 'not_found' }, 404));
    const html = `<!doctype html><html><body><nav>${pages.map((p) => `<a href="${p.path}">${p.label}</a>`).join(' ')}</nav><main><h1 id="pv-page">${esc(String(q.page))}</h1>`
      + `<p id="pv-name">${esc(q.name || '')}</p><p id="pv-look">${esc(slug)} ${esc(q.opening || '')}</p><ul id="pv-services">${(about.services || []).map((s: string) => `<li>${esc(s)}</li>`).join('')}</ul>`
      + `<p id="pv-town">${esc(about.town || '')}</p><p id="pv-diff">${esc(about.different || '')}</p><p id="pv-photos">${photos.length}</p></main></body></html>`;
    return route.fulfill(json({ data: { html, pages, photos: photos.length } }));
  });
  await page.route(/\/functions\/v1\/presence\/agency\/sites$/, async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON(); made.push(body);
    return route.fulfill(json({ data: { site_id: 's-made', client_id: 'c-made', name: String(body.business_name), kit: null, look: null, industry: null, photo: 'stock', for_customer: !!body.client_id, ...(opts.made || {}) } }, 201));
  });
  await page.route(/\/functions\/v1\/presence\/agency\/sites\/s-made\/first-draft$/, (route: Route) => { drafts.push(route.request().postDataJSON()); return route.fulfill(json({ data: { written: true, services: 3, questions: 3, photos: 'stock' } })); });
  await pinClock(page);   // the answers carry the day they came
  if (opts.customer) {
    await page.goto(`/sites.html?for=${CID}`);
  } else {
    await page.goto('/sites.html');
    await page.getByRole('button', { name: '+ New site' }).first().click();
  }
  const dlg = page.locator('#newDlg');
  await expect(dlg.locator('#new-designs .dcard')).toHaveCount(8);
  const frame = page.frameLocator('#new-pv-frame');
  return { dlg, frame, made, asks, drafts };
}

// Builder item 873: "Their 3 services is on the site", "Their where they work is on the site", and a shop's said services
test.describe('the ready card says it right (builder item 873)', () => {
  const words = (kind: string, design = '') => tradeWords(siteVocab(kind, design));
  test('one answer or several, on its own line', async ({ page }) => {
    await openSheet(page);
    const line = (start: Record<string, unknown>, w?: unknown) => page.evaluate(([s, x]) => (window as unknown as { newStartLine: (d: unknown, failed: boolean) => string }).newStartLine({ start: s, words: x }, false), [start, w] as const);
    expect(await line({ services: 3 })).toBe('Their 3 services are on the site.');
    expect(await line({ services: 1 })).toBe('Their 1 service is on the site.');
    expect(await line({ area: true })).toBe('Where they work is on the site.');
    expect(await line({ line: true })).toBe('Their own words under the name are on the site.');
    // what landed in Business details, the same way: hours and towns are several even when they stand alone
    expect(await line({ facts: { hours: 'typical' } })).toBe('Their hours are in Business details.');
    expect(await line({ facts: { where: 'goes' } })).toBe('The towns they serve are in Business details.');
    expect(await line({ facts: { contact: ['phone'], where: 'shop' } })).toBe('Their phone and their address are in Business details.');
    expect(await line({ facts: { contact: ['phone'] } })).toBe('Their phone is in Business details.');
    expect(await line({ area: true, line: true })).toBe('Where they work and their own words under the name are on the site.');
    expect(await line({ services: 1, area: true })).toBe('Their 1 service and where they work are on the site.');
    expect(await line({ services: 2 }, words('bakery'))).toBe('Their 2 menu items are on the site.');
    expect(await line({ services: 1 }, words('yoga'))).toBe('Their 1 class is on the site.');
    expect(await line({ services: 3 }, words('plumber', 'restaurant-classic'))).toBe('Their 3 menu items are on the site.');
  });
  test('a shop’s card says products, as its pages do', async ({ page }) => {
    const { dlg, drafts } = await openSheet(page, { made: { words: words('retail'), start: { services: 3, area: false, line: false, description: true, from_record: [], booking: null, blog: null, photos: 0, cover_theirs: false } } });
    await dlg.locator('#new-biz').fill('Fern Hill Gifts');
    await dlg.locator('#new-kinds .kind', { hasText: 'Shop' }).click();
    for (const [i, what] of ['Candles', 'Cards', 'Gift boxes'].entries()) await dlg.locator(`#new-svc-${i}`).fill(what);
    await dlg.locator('label.ndraft-on').click();
    await dlg.locator('#new-submit').click();
    await expect(dlg.locator('#new-start-line')).toHaveText('Their 3 products are on the site.');
    await expect(dlg.locator('#new-draft-line')).toHaveText('The first draft is written: the words for Home, About, Products and Contact, with 3 products and 3 questions answered. Each product has a stock photo too. Every word is yours to change in the editor. Nothing is published.');
    expect(drafts).toHaveLength(1);
  });
  test('What makes them different sits in the same box as the others', async ({ page }) => {
    const { dlg } = await openSheet(page);
    const look = (id: string) => dlg.locator(id).evaluate((e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return { corner: s.borderTopLeftRadius, line: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`, back: s.backgroundColor, words: `${s.color} ${s.fontFamily} ${s.fontSize}`, room: s.paddingLeft, wide: Math.round(r.width) }; });
    expect(await look('#new-diff')).toEqual(await look('#new-town'));
    await dlg.locator('#new-town').focus();
    const lit = await look('#new-town');
    await dlg.locator('#new-diff').focus();
    expect(await look('#new-diff')).toEqual(lit);
  });
});

test.describe('the draft beside the questions (builder item 481)', () => {
  test('the questions are outside the AI tick, and the frame beside them draws what is typed, before Create', async ({ page }) => {
    const { dlg, frame, asks, made } = await openSheet(page);
    await dlg.locator('#new-biz').fill('Ridge Plumbing');
    await dlg.locator('#new-kinds .kind', { hasText: 'Home services' }).click();
    await expect(dlg.locator('#new-draft')).not.toBeChecked();
    await expect(dlg.locator('#new-about-wrap')).toBeVisible();
    await dlg.locator('#new-svc-0').fill('Leak repair');
    await dlg.locator('#new-svc-1').fill('Water heaters');
    await dlg.locator('#new-svc-2').fill('Drain cleaning');
    await dlg.locator('#new-town').fill('Burbank, CA');
    await dlg.locator('#new-diff').fill('Same-day visits, upfront prices, and we clean up after.');
    // the frame draws Home with every answer, in the opening the kind picked
    await expect(dlg.locator('#new-pv')).toBeVisible();
    await expect(frame.locator('#pv-diff')).toHaveText('Same-day visits, upfront prices, and we clean up after.');
    await expect(frame.locator('#pv-name')).toHaveText('Ridge Plumbing');
    await expect(frame.locator('#pv-services li')).toHaveText(['Leak repair', 'Water heaters', 'Drain cleaning']);
    await expect(frame.locator('#pv-town')).toHaveText('Burbank, CA');
    await expect(frame.locator('#pv-look')).toHaveText('harbor home-photo');
    // the page buttons move between its pages; a link inside the draft takes no press, so it never leaves the draft
    await expect(dlg.locator('#new-pv-tabs [role="tab"]')).toHaveText(['Home', 'Services', 'About', 'Contact']);
    await dlg.locator('#new-pv-tabs [role="tab"]', { hasText: 'Services' }).click();
    await expect(frame.locator('#pv-page')).toHaveText('services');
    await expect(dlg.locator('#new-pv-tabs [aria-selected="true"]')).toHaveText('Services');
    await expect.poll(() => frame.locator('nav a', { hasText: 'Contact' }).evaluate((a) => getComputedStyle(a).pointerEvents)).toBe('none');
    await dlg.locator('#new-pv-tabs [role="tab"]', { hasText: 'Contact' }).click();
    await expect(frame.locator('#pv-page')).toHaveText('contact');
    // another look redraws in it
    await dlg.locator('#new-designs .dcard[data-design="meadow"]').click();
    await expect(frame.locator('#pv-look')).toHaveText('meadow');
    expect(asks.at(-1)!.q.industry).toBe('home_services');   // the kind picked rides with each drawing
    expect(made).toEqual([]);   // nothing is saved until Create
  });

  test('Create sends what was typed, and the ready card says it is on the site; no AI unless ticked', async ({ page }) => {
    const { dlg, made, drafts } = await openSheet(page, { made: { start: { services: 3, area: true, line: true, description: true, from_record: [], booking: null, blog: null, photos: 0, cover_theirs: false } } });
    await dlg.locator('#new-biz').fill('Ridge Plumbing');
    await dlg.locator('#new-kinds .kind', { hasText: 'Home services' }).click();
    await dlg.locator('#new-svc-0').fill('Leak repair');
    await dlg.locator('#new-svc-1').fill('Water heaters');
    await dlg.locator('#new-svc-2').fill('Drain cleaning');
    await dlg.locator('#new-town').fill('Burbank, CA');
    await dlg.locator('#new-diff').fill('We clean up after.');
    await dlg.locator('#new-submit').click();
    await expect(dlg.locator('#new-start-line')).toHaveText('Their 3 services, where they work and their own words under the name are on the site.');
    expect(made[0].about).toEqual({ services: ['Leak repair', 'Water heaters', 'Drain cleaning'], town: 'Burbank, CA', different: 'We clean up after.' });
    expect(made[0].make).toBeUndefined();
    expect(drafts).toEqual([]);   // the AI first draft wasn't ticked, so it wasn't asked
  });

  test('ticked, the first draft is asked with their own words too', async ({ page }) => {
    const { dlg, drafts } = await openSheet(page);
    await dlg.locator('#new-biz').fill('Ridge Plumbing');
    await dlg.locator('#new-svc-0').fill('Leak repair');
    await dlg.locator('#new-diff').fill('We clean up after.');
    await dlg.locator('label.ndraft-on').click();
    await expect(dlg.locator('#new-pv-note')).toContainText('keeps their own words');
    await dlg.locator('#new-submit').click();
    await expect.poll(() => drafts.length).toBe(1);
    expect(drafts[0]).toEqual({ services: ['Leak repair'], town: '', tone: 'friendly', different: 'We clean up after.' });
  });
});

test.describe('a booking page and a blog, ticked in the sheet (builder item 482)', () => {
  test('the ticks add their pages to the draft and go with Create; the card says what came', async ({ page }) => {
    const { dlg, frame, made } = await openSheet(page, { made: { start: { services: 2, area: false, line: false, description: true, from_record: [], booking: { page: true, types: 2 }, blog: 'post', photos: 0, cover_theirs: false } } });
    await dlg.locator('#new-biz').fill('Ridge Plumbing');
    await dlg.locator('#new-svc-0').fill('Leak repair');
    await dlg.locator('#new-svc-1').fill('Water heaters');
    await expect(dlg.locator('#new-booking')).not.toBeChecked();
    await expect(dlg.locator('#new-blog')).not.toBeChecked();
    await dlg.locator('#new-booking').check();
    await dlg.locator('#new-blog').check();
    await expect(dlg.locator('#new-pv-tabs [role="tab"]')).toHaveText(['Home', 'Services', 'About', 'Updates', 'Contact', 'Book a visit']);
    await dlg.locator('#new-pv-tabs [role="tab"]', { hasText: 'Book a visit' }).click();
    await expect(frame.locator('#pv-page')).toHaveText('book');
    // unticked, the page leaves the draft and the frame goes back to Home
    await dlg.locator('#new-booking').uncheck();
    await expect(frame.locator('#pv-page')).toHaveText('home');
    await expect(dlg.locator('#new-pv-tabs [role="tab"]')).toHaveText(['Home', 'Services', 'About', 'Updates', 'Contact']);
    await dlg.locator('#new-booking').check();
    await dlg.locator('#new-submit').click();
    await expect(dlg.locator('#new-start-line')).toContainText('Book a visit is made, and in Bookings its 2 services wait switched off at an hour each: check each length, switch it on, then turn online booking on.');
    await expect(dlg.locator('#new-start-line')).toContainText('The blog has a first post, a short welcome from their answers.');
    expect(made[0].make).toEqual({ booking: true, blog: true, draft: false });
  });

  test('with both ticked and the draft not coming through, the card says the post waits for it', async ({ page }) => {
    const { dlg } = await openSheet(page, { made: { start: { services: 1, area: false, line: false, description: true, from_record: [], booking: null, blog: 'draft', photos: 0, cover_theirs: false } } });
    await page.route(/\/functions\/v1\/presence\/agency\/sites\/s-made\/first-draft$/, (route: Route) => route.fulfill(json({ error: 'generate_failed', message: 'The first draft didn’t come through. Nothing was changed; the site is ready with sample words. Try again in a moment.' }, 502)));
    await dlg.locator('#new-biz').fill('Ridge Plumbing');
    await dlg.locator('#new-svc-0').fill('Leak repair');
    await dlg.locator('#new-blog').check();
    await dlg.locator('label.ndraft-on').click();
    await dlg.locator('#new-submit').click();
    await expect(dlg.locator('#new-draft-line')).toContainText('The first draft didn’t come through.');
    await expect(dlg.locator('#new-start-line')).toContainText('The blog’s first post waits for the first draft, which didn’t come through: try it again, or write one in Blog.');
    await expect(dlg.locator('#new-start-line')).not.toContainText('The first draft writes the blog’s first post.');
  });

  // review Dec 13 (report 11 #3): once the draft was written the card still said "The first draft writes the blog’s
  // first post", in the future, though the draft held none; it says now what the blog got
  for (const [posts, words] of [[1, 'The blog has its first post, from the first draft.'], [0, 'The first draft wrote no post for the blog, so it is empty for now: write one in Blog.']] as const) {
    test(`with the draft written and ${posts ? 'a post' : 'no post'} in it, the card says what the blog got`, async ({ page }) => {
      const { dlg } = await openSheet(page, { made: { start: { services: 1, area: false, line: false, description: true, from_record: [], booking: null, blog: 'draft', photos: 0, cover_theirs: false } } });
      await page.route(/\/functions\/v1\/presence\/agency\/sites\/s-made\/first-draft$/, (route: Route) => route.fulfill(json({ data: { written: true, services: 1, questions: 3, posts, photos: 'none', from_record: [], voice: '' } })));
      await dlg.locator('#new-biz').fill('Ridge Plumbing');
      await dlg.locator('#new-svc-0').fill('Leak repair');
      await dlg.locator('#new-blog').check();
      await dlg.locator('label.ndraft-on').click();
      await dlg.locator('#new-submit').click();
      await expect(dlg.locator('#new-draft-line')).toContainText('The first draft is written');
      await expect(dlg.locator('#new-start-line')).toContainText(words);
      await expect(dlg.locator('#new-start-line')).not.toContainText('The first draft writes the blog’s first post.');
    });
  }

  test('with the first draft ticked, the blog tick goes to the draft, which writes its post only then', async ({ page }) => {
    const { dlg, drafts, made } = await openSheet(page);
    await dlg.locator('#new-biz').fill('Ridge Plumbing');
    await dlg.locator('#new-svc-0').fill('Leak repair');
    await dlg.locator('#new-blog').check();
    await dlg.locator('label.ndraft-on').click();
    await dlg.locator('#new-submit').click();
    await expect.poll(() => drafts.length).toBe(1);
    expect(drafts[0].blog).toBe(true);
    expect(made[0].make).toEqual({ booking: false, blog: true, draft: true });
  });
});

test.describe('their questionnaire’s answers and photos (builder item 483)', () => {
  const ANSWERS = { found: true, survey: 'New website questionnaire', answered_at: '2026-12-11T09:00:00Z', services: ['Leak repair', 'Water heaters', 'Drain cleaning'], town: 'Burbank, CA',
    different: 'Same-day visits, upfront prices, and we clean up after.', tone: 'simple', what_you_do: 'Plumbing', photos: [{ id: P1, alt: '', name: '', thumb_url: TINY }, { id: P2, alt: '', name: '', thumb_url: TINY }] };

  test('one press fills the boxes and the voice, and their photos take the stand-ins’ place in the draft and on Create', async ({ page }) => {
    const { dlg, frame, made } = await openSheet(page, { customer: true, answers: ANSWERS, made: { photo: 'theirs', start: { services: 3, area: true, line: true, description: true, from_record: ['phone'], booking: null, blog: null, photos: 2, cover_theirs: true } } });
    const use = dlg.locator('#new-use');
    await expect(use).toBeVisible();
    await expect(use).toContainText('Rae Ridge answered the New website questionnaire: what they offer, their town, what makes them different and how it should sound.');
    await expect(use.locator('img')).toHaveCount(2);
    await use.getByRole('button', { name: 'Use the answers from Rae Ridge’s questionnaire and the 2 photos they sent' }).click();
    for (const [i, v] of ANSWERS.services.entries()) await expect(dlg.locator(`#new-svc-${i}`)).toHaveValue(v);
    await expect(dlg.locator('#new-town')).toHaveValue('Burbank, CA');
    await expect(dlg.locator('#new-diff')).toHaveValue(ANSWERS.different);
    await expect(dlg.locator('#new-tones input:checked')).toHaveValue('simple');
    await expect(use).toContainText('Their answers are in the boxes below, for you to check.');
    await expect(frame.locator('#pv-photos')).toHaveText('2');
    await expect(dlg.locator('#new-pv-note')).toContainText('Rae Ridge’s own photos');
    await dlg.locator('#new-submit').click();
    await expect(dlg.locator('#new-photo-line')).toHaveText('It opens with one of their own photos, and 1 more is on its services.');
    await expect(dlg.locator('#new-start-line')).toContainText('Their phone from their record is in Business details.');
    expect(made[0].photos).toEqual([P1, P2]);
    expect(made[0].client_id).toBe(CID);
    expect((made[0].about as { services: string[] }).services).toEqual(ANSWERS.services);
  });

  test('with no answers there is nothing to offer, and photos alone are offered as photos', async ({ page }) => {
    const { dlg } = await openSheet(page, { customer: true, answers: { found: false, photos: [{ id: P1, alt: '', name: '', thumb_url: TINY }] } });
    await expect(dlg.locator('#new-use')).toContainText('Rae Ridge sent a photo to their project. They can take the place of the stand-ins.');
    await expect(dlg.locator('#new-use-go')).toHaveText('Use the photo they sent');
  });

  test('a customer with neither gets no offer, and a sheet for no customer never asks', async ({ page }) => {
    const { dlg } = await openSheet(page, { customer: true, answers: { found: false, photos: [] } });
    await expect(dlg.locator('#new-for')).toBeVisible();
    await expect(dlg.locator('#new-use')).toBeHidden();
  });
});

test.describe('the ready New website questionnaire on a project (builder item 483)', () => {
  // builder item 810: the ready questionnaire is one of Ask the client's five; it goes on one Send, with no
  // typing, and a project has one: once sent, the dialog says so instead of offering a second copy
  test('Ask the client, The questionnaire: the ready one goes out on Send, once', async ({ page }) => {
    const PROJ = 'bbbbbbbb-0000-4000-8000-000000000483', CUST = 'cccccccc-0000-4000-8000-000000000483';
    const posted: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { '/studio/customers': { data: [{ client_id: CUST, name: 'Rae Ridge', person_name: 'Rae Ridge', customer_site_id: 'eeeeeeee-0000-4000-8000-000000000483', status: 'active' }] }, '/support': { data: [] },
      [`/sales/customers/${CUST}`]: { data: { client_id: CUST, business_name: 'Rae Ridge', portal: { state: 'joined', email: 'rae@ridge.example' }, website: { state: 'ours' }, offers: { invite: false } } } } });
    await page.route((u) => /\/presence\/projects(\/|$)/.test(u.pathname), (route) => {
      const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/presence/, '');
      if (req.method() === 'POST' && path === `/projects/${PROJ}/asks`) { posted.push(req.postDataJSON()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { kind: 'questionnaire', id: 'cccccccc-0000-4000-8000-000000000484', title: 'New website questionnaire' }, emailed: true }) }); }
      if (path === `/projects/${PROJ}/asks`) return route.fulfill(json({ data: posted.length ? [{ id: 'cccccccc-0000-4000-8000-000000000484', kind: 'questionnaire', title: 'New website questionnaire', state: 'waiting', overdue: false, due_date: null, asked_at: '2026-11-22T18:00:00Z', answered_at: null, answer: '', answers: 0 }] : [] }));
      if (path === '/projects') return route.fulfill(json({ data: [{ id: PROJ, name: 'Website build', status: 'active', client_visible: true, client_id: CUST }], is_studio_view: true }));
      if (path === '/projects/progress') return route.fulfill(json({ data: {} }));
      if (path === `/projects/${PROJ}/report`) return route.fulfill(json({ data: { summary: { progress: { done: 0, total: 0, pct: 0 }, pending_approvals: 0 } } }));
      if (path === `/projects/${PROJ}`) return route.fulfill(json({ data: { project: { id: PROJ, name: 'Website build', status: 'active', client_visible: true, client_id: CUST, description: '' }, milestones: [], deliverables: [], approvals: [], tasks: [], is_studio_view: true } }));
      return route.fulfill(json({ data: [] }));
    });
    await pinClock(page);
    await page.goto(`/projects.html?project=${PROJ}`);
    await page.locator('#askClient').click();
    await page.locator('#askDlg [data-kind="questionnaire"]').click();
    await expect(page.locator('#askDlg')).toContainText('Reminders follow after 3 and 7 days, and Create website can use their answers.');
    await page.locator('#askSend').click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0]).toEqual({ kind: 'questionnaire' });
    await expect(page.locator('.dds-toast').filter({ hasText: 'on their Home' }).first()).toBeVisible();
    await expect(page.locator('#askList')).toContainText('New website questionnaire');
    // one a project: never a second copy or a second email
    await page.locator('#askClient').click();
    await expect(page.locator('#askDlg [data-kind="questionnaire"]')).toBeDisabled();
    await expect(page.locator('#askDlg [data-kind="questionnaire"]')).toContainText('Already sent');
  });
});
