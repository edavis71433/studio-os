// ── Two database rules, on a real database (Dec 13 review, report 23 findings 1 and 2) ─────────
// Run by scripts/isolation-scratch.sh after the seed, never against a real project:
//   SCRATCH_API=… SCRATCH_SERVICE_KEY=… deno run --allow-net --allow-env tests/isolation/db_rules_test.mjs
// Finding 1: the files table allowed five kinds (0065), so a Word file, spreadsheet, zip, video,
// GIF or iPhone photo sent to the studio was refused when its row was saved. Migration 0545 allows
// every kind the server takes, and still refuses any other.
// Finding 2: the change log's no-change trigger fired on the cascade when a site was deleted, so a
// site, or a customer record that owns one, could never be deleted. Migration 0546 lets a site's
// log go with it, and still refuses an update or delete aimed at the log itself.
// Builder item 693 (round nine): the old portal tables refuse a browser's writes (0575), tried with a
// real sign-in from the seed.
// The pretend database in tests/presence holds no rules, so only a real one can show these.

const API = Deno.env.get('SCRATCH_API');
const SR = Deno.env.get('SCRATCH_SERVICE_KEY');
if (!API || !SR) { console.error('need SCRATCH_API and SCRATCH_SERVICE_KEY'); Deno.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(API)) { console.error(`refusing to run against ${API}: this only runs against a scratch database on this machine`); Deno.exit(2); }

