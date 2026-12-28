// ── Builder item 794: a person's data, downloaded or erased, from their record or by an email alone ──
//   deno run --allow-read --allow-env tests/presence/person_data_794_test.mjs
// reports/data-requests-2026-12-19.md, option A ("finish the person's record"): Download what we keep
// (one zip a person can read), Erase this person reaching every place the report lists, found by an
// email with no record, the dated list of erases in Settings (never who), Erase again after a restore,
// the studio's view of a client opening that client's own customer, and the restore steps' new line.
// The real routes run against an in-memory stand-in for the database and the file store. Fake names only.
import { pinClock } from './clock.mjs';
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'SERVICE-KEY', SUPABASE_ANON_KEY: 'ANON-KEY', SITE_URL: 'https://app.example' })) Deno.env.set(k, v);
Deno.env.delete('LINK_SECRET'); Deno.env.delete('APPROVAL_SECRET');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); if (!p) console.log(`FAIL  ${n}${note ? ' — ' + note : ''}`); };
const P = '../../supabase/functions/presence';
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const NOW = '2026-12-20T18:00:00.000Z';
const uuid = (c, n = 0) => `${c.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = uuid('a'), OTHER_SITE = uuid('a', 9), C1 = uuid('c', 1), C2 = uuid('c', 2), D1 = uuid('d', 1);
const E1 = uuid('e', 1), E2 = uuid('e', 2), E3 = uuid('e', 3), E5 = uuid('e', 5), E9 = uuid('e', 9), B1 = uuid('b', 1), R1 = uuid('b', 11), R2 = uuid('b', 12);

// ═══ the in-memory stand-in: reads filter by eq, ilike and like (with *), in, is, and or=(); writes are logged ═══
let T, log, storage, failAt = null;   // failAt: { table, method, n }: the nth such call answers 500 (review of 794a, M1 and L1)
function reset(tables) { T = structuredClone(tables); log = []; storage = []; failAt = null; }
const pick = (row, k) => (k.includes('->>') ? String((row[k.split('->>')[0]] || {})[k.split('->>')[1]] ?? '') : row[k]);
const pattern = (v, ci) => new RegExp('^' + v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*').replace(/_/g, '.') + '$', ci ? 'i' : '');
function test1(row, col, op, val) {
  const cell = pick(row, col);
  if (op === 'eq') return String(cell) === val;
  if (op === 'ilike') return pattern(val, true).test(String(cell ?? ''));
  if (op === 'like') return pattern(val, false).test(String(cell ?? ''));
  if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(cell));
  if (op === 'is') return val === 'null' ? cell === null || cell === undefined : true;
  if (op === 'gte') return String(cell ?? '') >= val;
  if (op === 'lte') return String(cell ?? '') <= val;
  if (op === 'ov') { const want = val.replace(/^\{|\}$/g, '').split(','); return Array.isArray(cell) && cell.some((x) => want.includes(x)); }
  return true;
}
function matches(row, params) {
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) continue;
    if (k === 'or') {
      const parts = v.replace(/^\(|\)$/g, '').split(/,(?![^()]*\))/);
      if (!parts.some((p) => { const m = p.match(/^([a-z_>-]+)\.(eq|ilike|like|in|is)\.(.*)$/); return m && test1(row, m[1], m[2], m[3]); })) return false;
      continue;
    }
    const m = v.match(/^(not\.)?(eq|ilike|like|in|is|gte|lte|ov)\.(.*)$/);
    if (!m) continue;
    const hit = test1(row, k, m[2], m[3]);
    if (m[1] ? hit : !hit) return false;
  }
  return true;
}
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const method = (init.method || 'GET').toUpperCase();
  if (u.pathname.startsWith('/storage/v1/')) { storage.push(JSON.parse(init.body || '{}').prefixes || []); return reply({}); }
  if (u.pathname.startsWith('/auth/v1/')) return reply({ message: 'no' }, 401);
  const table = u.pathname.replace('/rest/v1/', '');
  const params = [...u.searchParams.entries()];
  const body = init.body ? JSON.parse(init.body) : null;
  log.push({ method, table, q: decodeURIComponent(u.search), body });
  if (failAt && failAt.table === table && failAt.method === method && --failAt.n === 0) return reply(failAt.body || { message: 'boom' }, failAt.status || 500);
  const rows = T[table] || (T[table] = []);
  if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
  if (method === 'GET') return reply(rows.filter((r) => matches(r, params)));
  if (method === 'DELETE') { const hit = rows.filter((r) => matches(r, params)); T[table] = rows.filter((r) => !hit.includes(r)); return reply(hit); }
  if (method === 'PATCH') { const hit = rows.filter((r) => matches(r, params)); hit.forEach((r) => Object.assign(r, body)); return reply(hit); }
  if (method === 'POST') { for (const b of Array.isArray(body) ? body : [body]) rows.push({ id: b.id || uuid('9', rows.length + 1), erased_at: NOW, ...b }); return reply(null, 201); }
  return reply([]);
};

// ═══ the business, Pat Lee, and someone else ═══
const PAT = 'pat@example.com', WORK = 'pat.work@example.com', SAM = 'sam@example.com', WALKIN = 'walkin@example.com';
const enquiry = (id, email, over = {}) => ({ id, site_id: SITE, form_kind: 'contact', name: 'Pat Lee', email, phone: '', message: 'Hello there', fields: {}, status: 'new', ip_hash: 'iphash-secret', created_at: '2026-12-01T10:00:00Z', ...over });
const world = () => ({
  presence_identity: [{ site_id: SITE, business_name: 'Larkspur Kitchen' }],
  presence_contacts: [
    { id: C1, site_id: SITE, name: 'Pat Lee', email: PAT, phone: '(555) 010-4410', merged_into: null, company: 'Lee Studio' },
    { id: C2, site_id: SITE, name: 'Pat L', email: 'pat.old@example.com', phone: '', merged_into: C1 },
  ],
  presence_person_emails: [{ id: uuid('7', 1), site_id: SITE, email: WORK, contact_id: C1 }],
  presence_form_submissions: [
    enquiry(E1, 'Pat@Example.com', { message: 'Can you cater a party of twelve?', fields: { guests: '12', __files: [{ path: `forms/${SITE}/menu.pdf`, name: 'menu.pdf', size: 20480 }], __studio_replies: [{ body: 'Yes we can, Pat.', at: '2026-12-02T09:00:00Z' }], __studio_note: { body: 'Wants the garden room', at: '2026-12-02T09:05:00Z' } } }),
    enquiry(E2, SAM, { name: 'Sam Rivera', message: 'Sam’s own question' }),
    enquiry(E3, '', { name: 'Pat', phone: '555-010-4410', message: 'Left a phone number only' }),
    enquiry(E5, WALKIN, { name: 'Walk In', message: 'Only ever wrote once' }),
  ],
  presence_deleted_rows: [{ id: uuid('f', 9), site_id: SITE, kind: 'enquiry', row_id: E9, row: { email: PAT, message: 'An old one' }, files: [] }],
  presence_appointments: [{ id: B1, site_id: SITE, contact_id: null, customer_email: PAT, customer_name: 'Pat Lee', customer_phone: '', type_name: 'Tasting', slot_start: '2026-12-10T18:00:00Z', slot_start_local: '2026-12-10T10:00', status: 'confirmed', price_cents: 4500, note: 'No nuts' }],
  presence_reviews: [{ id: R1, site_id: SITE, contact_id: C1, reviewer_email: PAT, reviewer_name: 'Pat Lee', rating: 5, body: 'Lovely food', status: 'approved' }, { id: R2, site_id: SITE, contact_id: null, reviewer_email: SAM, reviewer_name: 'Sam', rating: 4, body: 'Good', status: 'approved' }],
  presence_sent_emails: [{ id: uuid('5', 1), site_id: SITE, contact_id: C1, to_email: PAT, subject: 'Your party', sent_at: '2026-12-02T09:00:00Z' }],
  presence_inbound_held: [{ id: uuid('5', 2), site_id: SITE, from_email: WORK, subject: 'From work', body: 'Sent from my work address', status: 'held', created_at: '2026-12-03T09:00:00Z' }],
  presence_broadcasts: [{ id: uuid('4', 1), site_id: SITE, subject: 'Winter menu', sent_at: '2026-12-05T09:00:00Z' }],
  presence_broadcast_sends: [{ id: uuid('4', 2), broadcast_id: uuid('4', 1), site_id: SITE, email: PAT, status: 'sent' }, { id: uuid('4', 3), broadcast_id: uuid('4', 1), site_id: SITE, email: SAM, status: 'sent' }],
  presence_support_requests: [{ id: uuid('3', 1), site_id: SITE, subject: 'Question about my booking', body: 'Can I move it?', requester: PAT, requester_kind: 'client', status: 'open' }, { id: uuid('3', 2), site_id: SITE, subject: 'Sam asks', requester: SAM, status: 'open' }],
  presence_support_messages: [{ id: uuid('3', 3), site_id: SITE, request_id: uuid('3', 1), body: 'Thanks for the quick answer', author_kind: 'client', created_at: '2026-12-04T09:00:00Z' }],
  email_outbox: [{ id: uuid('2', 1), site_id: SITE, kind: 'money', to_email: PAT, subject: 'Your invoice', status: 'sent', payload: { secret: 'never in the copy' } }, { id: uuid('2', 2), site_id: SITE, kind: 'money', to_email: SAM, subject: 'Sam invoice', status: 'sent' }],
  presence_plan_notices: [
    { id: uuid('1', 1), site_id: SITE, kind: 'website_enquiry', period: `lead:${E1}`, body: 'Pat Lee wrote: can you cater' },
    { id: uuid('1', 2), site_id: SITE, kind: 'new_booking', period: `appt:${B1}` },
    { id: uuid('1', 3), site_id: SITE, kind: 'new_review', period: `review:${R1}` },
    { id: uuid('1', 4), site_id: SITE, kind: 'website_enquiry', period: `lead:${E2}` },
  ],
  presence_deals: [{ id: D1, site_id: SITE, contact_id: C1, title: 'Party for twelve', stage: 'won', expected_value_cents: 120000 }],
  presence_deal_events: [{ id: uuid('6', 1), site_id: SITE, deal_id: D1, kind: 'note', detail: { activity_kind: 'call', body: 'Called Pat about the menu' } }, { id: uuid('6', 2), site_id: SITE, deal_id: D1, kind: 'stage_change', detail: {} }],
  presence_invoices: [{ id: uuid('8', 1), site_id: SITE, deal_id: D1, title: 'Deposit', amount_cents: 30000, status: 'paid', paid_at: '2026-12-06T00:00:00Z' }],
  presence_contracts: [{ id: uuid('8', 2), site_id: SITE, deal_id: D1, title: 'Catering agreement', status: 'signed', signer_name: 'Pat Lee', signer_email: PAT, signed_at: '2026-12-06T10:00:00Z' }],
  presence_sales_ai: [{ id: uuid('0', 1), site_id: SITE, kind: 'summary', subject: `contact:${C1}` }, { id: uuid('0', 2), site_id: SITE, kind: 'summary', subject: `deal:${D1}` }, { id: uuid('0', 3), site_id: SITE, kind: 'summary', subject: `contact:${uuid('c', 7)}` }],
  presence_testimonials: [{ id: uuid('9', 21), site_id: SITE, author: 'Pat Lee', quote: 'Best party ever', is_visible: true, deleted_at: null }, { id: uuid('9', 22), site_id: SITE, author: 'pat lee', quote: 'Another Pat Lee, maybe', is_visible: true, deleted_at: null }, { id: uuid('9', 23), site_id: SITE, author: 'Sam', quote: 'Sam liked it', is_visible: true, deleted_at: null }],
  presence_google_reviews: [{ id: 42, site_id: SITE, reviewer: 'Pat Lee', comment: 'Five stars', rating: 5 }, { id: 43, site_id: SITE, reviewer: 'Sam', comment: 'Fine' }],
  presence_deleted_customers: [{ id: uuid('9', 31), studio_site_id: SITE, name: 'Pat Lee', email: PAT }],
  presence_person_events: [{ id: uuid('9', 41), site_id: SITE, contact_id: C1, kind: 'note', subject: '', body: 'Prefers email', occurred_at: '2026-12-01T00:00:00Z' }],
  presence_deal_tasks: [{ id: uuid('9', 51), site_id: SITE, contact_id: C1, title: 'Send the menu', status: 'open' }],
});

const SITEROW = { id: SITE, client_id: uuid('1'), status: 'live', edition: 'presence' };
const OWNER = { kind: 'client', userId: 'u-owner', email: 'owner@business.example' };
const STAFF = { kind: 'client', userId: 'u-staff', email: 'staff@business.example', member: { site_id: SITE, role: 'business_staff' } };
const CO_OWNER = { kind: 'client', userId: 'u-co', email: 'co@business.example', member: { site_id: SITE, role: 'business_owner' } };
const DESIGNER = { kind: 'client', userId: 'u-des', email: 'des@business.example', member: { site_id: SITE, role: 'designer' } };
const REVIEWER = { kind: 'client', userId: 'u-rev', email: 'rev@business.example', member: { site_id: SITE, role: 'client_reviewer' } };
const STUDIO_IN = { kind: 'staff', userId: 'u-studio', email: 'studio@example.com', jwt: 'jwt-studio', scope: { site_id: SITE, name: 'Larkspur Kitchen' } };
const req = (path, method = 'GET', b) => new Request(`http://stub.local/functions/v1/presence${path}`, { method, body: b ? JSON.stringify(b) : undefined, headers: { 'Content-Type': 'application/json' } });
const body = async (res) => ({ status: res.status, body: await res.json() });
/** The stored entries of a zip (lib/zip_csv.ts writes them uncompressed). */
async function unzip(res) {
  const b = new Uint8Array(await res.arrayBuffer()), dv = new DataView(b.buffer), out = {};
  for (let o = 0; o + 30 <= b.length && dv.getUint32(o, true) === 0x04034b50;) {
    const size = dv.getUint32(o + 18, true), nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true);
    const name = new TextDecoder().decode(b.slice(o + 30, o + 30 + nl)), at = o + 30 + nl + xl;
    out[name] = new TextDecoder().decode(b.slice(at, at + size)); o = at + size;
  }
  return out;
}

