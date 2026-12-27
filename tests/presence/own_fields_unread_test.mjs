// ── A studio's own contact fields, when their list can't be read just then ───────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/own_fields_unread_test.mjs
// The list of a studio's own fields (up to five, under Manage fields) is one row of its own. A read of it that failed counted
// as "none": Manage fields opened empty, and saving there took all of them away or left two lists; saving one person with one
// of the fields took away every value they had; and an import left the columns out without a word. Now nothing is written on
// a list that couldn't be read, and it says so.
// Drives the real routes (routes/sales.ts, routes/contacts_more.ts, routes/sales_export.ts) on the in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';
const SITE = '11111111-1111-4111-8111-111111111111', CLIENT = '22222222-2222-4222-8222-222222222222', U = '33333333-3333-4333-8333-333333333333', ANA = 'aaaaaaaa-0000-4000-8000-000000000001', LIST = 'eeeeeeee-0000-4000-8000-000000000001';
const db = installFakePostgrest({ unique: { presence_contacts: [{ cols: ['site_id', 'email'], where: (r) => r.deleted_at == null && String(r.email || '') !== '', key: (r) => r.site_id + '|' + String(r.email || '').toLowerCase() }] } });
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const M = await import('../../supabase/functions/presence/routes/contacts_more.ts');
const X = await import('../../supabase/functions/presence/routes/sales_export.ts');

let pass = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' }, owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
/** What the page hears: an answer, or a read that failed, which index.ts says as a 502 (lib/db.ts ReadFailed). */
const hear = async (p) => { try { const r = await p; return { status: r.status, body: await r.json().catch(() => null) }; } catch (e) { if (e?.name !== 'ReadFailed') throw e; return { status: 502, body: { error: 'read_failed' } }; } };
const OWN = [{ key: 'birthday', label: 'Birthday', type: 'date' }, { key: 'size', label: 'Team size', type: 'number' }];
const world = () => db.reset({
  presence_sales_templates: [{ id: LIST, site_id: SITE, kind: 'proposal', name: '__crm_contact_fields__', title: '', body: JSON.stringify(OWN), deleted_at: null, updated_at: '2026-12-01T00:00:00Z' }],
  presence_contacts: [{ id: ANA, site_id: SITE, name: 'Ana Harbor', email: 'ana@harbor.example', phone: '', company: '', notes: '', custom: { birthday: '1990-01-02', size: '5' }, client_id: null, found_via: '', job_title: '', phone2: '', address: {}, tags: [], good_to_know: '', deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }],
  presence_deals: [], presence_deal_events: [], presence_person_emails: [], presence_contact_imports: [], presence_contact_import_rows: [],
});
const blind = () => db.failMethod.set('presence_sales_templates', 'GET'), sees = () => db.failMethod.clear();
const ana = () => db.tables.presence_contacts.find((c) => c.id === ANA), lists = () => db.tables.presence_sales_templates.map((r) => r.body);
const fields = (method, b) => hear(S.handleSalesContactFields(req(method, '/sales/contacts/fields', b), site, owner, {}));
const person = (method, b) => hear(S.handleSalesContact(req(method, `/sales/contacts/${ANA}`, b), site, owner, ANA, {}));

{ // Manage fields
  world(); blind();
  ok('a list that can’t be read is never answered as “no fields of your own”', (await fields('GET')).status === 502);
  const r = await fields('PUT', { fields: [{ label: 'Birthday', type: 'date', key: 'birthday' }] });
  ok('…and nothing is saved over it, nor a second list beside it', r.status === 502 && lists().length === 1 && lists()[0] === JSON.stringify(OWN), { r, lists: lists() });
  sees();
  ok('read again, they are all there', JSON.stringify((await fields('GET')).body?.data) === JSON.stringify(OWN));
  await fields('PUT', { fields: OWN.slice(0, 1) });
  ok('…and saving changes the one list', lists().length === 1 && JSON.stringify((await fields('GET')).body?.data) === JSON.stringify(OWN.slice(0, 1)), lists());
  db.tables.presence_sales_templates.length = 0;
  ok('a studio with none is still told so', JSON.stringify((await fields('GET')).body) === JSON.stringify({ data: [] }));
}
{ // one person's own values
  world(); blind();
  ok('a person opened while the list can’t be read: said, not shown without their own fields', (await person('GET')).status === 502);
  const r = await person('PATCH', { custom: { size: '6' } });
  ok('one value changed then: nothing is saved, and every value they had stays', r.status === 502 && JSON.stringify(ana().custom) === JSON.stringify({ birthday: '1990-01-02', size: '5' }), { r, custom: ana().custom });
  const phone = await person('PATCH', { phone: '555-0101' });
  ok('…a change that has nothing to do with them still goes through', phone.status === 200 && ana().phone === '555-0101' && ana().custom.birthday === '1990-01-02', phone);
  sees(); await person('PATCH', { custom: { size: '6' } });
  ok('…and once the list can be read, the value goes in beside the others', JSON.stringify(ana().custom) === JSON.stringify({ birthday: '1990-01-02', size: '6' }), ana().custom);
}
{ // somebody new, by hand and from a file
  world(); blind();
  const one = await hear(S.handleSalesContacts(req('POST', '/sales/contacts', { name: 'Bo Reyes', email: 'bo@reyes.example', custom: { size: '3' } }), site, owner, {}));
  ok('somebody new with an own field: not saved without it', one.status === 502 && db.tables.presence_contacts.length === 1, one);
  const file = await hear(M.handleContactImports(req('POST', '/sales/contacts/imports', { file_name: 'people.csv', on_existing: 'update', rows: [{ name: 'Bo Reyes', email: 'bo@reyes.example', custom: { size: '3' } }, { name: 'Ana Harbor', email: 'ana@harbor.example', custom: { size: '7' } }] }), site, owner, {}));
  ok('a file with one of their columns: nobody goes in, nobody is changed, and no import is left behind to undo', file.status === 502 && db.tables.presence_contacts.length === 1 && ana().custom.size === '5' && !db.tables.presence_contact_imports.length, { file, imports: db.tables.presence_contact_imports });
  const plain = await hear(M.handleContactImports(req('POST', '/sales/contacts/imports', { file_name: 'people.csv', on_existing: 'skip', rows: [{ name: 'Cy New', email: 'cy@new.example' }] }), site, owner, {}));
  ok('…a file without them goes in as before', plain.status < 300 && db.tables.presence_contacts.some((c) => c.email === 'cy@new.example'), plain);
}
{ // Download everything
  world(); blind();
  const files = await exported();
  ok('Download everything: contacts.csv is named as not read, never sent without the columns', !/Second phone/.test(files) && /couldn't be read just now[^\n]*contacts\.csv/.test(files), files.slice(0, 900));
  sees(); const all = await exported();
  ok('…and with them when the list can be read', /Name,Email,Phone,Second phone[^\n]*,Birthday,Team size/.test(all) && /Ana Harbor[^\n]*,1990-01-02,5/.test(all) && !/couldn't be read just now/.test(all), all.slice(0, 900));
}
/** The export as text: a zip that keeps its files as they are. */
async function exported() { const r = await X.handleSalesExport(site, owner, {}); return new TextDecoder().decode(new Uint8Array(await r.arrayBuffer())); }

console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length) { console.log('FAILED:\n  ' + failed.join('\n  ')); Deno.exit(1); }
