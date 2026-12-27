// ── One signature, one time, in every place that shows it ────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/signing_time_test.mjs
// The page said the reader's own time with no zone, the certificate and the emails UTC, the signatures a day alone.
// Now each says the studio's time with its zone named (lib/signed_time.ts). The pages: tests/e2e/signing-time.spec.ts.
Deno.env.set('APPROVAL_SECRET', 'sign-link-secret-for-tests-0123456789');
Deno.env.set('RESEND_KEY', 'test-resend-key'); Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>'); Deno.env.set('SITE_URL', 'https://app.example');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
let restore = pinClock('2026-12-22T00:12:00Z', { ticking: true });
const db = installFakePostgrest({ columns: true });
const mail = [], pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), j = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.resend.com') { mail.push(JSON.parse(String(init.body))); return j({ id: 'em_' + mail.length }); }
  if (u.pathname.startsWith('/rest/v1/rpc/rate_hit')) return j(true);
  return pg(url, init);
};
const P = '../../supabase/functions/presence';
const { signedWords, signedOn, signedFacts } = await import(`${P}/lib/signed_time.ts`);
const { renderContractDocument } = await import(`${P}/lib/documents.ts`);
const { contractPdf } = await import(`${P}/lib/doc_pdf.ts`);
const S = await import(`${P}/routes/sales.ts`);
const { handleDocumentsList } = await import(`${P}/routes/documents_list.ts`);
const { handleClientDocuments } = await import(`${P}/routes/client_delivery.ts`);
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, typeof note === 'string' ? note : JSON.stringify(note)); } };
const LA = 'America/Los_Angeles';
const is = (n, iso, tz, words) => ok(`${n}: ${words}`, signedWords(iso, tz) === words, signedWords(iso, tz));

// ── the words ──
is('just after 4 PM Pacific, already tomorrow in London', '2026-12-22T00:12:00Z', LA, 'Dec 21, 2026, 4:12 PM Pacific time');
is('just before midnight Pacific', '2026-12-22T07:58:00Z', LA, 'Dec 21, 2026, 11:58 PM Pacific time');
is('the same moment, a New York studio', '2026-12-22T07:58:00Z', 'America/New_York', 'Dec 22, 2026, 2:58 AM Eastern time');
is('midnight itself', '2026-12-22T08:00:00Z', LA, 'Dec 22, 2026, 12:00 AM Pacific time');
// a studio with no zone on file: Pacific, as for every other day it is told (lib/day_in.ts). It was UTC, so a paper signed
// on the evening of the 21st was "signed on" the 22nd, beside parts due from the 21st
is('no zone set', '2026-12-22T00:12:00Z', '', 'Dec 21, 2026, 4:12 PM Pacific time');
is('no zone read', '2026-12-22T00:12:00Z', null, 'Dec 21, 2026, 4:12 PM Pacific time');
is('a zone nobody knows', '2026-12-22T00:12:00Z', 'Mars/Base', 'Dec 21, 2026, 4:12 PM Pacific time');
is('UTC picked', '2026-12-22T00:12:00Z', 'Etc/UTC', 'Dec 22, 2026, 12:12 AM UTC');
is('the clocks go forward: the minute before', '2026-03-08T09:59:00Z', LA, 'Mar 8, 2026, 1:59 AM Pacific time');
is('…and the minute after', '2026-03-08T10:00:00Z', LA, 'Mar 8, 2026, 3:00 AM Pacific time');
is('the clocks go back: 1:30 the first time', '2026-11-01T08:30:00Z', LA, 'Nov 1, 2026, 1:30 AM Pacific Daylight time');
is('…and the second, an hour later', '2026-11-01T09:30:00Z', LA, 'Nov 1, 2026, 1:30 AM Pacific Standard time');
is('…and later that day, no doubt left', '2026-11-01T18:00:00Z', LA, 'Nov 1, 2026, 10:00 AM Pacific time');
ok('the day goes by the same clock as the words', signedOn('2026-12-22T00:12:00Z', LA) === '2026-12-21' && signedOn('2026-12-22T00:12:00Z', '') === '2026-12-21' && signedOn('2026-12-22T00:12:00Z', 'Etc/UTC') === '2026-12-22');
ok('no moment, no words', signedWords('', LA) === '' && signedWords('soon', LA) === '' && JSON.stringify(signedFacts({ signed_at: null }, LA)) === '{}');
ok('plain spaces only, so the PDF prints them', !/[^\x20-\x7e]/.test(signedWords('2026-12-22T00:12:00Z', LA)));

