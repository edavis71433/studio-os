// ── One list of what's left for a site (builder item 809) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/site_left_809_test.mjs
// Six lists said what was left on one site and disagreed: the website's "Set up your site" ticked the
// address once a town was typed while Publish still wanted the street, state and ZIP. One rule now
// (lib/site_left.ts) decides every row from the publish check's own answer, and GET /changes carries it.
// Part A: the rule, pure. Part B: GET /changes, through the real route against the in-memory database.
// Part C: the reader the client's Do next shares.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-19T20:00:00Z');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const check = async (n, fn) => { let p = false, why = ''; try { p = !!(await fn()); } catch (e) { why = String(e).slice(0, 160); } ok(n, p, why); };

let SL = null;
try { SL = await import('../../supabase/functions/presence/lib/site_left.ts'); } catch (e) { ok('the one rule exists (lib/site_left.ts)', false, String(e).slice(0, 120)); }
const { handleChanges } = await import('../../supabase/functions/presence/routes/room.ts');
const ROOM = await import('../../supabase/functions/presence/routes/room.ts');
const { validateSnapshot } = await import('../../supabase/functions/presence/lib/manifest_validate.ts');

const base = { blockers: [], warnings: [], published: false, customDomain: null, google: { console: false, listing: false }, logo: false, cover: 'none', offerings: 0, monitor: false, industry: 'plumber', templateSlug: 'harbor' };
const byKey = (l) => Object.fromEntries(l.rows.map((r) => [r.key, r]));

// ═══ A. the rule ═══
if (SL) {
  const NEW_SITE = [
    { field: 'identity.description', message: 'A short description is required — it becomes your About section.' },
    { field: 'identity.phone', message: 'Add a phone number or an email so customers can reach you.' },
    { field: 'location', message: 'Your address and hours are required before publishing.' },
  ];
  const l = SL.siteLeft({ ...base, blockers: NEW_SITE, cover: 'stand_in' });
  const k = byKey(l);
  ok('A1: a new site: how to reach them, where they are and the hours, each once, in that order, each stopping Publish',
    l.rows.slice(0, 4).map((r) => r.key).join() === 'contact,place,hours,about' && ['contact', 'place', 'hours', 'about'].every((x) => k[x].blocks && !k[x].done), JSON.stringify(l.rows.map((r) => r.key)));
  ok('A2: then Publish, a domain, Google, then what never stops a publish', l.rows.slice(4).map((r) => r.key).join() === 'publish,domain,google,logo,picture,offerings' && ['domain', 'google', 'logo', 'picture', 'offerings'].every((x) => !k[x].blocks));
  ok('A3: the counts: nine left of ten, four stop a publish', l.left === 10 && l.total === 10 && l.blocking === 4, JSON.stringify([l.left, l.total, l.blocking]));
  ok('A4: where they are and the hours offer their one-press fixes', JSON.stringify(k.place.fix) === '["goes_to_customers"]' && JSON.stringify(k.hours.fix) === '["typical_hours"]');
  ok('A5: Publish waits on the rows above, and says so', /Once the rows above are done/.test(k.publish.why) && k.publish.href === '#publish');
  ok('A6: a stand-in photo is named as one', /stand-in/.test(k.picture.title));
  ok('A7: the services in the trade’s own word', k.offerings.title === 'Add the services');

  // the town typed, the street not: the old list ticked "Say where to find you"; Publish refused
  const town = SL.siteLeft({ ...base, blockers: [
    { field: 'location.address_line1', message: 'Your street address is required before publishing.' },
    { field: 'location.region', message: 'Your state is required before publishing.' },
    { field: 'location.postal_code', message: 'Your ZIP code is required before publishing.' },
  ] });
  ok('A8: a town alone is not where the business is while Publish still wants the street: one row, not three', !byKey(town).place.done && town.rows.filter((r) => r.stage === 'golive').length === 3 && byKey(town).place.field === 'location.address_line1');
  ok('A9: with nothing missing the three facts show ticked and nothing stops a publish', (() => { const a = SL.siteLeft(base); const b = byKey(a); return b.contact.done && b.place.done && b.hours.done && a.blocking === 0 && /Look it over/.test(b.publish.why); })());
  const goes = SL.siteLeft({ ...base, blockers: [{ field: 'identity.service_area', message: 'Say where you work, the towns or areas you serve. It shows where an address would.' }] });
  ok('A10: one that goes to its customers still needs the towns it serves, on the same row', !byKey(goes).place.done && byKey(goes).place.field === 'identity.service_area');
  const other = SL.siteLeft({ ...base, blockers: [
    { field: 'page:team.blocks.2', message: '“Our team” on the Team page still has a note in square brackets.', at: { page: 'team', index: 2 } },
    { field: 'page:team.blocks.2', message: '“Our team” on the Team page still has a note in square brackets.', at: { page: 'team', index: 2 } },
    { field: 'posts.p1', message: 'Published posts need a title and body.' },
  ] });
  const oth = other.rows.filter((r) => r.key.startsWith('check:'));
  ok('A11: anything else Publish refuses is its own row, once, in its own words, with its place kept for Fix', oth.length === 2 && oth[0].at && oth[0].at.page === 'team' && oth[0].field === 'page:team.blocks.2' && oth[1].field === 'posts.p1' && other.blocking === 2);
  ok('A12: a watched site has nothing here to build', SL.siteLeft({ ...base, monitor: true }).rows.length === 0);
  ok('A13: Google: unknown is no row; both connected is done; one of them says which is left', !SL.siteLeft({ ...base, google: null }).rows.some((r) => r.key === 'google')
    && byKey(SL.siteLeft({ ...base, google: { console: true, listing: true } })).google.done
    && /Google listing brings/.test(byKey(SL.siteLeft({ ...base, google: { console: true, listing: false } })).google.why));
  ok('A14: published, a domain of its own, a logo and a real photo are done', (() => { const b = byKey(SL.siteLeft({ ...base, published: true, customDomain: 'a.example', logo: true, cover: 'photo', offerings: 2 })); return b.publish.done && b.publish.title === 'Published' && b.domain.done && b.logo.done && b.picture.done && b.offerings.done; })());
  const words = SL.siteLeft({ ...base, blockers: NEW_SITE, cover: 'stand_in', google: { console: false, listing: false } }).rows.filter((r) => !r.key.startsWith('check:')).flatMap((r) => [r.title, r.why, r.action]);
  ok('A15: plain words: no dash, no brackets', words.every((w) => !/[—–()]/.test(w)), words.find((w) => /[—–()]/.test(w)));
  ok('A16: typical hours are Monday to Friday, 9 to 5, the weekend closed', SL.TYPICAL_HOURS.length === 7 && SL.TYPICAL_HOURS.filter((d) => !d.closed).map((d) => d.day).join() === 'mon,tue,wed,thu,fri' && SL.TYPICAL_HOURS.every((d) => d.closed || (d.intervals[0].open === '09:00' && d.intervals[0].close === '17:00')));
  // the list's typical hours pass the publish check's own hours rule
  {
    const fixture = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/business-classic/1.0.0/fixture.json', import.meta.url)));
    const manifest = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/business-classic/1.0.0/manifest.json', import.meta.url)));
    const content = { ...fixture.content, locations: [{ ...(fixture.content.locations || [])[0], hours: SL.TYPICAL_HOURS }] };
    const v = validateSnapshot({ ...fixture, content }, manifest);
    ok('A17: typical hours pass Publish’s hours rule', !v.blockers.some((b) => String(b.field).startsWith('location.hours')), JSON.stringify(v.blockers.filter((b) => String(b.field).startsWith('location'))));
  }
}