const TENANT = '00000000-0000-0000-0000-000000000001';   // the seed's DDS tenant
const RUN = Date.now().toString(36);
const svcH = { apikey: SR, Authorization: `Bearer ${SR}`, 'Content-Type': 'application/json' };
async function rest(path, method = 'GET', body, prefer = 'return=representation') {
  const r = await fetch(`${API}/rest/v1/${path}`, { method, headers: { ...svcH, Prefer: prefer }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: r.ok, status: r.status, json, text };
}
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
async function made(path, body, what) {
  const r = await rest(path, 'POST', body);
  const row = Array.isArray(r.json) ? r.json[0] : null;
  if (!r.ok || !row) { console.log(`FAIL  setup: ${what} (${r.status}) ${r.text.slice(0, 300)}`); Deno.exit(1); }
  return row;
}
/** A customer record with a website, set up as a real one is: its plan, its business details, a
 *  line in its change log, a saved version that is live, a launch and a preview link on it. */
async function siteWithLog(n) {
  const email = `rules-${n}-${RUN}@isolation.test`;
  const client = await made('clients', { name: `Rules check ${n}`, email, contact_email: email, tenant_id: TENANT }, `customer record ${n}`);
  await made('presence_entitlements', { client_id: client.id, product: 'presence', status: 'active' }, `plan ${n}`);
  const site = await made('presence_sites', { client_id: client.id, status: 'ready' }, `website ${n}`);
  await made('presence_identity', { site_id: site.id, business_name: `Rules check ${n}` }, `business details ${n}`);
  const event = await made('presence_change_events', { site_id: site.id, entity_type: 'settings', action: 'create', summary: 'Made the site' }, `change log line ${n}`);
  const snap = await made('presence_snapshots', { site_id: site.id, content: {}, template_slug: 'atelier', template_version: '1' }, `saved version ${n}`);
  await made('presence_publishes', { site_id: site.id, snapshot_id: snap.id, status: 'live' }, `publish ${n}`);
  await made('presence_launches', { site_id: site.id, name: 'Launch', snapshot_id: snap.id, prev_snapshot_id: snap.id }, `launch ${n}`);
  await made('presence_site_preview', { site_id: site.id, snapshot_id: snap.id, token: `rules-${n}-${RUN}` }, `preview link ${n}`);
  return { client, site, event };
}
const count = async (table, filter) => { const r = await rest(`${table}?${filter}&select=*`); return Array.isArray(r.json) ? r.json.length : -1; };

// ═══ 1. the files table: every kind the studio takes ═══
const one = await siteWithLog(1);
for (const [kind, name] of [
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'brief.docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'prices.xlsx'],
  ['image/heic', 'shopfront.heic'],
  ['application/zip', 'logos.zip'],
  ['video/mp4', 'tour.mp4'],
  ['image/gif', 'sign.gif'],
]) {
  const r = await rest('presence_media', 'POST', { site_id: one.site.id, storage_path: `${one.site.id}/${RUN}-${name}`, alt_text: `File ${name}`, mime: kind });
  ok(`files: a ${name.split('.')[1]} file's row is saved (was: refused by the five-kind rule)`, r.ok, `${r.status} ${r.text.slice(0, 200)}`);
}
{
  const r = await rest('presence_media', 'POST', { site_id: one.site.id, storage_path: `${one.site.id}/${RUN}-run.exe`, alt_text: 'A program', mime: 'application/x-msdownload' });
  ok('files: a kind the server doesn\'t take is still refused', !r.ok && /presence_media_mime_check|23514/.test(r.text), `${r.status} ${r.text.slice(0, 200)}`);
}

// ═══ 2. the change log: refused when aimed at directly, gone with its site ═══
{
  const del = await rest(`presence_change_events?id=eq.${one.event.id}`, 'DELETE');
  ok('change log: deleting a line directly is still refused', !del.ok && /immutable/.test(del.text), `${del.status} ${del.text.slice(0, 200)}`);
  const upd = await rest(`presence_change_events?id=eq.${one.event.id}`, 'PATCH', { summary: 'Edited by hand' });
  ok('change log: editing a line directly is still refused', !upd.ok && /immutable/.test(upd.text), `${upd.status} ${upd.text.slice(0, 200)}`);
  ok('change log: …and the line is as it was', (await rest(`presence_change_events?id=eq.${one.event.id}&select=summary`)).json?.[0]?.summary === 'Made the site');
}
{
  // the undo after "+ New site" or Create website: the customer record goes, and its site with it
  const gone = await rest(`clients?id=eq.${one.client.id}`, 'DELETE');
  ok('a customer record that owns a website can be deleted (was: refused by the change log)', gone.ok, `${gone.status} ${gone.text.slice(0, 200)}`);
  ok('…its website, change log, versions and files go with it', await count('presence_sites', `id=eq.${one.site.id}`) === 0 && await count('presence_change_events', `site_id=eq.${one.site.id}`) === 0 && await count('presence_snapshots', `site_id=eq.${one.site.id}`) === 0 && await count('presence_media', `site_id=eq.${one.site.id}`) === 0);
  ok('…and its plan', await count('presence_entitlements', `client_id=eq.${one.client.id}`) === 0);
}
{
  const two = await siteWithLog(2);
  const gone = await rest(`presence_sites?id=eq.${two.site.id}`, 'DELETE');
  ok('a website can be deleted on its own, its change log with it (was: refused)', gone.ok && await count('presence_change_events', `site_id=eq.${two.site.id}`) === 0, `${gone.status} ${gone.text.slice(0, 200)}`);
  ok('…and the customer record stays', await count('clients', `id=eq.${two.client.id}`) === 1);
  await rest(`clients?id=eq.${two.client.id}`, 'DELETE');
}

// ═══ 3. builder item 693 (0575): the old portal tables take no writes from a browser ═══
// A studio owner's own sign-in (the seed's studio one) asks the database directly, as a page or a
// script in a browser could. Every write is refused for want of a grant (42501), and their own
// reads still answer as before. Signed out, the same.
{
  const JWT = Deno.env.get('SALES_E2E_JWT'), ANON = Deno.env.get('SALES_E2E_ANON');
  if (!JWT || !ANON) ok('old tables: the seed gave a studio owner\'s sign-in to try them with', false, 'no SALES_E2E_JWT / SALES_E2E_ANON');
  else {
    const as = async (token, path, method = 'GET', body) => {
      const r = await fetch(`${API}/rest/v1/${path}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      return { status: r.status, text };
    };
    const uid = JSON.parse(atob(JWT.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub;
    const refused = (r) => (r.status === 401 || r.status === 403) && /42501|permission denied/.test(r.text);
    const tries = [
      ['clients', 'POST', { name: `Old door ${RUN}`, tenant_id: TENANT }],
      ['files', 'POST', { name: `old-door-${RUN}.pdf` }],
      ['messages', 'POST', { body: 'hello', from_who: 'client' }],
      ['notifications', 'POST', { title: 'hello' }],
      ['activity_log', 'POST', { action: 'old door' }],
      ['dp_events', 'POST', { user_id: uid, name: 'old door' }],
      ['dp_feedback', 'POST', { user_id: uid, rating: 5 }],
      ['intake_forms', 'POST', { title: 'old door' }],
      ['recommendations', 'PATCH', { title: 'old door' }, 'title=eq.nothing-here'],
      ['approvals', 'PATCH', { status: 'approved' }, 'status=eq.nothing-here'],
    ];
    const open = [];
    for (const [table, method, body, filter] of tries) {
      for (const [who, token] of [['signed in', JWT], ['signed out', ANON]]) {
        const r = await as(token, `${table}${filter ? '?' + filter : ''}`, method, body);
        if (!refused(r)) open.push(`${who} ${method} ${table}: ${r.status} ${r.text.slice(0, 80)}`);
      }
    }
    ok('old tables: every browser write to the sixteen old portal tables is refused, signed in or out (was: allowed)', open.length === 0, open.slice(0, 6).join(' | '));
    const own = await as(JWT, 'clients?select=id&limit=1');
    ok('old tables: …and a signed-in read still answers as before (the read rules stay)', own.status === 200 && /^\[/.test(own.text), `${own.status} ${own.text.slice(0, 120)}`);
  }
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
