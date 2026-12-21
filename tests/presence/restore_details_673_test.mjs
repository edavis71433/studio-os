// ── Builder item 673 (live checks, Dec 21 2026): a restore puts back every Business detail, and says which ──
//   deno run --allow-read --allow-env --allow-net tests/presence/restore_details_673_test.mjs
// Bringing a version back left the kind of business and "We go to our customers" as they are today, and
// when the version had no address it kept today's, all without a word. The Hours card's By appointment
// (item 472) stayed too. Drives the real restore route against the pretend PostgREST. Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({}, { columns: true });
// a database from before a pack: a write that names one of its columns answers 400, as PostgREST does
const pg = globalThis.fetch;
let missing = [];
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url)), m = (init.method || 'GET').toUpperCase();
  if (m !== 'GET' && u.pathname.endsWith('/presence_locations')) {
    const c = missing.find((k) => k in JSON.parse(String(init.body || '{}')));
    if (c) return Promise.resolve(new Response(JSON.stringify({ code: 'PGRST204', message: `Could not find the '${c}' column` }), { status: 400 }));
  }
  return pg(url, init);
};
const { handleRestoreToDraft } = await import('../../supabase/functions/presence/routes/room.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const id = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = id(1, 1), LOC = id(5, 1), SNAP = id(6, 1), PUB = id(7, 1);
const site = { id: SITE, client_id: id(8, 1), status: 'live', last_published_at: null, template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const studio = { kind: 'staff', userId: id(9, 1), email: 'studio@example.test' };
const WEEK = [{ day: 'mon', closed: false, intervals: [{ open: '09:00', close: '17:00' }] }];

const version = (over = {}, locations = [{ address_line1: '', address_line2: '', city: '', region: '', postal_code: '', country: 'US', phone: '', timezone: 'America/Denver', hours: WEEK, holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', goes_to_customers: true }]) => ({
  identity: { business_name: 'Fern Hill Gardens', description: '', phone: '555-0100', email: '', tagline: 'Then', story: '', service_area: 'Sampletown', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' },
  locations, settings: { category_order: [], industry: 'landscaping', sections: { hidden: [], order: [] }, blocks: [], ...over },
  offerings: [], testimonials: [], faqs: [], posts: [], redirects: [],
});
const start = (content) => db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Fern Hill Gardens', phone: '555-0100', tagline: 'Today', service_area: 'Sampletown' }],
  presence_locations: [{ id: LOC, site_id: SITE, address_line1: '1 Sample Way', address_line2: '', city: 'Sampletown', region: 'CA', postal_code: '90000', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: [], hours_mode: 'appointment', goes_to_customers: false, holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', created_at: '2026-01-01T00:00:00Z' }],
  presence_settings: [{ site_id: SITE, industry_key: 'restaurant', blocks: [], pages: [] }],
  presence_publishes: [{ id: PUB, site_id: SITE, snapshot_id: SNAP, created_at: '2026-12-03T18:00:00Z', status: 'live' }],
  presence_snapshots: [{ id: SNAP, site_id: SITE, content, media_manifest: [], content_contract_version: 1, template_slug: site.template_slug, template_version: site.template_version, dev_customization: null, draft_settings: null }],
});
const restore = () => quiet(async () => { const r = await handleRestoreToDraft(new Request('https://x.test/', { method: 'POST', body: JSON.stringify({ publish_id: PUB }) }), site, studio, {}); return { status: r.status, body: await r.json() }; });
const loc = () => db.tables.presence_locations[0];

// ═══ the kind of business, "We go to our customers" and the hours choice go back ═══
{
  start(version());
  const r = await restore(), m = String(r.body.data?.message || '');
  ok('the restore answers ok', r.status === 200 && r.body.data?.ok === true, JSON.stringify(r).slice(0, 300));
  ok('the kind of business is the version’s (was: today’s kept)', db.tables.presence_settings[0].industry_key === 'landscaping', db.tables.presence_settings[0].industry_key);
  ok('“We go to our customers” is on, as the version had it (was: left off)', loc().goes_to_customers === true, String(loc().goes_to_customers));
  ok('By appointment comes off, and the version’s week is back (was: By appointment stayed)', loc().hours_mode === '' && loc().hours.length === 1, `${loc().hours_mode} ${JSON.stringify(loc().hours)}`);
  ok('the answer names each one that changed', /Business details put back as they were then: kind of business, tagline, “We go to our customers” \(on\), address \(that version had none\) and hours\./.test(m), m);
  ok('…and nothing that didn’t', !/phone|email|story/.test(m), m);
}
// ═══ a version from before there was any address ═══
{
  start(version({}, []));
  const r = await restore(), m = String(r.body.data?.message || '');
  ok('a version with no address puts back none (was: today’s address kept)', r.status === 200 && [loc().address_line1, loc().city, loc().region, loc().postal_code].every((x) => x === ''), JSON.stringify(loc()));
  ok('…the row stays, with its time zone', db.tables.presence_locations.length === 1 && loc().timezone === 'America/Los_Angeles', JSON.stringify(loc()));
  ok('…and the answer says so', /address \(that version had none\)/.test(m), m);
}
// ═══ the same version again: nothing to say ═══
{
  start(version({ industry: 'restaurant' }, [{ address_line1: '1 Sample Way', address_line2: '', city: 'Sampletown', region: 'CA', postal_code: '90000', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: [], hours_mode: 'appointment', holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' }]));
  db.tables.presence_identity[0].tagline = 'Then';
  const m = String((await restore()).body.data?.message || '');
  ok('details that were the same are not said to have changed', !/Business details/.test(m) && /is now in your draft/.test(m), m);
}
// ═══ a database from before each pack still restores the rest ═══
for (const [label, cols] of [['before 0441', ['hours_mode']], ['before 0255', ['hours_mode', 'goes_to_customers']], ['before 0182', ['hours_mode', 'goes_to_customers', 'second_location']]]) {
  start(version()); missing = cols;
  const r = await restore(); missing = [];
  ok(`${label}: the restore steps down and lands the rest`, r.status === 200 && loc().hours.length === 1 && (cols.includes('goes_to_customers') || loc().goes_to_customers === true), JSON.stringify(r.body).slice(0, 200));
}
const bad = results.filter((r) => !r.p);
console.log(`\n${results.length - bad.length}/${results.length} passed`);
if (bad.length) Deno.exit(1);
