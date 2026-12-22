// ── Sales items 230 and 232 (Nov 29 2026 review): who "All contacts" reaches, and merging ──
//   deno run --allow-read --allow-env --allow-net tests/presence/people_nov29_test.mjs
// 230: an update sent to "All contacts" went to everyone with an email, however they came in, so
//      the day the outreach list is imported one update would reach every cold business on it.
//      A contact now says how it came in (an import, or made from Prospects), those stay out of
//      "All contacts" until they reply, write in, book or buy, and the count says how many.
// 232: a merge left the merged-away person's "Good to know" note behind, so AI drafts stopped
//      reading it, and their lines in Recently deleted stayed on the hidden record. Both notes are
//      joined (and shown in the preview), and the removed lines move too; Undo puts it all back.
// The page halves are in tests/e2e/people-nov29.spec.ts. Every name is made up.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
const restoreClock = pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3');
const A = uuid('4'), B = uuid('5'), C = uuid('6'), D = uuid('7'), E = uuid('8'), F = uuid('9'), G = uuid('a'), PR = uuid('b'), BC = uuid('c');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
let noCameIn = false;   // a database from before APPLY-0303
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') return new Response(JSON.stringify({ id: 'em_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (noCameIn && u.pathname === '/rest/v1/presence_contacts' && /came_in/.test(decodeURIComponent(u.search) + String(init.body || ''))) {
    return new Response(JSON.stringify({ code: '42703', message: 'column presence_contacts.came_in does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  return pg(url, init);
};
const BR = await import('../../supabase/functions/presence/lib/broadcast.ts');
const BRR = await import('../../supabase/functions/presence/routes/broadcasts.ts');
const M = await import('../../supabase/functions/presence/routes/contacts_more.ts');
const CM = await import('../../supabase/functions/presence/lib/contact_merge.ts');
const PROS = await import('../../supabase/functions/presence/routes/prospects.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d);
const T = (name) => db.tables[name] || [];
const row = (name, id) => T(name).find((x) => x.id === id);
const person = (id, over) => ({ id, site_id: SITE, name: '', email: '', phone: '', company: '', notes: '', custom: {}, found_via: '', client_id: null, came_in: '', good_to_know: '', job_title: '', phone2: '', address: {}, tags: [], deleted_at: null, created_at: ago(10), ...over });

// ═══ 230: who came in cold ═══
const warm = { ids: new Set([C]), emails: new Set(['dee@example.net']) };
eq('230: an import or a Prospects find is left out; by hand, a customer, or one who warmed up is not', [
  BR.coldForAll({ id: B, email: 'bea@example.net', came_in: 'import' }, warm),
  BR.coldForAll({ id: PR, email: 'pat@example.net', came_in: 'prospect' }, warm),
  BR.coldForAll({ id: A, email: 'ann@example.net', came_in: '' }, warm),
  BR.coldForAll({ id: G, email: 'gus@example.net', came_in: 'prospect', client_id: uuid('e') }, warm),
  BR.coldForAll({ id: C, email: 'cy@example.net', came_in: 'import' }, warm),
  BR.coldForAll({ id: D, email: 'Dee@Example.net', came_in: 'import' }, warm),
], [true, true, false, false, false, false]);
eq('230: the words under All contacts', [BR.leftOutWords(0), BR.leftOutWords(1), BR.leftOutWords(52)],
  ['', '1 person who came in by an import or from Prospects is left out until they reply, book or buy.', '52 people who came in by an import or from Prospects are left out until they reply, book or buy.']);

const world = (extra = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }],
    presence_identity: [{ site_id: SITE, business_name: 'Blue Finch Studio' }],
    presence_contacts: [
      person(A, { name: 'Ann Hand', email: 'ann@example.net' }),
      person(B, { name: 'Bea Cold', email: 'bea@example.net', came_in: 'import' }),
      person(C, { name: 'Cy Booked', email: 'cy@example.net', came_in: 'import' }),
      person(D, { name: 'Dee Wrote', email: 'Dee@Example.net', came_in: 'prospect' }),
      person(E, { name: 'Eve Bought', email: 'eve@example.net', came_in: 'import' }),
      person(F, { name: 'Fay No Email', email: '', phone: '555-0100', came_in: 'import' }),
      person(G, { name: 'Gus Customer', email: 'gus@example.net', came_in: 'prospect', client_id: uuid('e') }),
    ],
    presence_appointments: [{ id: uuid('d'), site_id: SITE, contact_id: C, starts_at: ago(2) }],
    presence_support_requests: [{ id: uuid('f'), site_id: SITE, requester: 'dee@example.net', subject: 'Re: our spring update', deleted_at: null, created_at: ago(1) }],
    presence_form_submissions: [],
    presence_deals: [{ id: uuid('0'), site_id: SITE, contact_id: E, title: 'Eve site', stage: 'won', deleted_at: null }],
    presence_broadcasts: [{ id: BC, site_id: SITE, subject: 'Spring news', body: 'Hello {{first_name}}', audience: 'contacts', status: 'draft' }],
    presence_service_links: [], clients: [], presence_settings: [], presence_reserved_json: [],
    ...extra,
  });
  noCameIn = false;
};
world();
{
  const all = await BR.allContactsAudience(SITE, { strict: true });
  eq('230: All contacts leaves out the cold one who never replied, booked or bought, and counts her', [all.rows.map((r) => r.name).sort(), all.left_out], [['Ann Hand', 'Cy Booked', 'Dee Wrote', 'Eve Bought', 'Gus Customer'], 1]);
  const sendable = await BR.resolveSendable(SITE, 'contacts', { isSuppressed: async () => false });
  eq('230: …and so does the send itself, saying how many it left out', [sendable.recipients.map((r) => r.email).sort(), sendable.cold_left_out], [['ann@example.net', 'cy@example.net', 'dee@example.net', 'eve@example.net', 'gus@example.net'], 1]);
  const known = await BR.knownEmails(SITE);
  ok('230: a list the studio picks by name may still hold her', known.has('bea@example.net'));
  const segs = await res(await BRR.handleBroadcastSegments(site, cors));
  const contacts = (segs.body?.data?.segments || []).find((s) => s.key === 'contacts') || {};
  eq('230: the picker counts who it reaches and says who was left out', [contacts.count, contacts.left_out, contacts.description],
    [5, 1, 'Everyone saved in your contacts. 1 person who came in by an import or from Prospects is left out until they reply, book or buy.']);
  const prev = await res(await BRR.handleBroadcastGet(site, BC, cors));
  eq('230: the preview of an update to All contacts says it too', [prev.body?.data?.recipient_count, prev.body?.data?.cold_left_out], [5, 1]);
}
world({ presence_support_requests: [] });
{
  db.fail.add('presence_support_requests');
  const all = await BR.allContactsAudience(SITE, { strict: true });
  eq('230: when whether they warmed up can\'t be read, the cold ones stay out', [all.rows.map((r) => r.name).sort(), all.left_out], [['Ann Hand', 'Gus Customer'], 4]);
}
world();
{
  noCameIn = true;
  db.honourSelect = new Set(['presence_contacts']);   // the fallback read names no came_in, so none comes back
  const all = await BR.allContactsAudience(SITE, { strict: true });
  db.honourSelect = undefined;
  eq('230: before APPLY-0303 nobody is marked, so it is everyone, as before', [all.rows.length, all.left_out], [7, 0]);
}

