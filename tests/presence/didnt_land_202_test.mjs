// ── Sales item 202: email that doesn't land is kept, listed, and can be let in ──
//   deno run --allow-read --allow-env --allow-net tests/presence/didnt_land_202_test.mjs
// A client who replies from a personal address that isn't on file, or whose domain fails the sender
// check, thought they had replied: the email was dropped where nobody could see it. Now it is kept 30
// days (presence_inbound_held), the Inbox lists it under "Didn't land" (who, the subject, why), and
// "This is [name], let it in" lands it and puts the address on that person, so their next email lands
// by itself. Drives the real inbound webhook and routes on the in-memory PostgREST. Made-up people only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-12T23:00:00Z', { ticking: true });   // the dated rows below are read against this day

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const SITE = '11111111-1111-4111-8111-111111111111', OTHER_SITE = '11111111-1111-4111-8111-222222222222';
const CLIENT = '22222222-2222-4222-8222-222222222222', CONTACT = '33333333-3333-4333-8333-333333333333', OTHER_CONTACT = '33333333-3333-4333-8333-444444444444';
const DOMAIN = 'reply.example.com', SECRET = 'whsec_' + btoa('0123456789abcdef0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('RESEND_INBOUND_DOMAIN', DOMAIN);
Deno.env.set('RESEND_INBOUND_SECRET', SECRET);
const db = installFakePostgrest({ unique: { presence_inbound_held: [{ cols: ['site_id', 'external_id'], where: (r) => r.external_id !== '' }], presence_person_emails: [['site_id', 'email']] } });

// the email service and the rate limiter, beside the in-memory database
const inner = globalThis.fetch;
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.resend.com')) { sent.push({ url: u, body: init.body ? JSON.parse(String(init.body)) : null }); return new Response(JSON.stringify({ id: 'em_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/auth/v1/admin/users?')) return new Response(JSON.stringify({ users: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return inner(url, init);
};

const { handleInboundEmail } = await import('../../supabase/functions/presence/routes/inbound_email.ts');
const H = await import('../../supabase/functions/presence/routes/inbound_held.ts');
const L = await import('../../supabase/functions/presence/lib/inbound_held.ts');
const R = await import('../../supabase/functions/presence/ops/retention.ts');

async function sign(payloadObj, n) {
  const payload = JSON.stringify(payloadObj);
  const id = `msg_evt_${n}`, ts = String(Math.floor(Date.now() / 1000));
  const keyRaw = Uint8Array.from(atob(SECRET.replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyRaw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${payload}`)))));
  return new Request('https://x/functions/v1/presence/email/inbound', { method: 'POST', body: payload, headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` } });
}
let seq = 0;
const email = (over = {}) => ({ type: 'email.received', data: { from: 'Bob Shop <bob.home@mail.test>', to: [`${SITE}@${DOMAIN}`], subject: 'Re: your proposal', text: 'Looks good, go ahead.\n\nOn Mon, Studio wrote:\n> the proposal', message_id: `<m-${++seq}@mail.test>`, dmarc: 'pass', headers: {}, ...over } });
const deliver = async (over) => handleInboundEmail(await sign(email(over), seq + 1));

const world = () => ({
  presence_sites: [{ id: SITE, client_id: null }, { id: OTHER_SITE, client_id: null }],
  clients: [{ id: CLIENT, name: 'Larkspur Kitchen', email: 'jane@larkspur.test', contact_email: 'jane@larkspur.test', contact_id: null, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
  presence_service_links: [{ agency_site_id: SITE, customer_client_id: CLIENT, project_id: null, status: 'active', created_at: '2026-01-01T00:00:00Z' }],
  presence_contacts: [
    { id: CONTACT, site_id: SITE, name: 'Bob Shop', email: 'bob@shop.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' },
    { id: OTHER_CONTACT, site_id: OTHER_SITE, name: 'Bob Elsewhere', email: 'bob@else.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' },
  ],
  contacts: [], presence_inbound_held: [], presence_person_emails: [],
  presence_support_requests: [], presence_support_messages: [], presence_project_messages: [], presence_project_events: [], presence_projects: [],
  presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }], presence_settings: [],
});
const site = { id: SITE, client_id: null };
const owner = { kind: 'client', userId: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@studio.test', requestId: 't' };
const req = (path, method = 'GET', body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const out = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });

