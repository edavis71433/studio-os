// ── Builder list item 559: the editor loads every business detail it shows ─────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/identity_read_559_test.mjs
// The editor opens on GET /site. Its read of the business details named every Business details
// field but the story, the short description and the emergency line, so those three boxes were
// empty after every reload while their words stayed saved, and Fix on a note in the story (item
// 439) opened an empty box. Now GET /site reads them through GET /identity's own step-down and
// says which details it could bring (identity_fields), so the editor keeps any other box read-only.
// The editor's half (the boxes, the saves, Undo) is tests/e2e/business-details-559.spec.ts.
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const { handleGetSite } = await import('../../supabase/functions/presence/routes/site.ts');
const { handleGetIdentity, identityRead, EDITOR_IDENTITY_COLS } = await import('../../supabase/functions/presence/routes/identity.ts');

const site = { id: '00000000-0000-4000-8000-000000000559', client_id: '00000000-0000-4000-8000-000000000002', status: 'draft', template_slug: 'harbor', template_version: '1.0.0', edition: 'presence' };
const SAVED = { business_name: 'Copper Line', tagline: 'Plumbing done right', description: 'Plumbers.', phone: '555-0100', email: '', story: 'We started in 2009 with one van.', service_area: 'Serving Glendale', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '', short_description: 'Plumbers in Glendale.', emergency_line: 'Burst pipe? Call 555-0100' };
let calls = [], lacking = [], down = false;
// the database: a read naming a column it doesn't have answers 400, as PostgREST does
const db = async (path) => {
  calls.push(path);
  if (down && path.startsWith('presence_identity')) return { ok: false, status: 503, json: { message: 'down' }, text: '' };
  if (lacking.some((col) => path.includes(col))) return { ok: false, status: 400, json: { code: '42703', message: 'column does not exist' }, text: '' };
  if (path.startsWith('presence_identity')) {
    const cols = decodeURIComponent((path.match(/select=([^&]+)/) || [])[1] || '').split(',');
    return { ok: true, status: 200, json: [Object.fromEntries(cols.filter((c) => c in SAVED).map((c) => [c, SAVED[c]]))], text: '' };
  }
  return { ok: true, status: 200, json: [], text: '' };
};
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
const siteRead = async () => { calls = []; const res = await handleGetSite(db, site, {}); return (await res.json()).data; };

{
  let d = await siteRead();
  ok('A1: the editor’s read brings the story, the short description and the emergency line', d.identity.story === SAVED.story && d.identity.short_description === SAVED.short_description && d.identity.emergency_line === SAVED.emergency_line, JSON.stringify(d.identity));
  ok('A2: …with every other detail it brought before', ['business_name', 'tagline', 'description', 'phone', 'email', 'service_area', 'booking_url', 'ordering_url', 'social', 'seo_title', 'seo_description'].every((k) => k in d.identity));
  ok('A3: and says which details it brought, all of them', JSON.stringify(d.identity_fields) === JSON.stringify(EDITOR_IDENTITY_COLS.split(',')) && d.identity_fields.length === 16);
  // builder item 619 (0400): a database without the opening's two details steps down past them alone
  lacking = ['opening_more', 'booking_label'];
  d = await siteRead();
  ok('A3b: before APPLY-0400 it steps down past the second line and the button\'s words, the emergency line still there', d.identity.emergency_line === SAVED.emergency_line && !d.identity_fields.includes('opening_more') && !d.identity_fields.includes('booking_label') && d.identity_fields.includes('story'));
  // a database from before 0312 has no 0400 columns either
  lacking = ['opening_more', 'booking_label', 'emergency_line'];
  d = await siteRead();
  ok('A4: before APPLY-0312 it steps down: no emergency line, and it says so, the story and short description still there', d.identity.story === SAVED.story && d.identity.short_description === SAVED.short_description && !('emergency_line' in d.identity) && !d.identity_fields.includes('emergency_line') && d.identity_fields.includes('story'));
  lacking = ['opening_more', 'booking_label', 'emergency_line', 'short_description'];
  d = await siteRead();
  ok('A5: before APPLY-0182 too: the story still comes, the two newer details are named as not read', d.identity.story === SAVED.story && !d.identity_fields.includes('short_description') && !d.identity_fields.includes('emergency_line') && d.identity_fields.includes('business_name'));
  lacking = []; down = true;
  d = await siteRead();
  ok('A6: a read that fails brings no details and names none, so the editor changes none of them', d.identity === null && Array.isArray(d.identity_fields) && d.identity_fields.length === 0);
  down = false;
}
{
  // GET /identity keeps its own answer, through the same step-down
  calls = []; lacking = ['opening_more', 'booking_label', 'emergency_line'];   // before 0312, so before 0400 too
  const r = await handleGetIdentity(db, site, {});
  const body = await r.json();
  ok('B1: GET /identity still steps down the same way and answers the saved details', r.status === 200 && body.data.story === SAVED.story && !('emergency_line' in body.data) && calls.length === 3);
  lacking = [];
  const one = await identityRead(db, site.id, 'business_name,story');
  ok('B2: a read with no newer column asks once', one.ok && calls.length === 4 && JSON.stringify(one.fields) === '["business_name","story"]');
}

globalThis.fetch = realFetch;
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
