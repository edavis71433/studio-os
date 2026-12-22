// ── Sales item 391: one customer's file never goes to another without a plain yes ──
//   deno run --allow-read --allow-env --allow-net tests/presence/record_email_files_391_test.mjs
// "From Files" in the Email box listed every customer's files by name only, and the send took any of
// them. Now the box is told whose each file is (theirs first), and the send refuses another customer's
// file until the person says yes to that file. Made-up people only.
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const SITE = '11111111-1111-4111-8111-111111111111', OTHER_SITE = '11111111-1111-4111-8111-222222222222';
const CORNER = '44444444-4444-4444-8444-000000000001', ELM = '44444444-4444-4444-8444-000000000002';
const SAM = '33333333-3333-4333-8333-000000000001', DANA = '33333333-3333-4333-8333-000000000002', NEW = '33333333-3333-4333-8333-000000000003';
const D_CORNER = 'dddddddd-0000-4000-8000-000000000001', D_CORNER2 = 'dddddddd-0000-4000-8000-000000000002', D_ELM = 'dddddddd-0000-4000-8000-000000000003', D_NEW = 'dddddddd-0000-4000-8000-000000000004';
const P_CORNER = 'eeeeeeee-0000-4000-8000-000000000001', P_ELM = 'eeeeeeee-0000-4000-8000-000000000002', P_ELM_NOLINK = 'eeeeeeee-0000-4000-8000-000000000003';
const f = (n) => `f1111111-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const F = { mock: f(1), logins: f(2), price: f(3), elmMock: f(4), both: f(5), loginsUnlisted: f(6), receipt: f(7), edited: f(8), nolink: f(9), cornerReceipt: f(10), priv: f(11), elsewhere: f(12) };
Deno.env.set('RESEND_KEY', 'test-resend-key');
const db = installFakePostgrest({});
const inner = globalThis.fetch;
const mails = [];
let breakRead = '';
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.resend.com')) { mails.push(init.body ? JSON.parse(String(init.body)) : null); return new Response(JSON.stringify({ id: 'em_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (breakRead && u.includes(`/rest/v1/${breakRead}?`)) return new Response('{"message":"upstream"}', { status: 503, headers: { 'Content-Type': 'application/json' } });
  return inner(url, init);
};
const RE = await import('../../supabase/functions/presence/routes/record_email.ts');

const at = (n) => `2026-12-${String(n).padStart(2, '0')}T12:00:00Z`;
const media = (id, title, day, over = {}) => ({ id, site_id: SITE, storage_path: `media/site/${id}.png`, alt_text: title, mime: 'image/png', bytes: 2048, metadata: { title }, deleted_at: null, client_private: false, created_at: at(day), ...over });
const deal = (id, title, contact, client) => ({ id, site_id: SITE, title, contact_id: contact, converted_client_id: client, deleted_at: null, updated_at: at(1) });
const file = (id, project, m, day = 2) => ({ id: `aaaaaaaa-0000-4000-8000-0000000000${String(id).padStart(2, '0')}`, site_id: SITE, project_id: project, media_id: m, title: '', deleted_at: null, created_at: at(day) });
const cost = (id, over) => ({ id: `bbbbbbbb-0000-4000-8000-0000000000${id}`, site_id: SITE, deal_id: null, customer_client_id: null, label: 'Stock photo', amount_cents: 1800, spent_on: '2026-12-01', receipt_media_id: null, deleted_at: null, created_at: at(1), ...over });
const world = () => ({
  presence_sites: [{ id: SITE, client_id: null }],
  clients: [{ id: CORNER, name: 'Sam Lee', email: 'sam@corner.test', contact_email: null }, { id: ELM, name: 'Dana Ortiz', email: 'dana@elm.test', contact_email: null }],
  presence_contacts: [
    // the live account's shape: a customer's person is known through the won deal, not through client_id
    { id: SAM, site_id: SITE, name: 'Sam Lee', email: 'sam@corner.test', company: 'Corner Café', client_id: null, deleted_at: null, updated_at: at(1) },
    { id: DANA, site_id: SITE, name: 'Dana Ortiz', email: 'dana@elm.test', company: 'Elm Dental', client_id: ELM, deleted_at: null, updated_at: at(1) },
    { id: NEW, site_id: SITE, name: 'Pat Kim', email: 'pat@new.test', company: 'New Shop', client_id: null, deleted_at: null, updated_at: at(1) },
  ],
  presence_deals: [deal(D_CORNER, 'Website', SAM, CORNER), deal(D_CORNER2, 'A second job, not started', SAM, null), deal(D_ELM, 'Website', DANA, ELM), deal(D_NEW, 'New shop', NEW, null)],
  presence_projects: [
    { id: P_CORNER, site_id: SITE, client_id: CORNER, deal_id: D_CORNER, name: 'Corner', deleted_at: null },
    { id: P_ELM, site_id: SITE, client_id: ELM, deal_id: D_ELM, name: 'Elm', deleted_at: null },
    { id: P_ELM_NOLINK, site_id: SITE, client_id: ELM, deal_id: null, name: 'Elm again', deleted_at: null },
  ],
  presence_service_links: [
    { agency_site_id: SITE, project_id: P_CORNER, customer_client_id: CORNER, customer_site_id: null, status: 'active', created_at: at(1) },
    { agency_site_id: SITE, project_id: P_ELM, customer_client_id: ELM, customer_site_id: null, status: 'ended', created_at: at(1) },
  ],
  presence_media: [
    media(F.mock, 'Corner home page', 1), media(F.logins, 'Our logins', 9, { metadata: { title: 'Our logins', client_upload: true, upload_customer: ELM, upload_project: P_ELM } }),
    media(F.price, 'Price list', 8), media(F.elmMock, 'Elm home page', 7), media(F.both, 'Care guide', 6),
    // the record step never finished, or the customer took the file off their project: only the stamp says whose
    media(F.loginsUnlisted, 'More logins', 5, { metadata: { title: 'More logins', client_upload: true, upload_customer: ELM, upload_project: P_ELM } }),
    media(F.receipt, 'Receipt for Elm', 4), media(F.edited, 'Our logins (edited)', 3, { metadata: { title: 'Our logins (edited)', edited_from: F.logins } }),
    media(F.nolink, 'Elm flyer', 2), media(F.cornerReceipt, 'Receipt for Corner', 2), media(F.priv, 'Private to Elm', 2, { client_private: true }),
    media(F.elsewhere, 'Not this studio’s', 2, { site_id: OTHER_SITE }),
  ],
  presence_deliverables: [file(1, P_CORNER, F.mock), file(2, P_ELM, F.logins), file(3, P_ELM, F.elmMock), file(4, P_ELM, F.both, 2), file(5, P_CORNER, F.both, 3), file(6, P_ELM_NOLINK, F.nolink)],
  presence_customer_costs: [cost('01', { customer_client_id: ELM, receipt_media_id: F.receipt }), cost('02', { deal_id: D_CORNER, receipt_media_id: F.cornerReceipt })],
  presence_sent_emails: [], presence_deal_events: [], presence_person_events: [], suppressed_emails: [],
  presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }], presence_settings: [],
});
const site = { id: SITE, client_id: null };
const owner = { kind: 'client', userId: 'aaaaaaaa-0000-4000-8000-0000000000ff', email: 'owner@studio.test', requestId: 't' };
const out = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const list = async (q) => (await out(await RE.handleRecordEmailInfo(new Request(`https://fn.test/functions/v1/presence/sales/email?${q}&files=1`), site, {})));
let n = 0;
const send = async (b) => out(await RE.handleRecordEmail(new Request('https://fn.test/functions/v1/presence/sales/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: `Your file ${++n}`, body: 'Here it is.', ...b }) }), site, owner, {}));

// ═══ 1. the list says whose each file is ═══
db.reset(world());
{
  const r = await list(`client_id=${CORNER}`);
  const files = r.body?.data?.files || [], by = Object.fromEntries(files.map((x) => [x.id, x]));
  ok('theirs come first, then the studio’s own, then the other customers’', files.length > 0 && files.map((x) => x.whose).filter((w, i, all) => w !== all[i - 1]).join() === 'theirs,studio,other', files.map((x) => `${x.name}:${x.whose}`).join(' | '));
  ok('a file made for them is theirs', by[F.mock]?.whose === 'theirs');
  ok('the studio’s own file belongs to nobody, and names nobody', by[F.price]?.whose === 'studio' && !by[F.price].customer, JSON.stringify(by[F.price]));
  ok('a file another customer sent names them, by their business', by[F.logins]?.whose === 'other' && by[F.logins].customer === 'Elm Dental', JSON.stringify(by[F.logins]));
  ok('…also one made for them, though that work has ended', by[F.elmMock]?.customer === 'Elm Dental', JSON.stringify(by[F.elmMock]));
  ok('…one they sent that is on no project', by[F.loginsUnlisted]?.customer === 'Elm Dental', JSON.stringify(by[F.loginsUnlisted]));
  ok('…one on a project whose link was never made', by[F.nolink]?.customer === 'Elm Dental', JSON.stringify(by[F.nolink]));
  ok('…the receipt of a cost paid for them', by[F.receipt]?.customer === 'Elm Dental', JSON.stringify(by[F.receipt]));
  ok('…and an edited copy of their picture', by[F.edited]?.customer === 'Elm Dental', JSON.stringify(by[F.edited]));
  ok('a file both customers have is theirs', by[F.both]?.whose === 'theirs', JSON.stringify(by[F.both]));
  ok('the receipt of a cost on their own deal is theirs', by[F.cornerReceipt]?.whose === 'theirs', JSON.stringify(by[F.cornerReceipt]));
  ok('a private file and another studio’s are never listed', !by[F.priv] && !by[F.elsewhere]);
  ok('each says its size', by[F.mock]?.bytes === 2048);
  const viaPerson = (await list(`contact_id=${SAM}`)).body?.data?.files || [];
  ok('written to as a person, the customer they are is known through their won deal', viaPerson.find((x) => x.id === F.mock)?.whose === 'theirs');
  const viaSecond = (await list(`deal_id=${D_CORNER2}`)).body?.data?.files || [];
  ok('…and on their second job, not started yet', viaSecond.find((x) => x.id === F.mock)?.whose === 'theirs');
  const stranger = (await list(`deal_id=${D_NEW}`)).body?.data?.files || [];
  ok('somebody who is no customer yet has none of their own', stranger.length > 0 && !stranger.some((x) => x.whose === 'theirs') && stranger.find((x) => x.id === F.mock)?.customer === 'Corner Café', JSON.stringify(stranger.slice(0, 3)));
  const plain = (await out(await RE.handleRecordEmailInfo(new Request(`https://fn.test/functions/v1/presence/sales/email?client_id=${CORNER}`), site, {}))).body?.data;
  ok('opening the box reads no files', plain && plain.files === undefined && plain.to?.email === 'sam@corner.test');
}

// a full library is read in one go, and says the same
db.reset(world());
{
  for (let i = 100; i < 230; i++) db.tables.presence_media.push(media(`f1111111-0000-4000-8000-000000000${i}`, `Photo ${i}`, 1));
  const files = (await list(`client_id=${CORNER}`)).body?.data?.files || [], by = Object.fromEntries(files.map((x) => [x.id, x]));
  ok('with 140 files: all listed, and each still says whose it is', files.length === 140 && by[F.mock]?.whose === 'theirs' && by[F.cornerReceipt]?.whose === 'theirs' && ['logins', 'elmMock', 'loginsUnlisted', 'nolink', 'receipt', 'edited'].every((k) => by[F[k]]?.customer === 'Elm Dental') && files.filter((x) => x.whose === 'studio').length === 131, `${files.length} ${JSON.stringify(files.filter((x) => x.whose !== 'studio').map((x) => [x.name, x.whose, x.customer]))}`);
}

// ═══ 2. the send refuses another customer's file until the person says yes to it ═══
db.reset(world());
{
  let r = await send({ client_id: CORNER, files: [F.mock, F.price] });
  ok('their own file and the studio’s go without a question', r.status === 200 && r.body?.data?.sent === true && mails.length === 1, JSON.stringify(r.body));
  r = await send({ client_id: CORNER, files: [F.price, F.logins] });
  ok('another customer’s file is refused, and nothing goes', r.status === 409 && r.body?.error === 'other_customer_file' && mails.length === 1 && db.tables.presence_sent_emails.length === 1, JSON.stringify(r.body));
  ok('…naming that file and whose it is, and only that one', r.body?.files?.length === 1 && r.body.files[0].id === F.logins && r.body.files[0].name === 'Our logins' && r.body.files[0].customer === 'Elm Dental' && /Our logins/.test(r.body.message) && /Elm Dental/.test(r.body.message), JSON.stringify(r.body));
  r = await send({ client_id: CORNER, files: [F.logins, F.elmMock], other_files_ok: [F.logins] });
  ok('a yes covers the file it was said to, not the next one', r.status === 409 && r.body?.files?.length === 1 && r.body.files[0].id === F.elmMock && mails.length === 1, JSON.stringify(r.body));
  r = await send({ client_id: CORNER, files: [F.logins], other_files_ok: true });
  ok('a yes to nothing in particular is no yes', r.status === 409 && mails.length === 1, JSON.stringify(r.body));
  const again = { client_id: CORNER, subject: 'The same words', files: [F.logins] };
  await send(again); r = await send({ ...again, other_files_ok: [F.logins] });
  ok('with the yes it goes, once', r.status === 200 && r.body?.data?.sent === true && !r.body.data.again && mails.length === 2, JSON.stringify(r.body));
  for (const k of ['loginsUnlisted', 'receipt', 'edited', 'nolink']) { const x = await send({ client_id: CORNER, files: [F[k]] }); ok(`refused too: ${k}`, x.status === 409 && x.body?.error === 'other_customer_file', JSON.stringify(x.body)); }
  r = await send({ contact_id: DANA, files: [F.logins, F.receipt, F.edited] });
  ok('the customer they belong to gets them without a question', r.status === 200, JSON.stringify(r.body));
}
// somebody saved a second time, with the customer's own address, is still that customer
db.reset(world());
{
  db.tables.presence_contacts.push({ id: '33333333-3333-4333-8333-000000000009', site_id: SITE, name: 'Sam L', email: 'Sam@Corner.test', company: '', client_id: null, deleted_at: null, updated_at: at(1) });
  const before = mails.length, r = await send({ contact_id: '33333333-3333-4333-8333-000000000009', files: [F.mock] });
  ok('the customer’s own address is the customer', r.status === 200 && mails.length === before + 1, JSON.stringify(r.body));
}

// ═══ 3. when it can't tell whose a file is, nothing goes ═══
for (const t of ['presence_deliverables', 'presence_service_links', 'presence_customer_costs', 'presence_projects']) {
  db.reset(world()); breakRead = t;
  const before = mails.length, r = await send({ contact_id: NEW, files: [F.elmMock] });
  breakRead = '';
  ok(`${t} can’t be read: refused, nothing sent, and it says to try again`, r.status === 503 && mails.length === before && /nothing went out/i.test(r.body?.message || '') && /again/.test(r.body.message), `${r.status} ${JSON.stringify(r.body)}`);
}

console.log(`\n════ SALES 391 (whose file is it): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
