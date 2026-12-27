// ── Builder item 685: a place that can't be looked through stops an erase, and is named ──
//   deno run --allow-read --allow-env --allow-net tests/presence/erase_looks_685_test.mjs
// Erase this person, the look-up before it, Download what we keep and Erase again all gather what is
// kept about somebody first. When one of those reads fails, nothing is done: the answer says which
// place couldn't be looked through (Recently deleted, the older records merged into theirs, and so
// on), nothing is listed as erased, and the next press takes everything. A run whose later rounds
// can't look says that part of it is erased, and the list says it stopped part way.
// Drives the real index.ts (std's serve() handed a fake listener) on the strict pretend database. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${n ? String(n).padStart(12, '0') : c.repeat(12)}`;
const SITE_ID = uuid('2'), OWNER_CLIENT = uuid('3'), OWNER_USER = uuid('b'), PAT_ID = uuid('c', 1), OLD_ID = uuid('c', 2), DEAL = uuid('d', 1);
const PAT = 'pat@example.com', BEFORE = 'pat.before@example.com';
Deno.env.set('LINK_SECRET', 'only-in-this-test');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: OWNER_USER, email: 'owner@example.test' } }, ownSite: { 'jwt-owner': SITE_ID } });
pinClock('2026-11-08T12:10:00Z');   // the pretend database stamps its rows from 12:00 that day
const ON = '2026-11-01T10:00:00Z';
const world = () => ({
  memberships: [], contacts: [], presence_site_members: [], presence_agency_members: [], presence_agency_clients: [], ops_errors: [],
  clients: [{ id: OWNER_CLIENT, tenant_id: uuid('9'), email: 'owner@example.test', contact_email: null }],
  presence_sites: [{ id: SITE_ID, client_id: OWNER_CLIENT, status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence', created_at: '2026-01-01T00:00:00Z' }],
  presence_entitlements: [{ client_id: OWNER_CLIENT, product: 'presence', status: 'active', plan: 'presence' }],
  presence_identity: [{ site_id: SITE_ID, business_name: 'Larkspur Kitchen' }],
  presence_contacts: [
    { id: PAT_ID, site_id: SITE_ID, name: 'Pat Lee', email: PAT, phone: '', merged_into: null, deleted_at: null, created_at: ON },
    { id: OLD_ID, site_id: SITE_ID, name: 'Pat L', email: BEFORE, phone: '', merged_into: PAT_ID, deleted_at: null, created_at: ON },
  ],
  presence_person_emails: [], presence_form_submissions: [{ id: uuid('e', 1), site_id: SITE_ID, form_kind: 'contact', name: 'Pat Lee', email: PAT, phone: '', message: 'Hello', fields: {}, status: 'new', created_at: ON }],
  presence_deleted_rows: [{ id: uuid('f', 1), site_id: SITE_ID, kind: 'enquiry', row_id: uuid('e', 9), row: { email: PAT, message: 'An older one' }, files: [], deleted_at: ON }],
  presence_deals: [{ id: DEAL, site_id: SITE_ID, contact_id: PAT_ID, title: 'Party for twelve', stage: 'won', created_at: ON }],
  presence_contracts: [{ id: uuid('8', 1), site_id: SITE_ID, deal_id: DEAL, title: 'Catering agreement', status: 'signed', signer_name: 'Pat Lee', signer_email: PAT, signed_at: ON, created_at: ON }],
  presence_sales_ai: [{ id: uuid('0', 1), site_id: SITE_ID, kind: 'summary', subject: `contact:${PAT_ID}`, created_at: ON }],
  presence_testimonials: [{ id: uuid('7', 1), site_id: SITE_ID, author: 'Pat Lee', quote: 'Best party ever', is_visible: true, deleted_at: null, created_at: ON }],
  presence_google_reviews: [{ id: 42, site_id: SITE_ID, reviewer: 'Pat Lee', comment: 'Five stars', rating: 5 }],
  presence_deleted_customers: [{ id: uuid('5', 1), studio_site_id: SITE_ID, name: 'Pat Lee', email: PAT, deleted_at: ON }],
  presence_support_requests: [{ id: uuid('6', 1), site_id: SITE_ID, subject: 'My booking', body: 'Can I move it?', requester: PAT, status: 'open', created_at: ON }],
  presence_support_messages: [{ id: uuid('6', 2), site_id: SITE_ID, request_id: uuid('6', 1), body: 'Thanks for the quick answer', author_kind: 'client', created_at: ON, deleted_at: null }],
  presence_broadcasts: [{ id: uuid('a', 1), site_id: SITE_ID, subject: 'Winter menu', sent_at: ON }],
  presence_broadcast_sends: [{ id: uuid('a', 2), broadcast_id: uuid('a', 1), site_id: SITE_ID, email: PAT, status: 'sent', created_at: ON }],
  presence_sent_emails: [], presence_erasures: [], presence_plan_notices: [], presence_appointments: [], presence_reviews: [], email_outbox: [],
});
// between the server and the pretend database: reads whose address fits don't come back, from the nth on
const pg = globalThis.fetch;
let out = null;
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url)), at = decodeURIComponent(u.pathname + u.search);
  if (out && String(init.method || 'GET').toUpperCase() === 'GET' && out.fits.test(at) && --out.after < 0) {
    if (out.how === 'drop') return Promise.reject(new TypeError('error sending request: connection reset'));
    return Promise.resolve(new Response(JSON.stringify({ message: 'canceling statement due to statement timeout' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
  }
  return pg(url, init);
};
const queue = []; let wake = null;
Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {}, [Symbol.asyncIterator]() { return this; } }; };
Deno.serveHttp = () => ({ nextRequest: () => new Promise((r) => { if (queue.length) r(queue.shift()); else wake = r; }), close() {} });
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const P = '../../supabase/functions/presence';
await quiet(() => import(`${P}/index.ts`));
const { forgetSeats } = await import(`${P}/lib/who_asks.ts`);
const send = (request) => new Promise((resolve) => { const ev = { request, respondWith: async (r) => { resolve(await r); } }; if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev); });
const ask = async (method, path, body) => {
  const r = await quiet(() => send(new Request(`http://stub.local/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: body === undefined ? undefined : JSON.stringify(body) })));
  const zip = (r.headers.get('content-type') || '').includes('zip');
  const text = zip ? new TextDecoder().decode(new Uint8Array(await r.arrayBuffer())) : await r.text();
  let j = null; try { j = JSON.parse(text); } catch { /* a file */ }
  return { status: r.status, body: j, text, zip };
};
const fresh = (more = {}) => { db.reset({ ...world(), ...more }); forgetSeats(); out = null; };
const T = (t) => db.tables[t] || [];
// everything of theirs still there, as one line
const KEPT = ['presence_contacts', 'presence_form_submissions', 'presence_deleted_rows', 'presence_sales_ai', 'presence_testimonials', 'presence_google_reviews', 'presence_support_requests'];
const left = () => KEPT.map((t) => T(t).length).join();
const ALL = '2,1,1,1,1,1,1';
const erase = (more = {}) => ask('POST', '/people/erase', { email: PAT, confirm: PAT, also: [`t:${uuid('7', 1)}`, 'g:42'], ...more });

// ═══ 1. with every place answering ═══
{
  fresh();
  const look = await ask('POST', '/people/find', { email: PAT });
  ok('the look-up counts what waits in Recently deleted, their older record and the summary', look.status === 200 && look.body.data.goes.includes('2 messages they sent, with their files, 1 of them in Recently deleted') && look.body.data.goes.some((x) => /^1 older record/.test(x)) && look.body.data.goes.some((x) => /^1 AI summary/.test(x)), `${look.status} ${look.text.slice(0, 400)}`);
  const copy = await ask('POST', '/people/data', { email: PAT });
  ok('the download has the message in Recently deleted, the agreement and what was written in their conversation', copy.zip && ['An older one', 'Catering agreement', 'Thanks for the quick answer'].every((w) => copy.text.includes(w)), `${copy.status} ${copy.text.slice(0, 200)}`);
  const r = await erase();
  ok('the erase takes all of it, and their name off the list of deleted customers', r.status === 200 && r.body.data.erased === true && left() === '0,0,0,0,0,0,0' && T('presence_deleted_customers')[0].email === '', `${r.status} ${left()} ${r.text.slice(0, 200)}`);
  ok('…and the list has one line for it, finished', T('presence_erasures').length === 1 && !T('presence_erasures')[0].counts.partial, JSON.stringify(T('presence_erasures')));
}

// ═══ 2. one place at a time can't be looked through ═══
const PLACES = [
  ['Recently deleted', /\/presence_deleted_rows\?/, 'Recently deleted'],
  ['the list of deleted customers', /\/presence_deleted_customers\?/, 'your list of deleted customers'],
  ['the older records merged into theirs', /\/presence_contacts\?.*merged_into=in\.\(/, 'their older records'],
  ['the AI summaries', /\/presence_sales_ai\?/, 'the AI summaries'],
  ['the agreements', /\/presence_contracts\?/, 'their agreements'],
  ['the testimonials', /\/presence_testimonials\?/, 'your testimonials and Google reviews'],
  ['the Google review copies', /\/presence_google_reviews\?/, 'your testimonials and Google reviews'],
];
for (const [what, fits, named] of PLACES) {
  for (const how of what === 'Recently deleted' ? ['fail', 'drop'] : ['fail']) {
    fresh(); out = { fits, after: 0, how };
    const says = (r) => r.status === 502 && r.body?.error === 'read_failed' && r.body.message === `We couldn’t look through ${named} just now, so we stopped there and changed nothing. Try again in a moment.`;
    const r = await erase();
    ok(`${what} can't be looked through${how === 'drop' ? ' (no answer at all)' : ''}: the erase stops and says where`, says(r), `${r.status} ${r.text.slice(0, 260)}`);
    ok('…nothing of theirs is gone, and nothing is listed as erased', left() === ALL && T('presence_deleted_customers')[0].email === PAT && T('presence_erasures').length === 0, `${left()} ${JSON.stringify(T('presence_erasures'))}`);
    const look = await ask('POST', '/people/find', { email: PAT }), copy = await ask('POST', '/people/data', { email: PAT });
    ok('…and the look-up and the download say the same, not a shorter list', says(look) && says(copy), `${look.status} ${look.text.slice(0, 160)} · ${copy.status} ${copy.zip ? 'a zip' : copy.text.slice(0, 160)}`);
    out = null;
    const again = await erase();
    ok('…and the next press takes everything', again.status === 200 && left() === '0,0,0,0,0,0,0', `${again.status} ${left()}`);
  }
}

// ═══ 3. somebody with no record, only a message in Recently deleted ═══
{
  const only = { presence_contacts: [], presence_form_submissions: [], presence_deals: [], presence_contracts: [], presence_sales_ai: [], presence_support_requests: [], presence_deleted_customers: [] };
  fresh(only); out = { fits: /\/presence_deleted_rows\?/, after: 0 };
  const look = await ask('POST', '/people/find', { email: PAT });
  ok('a message that waits only in Recently deleted, which can\'t be read: never "nothing is kept"', look.status === 502 && /Recently deleted/.test(look.body?.message || '') && !look.body?.data, `${look.status} ${look.text.slice(0, 200)}`);
}

// ═══ 4. a long list goes in rounds: the look before a later round fails ═══
{
  const emails = Array.from({ length: 500 }, (_, i) => ({ id: uuid('4', i + 1), site_id: SITE_ID, contact_id: PAT_ID, to_email: PAT, subject: `Note ${i}`, sent_at: ON, created_at: ON }));
  fresh({ presence_sent_emails: emails }); out = { fits: /\/presence_deleted_rows\?/, after: 2 };   // the first look asks for each of their two addresses
  const r = await erase();
  ok('part of a long erase is done and the look before the next round fails: it says part of it is erased', r.status === 502 && r.body?.error === 'partly' && /^Part of it is erased, but reading what is left didn’t go through\. Press Erase again/.test(r.body.message || ''), `${r.status} ${r.text.slice(0, 260)}`);
  ok('…the person is still there to be found, and the list says it stopped part way', T('presence_contacts').length === 2 && T('presence_sent_emails').length === 0 && T('presence_erasures').length === 1 && T('presence_erasures')[0].counts.partial === 1, `${T('presence_contacts').length} ${T('presence_sent_emails').length} ${JSON.stringify(T('presence_erasures').map((x) => x.counts))}`);
  out = null;
  const again = await erase();
  ok('…and pressing again finishes it, on the same line', again.status === 200 && left() === '0,0,0,0,0,0,0' && T('presence_erasures').length === 1 && !T('presence_erasures')[0].counts.partial, `${again.status} ${left()} ${JSON.stringify(T('presence_erasures').map((x) => x.counts))}`);
}

// ═══ 5. Erase again, after a restore brought them back ═══
{
  fresh(); await erase();
  const line = T('presence_erasures')[0];
  const back = world();
  for (const t of KEPT) db.tables[t] = back[t];
  out = { fits: /\/presence_deleted_rows\?/, after: 0 };
  const g = await ask('GET', `/people/erasures/${line.id}/again`);
  ok('Erase again looks through Recently deleted too, and says so when it can\'t', g.status === 502 && /look through Recently deleted/.test(g.body?.message || ''), `${g.status} ${g.text.slice(0, 200)}`);
  const p = await ask('POST', `/people/erasures/${line.id}/again`, { confirm: 'erase', people: [`c:${PAT_ID}`] });
  ok('…and erases nobody', p.status === 502 && left() === ALL && T('presence_erasures').length === 1, `${p.status} ${left()}`);
  out = null;
  const done = await ask('POST', `/people/erasures/${line.id}/again`, { confirm: 'erase', people: [`c:${PAT_ID}`] });
  ok('…until it can: then they go again', done.status === 200 && T('presence_contacts').length === 0 && T('presence_deleted_rows').length === 0, `${done.status} ${left()} ${done.text.slice(0, 200)}`);
}

// ═══ 6. the copy's own reads: what was written in a conversation, a newsletter's subject, where they signed from ═══
for (const [what, fits, named] of [['the messages in their conversations', /\/presence_support_messages\?/, 'look through their conversations'], ['the newsletters\' subjects', /\/presence_broadcasts\?/, 'look through the newsletters sent to them'], ['the signing records', /\/presence_sign_evidence\?/, 'look through the signing records']]) {
  fresh(); out = { fits, after: 0 };
  const copy = await ask('POST', '/people/data', { email: PAT });
  ok(`${what} can't be read: no download that leaves them out without a word`, copy.status === 502 && !copy.zip && (copy.body?.message || '').includes(named), `${copy.status} ${copy.zip ? 'a zip' : copy.text.slice(0, 200)}`);
}

// ═══ 7. somebody who was sent many newsletters, and a name that ends in a backslash ═══
{
  const many = Array.from({ length: 250 }, (_, i) => i + 1);
  fresh({ presence_broadcasts: many.map((i) => ({ id: uuid('a', 1000 + i), site_id: SITE_ID, subject: `Letter ${i}`, sent_at: ON })), presence_broadcast_sends: many.map((i) => ({ id: uuid('b', i), broadcast_id: uuid('a', 1000 + i), site_id: SITE_ID, email: PAT, status: 'sent', created_at: ON })) });
  out = { fits: /in\.\((?:[^,)]+,){200}/, after: 0 };   // an address with more than two hundred ids in it is refused
  const copy = await ask('POST', '/people/data', { email: PAT });
  ok('250 newsletters sent to them: the download is made, a hundred of them asked for at a time', copy.status === 200 && copy.zip, `${copy.status} ${copy.zip ? 'a zip' : copy.text.slice(0, 200)}`);
  fresh({ presence_contacts: world().presence_contacts.map((c) => ({ ...c, name: `${c.name}\\` })) });
  out = { fits: /(author|reviewer)=ilike\.[^&]*?(?<!\\)\\(&|$)/, after: 0 };   // a search that ends in a lone backslash is refused
  const look = await ask('POST', '/people/find', { email: PAT });
  ok('a name that ends in a backslash: what is kept about them is still found', look.status === 200 && !!look.body?.data, `${look.status} ${look.text.slice(0, 200)}`);
}

// ═══ 8. more than the copy holds of one kind: it says so ═══
{
  const saysCut = (copy) => /so this copy leaves some of it out/.test(copy.text);
  fresh(); let copy = await ask('POST', '/people/data', { email: PAT });
  ok('a copy with everything in it says nothing of the kind', copy.zip && !saysCut(copy), `${copy.status}`);
  const ten = Array.from({ length: 10 }, (_, i) => uuid('6', 100 + i));
  fresh({
    presence_support_requests: ten.map((id, i) => ({ id, site_id: SITE_ID, subject: `Question ${i}`, body: 'Hello', requester: PAT, status: 'open', created_at: ON })),
    presence_support_messages: Array.from({ length: 1200 }, (_, i) => ({ id: uuid('1', i + 1), site_id: SITE_ID, request_id: ten[i % 10], body: `Line ${i}.`, author_kind: 'client', created_at: new Date(Date.parse(ON) + i * 1000).toISOString(), deleted_at: null })),
  });
  copy = await ask('POST', '/people/data', { email: PAT });
  ok('1,200 messages in their conversations: the newest aren\'t in the copy, and it says some is left out', copy.zip && copy.text.includes('Line 0.') && !copy.text.includes('Line 1199.') && saysCut(copy), `${copy.status} ${copy.text.includes('Line 1199.')} ${saysCut(copy)}`);
  fresh({ presence_sign_evidence: Array.from({ length: 250 }, (_, i) => ({ id: uuid('1', i + 1), site_id: SITE_ID, deal_id: DEAL, doc_kind: 'contract', doc_id: uuid('8', 1), signer_name: 'Pat Lee', ip: `192.0.2.${i % 250}`, created_at: ON })) });
  copy = await ask('POST', '/people/data', { email: PAT });
  ok('250 signing records on one deal: it says so too', copy.zip && saysCut(copy), `${copy.status} ${saysCut(copy)}`);
}

// ═══ 9. a name with _ or %, which stand for any letters in a search, beside many names it would also fit ═══
for (const name of ['Pat_Lee', 'Pat%Lee']) {
  const others = Array.from({ length: 25 }, (_, i) => i + 1);
  fresh({
    presence_contacts: world().presence_contacts.map((c) => (c.id === PAT_ID ? { ...c, name } : c)),
    presence_testimonials: [...others.map((i) => ({ id: uuid('7', 100 + i), site_id: SITE_ID, author: 'PatXLee', quote: 'Somebody else said this', is_visible: true, deleted_at: null, created_at: ON })), { id: uuid('7', 1), site_id: SITE_ID, author: name, quote: 'Best party ever', is_visible: true, deleted_at: null, created_at: ON }],
    presence_google_reviews: [...others.map((i) => ({ id: 100 + i, site_id: SITE_ID, reviewer: 'PatXLee', comment: 'Somebody else wrote this', rating: 5 })), { id: 42, site_id: SITE_ID, reviewer: name, comment: 'Five stars from them', rating: 5 }],
  });
  const look = await ask('POST', '/people/find', { email: PAT });
  ok(`${name}, beside 25 of PatXLee: their own words are found, nobody else's`, look.status === 200 && look.text.includes('Best party ever') && look.text.includes('Five stars from them') && !/Somebody else/.test(look.text), `${look.status} ${look.text.slice(0, 500)}`);
}

const pass = results.filter(Boolean).length;
console.log(`════ ERASE LOOKS 685: ${pass}/${results.length} ${pass === results.length ? 'PASSED' : 'FAILED'} ════`);
if (pass !== results.length) Deno.exit(1);