// ── the printed page and the PDF ──
const brand = { name: 'Bright Studio', accent: '#5b3fd6', accentDark: '#3b2a90' };
const K = { title: 'Service agreement', body: 'We agree.', status: 'signed', signer_name: 'Sam Lee', signer_email: 'a.long.address.for.sam.lee@corner-cafe.example', signed_at: '2026-12-22T00:12:00Z', countersigned_name: 'Alex Rivera', countersigned_title: 'Owner', countersigned_at: '2026-12-22T00:12:00Z', content_hash: 'ab'.repeat(32), signed_evidence: {} };
const W = 'Dec 21, 2026, 4:12 PM Pacific time', count = (s, x) => s.split(x).length - 1;
const latin = (b) => new TextDecoder('latin1').decode(b);
let h = renderContractDocument(K, brand, { tz: LA });
ok('printed page: both signatures and the certificate say the same', count(h, W) === 3 && !/\bUTC\b/.test(h.slice(h.indexOf('id="signatures"'))), count(h, W));
let pdf = latin(contractPdf(K, brand, { tz: LA }));
ok('PDF: the same three, whole, beside a long email', count(pdf, `(${W})`) === 2 && pdf.includes(`(Signed at: ${W})`) && pdf.includes('(Countersigned)'), pdf.match(/\([^)]*2026[^)]*\)/g));
h = renderContractDocument(K, brand, null);
ok('with no zone: Pacific by name, all three', count(h, W) === 3);

