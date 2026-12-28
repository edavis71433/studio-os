// ── Recent records: one place for each customer, and no name without its record (builder item 1063, Dec 27 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/recent_records_1063_test.mjs
// A customer opened from two deals and from their project took three of the five places under one name, since the list
// compared whole addresses; and a name stayed after its record was deleted, or went with an import that was taken back.
// The shell's own list is driven here with the record page's own words for who it shows (both lifted from the pages),
// and the read that says which are gone (routes/recent_records.ts) on Harbor's stand-in studio. Made-up names.
import { liftFrom } from './page_fns.mjs';
import { ok, done, quiet, fresh, A, as, db, net, call, req, cors, rid, uuid, mod, SITE_A, SITE_C, CUST, SOLO, RUN, ONE, OTHER, DEAL_BAD, DEAL_ONE, PERSON, PERSON2, T0 } from './harbor_world.mjs';

// ── the list in the browser ──
const store = new Map();
const localStorage = { getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) };
const asked = []; let answer = async () => ({ ok: true, body: { data: { gone: [] } } });
const window = {}, document = { querySelectorAll: () => [], activeElement: null };
const names = ['RECENTS_KEY', 'SAFE_HREF', 'readRecents', 'pushRecent'];
const has = Deno.readTextFileSync(new URL('../../shell.js', import.meta.url)).includes('function recentRefs(');
const L = liftFrom('shell.js', has ? [...names, 'recentRefs', 'keepRecents'] : names, { scope: { localStorage } });
const { recRefs } = has ? liftFrom('crm.html', ['recRefs']) : { recRefs: () => '' };
const who = (id) => recRefs(id).split(',').filter(Boolean);
const list = () => L.readRecents().map((r) => r.label + ' ' + r.href);
const open = (label, href, id) => L.pushRecent(label, href, who(id));
const D1 = rid('d', 11), D2 = rid('d', 12), P1 = rid('a', 11), C1 = uuid('6'), S1 = uuid('7'), K1 = rid('c', 11), K2 = rid('c', 12), D3 = rid('d', 13);
const harbor = (more) => ({ client_id: C1, contact_id: K1, customer_site_id: S1, deal_id: D1, project_id: P1, ...more });

open('Harbor Bakery', `/crm.html?client=${S1}&deal=${D1}&project=${P1}`, harbor());
open('Harbor Bakery', `/crm.html?client=${S1}&deal=${D2}&project=${P1}`, harbor({ deal_id: D2 }));
open('Harbor Bakery', `/crm.html?project=${P1}`, harbor());
open('Harbor Bakery', `/crm.html?client=${S1}`, harbor());
ok('a customer opened from two deals, a project and their own page is one place', list().length === 1, JSON.stringify(list()));
ok('…the newest', list()[0] === `Harbor Bakery /crm.html?client=${S1}`, list()[0]);
open('Nora Pine', `/crm.html?contact=${K2}`, { contact_id: K2, deal_id: D3 });
open('Nora Pine', `/crm.html?deal=${D3}`, { contact_id: K2, deal_id: D3 });
ok('a person with no customer behind them is one place too, and Harbor keeps theirs', list().length === 2 && list()[0].endsWith(`deal=${D3}`), JSON.stringify(list()));
open('Pine Street Books', `/crm.html?client_id=${uuid('8')}`, { client_id: uuid('8'), contact_id: K2, deal_id: D3 });
ok('…and still one after they became a customer', list().length === 2 && list()[0].startsWith('Pine Street Books'), JSON.stringify(list()));
open('Harbor Bakery', `/crm.html?client=${uuid('9')}`, { client_id: rid('6', 9), contact_id: rid('c', 99) });
ok('two customers who share a name are two places', list().filter((x) => x.startsWith('Harbor Bakery')).length === 2, JSON.stringify(list()));

store.clear();
store.set('dds-recent-records', JSON.stringify([{ label: 'Harbor Bakery', href: `/crm.html?client=${S1}&deal=${D2}`, at: 1 }, { label: 'Harbor Bakery', href: `/crm.html?project=${P1}`, at: 2 }, { label: 'Lea Chan', href: '/crm.html?contact=7', at: 3 }]));
open('Harbor Bakery', `/crm.html?client=${S1}&deal=${D1}`, harbor());
ok('a list kept from before closes up the next time they are opened', list().length === 2 && list()[1].startsWith('Lea Chan'), JSON.stringify(list()));
L.pushRecent('New website', `/crm.html?deal=${D1}`);
open('Harbor Bakery', `/crm.html?client=${S1}&deal=${D1}`, harbor());
ok('found with ⌘K and then opened: one place, with the page’s own name', list().length === 2 && list()[0].startsWith('Harbor Bakery'), JSON.stringify(list()));