// how they come in
world({ presence_contacts: [person(A, { name: 'Ann Hand', email: 'ann@example.net' })], presence_contact_imports: [], presence_contact_import_rows: [] });
{
  const r = await res(await M.handleContactImports(req('POST', '/sales/contacts/imports', { file_name: 'outreach.csv', on_existing: 'skip', rows: [{ name: 'Harbor Dental', email: 'office@harbor.example' }, { name: 'Ann Hand', email: 'ann@example.net' }] }), site, owner, cors));
  const added = T('presence_contacts').find((c) => c.email === 'office@harbor.example');
  ok('230: a whole-file import marks who it added', r.status === 201 && added?.came_in === 'import' && row('presence_contacts', A).came_in === '', JSON.stringify([r.status, r.body, added]));
}
world({ presence_contacts: [], presence_prospects: [{ id: PR, site_id: SITE, business_name: 'Juniper Floral', phone: '(818) 555-0142', website: '', address: '', industry: 'florist', search_query: 'florists in Burbank', status: 'New', deal_id: null, deleted_at: null }] });
{
  const r = await res(await PROS.handleProspectConvert(req('POST', `/sales/prospects/${PR}/convert`, {}), site, owner, PR, cors));
  const made = T('presence_contacts')[0];
  ok('230: a prospect turned contact is marked as one', r.status === 200 || r.status === 201 ? made?.came_in === 'prospect' : false, JSON.stringify([r.status, r.body, made]));
}

