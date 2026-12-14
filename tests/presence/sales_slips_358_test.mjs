// ── Sales item 358: sales record and to-do slips ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_slips_358_test.mjs
// The full review of Dec 13 found: email from a deal could go to a person who was deleted; a deal's title
// or a contact's name could be saved empty on edit, and an edited email wasn't checked; changing a to-do
// no longer there, and pinning or deleting a note that matched nothing, all answered ok; a client's reply
// in the app left a resolved request resolved; Recently deleted compared letter case; a taken-back
// agreement answered a bare "conflict". Each is driven here on the in-memory PostgREST. Made-up names.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-13T20:00:00Z', { ticking: true });   // noon in Burbank; the dated rows below are read against this day

Deno.env.set('RESEND_KEY', 'test-resend-key');
const db = installFakePostgrest();
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const out = async (p) => { const r = await p; return { status: r.status, body: await r.json().catch(() => null) }; };
const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.resend.com')) return new Response(JSON.stringify({ id: 'em_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/rest/v1/rpc/')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return inner(url, init);
};

const P = '../../supabase/functions/presence';
const RE = await import(`${P}/routes/record_email.ts`);
const S = await import(`${P}/routes/sales.ts`);
const CRM = await import(`${P}/routes/crm.ts`);
const SI = await import(`${P}/routes/service_intake.ts`);
const SH = await import(`${P}/routes/sales_history.ts`);

const SITE = '35800000-0000-4000-8000-0000000000aa', CUST = '35800000-0000-4000-8000-0000000000bb';
const DEAL = '35800000-0000-4000-8000-0000000000d1', PERSON = '35800000-0000-4000-8000-0000000000c1', OTHER = '35800000-0000-4000-8000-0000000000c2';
const TASK = '35800000-0000-4000-8000-0000000000e1', NOTE = '35800000-0000-4000-8000-0000000000f1', REQ = '35800000-0000-4000-8000-0000000000a1', CON = '35800000-0000-4000-8000-0000000000a2';
const site = { id: SITE, client_id: '35800000-0000-4000-8000-0000000000cc', status: 'live', edition: 'presence' };
const owner = { kind: 'staff', userId: 'u-owner', email: 'owner@studio.example', jwt: 'jwt', requestId: 't' };
const client = { kind: 'client', userId: 'u-client', email: 'pat@client.example', jwt: 'jwt-client', requestId: 't', member: { site_id: SITE, role: 'client_reviewer' } };   // the customer's portal seat
const req = (method, body) => new Request('https://fn.test/functions/v1/presence/x', { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

// ═══ email from a deal never goes to a person who was deleted ═══
{
  db.reset({ presence_deals: [{ id: DEAL, site_id: SITE, contact_id: PERSON, converted_client_id: CUST, deleted_at: null }],
    presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Old Contact', email: 'old@client.example', company: '', deleted_at: '2026-12-01T00:00:00Z' }],
    clients: [{ id: CUST, name: 'Harbor Dental', email: 'office@harbor.example', contact_email: null }] });
  const r = await RE.recipientFor(SITE, { deal_id: DEAL });
  ok('a deal whose person was deleted mails the customer’s address, never the deleted person’s', r.email === 'office@harbor.example' && r.contact_id === null, JSON.stringify(r));
}

// ═══ the same rules on edit as on add ═══
{
  const world = () => db.reset({ presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Jane Doe', email: 'jane@example.test', phone: '', company: '', deleted_at: null, custom: {} }, { id: OTHER, site_id: SITE, name: 'Sam Roe', email: 'sam@example.test', phone: '', company: '', deleted_at: null, custom: {} }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', contact_id: PERSON, stage: 'lead', deleted_at: null }], presence_deal_events: [], presence_deal_tasks: [] });
  world();
  const blank = await quiet(() => out(S.handleSalesContact(req('PATCH', { name: '', email: '' }), site, owner, PERSON, {})));
  ok('a contact can’t be saved with neither a name nor an email (was saved blank)', blank.status === 422 && db.tables.presence_contacts[0].name === 'Jane Doe', JSON.stringify(blank));
  const bad = await quiet(() => out(S.handleSalesContact(req('PATCH', { email: 'jane at example' }), site, owner, PERSON, {})));
  ok('an edited email is checked for shape (was saved as typed)', bad.status === 422 && db.tables.presence_contacts[0].email === 'jane@example.test', JSON.stringify(bad));
  const fine = await quiet(() => out(S.handleSalesContact(req('PATCH', { name: '', email: 'jane@example.test' }), site, owner, PERSON, {})));
  ok('…while an email alone is enough', fine.status === 200, JSON.stringify(fine).slice(0, 160));
  const untitled = await quiet(() => out(S.handleSalesDeal(req('PATCH', { title: '   ' }), site, owner, DEAL, {})));
  ok('a deal can’t lose its title on edit (blank rows, "Signed — " emails)', untitled.status === 422 && db.tables.presence_deals[0].title === 'Website build', JSON.stringify(untitled).slice(0, 160));
}