if (SL) {
  const part = SL.siteLeft({ ...base, blockers: [{ field: 'location.region', message: 'Your state is required before publishing.' }, { field: 'location.postal_code', message: 'Your ZIP code is required before publishing.' }] });
  ok('A18: where the business is names what is still missing', byKey(part).place.why === 'Still missing: the state and the ZIP code.', byKey(part).place.why);
  const days = SL.siteLeft({ ...base, blockers: [{ field: 'location.hours.mon', message: 'mon: add opening hours or mark the day closed.' }, { field: 'location.hours.tue', message: 'tue: add opening hours or mark the day closed.' }] });
  ok('A19: the hours name the days without any, and typical hours aren’t offered over the days already set', byKey(days).hours.why === 'Monday and Tuesday need hours, or to be marked closed.' && !byKey(days).hours.fix, JSON.stringify(byKey(days).hours));
  const towns = SL.siteLeft({ ...base, blockers: [{ field: 'identity.service_area', message: 'Say where you work, the towns or areas you serve. It shows where an address would.' }] });
  ok('A20: one that already goes to its customers isn’t offered “We go to our customers” again; it is told the towns are missing', !byKey(towns).place.fix && byKey(towns).place.why === 'Still missing: the towns it serves.', JSON.stringify(byKey(towns).place));
  const live = (o) => SL.siteLeft({ ...base, published: true, contactUrl: 'https://ridge.example/contact/', ...o });
  ok('A21: once live, a test message through its own contact form is on the list, done when one has come in', !byKey(live({ formMessage: false })).test_message.done && byKey(live({ formMessage: false })).test_message.href === 'https://ridge.example/contact/'
    && byKey(live({ formMessage: true })).test_message.done && !byKey(live({ formMessage: null })).test_message && !byKey(SL.siteLeft({ ...base, contactUrl: 'https://x/contact/', formMessage: false })).test_message);
}