// ═══ 232: merging keeps "Good to know" and moves the removed lines ═══
eq('232: Good to know: one is kept, two are joined (the kept one first), the same one once', [
  CM.mergeValues({ good_to_know: '' }, { good_to_know: 'Prefers a call after 3 pm.' }).values.good_to_know,
  CM.mergeValues({ good_to_know: 'Pays by check.' }, { good_to_know: 'Prefers a call after 3 pm.' }).values.good_to_know,
  CM.mergeValues({ good_to_know: 'Pays by check.' }, { good_to_know: 'Pays by check.' }).values.good_to_know,
], ['Prefers a call after 3 pm.', 'Pays by check.\n\nPrefers a call after 3 pm.', 'Pays by check.']);
{
  const long = CM.mergeValues({ good_to_know: 'a '.repeat(400).trim() }, { good_to_know: 'b '.repeat(400).trim() });
  ok('232: two long notes are cut to what one holds, and the merge says how much', long.values.good_to_know.length <= 1000 && long.goodCut > 0, `${long.values.good_to_know.length} ${long.goodCut}`);
}
const K = uuid('4'), O = uuid('5'), EV1 = uuid('6'), EV2 = uuid('7'), TK1 = uuid('8'), TK2 = uuid('9');
const mergeWorld = () => db.reset({
  presence_sites: [{ id: SITE, client_id: OWNER, status: 'live', edition: 'presence' }],
  presence_contacts: [
    person(K, { name: 'Riley Park', email: 'riley@example.org', good_to_know: 'Pays by check.' }),
    person(O, { name: 'Riley P.', email: 'rp@example.org', good_to_know: 'Prefers a call after 3 pm.' }),
  ],
  presence_deals: [], presence_appointments: [], presence_reviews: [],
  presence_person_events: [
    { id: EV1, site_id: SITE, contact_id: O, kind: 'call', body: 'Talked about the menu', deleted_at: null, created_at: ago(3) },
    { id: EV2, site_id: SITE, contact_id: O, kind: 'call', body: 'Left a message', deleted_at: ago(1), created_at: ago(6) },
  ],
  presence_deal_tasks: [
    { id: TK1, site_id: SITE, contact_id: O, deal_id: null, title: 'Send the photos', status: 'open', deleted_at: null },
    { id: TK2, site_id: SITE, contact_id: O, deal_id: null, title: 'Old reminder', status: 'open', deleted_at: ago(2) },
  ],
});
mergeWorld();
{
  db.honourSelect = new Set(['presence_contacts']);   // the merge must ask for "Good to know" to get it
  const dry = await res(await M.handleContactMerge(req('POST', `/sales/contacts/${K}/merge`, { from: O }), site, owner, K, cors));
  eq('232: the preview shows each Good to know and the joined note', [dry.body?.data?.keep?.good_to_know, dry.body?.data?.other?.good_to_know, dry.body?.data?.result?.good_to_know], ['Pays by check.', 'Prefers a call after 3 pm.', 'Pays by check.\n\nPrefers a call after 3 pm.']);
  eq('232: …and counts the removed lines that move with them', dry.body?.data?.moves, { deals: 0, bookings: 0, reviews: 0, history: 1, todos: 1, removed: 2 });
  const go = await res(await M.handleContactMerge(req('POST', `/sales/contacts/${K}/merge`, { from: O, confirm: true }), site, owner, K, cors));
  ok('232: the kept record holds both notes', go.status === 200 && row('presence_contacts', K).good_to_know === 'Pays by check.\n\nPrefers a call after 3 pm.', JSON.stringify(go.body));
  eq('232: every line moves, the removed ones too', [EV1, EV2].map((id) => row('presence_person_events', id).contact_id).concat([TK1, TK2].map((id) => row('presence_deal_tasks', id).contact_id)), [K, K, K, K]);
  ok('232: …and the removed ones stay removed', !!row('presence_person_events', EV2).deleted_at && !!row('presence_deal_tasks', TK2).deleted_at && !row('presence_person_events', EV1).deleted_at);
  const undo = await res(await M.handleContactUnmerge(req('POST', `/sales/contacts/${O}/unmerge`, {}), site, owner, O, cors));
  eq('232: Undo puts the note back and every line back on the record it came from', [undo.status, row('presence_contacts', K).good_to_know, [EV1, EV2].map((id) => row('presence_person_events', id).contact_id), [TK1, TK2].map((id) => row('presence_deal_tasks', id).contact_id)],
    [200, 'Pays by check.', [O, O], [O, O]]);
  db.honourSelect = undefined;
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
