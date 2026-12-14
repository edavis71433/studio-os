// ── Sales item 360 (the parts in sales-r9's files): figures that stop at a cap say so, or read it all ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_figures_360_test.mjs
// To-dos' Done list stopped at 100 and said nothing; an import's count asked for 5,000 rows and the database
// gave 1,000. The in-memory PostgREST here cuts every read at 1,000, as the real one does. Made-up names.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ maxRows: 1000, notNull: true });   // builder item 681: the database's NOT NULL rules (S4's give-back wrote null into undone_by)
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const out = async (p) => { const r = await p; return { status: r.status, body: await r.json().catch(() => null) }; };

const P = '../../supabase/functions/presence';
const TD = await import(`${P}/routes/todos.ts`);
const CM = await import(`${P}/routes/contacts_more.ts`);
const SITE = '36000000-0000-4000-8000-0000000000aa';
const site = { id: SITE, client_id: '36000000-0000-4000-8000-0000000000bb', status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: 'u-owner', email: 'owner@studio.example', jwt: 'jwt', requestId: 't' };
const pad = (n) => String(n).padStart(12, '0');
const req = (method, path) => new Request(`https://fn.test/functions/v1/presence${path}`, { method });

// ═══ the Done list says when there are more than it shows ═══
{
  const at = (i) => new Date(Date.now() - (i + 1) * 60_000).toISOString();
  db.reset({ presence_deal_tasks: Array.from({ length: 105 }, (_, i) => ({ id: `36000000-0000-4000-8001-${pad(i)}`, site_id: SITE, title: `Done ${i}`, status: 'done', completed_at: at(i), deleted_at: null, deal_id: null, contact_id: null, client_id: null })), presence_deals: [], presence_contacts: [], clients: [] });
  const r = await quiet(() => out(TD.handleSalesTasks(req('GET', '/sales/tasks'), site, owner, {})));
  ok('360: 105 done in 30 days: the newest 100, and done_more says there are more (it said nothing)', r.status === 200 && r.body?.data?.done?.length === 100 && r.body?.data?.done_more === true, JSON.stringify({ s: r.status, n: r.body?.data?.done?.length, more: r.body?.data?.done_more }));
}

// ═══ an import's count reads every row ═══
{
  const IMP = '36000000-0000-4000-8000-0000000000c1';
  db.reset({ presence_contact_imports: [{ id: IMP, site_id: SITE, file_name: 'people.csv', on_existing: 'skip', created_at: new Date().toISOString(), undone_at: null }],
    presence_contact_import_rows: Array.from({ length: 1200 }, (_, i) => ({ id: `36000000-0000-4000-8002-${pad(i)}`, import_id: IMP, site_id: SITE, contact_id: `36000000-0000-4000-8003-${pad(i)}`, action: 'added', changes: {} })) });
  const r = await quiet(() => out(CM.handleContactImports(req('GET', '/sales/contacts/imports'), site, owner, {})));
  ok('360: an import of 1,200 says 1,200 added (a read of 5,000 got 1,000)', r.status === 200 && r.body?.data?.added === 1200, JSON.stringify(r.body).slice(0, 160));
}

// ═══ PR 707 review S4: Undo of a big import takes them all off, and a failed read keeps the Undo ═══
{
  const IMP = '36000000-0000-4000-8000-0000000000c2';
  const world = () => db.reset({ presence_contact_imports: [{ id: IMP, site_id: SITE, file_name: 'people.csv', on_existing: 'skip', created_at: new Date().toISOString(), undone_at: null }],
    presence_contact_import_rows: Array.from({ length: 1200 }, (_, i) => ({ id: `36000000-0000-4000-8004-${pad(i)}`, import_id: IMP, site_id: SITE, contact_id: `36000000-0000-4000-8005-${pad(i)}`, action: 'added', changes: {} })),
    presence_contacts: Array.from({ length: 1200 }, (_, i) => ({ id: `36000000-0000-4000-8005-${pad(i)}`, site_id: SITE, name: `P ${i}`, email: `p${i}@example.test`, deleted_at: null })), presence_deals: [] });
  world();
  db.failMethod.set('presence_contact_import_rows', 'GET');
  const bad = await quiet(() => out(CM.handleContactImportUndo(req('POST', '/x'), site, owner, IMP, {})));
  db.failMethod.delete('presence_contact_import_rows');
  ok('S4: a failed read undoes nothing and keeps the Undo (it was used up, undoing nobody)', bad.status === 502 && db.tables.presence_contact_imports[0].undone_at === null, JSON.stringify(bad));
  const r = await quiet(() => out(CM.handleContactImportUndo(req('POST', '/x'), site, owner, IMP, {})));
  ok('S4: Undo of 1,200 takes all 1,200 off (it took 1,000)', r.status === 200 && r.body?.data?.removed === 1200, JSON.stringify(r.body).slice(0, 160));
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