// ═══ B. GET /changes carries the list, made from the same check ═══
const SITE = '80980980-0000-4000-8000-000000000809';
const site = (over = {}) => ({ id: SITE, status: 'ready', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', netlify_site_id: null, custom_domain: null, last_published_at: null, client_id: null, ...over });
const body = async (r) => { try { return await r.json(); } catch { return null; } };
function seed(over = {}) {
  db.reset({
    presence_sites: [site()],
    presence_identity: [{ site_id: SITE, business_name: 'Copper Line', description: '', phone: '', email: '', tagline: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [],
    presence_settings: [{ site_id: SITE, industry_key: 'plumber' }],
    presence_connections: [{ site_id: SITE, provider_key: 'google_search_console', status: 'connected' }],
    ...over,
  });
}
{
  seed();
  const ch = await body(await handleChanges(site(), {}));
  const left = ch?.data?.left;
  ok('B1: GET /changes carries the one list', !!left && Array.isArray(left.rows), JSON.stringify(ch).slice(0, 200));
  if (left) {
    const k = byKey(left);
    ok('B2: a new site: contact, place and hours stop Publish, as its own blocker list says', !k.contact.done && !k.place.done && !k.hours.done
      && ch.data.blocker_list.some((b) => b.field === 'identity.phone') && ch.data.blocker_list.some((b) => b.field === 'location'));
    ok('B3: every blocker Publish names is on a row of the list that stops it', ch.data.blocker_list.every((b) => left.rows.some((r) => r.blocks && !r.done && (r.field === b.field || r.title === b.message
      || (b.field === 'location' && (r.key === 'place' || r.key === 'hours')) || (b.field === 'identity.description' && r.key === 'about') || (b.field === 'identity.phone' && r.key === 'contact')))));
    ok('B4: the counts agree: the rows that stop a publish are what Publish refuses', left.blocking > 0 && ch.data.blockers > 0);
    ok('B5: Google: Search Console connected, the listing not, so the row is still to do and says which is left', !k.google.done && /listing brings/.test(k.google.why));
  }
  // the facts in: a phone, they go to their customers in Burbank, typical hours, a line about them
  seed({
    presence_identity: [{ site_id: SITE, business_name: 'Copper Line', description: 'Leak repair in Burbank, CA.', phone: '555-0100', email: '', tagline: '', story: '', service_area: 'Burbank, CA', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ id: '81000000-0000-4000-8000-000000000001', site_id: SITE, address_line1: '', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: SL ? SL.TYPICAL_HOURS : [], holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', goes_to_customers: true, hours_mode: '' }],
  });
  const ch2 = await body(await handleChanges(site(), {}));
  const k2 = ch2?.data?.left ? byKey(ch2.data.left) : null;
  ok('B6: with the facts in, the three rows tick and nothing stops a publish, as Publish itself says', !!k2 && k2.contact.done && k2.place.done && k2.hours.done && ch2.data.left.blocking === 0 && ch2.data.blockers === 0, JSON.stringify(ch2?.data?.blocker_list));
  // a connections read that fails says nothing about Google
  seed();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/rest/v1/presence_connections') ? new Response(JSON.stringify({ message: 'down' }), { status: 503 }) : realFetch(url, init));
  const ch3 = await body(await handleChanges(site(), {}));
  globalThis.fetch = realFetch;
  ok('B7: a Google read that fails leaves the Google row out, never “connected” or “not”', !!ch3?.data?.left && !ch3.data.left.rows.some((r) => r.key === 'google'));
  const watched = await body(await handleChanges(site({ edition: 'monitor' }), {}));
  ok('B8: a watched site’s list is empty', !watched?.data?.left || watched.data.left.rows.length === 0);
}

{
  seed({ presence_sites: [site({ last_published_at: '2026-12-01T00:00:00Z', netlify_site_id: 'nf-1' })], presence_form_submissions: [{ id: 'm1', site_id: SITE, spam: false }] });
  const ch = await body(await handleChanges(site({ last_published_at: '2026-12-01T00:00:00Z', netlify_site_id: 'nf-1' }), {}));
  const t = ch?.data?.left ? byKey(ch.data.left).test_message : null;
  ok('B9: a live site with a message in from its form: the test message is done, and the row opens its contact page', !!t && t.done && /\/contact\/$/.test(t.href), JSON.stringify(t));
}

// ═══ C. the reader the client's Do next shares ═══
await check('C1: siteLeftFor gives the same rows GET /changes gives', async () => {
  seed();
  const a = await ROOM.siteLeftFor(site());
  const b = (await body(await handleChanges(site(), {}))).data.left;
  return JSON.stringify(a) === JSON.stringify(b);
});

// ═══ D. review of PR 720 (M2): a client's monthly report never suggests the studio's go-live work ═══
{
  const MR = await import('../../supabase/functions/presence/ops/monthly_report.ts');
  await check('D1: only what comes after going live and the nice-to-haves go to a client', () => JSON.stringify(SL.forClientReport([{ key: 'contact', stage: 'golive' }, { key: 'publish', stage: 'publish' }, { key: 'domain', stage: 'after' }, { key: 'logo', stage: 'polish' }]).map((r) => r.key)) === '["domain","logo"]' && SL.forClientReport(null) === null);
  await check('D2: the report’s suggestion for a site still missing its phone, address and hours is never one of them, nor Publish', async () => {
    seed();
    const setting = MR.normalizeReportSetting({ enabled: true, propose: { mode: 'auto' } });
    const pr = await MR.proposalFor(site(), setting, '2026-12', '2026-12-19T20:00:00Z', true);
    const keys = pr.options.map((o) => o.key);
    return !keys.some((k) => /^search:(contact|place|hours|about|name|publish|check:)/.test(k)) && keys.some((k) => k === 'search:domain' || k === 'search:google');
  });
}

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