// ── which are gone ──
let H = null; try { H = (await mod('routes/recent_records.ts')).handleRecentRecords; } catch { /* the old code has none */ }
const gone = async (of, w = A()) => { if (!H) return { status: 0, gone: [] }; const r = await quiet(() => call(H(req('GET', '/crm/recent?of=' + of.join(',')), w.jwt, w.principal, cors))); return { status: r.status, gone: (r.body && r.body.data && r.body.data.gone) || [], body: r.body }; };
fresh();
const every = [`contact:${PERSON}`, `contact:${PERSON2}`, `deal:${DEAL_BAD}`, `deal:${DEAL_ONE}`, `project:${RUN}`, `project:${ONE}`, `client_id:${CUST}`, `client_id:${SOLO}`, `client:${SITE_C}`];
let r = await gone(every);
ok('nothing that stands is said to be gone', r.status === 200 && r.gone.length === 0, JSON.stringify(r));
for (const [what, kind, id, table] of [['a person taken back with an import', 'contact', PERSON, 'presence_contacts'], ['a deleted deal', 'deal', DEAL_ONE, 'presence_deals'], ['a deleted project', 'project', ONE, 'presence_projects']]) {
  fresh(); db.tables[table].find((x) => x.id === id).deleted_at = T0;
  r = await gone(every); ok(`${what} is gone, and only that`, r.gone.length === 1 && r.gone[0] === `${kind}:${id}`, JSON.stringify(r.gone));
  db.tables[table].splice(db.tables[table].findIndex((x) => x.id === id), 1);
  r = await gone(every); ok('…and the same when its row is erased', r.gone.length === 1 && r.gone[0] === `${kind}:${id}`, JSON.stringify(r.gone));
}
fresh();
for (const l of db.tables.presence_service_links) if (l.customer_client_id === CUST) l.status = 'ended';
db.tables.presence_deleted_customers.push({ id: rid('5', 1), studio_site_id: SITE_A, client_id: CUST, site_id: SITE_C, deleted_at: T0, restored_at: null, closed_at: null });
const kept = db.tables.presence_agency_clients.filter((x) => x.site_id === SITE_C).length;
r = await gone(every);
ok('a deleted customer is gone, though their deal stays on the Pipeline', r.gone.includes(`client_id:${CUST}`) && !r.gone.includes(`client_id:${SOLO}`) && !r.gone.includes(`deal:${DEAL_BAD}`), JSON.stringify(r.gone));
ok('…and their website, by its own address, only when it isn’t on the studio’s list either', r.gone.includes(`client:${SITE_C}`) === !kept, JSON.stringify([kept, r.gone]));
db.tables.presence_deleted_customers[0].restored_at = T0; for (const l of db.tables.presence_service_links) if (l.customer_client_id === CUST) l.status = 'active';
r = await gone(every); ok('…and stands again after Restore', r.gone.length === 0, JSON.stringify(r.gone));

fresh(); db.tables.presence_contacts.find((x) => x.id === PERSON).deleted_at = T0; db.tables.presence_deals.find((x) => x.id === DEAL_ONE).deleted_at = T0;
net.failWhen = (_m, u) => u.includes('/presence_contacts?');
r = await gone(every); ok('a read that fails says nothing about its kind; the others still answer', r.status === 200 && r.gone.length === 1 && r.gone[0] === `deal:${DEAL_ONE}`, JSON.stringify(r.gone));
net.failWhen = null;
fresh();
r = await gone(['contact:nonsense', 'invoice:' + PERSON, 'deal:' + rid('d', 77), '']);
ok('what isn’t a record’s address is passed over, and one that never was is gone', r.gone.length === 1 && r.gone[0] === 'deal:' + rid('d', 77), JSON.stringify(r));
r = await gone(every, as('jwt-cust', SITE_C)); ok('a client is refused', r.status === 403, JSON.stringify(r));

// ── the two together ──
if (has) {
  const W = liftFrom('shell.js', [...names, 'recentRefs', 'keepRecents'], { scope: { localStorage } });
  const src = Deno.readTextFileSync(new URL('../../shell.js', import.meta.url)), at = src.indexOf('  window.ddsRecentsGone = function () {'), end = src.indexOf('\n  };\n', at) + 5;
  const api = async (path) => { asked.push(path); return answer(path); };
  new Function('window', 'document', 'readRecents', 'recentRefs', 'keepRecents', 'api', src.slice(at, end))(window, document, W.readRecents, W.recentRefs, W.keepRecents, api);
  store.clear();
  open('Dana Reed', `/crm.html?contact=${K2}`, { contact_id: K2 });
  open('Harbor Bakery', `/crm.html?client=${S1}&deal=${D1}`, harbor());
  answer = async () => ({ ok: true, body: { data: { gone: [`contact:${K2}`] } } });
  let out = await window.ddsRecentsGone();
  ok('a name leaves the list with its record', out.length === 1 && list().length === 1 && list()[0].startsWith('Harbor Bakery'), JSON.stringify(list()));
  ok('…asked by who it is, once, with no name in the question', asked.length === 1 && !/Harbor|Import/.test(asked[0]) && asked[0].includes(`client_id:${C1}`) && asked[0].includes(`contact:${K2}`), asked[0]);
  store.set('dds-recent-records', JSON.stringify([{ label: 'Harbor Bakery', href: `/crm.html?client=${S1}&deal=${D1}`, at: 1 }]));
  answer = async () => ({ ok: true, body: { data: { gone: [`deal:${D1}`] } } }); await window.ddsRecentsGone();
  ok('an older entry stays while anything it names is left', list().length === 1);
  for (const [n, a] of [['refused', async () => ({ ok: false, status: 404, body: null })], ['dropped', async () => { throw new Error('offline'); }]]) { answer = a; out = await window.ddsRecentsGone(); ok(`an answer that is ${n} takes nothing off`, out.length === 0 && list().length === 1); }
  store.clear(); asked.length = 0; await window.ddsRecentsGone(); ok('an empty list asks nothing', asked.length === 0);
} else ok('a name leaves the list with its record', false, 'no such check');
done('RECENT RECORDS (builder item 1063)');