// ═══ 1. the two drops a person can be behind are kept ═══
db.reset(world());
{
  const r = await deliver();
  ok('an email from an address nobody has on file is answered (the email service stops retrying)', r.status === 200);
  const held = db.tables.presence_inbound_held;
  ok('…and kept in Didn’t land, with who, the subject, what it said and why', held.length === 1 && held[0].from_email === 'bob.home@mail.test' && held[0].from_name === 'Bob Shop' && held[0].subject === 'Re: your proposal' && held[0].body.startsWith('Looks good') && held[0].reason === 'unknown_sender', JSON.stringify(held));
  ok('…and not landed anywhere', db.tables.presence_support_requests.length === 0 && db.tables.presence_support_messages.length === 0);
  ok('…and nobody is emailed about it', sent.length === 0);
  // the email service sends the same message again: kept once
  const again = await handleInboundEmail(await sign({ ...email(), data: { ...email().data, message_id: held[0].external_id } }, 99));
  ok('the same message sent again is kept once', again.status === 200 && db.tables.presence_inbound_held.length === 1);
}
{
  const r = await deliver({ from: 'Jane <jane@larkspur.test>', dmarc: 'fail' });
  const h = db.tables.presence_inbound_held.find((x) => x.from_email === 'jane@larkspur.test');
  ok('an email that fails the sender check is kept too, even from a known address, saying why', r.status === 200 && h && h.reason === 'sender_auth' && h.verdict === 'dmarc_fail', JSON.stringify(h));
  ok('…and not landed', db.tables.presence_support_requests.length === 0);
}
{
  const before = db.tables.presence_inbound_held.length;
  await deliver({ from: 'Robot <robot@mail.test>', headers: { 'auto-submitted': 'auto-replied' } });
  await deliver({ to: [`99999999-9999-4999-8999-999999999999@${DOMAIN}`] });
  ok('an automatic reply, or mail to no site of ours, is dropped as before', db.tables.presence_inbound_held.length === before);
}
{
  // a database before 0520: dropped as before, still answered
  const saved = db.tables.presence_inbound_held;
  db.fail.add('presence_inbound_held');
  const r = await deliver({ from: 'Someone <someone@mail.test>' });
  db.fail.delete('presence_inbound_held');
  ok('a failed keep answers 502, so the email service sends it again (nothing is lost)', r.status === 502, `status ${r.status}`);
  db.tables.presence_inbound_held = saved;
  // a database before 0520: no table, so such email is dropped as before (and answered)
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).includes('/rest/v1/presence_inbound_held') ? new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find the table public.presence_inbound_held in the schema cache' }), { status: 404, headers: { 'Content-Type': 'application/json' } }) : realFetch(url, init);
  const r2 = await deliver({ from: 'Someone <someone2@mail.test>' });
  globalThis.fetch = realFetch;
  ok('before the database change, it is dropped as before and still answered', r2.status === 200);
}

// ═══ 2. the Inbox's list ═══
{
  const r = await out(await H.handleHeldList(req('/inbox/held'), site, {}));
  const rows = r.body?.data?.held || [];
  const bob = rows.find((x) => x.email === 'bob.home@mail.test'), jane = rows.find((x) => x.email === 'jane@larkspur.test');
  ok('Didn’t land lists them, newest first, for 30 days', r.status === 200 && rows.length >= 2 && r.body.data.days === 30);
  ok('each says who, the subject and why', bob && bob.name === 'Bob Shop' && bob.subject === 'Re: your proposal' && /isn’t on anyone’s record/.test(bob.why) && jane && /might not be real/.test(jane.why));
  ok('a best guess at who it is: the only contact with the sender’s name', bob && bob.guess && bob.guess.kind === 'contact' && bob.guess.id === CONTACT, JSON.stringify(bob?.guess));
  ok('a known address that failed the check is guessed as that customer', jane && jane.guess && jane.guess.kind === 'client' && jane.guess.id === CLIENT, JSON.stringify(jane?.guess));
  // older than 30 days isn't listed
  db.tables.presence_inbound_held.push({ id: '55555555-5555-4555-8555-555555555555', site_id: SITE, from_email: 'old@mail.test', from_name: '', subject: 'Old', body: '', reason: 'unknown_sender', verdict: '', external_id: 'old', refs: [], status: 'held', created_at: new Date(Date.now() - 31 * 86400000).toISOString() });
  const r2 = await out(await H.handleHeldList(req('/inbox/held'), site, {}));
  ok('one older than 30 days isn’t listed', !(r2.body.data.held || []).some((x) => x.email === 'old@mail.test'));
  const p = await out(await H.handleHeldPeople(req('/inbox/held/people?q=lark'), site, {}));
  ok('the picker finds a customer of this studio by name', p.body?.data?.some((x) => x.kind === 'client' && x.id === CLIENT));
  const p2 = await out(await H.handleHeldPeople(req('/inbox/held/people?q=elsewhere'), site, {}));
  ok('…and never someone on another site', !(p2.body?.data || []).length);
}