// ── signing one, end to end ──
const SITE = 'a0000000-0000-4000-8000-000000000001', DEAL = 'b0000000-0000-4000-8000-000000000001', CON = 'c0000000-0000-4000-8000-000000000001', CT = 'd0000000-0000-4000-8000-000000000001', CL = 'e0000000-0000-4000-8000-000000000001', CUST = 'e0000000-0000-4000-8000-000000000002', CSITE = 'a0000000-0000-4000-8000-000000000002';
const site = { id: SITE, client_id: CL, status: 'live', edition: 'agency' }, me = { kind: 'client', userId: 'f0000000-0000-4000-8000-000000000001', email: 'owner@studio.test', requestId: 't' };
const seed = (tz) => { mail.length = 0; db.reset({
  presence_sites: [site, { id: CSITE, client_id: CUST, status: 'live', edition: 'presence' }],
  clients: [{ id: CL, name: 'Bright Studio', email: 'owner@studio.test' }, { id: CUST, name: 'Corner Cafe', email: 'sam@corner-cafe.example' }],
  presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'owner@studio.test' }],
  // a second address, made later, in another zone: never the one that is read
  presence_locations: [{ id: 'l2', site_id: SITE, timezone: 'America/New_York', created_at: '2026-06-01T00:00:00Z' }, { id: 'l1', site_id: SITE, timezone: tz, created_at: '2026-01-01T00:00:00Z' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Bakery site', stage: 'contract', deleted_at: null, contact_id: CT, converted_client_id: CUST, converted_site_id: CSITE, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@corner-cafe.example', phone: '', company: 'Corner Cafe', deleted_at: null }],
  presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, title: 'Service agreement', body: 'We agree.', content_hash: 'ab'.repeat(32), status: 'sent', signed_at: null, signer_name: null, signer_email: null, countersigned_name: null, countersigned_title: null, countersigned_at: null, version: 1, terms_snapshot: null, sent_at: '2026-12-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z', deleted_at: null, first_viewed_at: null, withdrawn_at: null, withdrawn_why: null, proposal_id: null }],
  presence_proposals: [], presence_estimates: [], presence_invoices: [], presence_deal_events: [], presence_settings: [], presence_plan_notices: [], presence_sign_evidence: [], presence_recurring_invoices: [], presence_projects: [], presence_money_returns: [],
}); };
const J = async (r) => ({ status: r.status, body: await r.json() });
const tok = (t, id) => S.signSalesToken({ t, id, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 3600 }, S.linkSecret());
async function signAt(iso, tz) {
  restore(); restore = pinClock(iso, { ticking: true });
  seed(tz);
  const s = await J(await S.handleSalesContractSign(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ token: await tok('contract', CON), signer_name: 'Sam Lee', signer_email: 'sam@corner-cafe.example', presented_hash: 'ab'.repeat(32) }) }), CON, {}));
  const sent = [...mail];
  const get = (p) => new Request('https://fn.test' + p);
  const flow = (await J(await S.handleSalesPublicView(get('/v'), await tok('flow', DEAL), {}))).body.data;
  const own = (await J(await S.handleSalesPublicView(get('/v'), await tok('contract', CON), {}))).body.data;
  const again = await J(await S.handleSalesContractSign(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ token: await tok('contract', CON), signer_name: 'X' }) }), CON, {}));
  const deal = (await J(await S.handleSalesDeal(get('/d'), site, me, DEAL, {}))).body.data;
  const list = (await J(await handleDocumentsList(get('/l?today=2026-12-21'), site, {}))).body.data;
  const portal = (await J(await handleClientDocuments(get('/p'), { id: CSITE, client_id: CUST, status: 'live', edition: 'presence' }, { ...me, email: 'sam@corner-cafe.example' }, {}))).body.data;
  return { s, sent, flow, own, again, deal, list, portal, row: db.tables.presence_contracts[0] };
}
const every = (x) => ({ answer: x.s.body.data?.signed_words, 'signed again': x.again.body.data?.signed_words, 'the one-link page': x.flow?.contract?.signed_words, 'the agreement’s own page': x.own?.signed_words, 'the deal': x.deal?.contracts?.[0]?.signed_words, 'the customer’s page': x.portal?.documents?.[0]?.signed_words });
for (const [name, iso, tz, words, day] of [
  ['4:12 PM Pacific', '2026-12-22T00:12:00.000Z', LA, W, '2026-12-21'],
  ['11:58 PM Pacific', '2026-12-22T07:58:00.000Z', LA, 'Dec 21, 2026, 11:58 PM Pacific time', '2026-12-21'],
  ['no zone', '2026-12-22T00:12:00.000Z', '', W, '2026-12-21'],
]) {
  const x = await signAt(iso, tz);
  ok(`${name}: signed, and the moment is stored as it was`, x.s.status === 200 && String(x.row.signed_at).startsWith(iso.slice(0, 16)), [x.s, x.row.signed_at]);
  const e = every(x);
  ok(`${name}: every answer says ${words}`, Object.values(e).every((v) => v === words), e);
  const copy = x.sent.find((m) => /signed copy/i.test(m.subject)), told = x.sent.find((m) => /^Signed/.test(m.subject));
  ok(`${name}: the signed copy’s email says it`, String(copy?.html || '').includes(`Signed at: ${words}<br>`), x.sent.map((m) => m.subject));
  const bytes = copy?.attachments?.[0]?.content ? Uint8Array.from(atob(copy.attachments[0].content), (c) => c.charCodeAt(0)) : new Uint8Array();
  ok(`${name}: …and the PDF with it`, latin(bytes).includes(`(Signed at: ${words})`), latin(bytes).match(/\([^)]*Signed[^)]*\)/g));
  ok(`${name}: the studio’s own email too`, String(told?.html || '').includes(`<td>${words}</td>`), String(told?.html || '').slice(0, 900));
  ok(`${name}: the Documents page’s day agrees`, x.list?.items?.[0]?.signed_on === day && x.deal?.contracts?.[0]?.signed_on === day, x.list?.items?.[0]);
}

console.log(`\n════ WHEN IT WAS SIGNED: ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
