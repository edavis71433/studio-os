// ── Round eight (Dec 13 review, L12 #1): saving the hours never blanks the address ─────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/location_failed_read_test.mjs
// A save of the address and hours (routes/content.ts, PUT /location) reads the saved row first, to
// fill in the columns the database needs. The read's answer wasn't checked: a refused read (a 503, a
// busy moment) was taken as "no row yet", so the save started from blanks and wrote
// address_line1, city, region and postal_code as '' over the saved row, and answered 200. The
// owner changed only the hours; the next publish put the site live with no address. Now a failed
// read stops the save, "didn't save, try again", and blanks are used only when the read worked and
// found no row. Drives the real handleLocation against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({});
const { handleLocation } = await import('../../supabase/functions/presence/routes/content.ts');
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const SITE = '11111111-1111-4111-8111-111111111111';
const site = { id: SITE, client_id: 'c1', status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const principal = { kind: 'client', userId: 'u1', email: 'owner@example.test', requestId: 'r1' };
const siteDb = (path, init) => svc(path, init);
const saved = { id: 'loc-1', site_id: SITE, address_line1: '123 Sample Street', address_line2: '', city: 'Sampletown', region: 'CA', postal_code: '90000', country: 'US', phone: '555-0100', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], temporarily_closed: false, temporarily_closed_note: '' };
const put = (body) => handleLocation(new Request('http://stub.local/functions/v1/presence/location', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), siteDb, site, principal, {});
const row = () => db.tables.presence_locations.find((r) => r.site_id === SITE);
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

{
  db.reset({ presence_locations: [{ ...saved }], presence_change_events: [] });
  db.failMethod.set('presence_locations', 'GET');   // the read before the save is refused; the save itself would land
  const res = await quiet(() => put({ temporarily_closed: true, temporarily_closed_note: 'Closed for a family event' }));
  const body = await res.json().catch(() => null);
  ok('read refused: the save says it didn\'t save (was: 200)', res.status >= 500 && /try again/i.test(String(body?.message || '')), `${res.status} ${JSON.stringify(body).slice(0, 160)}`);
  ok('read refused: the address is as it was (was: street, town, state and ZIP written as blanks)', row()?.address_line1 === '123 Sample Street' && row()?.city === 'Sampletown' && row()?.region === 'CA' && row()?.postal_code === '90000', JSON.stringify(row()));
  ok('read refused: nothing was written', db.writes('presence_locations').length === 0, JSON.stringify(db.writes('presence_locations').map((w) => w.body)));
  ok('read refused: no change line says it was updated', db.tables.presence_change_events.length === 0);
}
{
  db.reset({ presence_locations: [{ ...saved }], presence_change_events: [] });
  const res = await quiet(() => put({ temporarily_closed: true, temporarily_closed_note: 'Closed for a family event' }));
  ok('read working: the save lands and keeps the address', res.status === 200 && row()?.temporarily_closed === true && row()?.address_line1 === '123 Sample Street', `${res.status} ${JSON.stringify(row())}`);
}
{
  db.reset({ presence_locations: [], presence_change_events: [] });
  const res = await quiet(() => put({ city: 'Newtown', timezone: 'America/Los_Angeles' }));
  ok('no row yet: the first save starts from blanks, as before', res.status === 200 && row()?.city === 'Newtown' && row()?.address_line1 === '', `${res.status} ${JSON.stringify(row())}`);
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