const restore = pinClock(NOW);
try {
  const E = await import(`${P}/routes/erase_person.ts`);
  const C = await import(`${P}/lib/person_copy.ts`);
  const writes = () => log.filter((x) => x.method !== 'GET' && x.method !== 'HEAD');

  // ═══ 1. who may: the book, and erasing ═══
  ok('who may download: the owner, a co-owner or staff seat, the studio inside its client; not a Designer or a reviewer', E.mayCopy(OWNER) && E.mayCopy(CO_OWNER) && E.mayCopy(STAFF) && E.mayCopy(STUDIO_IN) && !E.mayCopy(DESIGNER) && !E.mayCopy(REVIEWER) && !E.mayCopy({ member: { role: 'developer' } }));
  ok('who may erase: the owner, a co-owner seat, the studio inside its client; not staff, a Designer or a reviewer', E.mayErase(OWNER) && E.mayErase(CO_OWNER) && E.mayErase(STUDIO_IN) && !E.mayErase(STAFF) && !E.mayErase(DESIGNER) && !E.mayErase(REVIEWER));
  // the boundaries before the routes: a website-only seat and a reviewer are refused /people/* outright, and a
  // studio teammate whose role reaches the website alone, or nothing, gets no seat on the studio's own home
  const R = await import(`${P}/lib/site_roles.ts`), W = await import(`${P}/routes/workspace.ts`), A = await import(`${P}/agency/auth.ts`);
  const PEOPLE = [['GET', '/people/data'], ['GET', '/people/erase'], ['POST', '/people/erase'], ['GET', '/people/erasures'], ['POST', `/people/erasures/${uuid('9', 1)}/again`]];
  ok('a Designer, a Developer and a reviewer are refused every /people route before it runs', PEOPLE.every(([m, r]) => !R.designerAllowed(r, m) && !R.developerAllowed(r, m) && !W.reviewerAllowed(r, m)));
  ok('studio roles: the book (full reach) gets a seat on the home; website and none reach get no seat, so see nothing', ['owner', 'admin', 'account_manager'].every((r) => A.homeReach(r) === 'full' && R.homeSeatRole(r) !== null) && ['content_strategist', 'designer', 'developer', 'support', 'readonly'].every((r) => A.homeReach(r) !== 'full' && R.homeSeatRole(r) === null));
  ok('…and of the two seats the book gives, Staff downloads but only a Co-owner erases', E.mayCopy({ member: { role: R.homeSeatRole('account_manager') } }) && !E.mayErase({ member: { role: R.homeSeatRole('account_manager') } }) && E.mayErase({ member: { role: R.homeSeatRole('admin') } }));

  // ═══ 2. Download what we keep, from their record ═══
  reset(world());
  const res = await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${C1}`), 'GET', SITEROW, OWNER, {}));
  ok('the copy is one zip, named for them and the day', res.status === 200 && res.headers.get('content-type') === 'application/zip' && /filename="what-we-keep-pat-lee-2026-12-20\.zip"/.test(res.headers.get('content-disposition') || ''), `${res.status} ${res.headers.get('content-disposition')}`);
  const z = await unzip(res);
  ok('…holding a READ-ME, seven spreadsheets and everything.json', JSON.stringify(Object.keys(z).sort()) === JSON.stringify(['READ-ME.txt', 'bookings.csv', 'emails.csv', 'everything.json', 'history.csv', 'messages.csv', 'records.csv', 'reviews.csv', 'survey-answers.csv']), Object.keys(z).join(','));
  ok('the READ-ME says whose it is and what is in it, in plain words', z['READ-ME.txt'].startsWith('What Larkspur Kitchen keeps about Pat Lee (pat@example.com).') && z['READ-ME.txt'].includes('2 messages they sent through the website') && z['READ-ME.txt'].includes('1 booking') && z['READ-ME.txt'].includes('read it through: it includes notes your team wrote about them') && z['READ-ME.txt'].includes('within 35 days'), z['READ-ME.txt']);
  ok('…with no dash of the long kind', !/[—–]/.test(z['READ-ME.txt']));
  ok('messages: theirs under every address, with the files named, your reply and your note; never someone else’s, nor one that only shares their phone (review of 794a, M4)', z['messages.csv'].includes('Can you cater a party of twelve?') && z['messages.csv'].includes('guests: 12') && z['messages.csv'].includes('menu.pdf (20 KB)') && z['messages.csv'].includes('Yes we can, Pat.') && z['messages.csv'].includes('Wants the garden room') && !z['messages.csv'].includes('Left a phone number only') && z['messages.csv'].includes('An old one') && !z['messages.csv'].includes('Sam’s own question') && !z['messages.csv'].includes('Only ever wrote once'));
  ok('bookings and reviews: theirs alone', z['bookings.csv'].includes('Tasting') && z['bookings.csv'].includes('No nuts') && z['bookings.csv'].includes('45.00') && z['reviews.csv'].includes('Lovely food') && !z['reviews.csv'].includes('Good'));
  ok('emails: sent to them, the reply, held from their other address, the newsletter by its subject, the conversation and its messages, the outbox', ['Your party', 'Yes we can, Pat.', 'Sent from my work address', 'Winter menu', 'Question about my booking', 'Thanks for the quick answer', 'Your invoice'].every((w) => z['emails.csv'].includes(w)) && !z['emails.csv'].includes('Sam'), z['emails.csv']);
  ok('history: their timeline, the call logged on their deal, their to-do', z['history.csv'].includes('Prefers email') && z['history.csv'].includes('Called Pat about the menu') && z['history.csv'].includes('Send the menu'));
  ok('records: the deal, the invoice and the agreement they signed', z['records.csv'].includes('Party for twelve') && z['records.csv'].includes('Deposit') && z['records.csv'].includes('300.00') && z['records.csv'].includes('Catering agreement'));
  const all = JSON.parse(z['everything.json']);
  ok('everything.json holds it all, without the site’s keys, hashes or a waiting email’s inner payload', all.record.name === 'Pat Lee' && all.messages.length === 1 && all.newsletters.length === 1 && all.conversations[0].messages.length === 1 && !z['everything.json'].includes('iphash-secret') && !z['everything.json'].includes('never in the copy') && !/"site_id"/.test(z['everything.json']));
  ok('…and looking wrote nothing', writes().length === 0 && storage.length === 0, JSON.stringify(writes()));

  // ═══ 3. found by an email alone ═══
  reset(world());
  const wz = await unzip(await quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', { email: ' WalkIn@Example.com ' }), 'POST', SITEROW, OWNER, {})));
  ok('someone with no record: their copy by their email, what they sent and nothing else', wz['READ-ME.txt'].includes('about walkin@example.com') && wz['READ-ME.txt'].includes('no record of them, only what they sent') && wz['messages.csv'].includes('Only ever wrote once') && !wz['messages.csv'].includes('Can you cater'));
  const other = await body(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', { email: WORK }), SITEROW, OWNER, {})));
  ok('an address that is only an other address of a record finds the address alone, and names that record under Stays', other.status === 200 && other.body.data.has_record === false && other.body.data.name === WORK && other.body.data.goes.includes('1 email from them waiting in Didn’t land') && other.body.data.goes.includes('Their address comes off Pat Lee, pat@example.com') && (other.body.data.stays || []).some((x) => x.startsWith('Pat Lee, pat@example.com, shares an address with them')), JSON.stringify(other.body));
  const none = await body(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', { email: 'nobody@example.com' }), SITEROW, OWNER, {})));
  ok('an address nothing is kept under: said plainly, nothing to erase', none.status === 200 && none.body.data.nothing === true && none.body.data.goes.length === 0);
  ok('…and its copy is refused as nothing kept', (await body(await quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', { email: 'nobody@example.com' }), 'POST', SITEROW, OWNER, {})))).status === 404);
  ok('a box with no address in it is asked again', (await body(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', { email: 'not-an-address' }), SITEROW, OWNER, {})))).status === 400);
  ok('a Designer or a reviewer can’t download; staff can', (await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${C1}`), 'GET', SITEROW, DESIGNER, {}))).status === 403 && (await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${C1}`), 'GET', SITEROW, REVIEWER, {}))).status === 403 && (await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${C1}`), 'GET', SITEROW, STAFF, {}))).status === 200);

  // ═══ 4. Erase this person reaches every place ═══
  reset(world());
  const pv = await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${C1}/erase`), 'GET', SITEROW, OWNER, C1, {})));
  const goes = pv.body.data.goes, kept = pv.body.data.kept;
  ok('the preview names the places the first erase missed', ['1 newsletter sent to them, the record of it', '1 conversation they started by email, every message in it', '1 email to them in the outbox', 'The notices in your bell about what they sent', '1 call, email or note logged on their deals', '2 AI summaries of them or their deals', 'Their name and email on your list of deleted customers', '3 messages they sent, with their files, 1 of them in Recently deleted'].every((g) => goes.includes(g)), JSON.stringify(goes));
  ok('…and says what the database can’t take back by itself', kept.includes('Their review stays on your live website until you publish again, and in the saved versions made before today') && kept.includes('Copies in the daily backups go by themselves within 35 days'), JSON.stringify(kept));
  ok('…offers what only a name links to them, to tick: both testimonials under their name and the Google copy; not Sam’s', pv.body.data.maybe.testimonials.map((t) => t.id).sort().join(',') === [uuid('9', 21), uuid('9', 22)].join(',') && pv.body.data.maybe.google.map((g) => g.id).join(',') === '42' && pv.body.data.maybe.testimonials[0].shown === true);
  ok('…and no word carries a long dash or a bracket', ![...goes, ...kept].some((w) => /[—–()]/.test(w)));
  ok('staff can’t erase', (await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${C1}/erase`, 'POST', { confirm: PAT }), 'POST', SITEROW, STAFF, C1, {})))).status === 403 && T.presence_contacts.length === 2);
  reset(world());
  const er = await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { contact: C1, confirm: ' PAT@example.com ', also: [`t:${uuid('9', 21)}`, 'g:42', 'g:43', `t:${uuid('9', 23)}`] }), 'POST', SITEROW, OWNER, {})));
  ok('typed right, the record way in on /people: erased, and it says their review is on the live site until a publish', er.status === 200 && er.body.data.erased === true && er.body.data.publish === true, JSON.stringify(er.body));
  const ids = (t) => (T[t] || []).map((r) => String(r.id)).sort().join(',');
  ok('their messages go (under every address, by phone, the kept one); Sam’s and the walk-in’s stay', ids('presence_form_submissions') === [E2, E5].sort().join(',') && (T.presence_deleted_rows || []).length === 0 && storage.flat().includes(`forms/${SITE}/menu.pdf`));
  ok('the newsletter record, the conversation and the outbox email go; Sam’s stay', ids('presence_broadcast_sends') === uuid('4', 3) && ids('presence_support_requests') === uuid('3', 2) && ids('email_outbox') === uuid('2', 2));
  ok('the bell’s notices about their message, booking and review go; Sam’s stays', ids('presence_plan_notices') === uuid('1', 4));
  ok('the call logged on their deal goes; the deal’s own history stays', ids('presence_deal_events') === uuid('6', 2));
  ok('the AI summaries of them and their deal go; another person’s stays', ids('presence_sales_ai') === uuid('0', 3));
  ok('the testimonial and Google copy ticked go; the one not ticked stays, and a tick for someone else’s is ignored', ids('presence_testimonials') === [uuid('9', 22), uuid('9', 23)].sort().join(',') && ids('presence_google_reviews') === '43');
  ok('their name and email leave the list of deleted customers', T.presence_deleted_customers[0].name === '' && T.presence_deleted_customers[0].email === '');
  ok('their record, the older one and their other address go; the deal, invoice and signed agreement stay', (T.presence_contacts || []).length === 0 && (T.presence_person_emails || []).length === 0 && T.presence_deals.length === 1 && T.presence_invoices.length === 1 && T.presence_contracts.length === 1);
  const line = (T.presence_erasures || [])[0] || {};
  ok('one line says it happened: the new counts and who, with fingerprints, never their details', line.erased_by === 'owner@business.example' && line.counts.newsletters === 1 && line.counts.threads === 1 && line.counts.outbox === 1 && line.counts.deal_notes === 1 && line.counts.ai_summaries === 2 && line.counts.testimonials === 1 && line.counts.google_reviews === 1 && line.counts.record === 1 && Array.isArray(line.marks) && line.marks.length === 4 && !/pat|lee|555|4410/i.test(JSON.stringify(line)), JSON.stringify(line));

  // ═══ 5. the list of erases in Settings ═══
  const FIRST = line.id;
  const list = await body(await quiet(() => E.handleErasures(SITEROW, OWNER, {})));
  const row = list.body.data.erasures[0] || {};
  ok('Settings lists the erase: dated, who did it, what went in counts', list.status === 200 && list.body.data.erasures.length === 1 && row.at === NOW && row.by === 'owner@business.example' && row.what.startsWith('Their record, 3 messages, 1 booking, 1 review, 1 email sent to them, 1 email from them, 1 newsletter sent to them, 1 conversation') && row.can_again === true && list.body.data.may_erase === true, JSON.stringify(row));
  ok('…never who went, nor their fingerprints', !/pat|lee|marks/i.test(JSON.stringify(list.body)));
  ok('staff see the list but may not erase again; a Designer sees nothing', (await body(await quiet(() => E.handleErasures(SITEROW, STAFF, {})))).body.data.may_erase === false && (await quiet(() => E.handleErasures(SITEROW, DESIGNER, {}))).status === 403);

  // ═══ 6. a restore brings them back; Erase again finds them, dated before the erase (review of 794a, H2) ═══
  const back = world();
  T.presence_contacts = [{ ...back.presence_contacts[0], created_at: '2026-11-01T00:00:00Z' }];
  T.presence_form_submissions.push(back.presence_form_submissions[0], back.presence_form_submissions[2]);
  T.presence_appointments = back.presence_appointments;
  // and since the erase: Pat signed up again by choice, and Jo, who shares the household phone, booked with no email
  const LATER = '2027-03-02T10:00:00Z', NEW_E = uuid('e', 21), JO = uuid('b', 21);
  T.presence_form_submissions.push(enquiry(NEW_E, PAT, { message: 'Signing up again', created_at: LATER }));
  T.presence_appointments.push({ id: JO, site_id: SITE, contact_id: null, customer_email: '', customer_name: 'Jo Lee', customer_phone: '555-010-4410', status: 'confirmed', created_at: LATER });
  const AGAIN = `/people/erasures/${FIRST}/again`;
  const ag = await body(await quiet(() => E.handleEraseAgain(req(AGAIN), 'GET', SITEROW, OWNER, FIRST, {})));
  const pat = (ag.body.data && ag.body.data.people || [])[0] || {};
  ok('Erase again shows each person it found, how, and what each would lose, before the press', ag.status === 200 && ag.body.data.found === 1 && ag.body.data.people.length === 1 && pat.how === 'email' && pat.who === 'Pat Lee, pat@example.com' && pat.what === 'Their record, 2 messages and 1 booking.' && ag.body.data.what === '1 person found again', JSON.stringify(ag.body));
  ok('…the word erase confirms it, nothing else', (await body(await quiet(() => E.handleEraseAgain(req(AGAIN, 'POST', { confirm: 'yes', people: [pat.id] }), 'POST', SITEROW, OWNER, FIRST, {})))).status === 400 && T.presence_contacts.length === 1);
  ok('…and someone has to be ticked', (await body(await quiet(() => E.handleEraseAgain(req(AGAIN, 'POST', { confirm: 'erase' }), 'POST', SITEROW, OWNER, FIRST, {})))).body.error === 'pick' && T.presence_contacts.length === 1);
  ok('…staff can’t', (await quiet(() => E.handleEraseAgain(req(AGAIN, 'POST', { confirm: 'erase', people: [pat.id] }), 'POST', SITEROW, STAFF, FIRST, {}))).status === 403);
  const ag2 = await body(await quiet(() => E.handleEraseAgain(req(AGAIN, 'POST', { confirm: 'Erase', people: [pat.id] }), 'POST', SITEROW, OWNER, FIRST, {})));
  ok('…erased again: what the restore brought back, the record, both messages and the booking', ag2.status === 200 && ag2.body.data.erased === true && (T.presence_contacts || []).length === 0 && !ids('presence_form_submissions').includes(E1) && !ids('presence_form_submissions').includes(E3) && !T.presence_appointments.some((a) => a.id === B1), JSON.stringify(ag2.body));
  ok('…while what came after the erase stays: Pat’s new sign-up and Jo’s booking on the same phone (H2)', ids('presence_form_submissions').includes(NEW_E) && T.presence_appointments.some((a) => a.id === JO));
  const again = T.presence_erasures.find((x) => x.again_of === FIRST);
  ok('…and its own line names the erase it repeated', !!again && again.counts.enquiries === 2 && again.counts.bookings === 1);
  ok('an erase from before the fingerprints can’t be found again, said plainly', (await body(await quiet(() => { T.presence_erasures.push({ id: uuid('9', 61), site_id: SITE, counts: {}, marks: [] }); return E.handleEraseAgain(req(`/people/erasures/${uuid('9', 61)}/again`), 'GET', SITEROW, OWNER, uuid('9', 61), {}); }))).status === 409);

  // ═══ 7. erased by an email with no record ═══
  reset(world());
  const wp = await body(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', { email: WALKIN }), SITEROW, OWNER, {})));
  ok('someone who only sent a message: what goes, confirmed by their email', wp.status === 200 && wp.body.data.has_record === false && wp.body.data.goes[0] === 'Everything kept here under walkin@example.com' && wp.body.data.goes.includes('1 message they sent, with its files') && wp.body.data.confirm_with === 'email', JSON.stringify(wp.body));
  ok('…the wrong address typed: refused, nothing erased', (await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: WALKIN, confirm: 'walk@example.com' }), 'POST', SITEROW, OWNER, {})))).status === 400 && T.presence_form_submissions.length === 4);
  const we = await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: WALKIN, confirm: WALKIN }), 'POST', SITEROW, OWNER, {})));
  ok('…typed right: their message goes, nobody else’s, and no record is touched', we.status === 200 && ids('presence_form_submissions') === [E1, E2, E3].sort().join(',') && T.presence_contacts.length === 2 && !log.some((x) => x.method === 'DELETE' && x.table === 'presence_contacts'));
  const wl = T.presence_erasures[0];
  ok('…its line says no record went', wl.counts.record === 0 && C.erasureWords(wl.counts) === '1 message.' && !JSON.stringify(wl).includes('walkin'));
  ok('…pressed again, nothing is left: said plainly', (await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: WALKIN, confirm: WALKIN }), 'POST', SITEROW, OWNER, {})))).status === 404);
  ok('a staff seat can’t erase by email either', (await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: SAM, confirm: SAM }), 'POST', SITEROW, STAFF, {}))).status === 403 && ids('presence_form_submissions').includes(E2));

  // ═══ 8. the fingerprints ═══
  const marks = C.eraseMarks(SITE, ['Pat@Example.com', ' pat@example.com'], '(555) 010-4410');
  ok('one fingerprint for each address and the phone, a key the database never holds, none of them readable', marks.length === 2 && marks.every((m) => /^[0-9a-f]{40}$/.test(m)));
  ok('…found again among the values a site holds', JSON.stringify(C.marked(SITE, ['e:sam@example.com', 'e:pat@example.com', 'p:5550104410'], marks)) === JSON.stringify(['e:pat@example.com', 'p:5550104410']));
  Deno.env.set('LINK_SECRET', 'a-newer-root-set-later');
  ok('…and still found after a newer key is set, since every key the server holds is tried', C.marked(SITE, ['e:pat@example.com'], marks).length === 1 && C.eraseMarks(SITE, ['pat@example.com'], '')[0] !== marks[0]);
  Deno.env.delete('LINK_SECRET');
  ok('no key at all: no fingerprints, never a guess', C.eraseMarks(SITE, ['pat@example.com'], '', '').length === 0);
  ok('the erase line words: before this item every erase had a record', C.erasureWords({ enquiries: 2, bookings: 1 }) === 'Their record, 2 messages and 1 booking.' && C.erasureWords({ record: 0 }) === 'Nothing was left to erase.');

  // ═══ 9. the studio's view of a client opens that client's own customer ═══
  reset({ ...world(), presence_contacts: [{ id: C1, site_id: SITE, name: 'Pat Lee', email: PAT, phone: '', company: '' }] });
  const { handleCrmRecord } = await import(`${P}/routes/crm.ts`);
  const rec = await body(await quiet(() => handleCrmRecord(req(`/crm/record?client=${SITE}&contact=${C1}`), 'jwt-studio', SITEROW, STUDIO_IN, {})));
  ok('inside a client, a person on the client’s own book opens their own record, on the client’s site', rec.status === 200 && rec.body.data.identity.person_site === 'client' && rec.body.data.identity.contact_id === C1 && rec.body.data.header.name === 'Pat Lee' && rec.body.data.sections.details === true && rec.body.data.sections.deal === false, JSON.stringify(rec.body));
  reset({ ...world(), presence_contacts: [{ id: C1, site_id: OTHER_SITE, name: 'Pat Lee', email: PAT }] });
  const rec2 = await body(await quiet(() => handleCrmRecord(req(`/crm/record?client=${SITE}&contact=${C1}`), 'jwt-studio', SITEROW, STUDIO_IN, {})));
  ok('…a person who isn’t on the client’s book is never opened that way', !(rec2.body.data && rec2.body.data.identity && rec2.body.data.identity.person_site));

  // ═══ 11. the review of 794a ═══
  const sameE = (a, b) => String(a || '').trim().toLowerCase() === b;
  // M2: whoever may download may look; L7: an address in a request's address is refused
  reset(world());
  const sf = await body(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', { email: WALKIN }), SITEROW, STAFF, {})));
  ok('M2: a staff seat looks someone up by their email, as it may download them', sf.status === 200 && sf.body.data.has_record === false && sf.body.data.goes.includes('1 message they sent, with its files'), JSON.stringify(sf.body));
  ok('M2: …and still can’t erase them', (await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: WALKIN, confirm: WALKIN }), 'POST', SITEROW, STAFF, {}))).status === 403 && ids('presence_form_submissions').includes(E5));
  ok('L7: an address in the request’s own address is refused, for the look and the download', (await quiet(() => E.handlePeopleErase(req(`/people/erase?email=${WALKIN}`), 'GET', SITEROW, OWNER, {}))).status === 400 && (await quiet(() => E.handlePeopleCopy(req(`/people/data?email=${WALKIN}`), 'GET', SITEROW, OWNER, {}))).status === 400);
  // H1: a deleted record and a live one share an address (the unique index skips deleted rows)
  const twin = () => ({ ...world(), presence_person_emails: [], presence_contacts: [
    { id: C2, site_id: SITE, name: 'Pat Lee', email: PAT, phone: '', merged_into: null, deleted_at: '2026-10-01T00:00:00Z', notes: 'old notes about Pat' },
    { id: C1, site_id: SITE, name: 'Pat Lee', email: PAT, phone: '', merged_into: null, deleted_at: null, notes: 'new notes about Pat' },
  ] });
  reset(twin());
  const h1 = await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: PAT, confirm: PAT }), 'POST', SITEROW, OWNER, {})));
  ok('H1: found by their email, both records under it go, the live one and the deleted one, each counted', h1.status === 200 && !(T.presence_contacts || []).some((c) => sameE(c.email, PAT)) && T.presence_erasures[0].counts.record === 1 && T.presence_erasures[0].counts.other_records === 1, JSON.stringify(h1.body) + JSON.stringify(T.presence_contacts));
  reset(twin());
  const h1p = await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${C1}/erase`), 'GET', SITEROW, OWNER, C1, {})));
  ok('H1: from the live record, the preview names the other record under the same address', h1p.body.data.goes.includes('Also Pat Lee, pat@example.com, already deleted'), JSON.stringify(h1p.body.data.goes));
  const h1b = await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${C1}/erase`, 'POST', { confirm: PAT }), 'POST', SITEROW, OWNER, C1, {})));
  ok('H1: …and erasing from the live record takes the deleted one too', h1b.status === 200 && !(T.presence_contacts || []).some((c) => sameE(c.email, PAT)));
  // M1: whichever read of the record fails, never "erased" while the record stays
  let m1 = '';
  for (let n = 1; n <= 8; n++) {
    reset(world()); failAt = { table: 'presence_contacts', method: 'GET', n };
    // a place that couldn't be looked through is a ReadFailed, which index.ts answers with 502 and its words (erase_looks_685_test.mjs)
    const r = await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: PAT, confirm: PAT }), 'POST', SITEROW, OWNER, {}).catch((e) => { if (e.name !== 'ReadFailed') throw e; return reply({ message: e.say }, 502); })));
    if (r.status === 200 && (T.presence_contacts || []).some((c) => c.id === C1)) m1 += `read ${n}: "erased" with the record left; `;
    if (r.status !== 200 && r.status !== 502) m1 += `read ${n}: ${r.status}; `;
  }
  failAt = null;
  ok('M1: a failed read while finding the record stops the erase and says so', m1 === '', m1);
  // M3: a record with a phone and no address, brought back by a restore
  const SAMP = uuid('c', 31), SB = uuid('b', 31);
  const phoneWorld = () => ({ presence_contacts: [{ id: SAMP, site_id: SITE, name: 'Sam Phone', email: '', phone: '(555) 777-1234', merged_into: null, notes: 'called in, prefers mornings', created_at: '2026-11-01T00:00:00Z' }],
    presence_appointments: [{ id: SB, site_id: SITE, contact_id: SAMP, customer_email: '', customer_phone: '555-777-1234', customer_name: 'Sam Phone', status: 'confirmed', created_at: '2026-11-02T00:00:00Z' }] });
  reset(phoneWorld());
  ok('M3: a record with a phone and no address is erased with the word erase', (await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${SAMP}/erase`, 'POST', { confirm: 'erase' }), 'POST', SITEROW, OWNER, SAMP, {})))).status === 200 && (T.presence_contacts || []).length === 0);
  const sLine = T.presence_erasures[0];
  const sBack = phoneWorld(); T.presence_contacts = sBack.presence_contacts; T.presence_appointments = sBack.presence_appointments;
  const sg = await body(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${sLine.id}/again`), 'GET', SITEROW, OWNER, sLine.id, {})));
  const sp = (sg.body.data && sg.body.data.people || [])[0] || {};
  ok('M3: Erase again finds the restored record by its phone and offers it to tick', sg.status === 200 && sg.body.data.found === 1 && sp.how === 'phone' && sp.who === 'Sam Phone' && sp.what === 'Their record and 1 booking.', JSON.stringify(sg.body));
  const sg2 = await body(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${sLine.id}/again`, 'POST', { confirm: 'erase', people: [sp.id] }), 'POST', SITEROW, OWNER, sLine.id, {})));
  ok('M3: …ticked, the record and its booking go, and it says so', sg2.status === 200 && sg2.body.data.erased === true && (T.presence_contacts || []).length === 0 && (T.presence_appointments || []).length === 0, JSON.stringify(sg2.body));
  // M4: another signer's details stay out of one person's copy
  reset({ ...world(), presence_contracts: [
    { id: uuid('8', 2), site_id: SITE, deal_id: D1, title: 'Catering agreement', status: 'signed', signer_name: 'Pat Lee', signer_email: PAT, signed_at: '2026-12-06T10:00:00Z' },
    { id: uuid('8', 3), site_id: SITE, deal_id: D1, title: 'Office fit-out', status: 'signed', signer_name: 'Jordan Reyes', signer_email: 'jordan@partnerco.example', signed_at: '2026-12-07T10:00:00Z' } ],
    presence_sign_evidence: [
      { id: uuid('8', 4), site_id: SITE, deal_id: D1, doc_kind: 'contract', doc_id: uuid('8', 2), signer_name: 'Pat Lee', ip: '198.51.100.7', created_at: '2026-12-06T10:00:00Z' },
      { id: uuid('8', 5), site_id: SITE, deal_id: D1, doc_kind: 'contract', doc_id: uuid('8', 3), signer_name: 'Jordan Reyes', ip: '203.0.113.77', created_at: '2026-12-07T10:00:00Z' } ] });
  const mz = await unzip(await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${C1}`), 'GET', SITEROW, OWNER, {})));
  ok('M4: the copy keeps their own signing and leaves out another signer’s name, address and where they signed from', mz['records.csv'].includes('198.51.100.7') && mz['records.csv'].includes('Office fit-out') && !/Jordan|partnerco|203\.0\.113\.77/.test(mz['records.csv'] + mz['everything.json']), mz['records.csv']);
  // L1: a run that stops part way writes its line; the run that finishes adds to it
  reset(world()); failAt = { table: 'presence_support_requests', method: 'DELETE', n: 1 };
  const l1 = await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${C1}/erase`, 'POST', { confirm: PAT }), 'POST', SITEROW, OWNER, C1, {})));
  const l1line = (T.presence_erasures || [])[0] || {};
  ok('L1: a run that stops part way still writes its line, with what it erased, marked partial', l1.status === 502 && l1.body.error === 'partly' && !!l1line.counts && l1line.counts.partial === 1 && l1line.counts.enquiries === 3 && l1line.counts.threads === 0 && C.erasureWords(l1line.counts).endsWith('It stopped part way: erase them again to finish.'), JSON.stringify(l1line));
  failAt = null;
  const l1b = await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${C1}/erase`, 'POST', { confirm: PAT }), 'POST', SITEROW, OWNER, C1, {})));
  ok('L1: …the run that finishes adds to that line: the first try’s messages, its own conversation, no longer partial', l1b.status === 200 && T.presence_erasures.length === 1 && T.presence_erasures[0].counts.enquiries === 3 && T.presence_erasures[0].counts.threads === 1 && !T.presence_erasures[0].counts.partial, JSON.stringify(T.presence_erasures));
  // L2: found by another of their addresses, that address confirms it
  reset(world());
  ok('L2: found by their main address, typing another of their addresses confirms it', (await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: PAT, confirm: WORK }), 'POST', SITEROW, OWNER, {})))).status === 200 && !(T.presence_contacts || []).some((c) => c.id === C1));
  // L3: decision 4 of the people-access plan
  reset({ ...world(), presence_agencies: [{ id: uuid('a', 5), home_site_id: SITE, name: 'The studio' }] });
  ok('L3: on a studio’s own site a staff seat (its Account manager) can’t download one person; a co-owner seat can', (await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${C1}`), 'GET', SITEROW, STAFF, {}))).status === 403 && (await quiet(() => E.handlePeopleCopy(req(`/people/data?contact=${C1}`), 'GET', SITEROW, CO_OWNER, {}))).status === 200);
  // L4: fingerprints per business
  ok('L4: one person’s fingerprints differ from one business to the next', C.eraseMarks(SITE, [PAT], '')[0] !== C.eraseMarks(OTHER_SITE, [PAT], '')[0] && C.marked(OTHER_SITE, [`e:${PAT}`], C.eraseMarks(SITE, [PAT], '')).length === 0);

  // ═══ 12. the re-review of 83943a5f ═══
  const findBy = async (e) => ((await body(await quiet(() => E.handlePeopleFind(req('/people/find', 'POST', { email: e }), SITEROW, OWNER, {})))).body.data || {});
  const eraseContact = (id, confirm) => quiet(() => E.handleErasePerson(req(`/sales/contacts/${id}/erase`, 'POST', { confirm }), 'POST', SITEROW, OWNER, id, {}));
  // 1: an address that is one record's main and, let in by the owner, another's other address
  const HOME = 'pat.home@example.com', DESK = 'pat.desk@example.com', RA = uuid('c', 41), RB = uuid('c', 42);
  reset({ presence_contacts: [
    { id: RA, site_id: SITE, name: 'Pat Lee', email: HOME, phone: '(555) 010-4410', notes: 'notes about Pat', merged_into: null, deleted_at: null },
    { id: RB, site_id: SITE, name: 'Pat', email: DESK, phone: '', merged_into: null, deleted_at: null } ],
    presence_person_emails: [{ id: uuid('7', 2), site_id: SITE, email: DESK, contact_id: RA }] });
  const STAYS = (who) => `${who}, shares an address with them. If that record is theirs too, erase it from its own page.`;
  const pv12 = await findBy(DESK);
  ok('rule 2: a record that only has the address as an other address isn’t among what goes; it’s named under Stays', !(pv12.goes || []).some((g) => /^Also /.test(g)) && (pv12.kept || []).includes(STAYS('Pat Lee, pat.home@example.com')), JSON.stringify(pv12));
  const r12 = await body(await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: DESK, confirm: DESK }), 'POST', SITEROW, OWNER, {})));
  ok('rule 1 and 2: the record with that main address goes; the other one stays, without the address', r12.status === 200 && (T.presence_contacts || []).map((c) => c.id).join(',') === RA && (T.presence_person_emails || []).length === 0, JSON.stringify(T.presence_contacts));
  ok('rule 2: …and looking up the address finds nothing, while the other record is still there', (await findBy(DESK)).nothing === true && (await findBy(HOME)).has_record === true);
  // a company's record sharing an address with one of its people, either way round, stays whole
  const ACME = uuid('c', 51), PATA = uuid('c', 52), OFFICE = 'office@acme.example', PAT_ACME = 'pat@acme.example', PAT_HOME = 'pat.home2@example.com', OFFICE_MSG = uuid('e', 51);
  const acme = (patMain, other) => ({
    presence_contacts: [
      { id: ACME, site_id: SITE, name: 'Acme Office', email: OFFICE, phone: '', merged_into: null, deleted_at: null },
      { id: PATA, site_id: SITE, name: 'Pat Lee', email: patMain, phone: '', merged_into: null, deleted_at: null } ],
    presence_person_emails: [{ id: uuid('7', 3), site_id: SITE, email: other.email, contact_id: other.on }],
    presence_form_submissions: [enquiry(OFFICE_MSG, OFFICE, { name: 'Acme Office', message: 'The office order' }), enquiry(uuid('e', 52), patMain, { message: 'Pat’s own' })],
    presence_deal_tasks: [{ id: uuid('9', 81), site_id: SITE, contact_id: ACME, title: 'Call the office', status: 'open' }] });
  const preview = async (id) => ((await body(await quiet(() => E.handleErasePerson(req(`/sales/contacts/${id}/erase`), 'GET', SITEROW, OWNER, id, {})))).body.data || {});
  reset(acme(PAT_ACME, { email: PAT_ACME, on: ACME }));
  const pvA = await preview(PATA);
  ok('rule 2: a company that holds one of their addresses stays, named, and its to-dos aren’t counted', (pvA.kept || []).includes(STAYS('Acme Office, office@acme.example')) && !(pvA.goes || []).some((g) => /^Also |to-do/.test(g)), JSON.stringify(pvA));
  await eraseContact(PATA, PAT_ACME);
  ok('rule 2: …erasing Pat leaves the company, its messages and its to-dos; Pat’s address comes off it', (T.presence_contacts || []).map((c) => c.id).join(',') === ACME && ids('presence_form_submissions') === OFFICE_MSG && (T.presence_person_emails || []).length === 0 && T.presence_deal_tasks.length === 1, JSON.stringify(T.presence_contacts));
  reset(acme(PAT_HOME, { email: OFFICE, on: PATA }));
  const pvB = await preview(PATA);
  await eraseContact(PATA, PAT_HOME);
  const STAYS_MAIL = (who) => `${who}, shares an address with them, so its record and what was sent from that address stay. If that record is theirs too, erase it from its own page.`;
  ok('gap 2: the other way round, a company whose main address is Pat’s other one stays, with what was sent from that address, and it says so', (pvB.kept || []).includes(STAYS_MAIL('Acme Office, office@acme.example')) && (T.presence_contacts || []).map((c) => c.id).join(',') === ACME && ids('presence_form_submissions') === OFFICE_MSG, `${JSON.stringify(pvB.kept)} ${JSON.stringify(T.presence_contacts)}`);
  const lB = (T.presence_erasures || [])[0] || { marks: [] };
  ok('rule 3: the fingerprints are the person’s main address first, never the company’s', lB.marks[0] === C.eraseMarks(SITE, [PAT_HOME], '')[0] && !lB.marks.includes(C.eraseMarks(SITE, [OFFICE], '')[0]), JSON.stringify(lB));
  const L9 = uuid('9', 91);
  reset({ ...acme(PAT_HOME, { email: OFFICE, on: PATA }), presence_erasures: [{ id: L9, site_id: SITE, erased_at: NOW, erased_by: 'owner@business.example', counts: {}, marks: C.eraseMarks(SITE, [PAT_HOME, OFFICE], '') }] });
  const g9 = ((await body(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${L9}/again`), 'GET', SITEROW, OWNER, L9, {})))).body.data || {}).people || [];
  ok('rule 3: in Erase again, a record found only through an other address is marked so (the dialog leaves it unticked)', (g9.find((x) => x.id === `c:${PATA}`) || {}).how === 'email' && (g9.find((x) => x.id === `c:${ACME}`) || {}).how === 'address', JSON.stringify(g9));
  // gap 1: an address resolves to a record only by a main address; otherwise it is the address alone
  const lone = () => ({ ...acme(PAT_HOME, { email: PAT_ACME, on: ACME }),
    presence_contacts: [{ id: ACME, site_id: SITE, name: 'Acme Office', email: OFFICE, phone: '', merged_into: null, deleted_at: null }],
    presence_form_submissions: [enquiry(OFFICE_MSG, OFFICE, { name: 'Acme Office', message: 'The office order' }), enquiry(uuid('e', 53), PAT_ACME, { message: 'Pat writes from work' })],
    presence_deals: [{ id: D1, site_id: SITE, contact_id: ACME, title: 'Office fit-out', stage: 'won' }],
    presence_invoices: [{ id: uuid('8', 9), site_id: SITE, deal_id: D1, title: 'Acme deposit', amount_cents: 90000, status: 'paid' }] });
  reset(lone());
  const pv1 = await findBy(PAT_ACME);
  ok('gap 1: typing an address that is only on a company’s record finds the address alone, and names the company under Stays', pv1.has_record === false && pv1.name === PAT_ACME && (pv1.goes || []).includes('1 message they sent, with its files') && (pv1.goes || []).includes('Their address comes off Acme Office, office@acme.example') && (pv1.stays || []).includes(STAYS('Acme Office, office@acme.example')), JSON.stringify(pv1));
  const lz = await unzip(await quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', { email: PAT_ACME }), 'POST', SITEROW, OWNER, {})));
  ok('gap 1: …its download holds only what was sent from it, never the company’s record, deal or invoice', (lz['messages.csv'] || '').includes('Pat writes from work') && !/The office order|Office fit-out|Acme deposit/.test((lz['messages.csv'] || '') + (lz['records.csv'] || '') + (lz['everything.json'] || '')), JSON.stringify(Object.keys(lz)));
  await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: PAT_ACME, confirm: PAT_ACME }), 'POST', SITEROW, OWNER, {}));
  ok('gap 1: …and erasing it takes the address off the company and leaves its record, its mail, its deal', (T.presence_contacts || []).map((c) => c.id).join(',') === ACME && (T.presence_person_emails || []).length === 0 && ids('presence_form_submissions') === OFFICE_MSG && T.presence_deals.length === 1, JSON.stringify(T.presence_contacts));
  // gap 3: in Erase again, an address another person listed already covers isn't listed on its own
  const LA = uuid('9', 92);
  reset({ ...world(), presence_erasures: [{ id: LA, site_id: SITE, erased_at: NOW, erased_by: 'owner@business.example', counts: {}, marks: C.eraseMarks(SITE, [PAT, 'pat.old@example.com', WORK], '') }] });
  const gA = ((await body(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${LA}/again`), 'GET', SITEROW, OWNER, LA, {})))).body.data || {}).people || [];
  ok('gap 3: Erase again lists the person once, not their other address beside them', gA.length === 1 && gA[0].id === `c:${C1}`, JSON.stringify(gA));
  // H1 as first found: records merged into the deleted twin go too
  reset({ ...twin(), presence_contacts: [...twin().presence_contacts, { id: uuid('c', 53), site_id: SITE, name: 'Pat Older', email: 'pat.older@example.com', phone: '', merged_into: C2, deleted_at: null }] });
  await eraseContact(C1, PAT);
  ok('H1: a deleted record with the same main address goes, with the record merged into it', (T.presence_contacts || []).length === 0, JSON.stringify(T.presence_contacts));
  // 2: a run that stopped part way is the same person's only when an address says so, never a shared phone
  const JOC = uuid('c', 43), JOE = 'jo@example.com', PAT_MARK = C.eraseMarks(SITE, [PAT], '')[0], JO_MARK = C.eraseMarks(SITE, [JOE], '')[0];
  reset({ ...world(), presence_contacts: [...world().presence_contacts, { id: JOC, site_id: SITE, name: 'Jo Lee', email: JOE, phone: '555-010-4410', merged_into: null, deleted_at: null }] });
  failAt = { table: 'presence_support_requests', method: 'DELETE', n: 1 };
  await eraseContact(C1, PAT);
  failAt = null;
  await eraseContact(JOC, JOE);
  const patLine = () => (T.presence_erasures || []).find((x) => (x.marks || []).includes(PAT_MARK)) || { counts: {} };
  const joLine = (T.presence_erasures || []).find((x) => (x.marks || []).includes(JO_MARK)) || {};
  ok('re-review 2: someone who shares the phone gets a line of their own; the one that stopped is still stopped', (T.presence_erasures || []).length === 2 && !!joLine.id && joLine.id !== patLine().id && patLine().counts.partial === 1, JSON.stringify(T.presence_erasures));
  Object.assign(patLine(), { erased_at: '2026-12-19T00:00:00.000Z', marks: [PAT_MARK] });
  await eraseContact(C1, PAT);
  ok('re-review 2: …the run that finishes it keeps every fingerprint and is dated when it finished', !patLine().counts.partial && patLine().erased_at === NOW && patLine().marks.length === 4, JSON.stringify(patLine()));
  // 4: a hiccup writing the line tries again with the fingerprints; only a missing column writes it without
  reset(world()); failAt = { table: 'presence_erasures', method: 'POST', n: 1 };
  await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: WALKIN, confirm: WALKIN }), 'POST', SITEROW, OWNER, {}));
  ok('re-review 4: a brief hiccup writing the line tries again with the fingerprints', (T.presence_erasures || []).length === 1 && ((T.presence_erasures[0].marks || []).length === 1), JSON.stringify(T.presence_erasures));
  reset(world()); failAt = { table: 'presence_erasures', method: 'POST', n: 1, status: 400, body: { code: 'PGRST204', message: "Could not find the 'marks' column of 'presence_erasures' in the schema cache" } };
  await quiet(() => E.handlePeopleErase(req('/people/erase', 'POST', { email: WALKIN, confirm: WALKIN }), 'POST', SITEROW, OWNER, {}));
  failAt = null;
  ok('re-review 4: …before 0640 the line is still written, without them', (T.presence_erasures || []).length === 1 && T.presence_erasures[0].marks === undefined && T.presence_erasures[0].counts.enquiries === 1, JSON.stringify(T.presence_erasures));
  // 5: Erase again for two people says two
  const L5 = uuid('9', 71);
  reset({ ...world(), presence_erasures: [{ id: L5, site_id: SITE, erased_at: NOW, erased_by: 'owner@business.example', counts: {}, marks: C.eraseMarks(SITE, [PAT, SAM], '') }],
    presence_contacts: [...world().presence_contacts, { id: uuid('c', 44), site_id: SITE, name: 'Sam Rivera', email: SAM, phone: '', merged_into: null, deleted_at: null }] });
  const g12 = (await body(await quiet(() => E.handleEraseAgain(req(`/people/erasures/${L5}/again`), 'GET', SITEROW, OWNER, L5, {})))).body.data || { people: [] };
  await quiet(() => E.handleEraseAgain(req(`/people/erasures/${L5}/again`, 'POST', { confirm: 'erase', people: g12.people.map((x) => x.id) }), 'POST', SITEROW, OWNER, L5, {}));
  const l12 = (T.presence_erasures || []).find((x) => x.again_of === L5) || { counts: {} };
  ok('re-review 5: Erase again for two people says two records went', g12.people.length === 2 && l12.counts.record === 2 && C.erasureWords(l12.counts).startsWith('2 people’s records, '), `${JSON.stringify(g12)} ${C.erasureWords(l12.counts)}`);
  // 6: the copy says what it leaves out
  ok('re-review 6: the READ-ME says a message or booking that shares only their phone is left out', z['READ-ME.txt'].includes('A message or booking that shares only their phone number, with no email, is left out: it may be someone else’s.'), z['READ-ME.txt']);

  // ═══ 10. the restore steps gain their line ═══
  const sheet = await Deno.readTextFile(new URL('../../docs/RUN-SHEET.md', import.meta.url));
  const restoreSec = sheet.slice(sheet.indexOf('## Restore'));
  ok('the restore steps say to erase again anyone erased since the copy, for a whole restore and for one site', (restoreSec.match(/Erase again anyone erased since the copy was made/g) || []).length === 2 && restoreSec.includes('9. Erase again anyone erased since the copy was made'));
} finally { restore(); }

const passed = results.filter((x) => x.p).length;
console.log(`\n════ PERSON DATA (builder item 794): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
