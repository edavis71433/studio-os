// ── Builder item 472 (live checks, Dec 21 2026): the editor's read brings the hours choice ──
//   deno run --allow-read --allow-env --allow-net tests/presence/hours_mode_read_472_test.mjs
// The Hours card shows Set hours, By appointment and Open 24 hours once the read of the site says the
// database holds the choice (0441). GET /site never asked for it, so the choice never showed, even with
// an address saved. Drives the real handleGetSite against a pretend PostgREST that knows which columns
// each migration added. Made-up names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({}, { columns: true });
db.honourSelect = new Set(['presence_locations']);   // a read gives back only what it asks for
const pg = globalThis.fetch;
let missing = [], asked = [];
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname.endsWith('/presence_locations')) {
    const cols = (u.searchParams.get('select') || '').split(',');
    if (cols.includes('address_line1')) asked.push(cols);
    const c = missing.find((k) => cols.includes(k));
    if (c) return Promise.resolve(new Response(JSON.stringify({ code: '42703', message: `column presence_locations.${c} does not exist` }), { status: 400 }));
  }
  return pg(url, init);
};
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');
const { handleGetSite } = await import('../../supabase/functions/presence/routes/site.ts');
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const SITE = '10000001-0000-4000-8000-000000000000';
const site = { id: SITE, client_id: '20000001-0000-4000-8000-000000000000', status: 'draft', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, last_published_at: null };
const LOC = { id: '50000001-0000-4000-8000-000000000000', site_id: SITE, address_line1: '1 Sample Way', address_line2: '', city: 'Sampletown', region: 'CA', postal_code: '90000', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '', second_location: null, goes_to_customers: false, hours_mode: 'appointment', created_at: '2026-01-01T00:00:00Z' };
const read = async (without, rows) => {
  db.reset({ presence_sites: [{ ...site }], presence_identity: [{ site_id: SITE, business_name: 'Fern Hill Gardens' }], presence_locations: rows, presence_settings: [{ site_id: SITE }] });
  missing = without; asked = [];
  const r = await handleGetSite(svc, site, {});
  return { status: r.status, d: (await r.json()).data };
};
{
  const { status, d } = await read([], [{ ...LOC }]);
  ok('the read brings the hours choice as saved (was: never asked for)', status === 200 && d.location?.hours_mode === 'appointment', JSON.stringify(d.location));
  ok('…and says the database holds it', d.location_fields.includes('hours_mode') && d.location_fields.includes('goes_to_customers') && d.location_fields.includes('second_location'), JSON.stringify(d.location_fields));
}
{
  const { d } = await read([], []);
  ok('with no address saved yet, it still says the choice can be made', !d.location && d.location_fields.includes('hours_mode'), JSON.stringify([d.location, d.location_fields]));
}
for (const [label, gone, left] of [
  ['before 0441', ['hours_mode'], ['second_location', 'goes_to_customers']],
  ['before 0255', ['hours_mode', 'goes_to_customers'], ['second_location']],
  ['before 0182', ['hours_mode', 'goes_to_customers', 'second_location'], []],
]) {
  const { status, d } = await read(gone, [{ ...LOC }]);
  ok(`${label}: the read steps down one pack at a time and the address still comes`, status === 200 && d.location?.address_line1 === '1 Sample Way' && JSON.stringify([...d.location_fields].sort()) === JSON.stringify([...left].sort()), JSON.stringify([d.location_fields, asked.length]));
  ok(`${label}: …in ${gone.length + 1} reads`, asked.length === gone.length + 1, String(asked.length));
}
const bad = results.filter((r) => !r.p);
console.log(`\n${results.length - bad.length}/${results.length} passed`);
if (bad.length) Deno.exit(1);
