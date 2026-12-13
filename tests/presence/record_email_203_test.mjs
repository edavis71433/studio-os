// ── Sales item 203: an email from a record carries files, says when it was opened, and fills in names ──
//   deno run --allow-read --allow-env --allow-net tests/presence/record_email_203_test.mjs
// Email from a record couldn't carry a file, never said it was opened, and saved replies had no
// "{first name}". Now: files from Files (or the computer, through Files) go as links the email carries;
// with "Tell me when it's opened" ticked (off by default), the open counter updates use stamps when it
// was first opened, and the record's line says so; and {first name} and {business} in a saved reply are
// filled in for the person. Made-up people only.
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

const SITE = '11111111-1111-4111-8111-111111111111', OTHER = '11111111-1111-4111-8111-222222222222';
const DEAL = 'dddddddd-0000-4000-8000-000000000001', CONTACT = '33333333-3333-4333-8333-333333333333';
const F1 = 'f1111111-0000-4000-8000-000000000001', F2 = 'f1111111-0000-4000-8000-000000000002', F_OTHER = 'f1111111-0000-4000-8000-000000000003', F_GONE = 'f1111111-0000-4000-8000-000000000004';
Deno.env.set('RESEND_KEY', 'test-resend-key');
const db = installFakePostgrest({});
const inner = globalThis.fetch;
const mails = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.resend.com')) { mails.push(init.body ? JSON.parse(String(init.body)) : null); return new Response(JSON.stringify({ id: 'em_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.includes('/storage/v1/object/sign/')) return new Response(JSON.stringify({ signedURL: '/object/sign/media/doc.pdf?token=t' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  return inner(url, init);
};
const RE = await import('../../supabase/functions/presence/routes/record_email.ts');
const RF = await import('../../supabase/functions/presence/lib/record_files.ts');
const EE = await import('../../supabase/functions/presence/lib/email_engagement.ts');
const ACT = await import('../../supabase/functions/presence/crm/activity.ts');

const world = () => ({
  presence_sites: [{ id: SITE, client_id: null }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'New website', contact_id: CONTACT, converted_client_id: null, deleted_at: null }],
  presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Sam Lee', email: 'sam@corner.test', company: 'Corner Café', client_id: null, deleted_at: null }],
  presence_media: [
    { id: F1, site_id: SITE, storage_path: 'media/site/quote.pdf', alt_text: 'Quote', mime: 'application/pdf', bytes: 245760, metadata: { title: 'Quote for Corner Café' }, deleted_at: null, client_private: false },
    { id: F2, site_id: SITE, storage_path: 'media/site/mock.png', alt_text: 'Mockup', mime: 'image/png', bytes: 1258291, metadata: { title: 'Home page mockup' }, deleted_at: null, client_private: false },
    { id: F_OTHER, site_id: OTHER, storage_path: 'media/other/x.pdf', alt_text: 'X', mime: 'application/pdf', bytes: 100, metadata: {}, deleted_at: null },
    { id: F_GONE, site_id: SITE, storage_path: 'media/site/old.pdf', alt_text: 'Old', mime: 'application/pdf', bytes: 100, metadata: {}, deleted_at: '2026-12-01T00:00:00Z' },
  ],
  presence_sent_emails: [], presence_deal_events: [], presence_person_events: [], suppressed_emails: [],
  presence_identity: [{ site_id: SITE, business_name: 'Bright Studio', email: 'hello@studio.test' }], presence_settings: [],
});
const site = { id: SITE, client_id: null };
const owner = { kind: 'client', userId: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@studio.test', requestId: 't' };
const post = (b) => new Request('https://fn.test/functions/v1/presence/sales/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const out = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });

// ═══ 1. files, as links the email carries ═══
db.reset(world());
{
  const info = await out(await RE.handleRecordEmailInfo(new Request(`https://fn.test/functions/v1/presence/sales/email?deal_id=${DEAL}`), site, {}));
  ok('the Email box learns the business name ({business}) and how many files it may carry', info.body?.data?.business === 'Corner Café' && info.body.data.files_max === 5, JSON.stringify(info.body));
  ok('…and that this server honours "Tell me when it’s opened"', info.body?.data?.track_opens === true, JSON.stringify(info.body));
  const r = await out(await RE.handleRecordEmail(post({ deal_id: DEAL, subject: 'Your quote', body: 'Here it is.', files: [F1, F2], track: true }), site, owner, {}));
  ok('an email with two files from Files goes', r.status === 200 && r.body?.data?.sent === true && r.body.data.files.length === 2, JSON.stringify(r.body));
  const html = String(mails[mails.length - 1]?.html || '');
  const links = [...html.matchAll(/href="(https:\/\/[^"]+\/email\/file\/([0-9a-f-]{36})\.(\d)\.([A-Za-z0-9_-]+))"/g)];
  ok('…carrying each file as a link, by its name and size', links.length === 2 && html.includes('Quote for Corner Café') && html.includes('240 KB') && html.includes('Home page mockup') && html.includes('1.2 MB'), html.slice(-600));
  ok('…and, ticked, the open counter updates use', /\/email\/open\/[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}\.gif/.test(html));
  const row = db.tables.presence_sent_emails[0];
  ok('one row keeps it: to whom, the subject, its files, when it went', row && row.to_email === 'sam@corner.test' && row.subject === 'Your quote' && row.files.length === 2 && !!row.sent_at && row.deal_id === DEAL, JSON.stringify(row));
  const ev = db.tables.presence_deal_events[0];
  ok('the deal’s line points at that row', ev && ev.detail.sent_id === row.id && ev.detail.files.length === 2);
  // the links open the file while it is in Files
  const [, , sid, n, sig] = links[0];
  const res = await RF.handleEmailFile(sid, Number(n), sig);
  ok('a file’s link opens it (a ten-minute link)', res.status === 302 && /\/storage\/v1\/object\/sign\/media\/doc\.pdf/.test(res.headers.get('Location') || ''), `${res.status} ${res.headers.get('Location')}`);
  ok('a link with the wrong signature opens nothing', (await RF.handleEmailFile(sid, Number(n), sig.slice(0, -2) + 'xx')).status === 404);
  ok('…nor the other file’s number with this signature', (await RF.handleEmailFile(sid, Number(n) === 0 ? 1 : 0, sig)).status === 404);
  db.tables.presence_media.find((m) => m.id === F1).deleted_at = '2026-12-12T00:00:00Z';
  const gone = await RF.handleEmailFile(sid, Number(n), sig);
  ok('a file deleted from Files since shows a page saying so', gone.status === 404 && /isn’t there any more/.test(await gone.text()));
  db.tables.presence_media.find((m) => m.id === F1).deleted_at = null;
}
{
  const sentBefore = mails.length;
  const other = await out(await RE.handleRecordEmail(post({ deal_id: DEAL, subject: 'S', body: 'B', files: [F_OTHER] }), site, owner, {}));
  ok('a file from another site is refused, and nothing goes', other.status === 422 && mails.length === sentBefore);
  const gone = await out(await RE.handleRecordEmail(post({ deal_id: DEAL, subject: 'S', body: 'B', files: [F_GONE] }), site, owner, {}));
  ok('a deleted file is refused', gone.status === 422);
  const many = await out(await RE.handleRecordEmail(post({ deal_id: DEAL, subject: 'S', body: 'B', files: [F1, F2, F1, F2, F1, F2].map((x, i) => i < 2 ? x : `f1111111-0000-4000-8000-00000000010${i}`) }), site, owner, {}));
  ok('more than five is refused', many.status === 422);
  // "Tell me when it's opened" is off unless ticked: no open image, and a plain email keeps no row
  const rowsBefore = db.tables.presence_sent_emails.length;
  const filed = await out(await RE.handleRecordEmail(post({ deal_id: DEAL, subject: 'Your file', body: 'Here.', files: [F1] }), site, owner, {}));
  const filedHtml = String(mails[mails.length - 1]?.html || '');
  ok('not ticked: an email with a file carries its link and no open image', filed.status === 200 && /\/email\/file\//.test(filedHtml) && !/\/email\/open\//.test(filedHtml) && db.tables.presence_sent_emails.length === rowsBefore + 1, filedHtml.slice(-400));
  const plain = await out(await RE.handleRecordEmail(post({ contact_id: CONTACT, subject: 'Hello', body: 'Just checking in.' }), site, owner, {}));
  const plainHtml = String(mails[mails.length - 1]?.html || '');
  const pe = db.tables.presence_person_events[0];
  ok('not ticked, no files: no open image and no row, and the person’s line is plain', plain.status === 200 && !/\/email\/open\//.test(plainHtml) && db.tables.presence_sent_emails.length === rowsBefore + 1 && pe && !pe.sent_id, JSON.stringify(pe));
  const tracked = await out(await RE.handleRecordEmail(post({ contact_id: CONTACT, subject: 'Hello again', body: 'One more thing.', track: true }), site, owner, {}));
  const trackedHtml = String(mails[mails.length - 1]?.html || '');
  const pe2 = db.tables.presence_person_events[1];
  ok('ticked, no files: the open image, and the person’s line points at its row', tracked.status === 200 && /\/email\/open\//.test(trackedHtml) && pe2 && pe2.sent_id && db.tables.presence_sent_emails.some((x) => x.id === pe2.sent_id), JSON.stringify(pe2));
}
// item 549: a file's link names the server by its public address, so links already sent survive a move
{
  Deno.env.set('PUBLIC_API_BASE', 'https://api.studio.example.com');
  const u = await RF.recordFileUrl(DEAL, 0);
  Deno.env.delete('PUBLIC_API_BASE');
  ok('a file’s link starts with the public address (builder item 549)', u.startsWith('https://api.studio.example.com/functions/v1/presence/email/file/'), u);
}

// ═══ 2. the opened mark ═══
{
  const row = db.tables.presence_sent_emails[0];
  const url = await EE.openPixelUrl(row.id);
  const m = /\/email\/open\/([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})\.gif$/.exec(url);
  const px = await EE.handleEmailOpen(m[1], m[2]);
  ok('opening the email stamps when it was first opened', px.status === 200 && !!db.tables.presence_sent_emails.find((x) => x.id === row.id).opened_at);
  const first = db.tables.presence_sent_emails.find((x) => x.id === row.id).opened_at;
  await EE.handleEmailOpen(m[1], m[2]);
  ok('…only the first time', db.tables.presence_sent_emails.find((x) => x.id === row.id).opened_at === first);
  const items = [{ id: 'e1', kind: 'activity', activity_kind: 'email', via: 'app', subject: 'Your quote', body: '', created_at: '2026-12-12T20:00:00Z', actor: 'owner@studio.test', sent_id: row.id }];
  await RF.withSentEmails(SITE, items);
  const line = ACT.mapConversationItem(items[0], 'owner@studio.test');
  ok('the record’s line says it was opened, and how many files it carried', /^Email · 2 files · Opened /.test(line.meta), line.meta);
  ok('one not opened yet says Email, as before', ACT.sentEmailMeta({}) === 'Email');
}

// ═══ 3. {first name} and {business} ═══
{
  globalThis.window = globalThis;
  globalThis.document = { addEventListener() {}, readyState: 'complete', createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), head: { appendChild() {} }, body: { appendChild() {} }, querySelector: () => null };
  globalThis.localStorage = { getItem: () => null, setItem() {} }; globalThis.sessionStorage = globalThis.localStorage; globalThis.location = { search: '', pathname: '/' };
  await import('../../shell-kit.js');
  const f = globalThis.ddsFillIn;
  ok('{first name} and {business} are filled in', f('Hi {first name}, thanks for choosing {business}.', { name: 'Sam Lee', business: 'Corner Café' }) === 'Hi Sam, thanks for choosing Corner Café.');
  ok('with no name: "Hi {first name}," reads "Hi,", and one starting a line goes with its comma', f('Hi {first name},\n\n{first name}, your site is ready.', {}) === 'Hi,\n\nYour site is ready.');
  ok('with no business it reads "your business"; spelled any case', f('Welcome to {Business}, {FIRST NAME}!', { name: 'Ana Ruiz' }) === 'Welcome to your business, Ana!');
  ok('nothing else in the words changes', f('Wait ... what? {notaname}', { name: 'Sam' }) === 'Wait ... what? {notaname}');
  // review of PR 690: a business's name or an address is never a first name
  ok('a business’s name is no first name: "Hi,"', f('Hi {first name}, welcome.', { name: 'Corner Café' }) === 'Hi, welcome.');
  ok('…nor an address', f('Hi {first name}, welcome.', { name: 'sam@corner.test' }) === 'Hi, welcome.');
  ok('the server’s first name decides, even an empty one', f('Hi {first name},', { first: '', name: 'Corner Bistro' }) === 'Hi,' && f('Hi {first name},', { first: 'Jordan', name: 'Corner Bistro' }) === 'Hi Jordan,');
}

// ═══ 4. whose first name the Email box is given (review of PR 690: a customer row said "Hi Corner,") ═══
{
  const CUST = '44444444-4444-4444-8444-444444444444', PERSON = '33333333-3333-4333-8333-555555555555';
  const info = async (q) => (await out(await RE.handleRecordEmailInfo(new Request(`https://fn.test/functions/v1/presence/sales/email?${q}`), site, {}))).body?.data || {};
  const customers = { ...world(), clients: [{ id: CUST, name: 'Corner Bistro', email: 'hello@cornerbistro.test', contact_email: null }],
    presence_service_links: [{ agency_site_id: SITE, customer_client_id: CUST, customer_site_id: null, project_id: null, status: 'active', created_at: '2026-01-01T00:00:00Z' }] };
  db.reset(customers);
  const none = await info(`client_id=${CUST}`);
  ok('a customer with no person on file: no first name, so "Hi,"', none.first_name === '' && none.business === 'Corner Bistro', JSON.stringify(none));
  db.reset({ ...customers, presence_contacts: [...customers.presence_contacts, { id: PERSON, site_id: SITE, name: 'Jordan Ellis', email: 'jordan@cornerbistro.test', company: 'Corner Bistro', client_id: CUST, deleted_at: null, updated_at: '2026-01-01T00:00:00Z' }] });
  const named = await info(`client_id=${CUST}`);
  ok('a customer with their person on file: that person’s first name', named.first_name === 'Jordan' && named.business === 'Corner Bistro', JSON.stringify(named));
  db.reset(world());
  const contact = await info(`contact_id=${CONTACT}`);
  ok('a person on the list: their own first name', contact.first_name === 'Sam' && contact.business === 'Corner Café', JSON.stringify(contact));
}

console.log(`\n════ SALES 203 (record email: files, opened, fill-ins): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