// ═══ 3. "This is Bob, let it in" ═══
{
  const bob = db.tables.presence_inbound_held.find((x) => x.from_email === 'bob.home@mail.test');
  sent.length = 0;
  const elsewhere = await out(await H.handleHeldLetIn(req('', 'POST', { kind: 'contact', id: OTHER_CONTACT }), site, owner, bob.id, {}));
  ok('someone on another site can’t be named', elsewhere.status === 422 && db.tables.presence_person_emails.length === 0);
  const r = await out(await H.handleHeldLetIn(req('', 'POST', { kind: 'contact', id: CONTACT }), site, owner, bob.id, {}));
  ok('let in', r.status === 200 && r.body?.data?.ok === true, JSON.stringify(r.body));
  ok('…the address goes on Bob’s record', db.tables.presence_person_emails.some((x) => x.email === 'bob.home@mail.test' && x.contact_id === CONTACT && x.site_id === SITE));
  const req1 = db.tables.presence_support_requests[0];
  ok('…and the email lands as theirs, with what they said', !!req1 && req1.subject === 'Re: your proposal' && String(req1.body).startsWith('Looks good'), JSON.stringify(db.tables.presence_support_requests));
  ok('…it leaves Didn’t land', db.tables.presence_inbound_held.find((x) => x.id === bob.id).status === 'let_in');
  ok('…and nobody is emailed (no acknowledgement a month late, no alert to the studio that let it in)', sent.length === 0, JSON.stringify(sent.map((x) => x.body?.subject)));
  const twice = await out(await H.handleHeldLetIn(req('', 'POST', { kind: 'contact', id: CONTACT }), site, owner, bob.id, {}));
  ok('letting it in twice is refused, plainly', twice.status === 409);
  // their next email from that address lands by itself
  const before = db.tables.presence_inbound_held.length;
  const r2 = await deliver({ subject: 'One more thing', text: 'Also the photos.' });
  ok('their next email from that address lands by itself, not in Didn’t land', r2.status === 200 && db.tables.presence_inbound_held.length === before && db.tables.presence_support_messages.length + db.tables.presence_support_requests.length >= 2, JSON.stringify({ held: db.tables.presence_inbound_held.length, before }));
}
{
  // the address is someone else's already: it can't go on another person
  const jane = db.tables.presence_inbound_held.find((x) => x.from_email === 'jane@larkspur.test');
  const r = await out(await H.handleHeldLetIn(req('', 'POST', { kind: 'contact', id: CONTACT }), site, owner, jane.id, {}));
  ok('an address on another person’s record can’t be put on someone else', r.status === 409 && /Larkspur Kitchen/.test(r.body?.message || ''), JSON.stringify(r.body));
  const ok2 = await out(await H.handleHeldLetIn(req('', 'POST', { kind: 'client', id: CLIENT }), site, owner, jane.id, {}));
  ok('a failed-check email from a known customer is let in as theirs, with no new address added', ok2.status === 200 && ok2.body.data.added === false && !db.tables.presence_person_emails.some((x) => x.email === 'jane@larkspur.test'));
}

// ═══ 4. thirty days, then gone ═══
{
  db.log.length = 0;
  await R.runRetentionSweep(new Date('2026-12-12T12:00:00Z'));
  const del = db.log.find((c) => c.method === 'DELETE' && c.url.startsWith('/rest/v1/presence_inbound_held'));
  ok('the nightly clean-up clears what is older than 30 days', !!del && del.url.includes('created_at=lt.2026-11-12'), del?.url);
  ok('the words say what each reason means', /record/.test(L.heldWhy('unknown_sender')) && /proof/.test(L.heldWhy('sender_auth', 'none')) && L.HELD_DAYS === 30);
}

console.log(`\n════ SALES 202 (Didn't land): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
