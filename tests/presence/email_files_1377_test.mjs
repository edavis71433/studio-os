// ── Builder item 1377: a file attached to an emailed answer is never lost without a word ──
//   deno run --allow-read --allow-env --allow-net tests/presence/email_files_1377_test.mjs
// A client answered "Here's our logo" with the logo attached. The words landed, the file didn't, and neither
// the conversation, the studio's alert nor the answer the client got said there was one. An email with only a
// photo landed as its subject, or not at all when it had none. Files still aren't kept; now everybody is told.
// Drives the real inbound webhook on the in-memory PostgREST. Made-up people and files only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2027-01-12T18:00:00Z', { ticking: true });

const results = [];
const ok = (n, c, note = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && note ? ' — ' + String(note).slice(0, 400) : ''}`); };

const SITE = '11111111-1111-4111-8111-111111111111', OWNER = '99999999-9999-4999-8999-999999999999', PROJECT = '55555555-5555-4555-8555-555555555555';
const CLIENT = '22222222-2222-4222-8222-222222222222', CONTACT = '33333333-3333-4333-8333-333333333333';
const DOMAIN = 'reply.example.com', SECRET = 'whsec_' + btoa('0123456789abcdef0123456789abcdef'), EMAIL_ID = '4ef9a417-02e9-4d39-ad75-9611e0fcc33c';
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('RESEND_INBOUND_DOMAIN', DOMAIN);
Deno.env.set('RESEND_INBOUND_SECRET', SECRET);
const db = installFakePostgrest({ unique: { presence_inbound_held: [{ cols: ['site_id', 'external_id'], where: (r) => r.external_id !== '' }], presence_plan_notices: [['client_id', 'kind', 'period']] } });

const J = { 'Content-Type': 'application/json' };
const inner = globalThis.fetch;
let sent = [], full = {};
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.resend.com/emails/receiving/')) return new Response(JSON.stringify(full), { status: 200, headers: J });
  if (u.includes('api.resend.com')) { sent.push(JSON.parse(String(init.body))); return new Response('{"id":"em_1"}', { status: 200, headers: J }); }
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: J });
  if (u.includes('/auth/v1/admin/users?')) return new Response('{"users":[]}', { status: 200, headers: J });
  return inner(url, init);
};
const { handleInboundEmail } = await import('../../supabase/functions/presence/routes/inbound_email.ts');

let seq = 0;
/** As the email service sends it: the notice names the files, the read of the whole message has the words. */
async function deliver({ from = 'Jane Larkspur <jane@larkspur.test>', subject = 'Re: Your proposal', text = '', files = [], onlyNotice = false, dmarc = 'pass' } = {}) {
  sent = []; seq++;
  const head = { from, to: [`${SITE}@${DOMAIN}`], subject, message_id: `<m-${seq}@mail.test>` };
  const attachments = files.map((f, i) => ({ id: `file-${i}`, content_type: 'image/png', content_disposition: 'attachment', ...(typeof f === 'string' ? { filename: f } : f) }));
  full = { id: EMAIL_ID, ...head, text, html: null, headers: {}, authentication: { dmarc }, attachments: onlyNotice ? [] : attachments };
  const payload = JSON.stringify({ type: 'email.received', data: { email_id: EMAIL_ID, ...head, attachments } });
  const id = `msg_evt_${seq}`, ts = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(SECRET.slice(6)), (c) => c.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${payload}`)))));
  const r = await handleInboundEmail(new Request('https://x.test/functions/v1/presence/email/inbound', { method: 'POST', body: payload, headers: { ...J, 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` } }));
  for (let i = 0; i < 40; i++) await new Promise((res) => setTimeout(res, 0));   // the alert goes beside the answer
  return r.status;
}
/** onProject: the client has a live project, so their email is a message on it; otherwise a request in the Inbox. */
const fresh = (onProject) => db.reset({
  presence_sites: [{ id: SITE, client_id: OWNER }],
  clients: [{ id: OWNER, name: 'Alder Studio', email: 'owner@alder.test', contact_email: null, contact_id: null, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }, { id: CLIENT, name: 'Larkspur Kitchen', email: 'jane@larkspur.test', contact_email: 'jane@larkspur.test', contact_id: null, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
  presence_service_links: [{ agency_site_id: SITE, customer_client_id: CLIENT, project_id: onProject ? PROJECT : null, status: 'active', created_at: '2026-01-01T00:00:00Z' }],
  presence_projects: onProject ? [{ id: PROJECT, site_id: SITE, name: 'Website', status: 'active', client_visible: true, deleted_at: null }] : [],
  presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Bob Shop', email: 'bob@shop.test', deleted_at: null, created_at: '2026-01-02T00:00:00Z' }],
  presence_identity: [{ site_id: SITE, business_name: 'Alder Studio', email: 'hello@alder.test' }], presence_settings: [],
  contacts: [], presence_inbound_held: [], presence_person_emails: [], presence_support_requests: [], presence_support_messages: [], presence_project_messages: [], presence_project_events: [], presence_plan_notices: [], suppressed_emails: [], email_outbox: [],
});
const message = () => db.tables.presence_project_messages.at(-1)?.body;
const request = () => db.tables.presence_support_requests.at(-1);
const bell = () => String(db.tables.presence_plan_notices.at(-1)?.body || '');
const to = (who) => sent.find((m) => [m.to].flat().includes(who));
const html = (m) => String(m?.html || '').replace(/<br>/g, '\n');
const KEPT = '1 file came with this email: logo.png. It wasn’t kept.';

// ═══ 1. words and a file ═══
fresh(true);
ok('"Here’s our logo" with the logo attached is taken', (await deliver({ text: 'Here’s our logo', files: ['logo.png'] })) === 200);
ok('the conversation says a file came, its name, and that it wasn’t kept', message() === `Here’s our logo\n\n${KEPT}`, message());
ok('the bell says so too, and what to do', bell().includes(`${KEPT} Ask for it on their project.`) && bell().includes('Here’s our logo'), bell());
ok('…and so does the email to the studio', html(to('hello@alder.test')).includes(`${KEPT} Ask for it on their project.`), JSON.stringify(sent.map((m) => [m.to, m.html?.slice(0, 200)])));
ok('nothing is emailed to the client because of it', !to('jane@larkspur.test') && sent.length === 1, JSON.stringify(sent.map((m) => m.to)));

fresh(true);
await deliver({ text: 'Here’s our logo', files: ['logo.png'], onlyNotice: true });
ok('only the notice names the file: still said', message() === `Here’s our logo\n\n${KEPT}`, message());

fresh(true);
await deliver({ text: 'Here’s our logo\n\nOn Mon, Jan 11, 2027 at 9:00 AM Alder Studio <hello@alder.test> wrote:\n> Hi Jane,\n> could you send your logo?', files: ['logo.png'] });
ok('the earlier email stays last, so the page still folds it', message() === `Here’s our logo\n\n${KEPT}\n\nOn Mon, Jan 11, 2027 at 9:00 AM Alder Studio <hello@alder.test> wrote:\n> Hi Jane,\n> could you send your logo?`, message());
ok('…and the bell quotes only the new words and the file', !bell().includes('could you send'), bell());

fresh(true);
await deliver({ text: 'The opening hours on the home page are a little out of date. '.repeat(30), files: ['hours.pdf'] });
ok('a long email: the bell names the file before it is cut short', bell().includes('1 file came with this email: hours.pdf. It wasn’t kept.'), bell());
ok('…and so does the email to the studio', html(to('hello@alder.test')).includes('hours.pdf'));

// ═══ 2. only a photo ═══
fresh(true);
await deliver({ files: [{ filename: 'IMG_0420.jpeg', content_type: 'image/jpeg', content_disposition: 'inline', content_id: 'a1' }] });
ok('an email with only a photo says so, not "Re: Your proposal"', message() === '1 file came with this email: IMG_0420.jpeg. It wasn’t kept.', message());
fresh(true);
await deliver({ text: 'On Mon, Jan 11, 2027 at 9:00 AM Alder Studio <hello@alder.test> wrote:\n> Hi Jane', files: ['logo.png'] });
ok('only a photo over the earlier email: the file first, then what was quoted', String(message()).startsWith(`${KEPT}\n\nOn Mon, Jan 11`), message());
ok('…and the bell doesn’t quote the studio’s own words back', !bell().includes('Hi Jane'), bell());
fresh(true);
await deliver({ subject: 'Our logo', files: ['logo.png'] });
ok('a subject that says something of its own is kept', message() === `Our logo\n\n${KEPT}`, message());
fresh(true);
await deliver({ subject: '', files: [{ content_type: 'image/jpeg' }] });
ok('no words and no subject: it lands all the same', message() === '1 file came with this email: a picture. It wasn’t kept.', message());

// ═══ 3. a request in the Inbox, and the answer the client gets ═══
fresh(false);
await deliver({ subject: 'Our new menu', text: 'Here it is', files: ['menu.pdf', 'photo & "logo".png'] });
ok('a new request names both files', request()?.body === 'Here it is\n\n2 files came with this email: menu.pdf and photo & "logo".png. They weren’t kept.', request()?.body);
ok('…the bell asks for them without naming a project that isn’t there', bell().includes('Ask them to send them another way.') && !bell().includes('project'), bell());
const answer = html(to('jane@larkspur.test'));
ok('the answer the client gets says the files didn’t come, and what to do', answer.includes('We can’t keep files sent by email, so this didn’t reach us: menu.pdf and photo &#38; &#34;logo&#34;.png. Reply here and we’ll tell you where to send them.') && !answer.includes('Nothing more is needed'), answer.slice(0, 600));
await deliver({ subject: 'Re: Our new menu', text: 'And one more', files: ['drinks.pdf'] });
ok('a later email in the same conversation says it there', db.tables.presence_support_messages.at(-1)?.body === 'And one more\n\n1 file came with this email: drinks.pdf. It wasn’t kept.', JSON.stringify(db.tables.presence_support_messages));

// ═══ 4. "Didn't land" ═══
fresh(false);
await deliver({ from: 'Bob Shop <bob.home@mail.test>', text: 'Our logo is here', files: ['logo.png'] });
const held = db.tables.presence_inbound_held.at(-1);
ok('an email kept in "Didn’t land" says a file came with it', held?.body === `Our logo is here\n\n${KEPT}`, held?.body);
ok('…and nobody is emailed about it', sent.length === 0);

// ═══ 5. emails without a file, and a mail program's own parts ═══
fresh(false);
await deliver({ subject: 'Hours', text: 'We open at nine' });
ok('an email without a file reads as before', request()?.body === 'We open at nine' && html(to('jane@larkspur.test')).includes('Nothing more is needed right now'), request()?.body);
fresh(true);
await deliver({ text: 'Looks good', files: [{ filename: 'image001.png', content_disposition: 'inline', content_id: 'x1', size: 6000 }, { filename: 'smime.p7s', content_type: 'application/pkcs7-signature' }] });
ok('the logo under a name in Outlook, and a digital signature, aren’t called files', message() === 'Looks good', message());
fresh(true);
await deliver({ text: 'See below', files: [{ filename: 'image001.png', content_disposition: 'inline', content_id: 'x1', size: 240_000 }] });
ok('…but a big picture pasted into the email is', message() === 'See below\n\n1 file came with this email: image001.png. It wasn’t kept.', message());
fresh(true);
await deliver({ text: 'All of them', files: ['a.png', 'b.png', 'c.png', 'd.png', 'e.png', 'f.png'] });
ok('many files are counted and the first few named', message() === 'All of them\n\n6 files came with this email: a.png, b.png, c.png and 3 more. They weren’t kept.', message());

const good = results.filter(Boolean).length;
console.log(`\n════ FILES ON AN EMAIL (1377): ${good}/${results.length} ${good === results.length ? 'PASSED' : 'FAILED'} ════`);
if (good !== results.length) Deno.exit(1);
