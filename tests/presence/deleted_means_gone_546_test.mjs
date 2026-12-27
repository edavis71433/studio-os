// ── Builder item 546: "Deleted" means gone after 30 days; an enquiry can come back; a person can be erased ──
//   deno run --allow-read --allow-env tests/presence/deleted_means_gone_546_test.mjs
// Whole-product check of Nov 29 2026: deleted contacts, deals and to-dos stayed in the database for
// good after Recently deleted's 30 days; an enquiry was deleted at once with no way back; and the
// privacy page's promise to delete someone's message, booking or review had no button. The real
// routes and the real sweep run against an in-memory stand-in for the database and the file store.
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example' })) Deno.env.set(k, v);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const NOW = '2026-11-30T18:00:00.000Z';
const OLD = '2026-10-20T00:00:00.000Z';   // 41 days before
const uuid = (c, n = 0) => `${c.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = uuid('a'), C1 = uuid('c', 1), C2 = uuid('c', 2), E1 = uuid('e', 1), E2 = uuid('e', 2), B1 = uuid('b', 1), R1 = uuid('d', 1);

// ═══ the in-memory stand-in ═══
// Tables are arrays of rows. A read filters by the eq/in/ilike/lte/is filters the code uses; a
// write is logged. `missing` names tables that aren't there (a database before 0358).
let T, log, storage, missing;
function reset(tables = {}, gone = []) { T = structuredClone(tables); log = []; storage = []; missing = new Set(gone); }
const pick = (row, k) => k.includes('->>') ? String((row[k.split('->>')[0]] || {})[k.split('->>')[1]] ?? '') : row[k];
function matches(row, params) {
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
    if (k === 'or') {
      const inner = v.replace(/^\(|\)$/g, '');
      const parts = inner.match(/[a-z_]+\.(in\.\([^)]*\)|ilike\.[^,]*|eq\.[^,]*)/g) || [];
      if (!parts.some((p) => { const [col, op, ...rest] = p.split('.'); const val = rest.join('.'); return op === 'in' ? val.replace(/[()]/g, '').split(',').includes(String(row[col])) : op === 'ilike' ? String(row[col] || '').toLowerCase() === val.toLowerCase() : String(row[col]) === val; })) return false;
      continue;
    }
    const cell = pick(row, k);
    if (v.startsWith('eq.')) { if (String(cell) !== v.slice(3)) return false; }
    else if (v.startsWith('ilike.')) { if (String(cell || '').toLowerCase() !== v.slice(6).toLowerCase()) return false; }
    else if (v.startsWith('in.(')) { if (!v.slice(4, -1).split(',').includes(String(cell))) return false; }
    else if (v.startsWith('lte.')) { if (!(cell && String(cell) <= v.slice(4))) return false; }
    else if (v.startsWith('gte.')) { if (!(cell && String(cell) >= v.slice(4))) return false; }
    else if (v === 'is.null') { if (cell !== null && cell !== undefined) return false; }
    else if (v === 'not.is.null') { if (cell === null || cell === undefined) return false; }
  }
  return true;
}
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  if (u.pathname.startsWith('/storage/v1/')) { storage.push(JSON.parse(init.body || '{}').prefixes || []); return reply({}); }
  const table = u.pathname.replace('/rest/v1/', '');
  if (missing.has(table)) return reply({ code: 'PGRST205', message: `Could not find the table 'public.${table}'` }, 404);
  const params = [...u.searchParams.entries()];
  const body = init.body ? JSON.parse(init.body) : null;
  log.push({ method, table, q: decodeURIComponent(u.search), body });
  const rows = T[table] || (T[table] = []);
  if (method === 'GET') return reply(rows.filter((r) => matches(r, params)));
  if (method === 'DELETE') { const hit = rows.filter((r) => matches(r, params)); T[table] = rows.filter((r) => !hit.includes(r)); return reply(hit); }
  if (method === 'PATCH') { const hit = rows.filter((r) => matches(r, params)); hit.forEach((r) => Object.assign(r, body)); return reply(hit); }
  if (method === 'POST') {
    const list = Array.isArray(body) ? body : [body];
    for (const b of list) {
      if (table === 'presence_deleted_rows') { const i = rows.findIndex((r) => r.kind === b.kind && r.row_id === b.row_id); if (i >= 0) { rows[i] = { ...rows[i], ...b }; continue; } rows.push({ id: uuid('f', rows.length + 1), deleted_at: NOW, ...b }); continue; }
      if (b.id && rows.some((r) => r.id === b.id)) return reply({ code: '23505', message: 'duplicate key' }, 409);
      rows.push({ id: b.id || uuid('9', rows.length + 1), ...b });
    }
    return reply(null, 201);
  }
  return reply([]);
};

const SITEROW = { id: SITE, client_id: uuid('1'), status: 'live', edition: 'presence' };
const files = (name) => ({ __files: [{ path: `forms/${SITE}/${name}.pdf`, name: `${name}.pdf`, size: 10 }] });
const enquiry = (id, email, over = {}) => ({ id, site_id: SITE, form_kind: 'contact', name: 'Sam Rivera', email, phone: '', message: 'Hello', fields: files(id.slice(-1)), status: 'new', spam: false, created_at: '2026-11-20T10:00:00Z', ...over });
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example' };
const STAFF = { kind: 'client', userId: 'u-staff', email: 'staff@business.example', member: { site_id: SITE, role: 'business_staff' } };
const CO_OWNER = { kind: 'client', userId: 'u-co', email: 'co@business.example', member: { site_id: SITE, role: 'business_owner' } };
const body = async (res) => ({ status: res.status, body: await res.json() });
const restore = pinClock(NOW);
try {
  const { handleFormDelete } = await import(`${P}/routes/commercial.ts`);
  const { handleEnquiryRestore, handleErasePerson, mayErase, planWords } = await import(`${P}/routes/erase_person.ts`);
  const { handleSalesDeleted } = await import(`${P}/routes/sales.ts`);
  const { runDeletedSweep } = await import(`${P}/lib/deleted_sweep.ts`);

  // ═══ an enquiry deleted, then back ═══
  reset({ presence_form_submissions: [enquiry(E1, 'sam@example.com')] });
  const d = await body(await quiet(() => handleFormDelete(SITEROW, E1, {}, OWNER)));
  const kept = (T.presence_deleted_rows || [])[0] || {};
  ok('a deleted enquiry goes to Recently deleted for 30 days, said so', d.status === 200 && d.body.data.deleted === true && d.body.data.recoverable === true && d.body.data.days === 30, JSON.stringify(d.body));
  ok('…kept whole, with the files it points at and who deleted it', kept.kind === 'enquiry' && kept.row_id === E1 && kept.row.message === 'Hello' && JSON.stringify(kept.files) === JSON.stringify([`forms/${SITE}/1.pdf`]) && kept.deleted_by === 'owner@business.example');
  ok('…the Inbox no longer has it, and its file stays in the store', T.presence_form_submissions.length === 0 && storage.length === 0);
  const list = await body(await quiet(() => handleSalesDeleted(SITEROW, {}, OWNER)));
  ok('Recently deleted lists it with who sent it', list.status === 200 && list.body.data.enquiries.length === 1 && list.body.data.enquiries[0].id === E1 && list.body.data.enquiries[0].name === 'Sam Rivera' && !list.body.data.partial.includes('enquiries'), JSON.stringify(list.body.data.enquiries));
  const back = await body(await quiet(() => handleEnquiryRestore(SITEROW, E1, {})));
  ok('Restore puts the same enquiry back, same id, files and all', back.status === 200 && back.body.data.restored === true && T.presence_form_submissions.length === 1 && T.presence_form_submissions[0].id === E1 && T.presence_form_submissions[0].fields.__files.length === 1 && T.presence_deleted_rows.length === 0);
  ok('…pressed again, it says it isn’t there any more', (await body(await quiet(() => handleEnquiryRestore(SITEROW, E1, {})))).status === 404);
  // before 0358: as before, for good, files first
  reset({ presence_form_submissions: [enquiry(E1, 'sam@example.com')] }, ['presence_deleted_rows']);
  const old = await body(await quiet(() => handleFormDelete(SITEROW, E1, {}, OWNER)));
  ok('before 0358 it goes for good at once as it did, its files first', old.status === 200 && old.body.data.recoverable === false && storage.length === 1 && T.presence_form_submissions.length === 0);

  // ═══ erase this person ═══
  const world = () => ({
    presence_contacts: [{ id: C1, site_id: SITE, name: 'Sam Rivera', email: 'sam@example.com', merged_into: null }, { id: C2, site_id: SITE, name: 'Sam R', email: 'sam.old@example.com', merged_into: C1 }],
    presence_form_submissions: [enquiry(E1, 'Sam@Example.com'), enquiry(E2, 'someone.else@example.com')],
    presence_deleted_rows: [{ id: uuid('f', 9), site_id: SITE, kind: 'enquiry', row_id: uuid('e', 9), row: { email: 'sam@example.com' }, files: [`forms/${SITE}/9.pdf`], deleted_at: NOW }],
    presence_appointments: [{ id: B1, site_id: SITE, contact_id: null, customer_email: 'sam@example.com' }],
    presence_reviews: [{ id: R1, site_id: SITE, contact_id: C1, reviewer_email: 'sam@example.com' }],
    presence_deal_tasks: [{ id: uuid('7', 1), site_id: SITE, contact_id: C1 }],
    presence_person_events: [{ id: uuid('6', 1), site_id: SITE, contact_id: C1 }, { id: uuid('6', 2), site_id: SITE, contact_id: C2 }],
    presence_deals: [{ id: uuid('5', 1), site_id: SITE, contact_id: C1 }],
    presence_invoices: [{ id: uuid('4', 1), site_id: SITE, deal_id: uuid('5', 1) }],
  });
  ok('who may erase: the owner, a co-owner seat; not a staff seat', mayErase(OWNER) && mayErase(CO_OWNER) && !mayErase(STAFF));
  reset(world());
  const req = (method, b) => new Request('http://stub.local/x', { method, body: b ? JSON.stringify(b) : undefined, headers: { 'Content-Type': 'application/json' } });
  const pv = await body(await quiet(() => handleErasePerson(req('GET'), 'GET', SITEROW, OWNER, C1, {})));
  ok('the preview says what goes for good, counted', pv.status === 200 && pv.body.data.name === 'Sam Rivera' && pv.body.data.confirm_with === 'email'
    && pv.body.data.goes.includes('2 messages they sent, with their files, 1 of them in Recently deleted') && pv.body.data.goes.includes('1 booking') && pv.body.data.goes.includes('1 review') && pv.body.data.goes.includes('1 to-do about them') && pv.body.data.goes.includes('2 calls, emails and notes on their timeline') && pv.body.data.goes.includes('1 older record of theirs merged into this one'), JSON.stringify(pv.body.data.goes));
  ok('…and what stays, and why', JSON.stringify(pv.body.data.kept) && pv.body.data.kept.some((k) => /^1 deal stays, without them on it/.test(k)) && pv.body.data.kept.some((k) => /^1 invoice stays, as tax rules ask/.test(k)) && pv.body.data.kept.some((k) => /do-not-email list/.test(k)), JSON.stringify(pv.body.data.kept));
  ok('…and nothing was touched by looking', log.every((x) => x.method === 'GET') && storage.length === 0);
  ok('a staff seat can’t erase', (await body(await quiet(() => handleErasePerson(req('POST', { confirm: 'sam@example.com' }), 'POST', SITEROW, STAFF, C1, {})))).status === 403 && T.presence_contacts.length === 2);
  const wrong = await body(await quiet(() => handleErasePerson(req('POST', { confirm: 'sam@example' }), 'POST', SITEROW, OWNER, C1, {})));
  ok('the wrong email typed: refused, nothing erased', wrong.status === 400 && wrong.body.error === 'confirm' && T.presence_contacts.length === 2 && T.presence_form_submissions.length === 2);
  const er = await body(await quiet(() => handleErasePerson(req('POST', { confirm: ' SAM@example.com ' }), 'POST', SITEROW, OWNER, C1, {})));
  ok('typed right (any case): erased', er.status === 200 && er.body.data.erased === true, JSON.stringify(er.body));
  ok('…their messages and the files with them, the kept one too; someone else’s stays', T.presence_form_submissions.length === 1 && T.presence_form_submissions[0].id === E2 && T.presence_deleted_rows.length === 0 && storage.flat().sort().join(',') === [`forms/${SITE}/1.pdf`, `forms/${SITE}/9.pdf`].sort().join(','), JSON.stringify(storage));
  ok('…their booking, its reminders and their review', T.presence_appointments.length === 0 && T.presence_reviews.length === 0 && log.some((x) => x.method === 'DELETE' && x.table === 'presence_plan_notices' && x.q.includes(`remind:${B1}:`)));
  ok('…the older record merged into theirs, then them', T.presence_contacts.length === 0 && log.filter((x) => x.method === 'DELETE' && x.table === 'presence_contacts').map((x) => x.q).join('|').indexOf(C2) < log.filter((x) => x.method === 'DELETE' && x.table === 'presence_contacts').map((x) => x.q).join('|').indexOf(C1));
  ok('…the deal and its invoice stay', T.presence_deals.length === 1 && T.presence_invoices.length === 1);
  const line = (T.presence_erasures || [])[0] || {};
  ok('one line says it happened: counts and who, never their details', line.site_id === SITE && line.erased_by === 'owner@business.example' && line.counts.enquiries === 2 && line.counts.bookings === 1 && line.counts.reviews === 1 && line.counts.merged === 1 && line.counts.deals_kept === 1 && line.counts.invoices_kept === 1 && !JSON.stringify(line).includes('sam'), JSON.stringify(line));
  reset({ presence_contacts: [{ id: C1, site_id: SITE, name: 'No Email', email: '', merged_into: null }] });
  ok('someone with no email: the word erase confirms', (await body(await quiet(() => handleErasePerson(req('GET'), 'GET', SITEROW, OWNER, C1, {})))).body.data.confirm_with === 'word' && (await body(await quiet(() => handleErasePerson(req('POST', { confirm: 'Erase' }), 'POST', SITEROW, OWNER, C1, {})))).status === 200 && T.presence_contacts.length === 0);
  ok('someone no longer here: said plainly', (await body(await quiet(() => handleErasePerson(req('GET'), 'GET', SITEROW, OWNER, C1, {})))).status === 404);
  ok('the words carry no dashes or brackets', !planWords({ name: 'Sam', email: 'sam@example.com', merged_ids: ['x'], enquiries: [{ id: 'a' }], deleted_enquiries: [], bookings: ['b'], reviews: [], todos: 2, timeline: 1, deals: 2, invoices: 3 }).goes.concat(planWords({ name: 'Sam', email: '', merged_ids: [], enquiries: [], deleted_enquiries: [], bookings: [], reviews: [], todos: 0, timeline: 0, deals: 2, invoices: 3 }).kept).some((x) => /[—–()]/.test(x)));

  // ═══ the daily sweep: what has been deleted 30 days goes for good ═══
  reset({
    presence_deleted_rows: [{ id: uuid('f', 1), kind: 'enquiry', row_id: E1, row: {}, files: [`forms/${SITE}/1.pdf`], deleted_at: OLD }, { id: uuid('f', 2), kind: 'enquiry', row_id: E2, row: {}, files: [], deleted_at: '2026-11-25T00:00:00Z' }],
    presence_deal_tasks: [{ id: uuid('7', 1), deleted_at: OLD }, { id: uuid('7', 2), deleted_at: null }],
    presence_person_events: [{ id: uuid('6', 1), deleted_at: OLD }],
    presence_deal_events: [{ id: uuid('3', 1), kind: 'note', detail: { activity_kind: 'removed', removed_at: OLD } }, { id: uuid('3', 2), kind: 'note', detail: { activity_kind: 'call' } }],
    presence_deals: [{ id: uuid('5', 1), site_id: SITE, contact_id: C1, deleted_at: OLD }, { id: uuid('5', 2), site_id: SITE, contact_id: null, deleted_at: OLD }, { id: uuid('5', 3), site_id: SITE, contact_id: null, deleted_at: OLD }],
    presence_invoices: [{ id: uuid('4', 1), deal_id: uuid('5', 1) }],
    presence_contracts: [{ id: uuid('2', 1), deal_id: uuid('5', 3), status: 'signed' }],
    presence_sign_evidence: [],
    presence_contacts: [{ id: C1, deleted_at: OLD }, { id: C2, deleted_at: OLD }],
  });
  const sw = await quiet(() => runDeletedSweep(NOW, 50));
  ok('a kept enquiry 30 days old goes, its files first; a newer one waits', sw.enquiries === 1 && T.presence_deleted_rows.length === 1 && T.presence_deleted_rows[0].row_id === E2 && storage.flat().join(',') === `forms/${SITE}/1.pdf`, JSON.stringify(sw));
  ok('to-dos and removed timeline entries 30 days old go; the rest stay', sw.todos === 1 && T.presence_deal_tasks.length === 1 && sw.logs === 2 && T.presence_person_events.length === 0 && T.presence_deal_events.length === 1 && T.presence_deal_events[0].id === uuid('3', 2));
  ok('a deal with an invoice or a signed agreement is kept; a bare one goes', sw.deals === 1 && sw.deals_kept === 2 && T.presence_deals.map((x) => x.id).sort().join(',') === [uuid('5', 1), uuid('5', 3)].join(','));
  ok('a contact a kept deal still names waits; one no deal names goes', sw.contacts === 1 && sw.contacts_waiting === 1 && T.presence_contacts.length === 1 && T.presence_contacts[0].id === C1);
  ok('…and the sweep says only counts, no failure', sw.failed === 0 && sw.unavailable === 0 && Object.values(sw).every((v) => typeof v === 'number'));
  reset({ presence_deal_tasks: [{ id: uuid('7', 1), deleted_at: OLD }] }, ['presence_deleted_rows']);
  const sw0 = await quiet(() => runDeletedSweep(NOW, 50));
  ok('before 0358 the kept enquiries can’t be read, and the rest still runs', sw0.unavailable === 1 && sw0.todos === 1);
} finally { restore(); }

const passed = results.filter((x) => x.p).length;
console.log(`\n════ DELETED MEANS GONE (builder item 546): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