// ═══ changing what is no longer there says so ═══
{
  db.reset({ presence_deal_tasks: [{ id: TASK, site_id: SITE, title: 'Call back', status: 'open', deleted_at: '2026-12-10T00:00:00Z' }], presence_relationship_notes: [] });
  const t = await quiet(() => out(S.handleDealTaskUpdate(req('PATCH', { status: 'done' }), site, owner, TASK, {})));
  ok('a to-do deleted in another tab: 404 "isn’t here any more" (was "saved")', t.status === 404 && /isn’t here any more/.test(t.body?.message || ''), JSON.stringify(t));
  const pin = await quiet(() => out(CRM.handleCrmNotePin(req('POST', { pinned: true }), 'jwt', site, owner, NOTE, {})));
  const del = await quiet(() => out(CRM.handleCrmNoteDelete('jwt', site, owner, NOTE, {})));
  ok('pinning or deleting a note that matched nothing: 404 (was "ok")', pin.status === 404 && del.status === 404, `${pin.status} ${del.status}`);
}

// ═══ a client's reply in the app opens a resolved request again ═══
{
  db.reset({ presence_support_requests: [{ id: REQ, site_id: SITE, requester: 'u-client', status: 'resolved', resolved_at: '2026-12-10T00:00:00Z', subject: 'Menu page', project_id: null, deleted_at: null, updated_at: '2026-12-10T00:00:00Z' }], presence_support_messages: [], presence_media: [] });
  const r = await quiet(() => out(SI.handleSupportMessage(req('POST', { body: 'It’s broken again.' }), 'jwt-client', site, client, REQ, {})));
  const row = db.tables.presence_support_requests[0];
  ok('the client’s "it’s broken again" reopens it, as by email (it sat under Resolved)', r.status === 201 && row.status === 'open' && row.resolved_at === null, JSON.stringify({ status: r.status, row: row.status }));
}

// ═══ Recently deleted finds your removed lines whatever the letter case ═══
{
  db.reset({ presence_deal_events: [{ id: '35800000-0000-4000-8000-0000000000b1', site_id: SITE, deal_id: DEAL, kind: 'note', actor: 'Owner@Studio.example', detail: { activity_kind: 'removed', removed_at: new Date().toISOString(), removed: { activity_kind: 'call', body: 'Left a voicemail' } }, created_at: new Date().toISOString() }],
    presence_person_events: [] });
  const list = await SH.deletedLogs(SITE, 'owner@studio.example');
  ok('a line removed as Owner@… is listed for owner@… (was missing, so it could never be restored)', Array.isArray(list) && list.length === 1, JSON.stringify(list));
  db.failMethod.set('presence_person_events', 'GET');
  ok('…and a list that couldn’t be read is said, never "none removed"', (await SH.deletedLogs(SITE, 'owner@studio.example')) === null);
  db.failMethod.delete('presence_person_events');
}

// ═══ a taken-back agreement says so ═══
{
  db.reset({ presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, status: 'voided', title: 'Agreement', deleted_at: null }], presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', deleted_at: null }] });
  const r = await quiet(() => out(S.handleSalesContractSend(req('POST', {}), site, owner, CON, {})));
  ok('sending a voided agreement answers in words (was a bare "conflict")', r.status === 409 && r.body?.error === 'voided' && /taken back/.test(r.body?.message || ''), JSON.stringify(r));
}

// ═══ sales item 359: read marks past the newest 500 still count ═══
{
  const TR = await import(`${P}/lib/thread_reads.ts`);
  const at = (i) => new Date(Date.UTC(2026, 9, 1) + i * 60_000).toISOString();
  db.reset({ presence_thread_reads: Array.from({ length: 650 }, (_, i) => ({ site_id: SITE, reader: 'u-owner', thread_key: `notice:${String(i).padStart(4, '0')}`, last_seen_at: at(i) })) });
  const marks = await TR.loadThreadMarks(SITE, 'u-owner');
  ok('359: 650 read marks are 650 (past the newest 500 an old notice read as new again)', marks && Object.keys(marks).length === 650 && marks['notice:0000'] === at(0), String(marks && Object.keys(marks).length));
}

// ═══ sales item 345 (the parts in these files): days on the studio's clock ═══
{
  const TT = await import(`${P}/lib/todo_templates.ts`);
  const list = TT.todoListFromTasks({ id: 'l1', name: 'Kickoff', now: '2026-12-14T01:00:00Z', zone: 'America/Los_Angeles', tasks: [{ title: 'Call them', created_at: '2026-12-14T01:00:00Z', due_date: '2026-12-15' }] });
  ok('345: a saved list counts a to-do added at 5 PM in Burbank from that day (it came out a day short)', list.items[0].days === 2, JSON.stringify(list.items));
  const AI = await import(`${P}/lib/sales_ai.ts`);
  const facts = { zone: 'America/Los_Angeles', business: 'Bright Studio', services: [], person: null, deal: null, upcoming: [{ title: 'Send the plan', due: '2026-12-15', overdue: false }], thread: [{ at: '2026-12-14T01:30:00Z', who: 'Sam', text: 'Can we talk?' }], timeline: [] };
  const text = AI.factsText(facts);
  ok('345: AI help’s facts name the studio’s day for a moment (Dec 13 in Burbank, not London’s Dec 14)', /Dec 13 Sam: Can we talk\?/.test(text), text);
  ok('345: …and a due day as itself', /due Dec 15/.test(text), text);
}

// ═══ PR 707 review S6 and S8 ═══
{
  const TT = await import(`${P}/lib/todo_templates.ts`);
  const noZone = TT.todoListFromTasks({ id: 'l2', name: 'Kickoff', now: '2026-12-14T01:00:00Z', zone: '', tasks: [{ title: 'Call them', created_at: '2026-12-14T01:00:00Z', due_date: '2026-12-15' }] });
  ok('S6: a studio with no time zone set counts on the studio default (Pacific), never London’s day', noZone.items[0].days === 2, JSON.stringify(noZone.items));
  const AI = await import(`${P}/lib/sales_ai.ts`);
  const text = AI.factsText({ zone: '', business: 'Bright Studio', services: [], person: null, deal: null, upcoming: [], thread: [{ at: '2026-12-14T01:30:00Z', who: 'Sam', text: 'Hi' }], timeline: [] });
  ok('S6: …and AI help names the studio default’s day', /Dec 13 Sam: Hi/.test(text), text);
  db.reset({ presence_contacts: [{ id: PERSON, site_id: SITE, name: 'Jane Doe', email: 'jane at old', phone: '', company: '', deleted_at: null, custom: {} }] });
  const r = await quiet(() => out(S.handleSalesContact(req('PATCH', { name: 'Jane Q Doe', email: 'jane at old' }), site, owner, PERSON, {})));
  ok('S8: a contact whose saved email is odd can still save its name (only a changed email is checked)', r.status === 200 && db.tables.presence_contacts[0].name === 'Jane Q Doe', JSON.stringify(r).slice(0, 160));
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
