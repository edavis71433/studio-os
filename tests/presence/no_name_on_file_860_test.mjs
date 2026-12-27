// ── A business with no name in its Business details is never called "Studio OS" (builder item 860) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/no_name_on_file_860_test.mjs
// The whole walk on a fake database, through the real routes: a visitor joins the list on a website, reads the email, opens
// its page, presses "Yes, add me", and gets the welcome; another sends a message and gets the automatic reply; a client is
// sent an estimate. The pages already used the name on the business's account (items 179 and 774); its emails said
// "Studio OS", a name no visitor has heard. Names and addresses are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `— got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

const SID = '5e000000-0000-4000-8000-000000000001', CLIENT = 'c1000000-0000-4000-8000-000000000001';
Deno.env.set('APPROVAL_SECRET', 'test-approval-secret');
Deno.env.set('RESEND_KEY', 'test-resend-key');
const db = installFakePostgrest();
const fake = globalThis.fetch, mail = [];
let broken = null;   // a read the database can't answer just now
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (broken && broken(u)) return new Response('{"code":"57014","message":"canceling statement due to statement timeout"}', { status: 500, headers: { 'Content-Type': 'application/json' } });
  return fake(url, init);
};
const { handleFormSubmit, handleJoinGet, handleJoinPost } = await import('../../supabase/functions/presence/routes/commercial.ts');
const { loadEmailBrand } = await import('../../supabase/functions/presence/lib/email_brand.ts');
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');
const FN = 'https://db.test/functions/v1/presence';

const seed = (o = {}) => { mail.length = 0; broken = null; db.reset({
  presence_sites: [{ id: SID, client_id: CLIENT, custom_domain: o.domain === undefined ? 'cornerbakery.example' : o.domain, netlify_site_id: 'nf-1', status: 'live', edition: 'presence' }],
  clients: [{ id: CLIENT, name: o.account === undefined ? 'Corner Bakery' : o.account }],
  presence_identity: o.details === undefined ? [] : [{ site_id: SID, business_name: o.details }],
  presence_settings: [{ site_id: SID, blocks: [], pages: [], auto_ack_enquiries: true }],
  presence_contacts: [],
}); };
const send = (fields) => { const fd = new FormData(); for (const [k, v] of Object.entries({ source_page: '/about/', _hp: '', ...fields })) fd.append(k, v); return handleFormSubmit(new Request(`${FN}/forms/${SID}/submit`, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), SID, visitorCors); };
/** The email to `who`, waited for: some go out after the answer, and a fixed 60 ms fell short on a busy Mac. */
const mailTo = async (who, subject) => { const got = () => mail.find((m) => [].concat(m.to)[0] === who && subject.test(m.subject)); for (let n = 0; n < 400 && !got(); n++) await new Promise((r) => setTimeout(r, 25)); return got(); };
const band = (m) => (/font-weight:600;font-size:19px[^>]*>([^<]*)</.exec(String(m?.html || '')) || [])[1];
const says = (m) => ({ from: (/^"([^"]*)"/.exec(String(m?.from || '')) || [])[1], subject: m?.subject, band: band(m) });
const platform = () => mail.filter((m) => /Studio OS/.test(JSON.stringify(m))).map((m) => m.subject);

/** Join the list, open the page, press the button; then someone else writes in. */
const wordsOf = (m) => String(m?.html || '').replace(/<[^>]+>/g, '');   // a long word sits in a tag of its own, so a phone can break it (builder item 972)
async function walk() {
  const r = await send({ form_kind: 'signup', email: 'sam@customer.example', consent: 'yes' });
  const first = await mailTo('sam@customer.example', /^Confirm/), t = decodeURIComponent((/join\.html\?t=([^"&]+)/.exec(String(first?.html || '')) || [])[1] || '');
  const page = (await (await handleJoinGet(new Request(`${FN}/join?t=${encodeURIComponent(t)}`), {})).json()).data;
  await handleJoinPost(new Request(`${FN}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t }) }), {});
  const welcome = await mailTo('sam@customer.example', /^Welcome/);
  await send({ form_kind: 'contact', name: 'Pat Lee', email: 'pat@customer.example', message: 'Do you make wedding cakes?' });
  const reply = await mailTo('pat@customer.example', /^We got your message/);
  return { status: r.status, first, page, welcome, reply };
}

// ═══ no name in Business details, one on the account ═══
for (const [why, over] of [['nothing saved in Business details', {}], ['a name of only spaces there', { details: '   ' }]]) {
  seed(over);
  const w = await walk();
  eq(`${why}: the “Join our list” email is from the name on the account`, says(w.first), { from: 'Corner Bakery', subject: 'Confirm: join Corner Bakery’s list', band: 'Corner Bakery' });
  ok('…and says whose updates they are', wordsOf(w.first).includes('asked to get updates from Corner Bakery by email at sam@customer.example'), String(w.first.html).slice(-1400));
  eq('…its page has the same name', w.page?.business, 'Corner Bakery');
  eq('…the welcome after it too', says(w.welcome), { from: 'Corner Bakery', subject: 'Welcome to Corner Bakery', band: 'Corner Bakery' });
  eq('…and the automatic reply to a message', says(w.reply), { from: 'Corner Bakery', subject: 'We got your message — Corner Bakery', band: 'Corner Bakery' });
  eq('…and no email to a visitor says “Studio OS” anywhere', platform().filter((s) => !/enquiry|message from/i.test(String(s)) || /We got your message/.test(String(s))), []);
}
// ═══ no name anywhere ═══
{
  seed({ account: '' });
  const w = await walk();
  eq('no name on the account either: the email goes by the website they were on', says(w.first), { from: 'cornerbakery.example', subject: 'Confirm: join cornerbakery.example’s list', band: 'cornerbakery.example' });
  eq('…the welcome and the automatic reply too', [says(w.welcome).subject, says(w.reply).subject], ['Welcome to cornerbakery.example', 'We got your message — cornerbakery.example']);
  seed({ account: 'Studio OS', domain: null });
  const x = await walk();
  ok('…and with no domain yet, by its built-in address', /^Confirm: join presence-[0-9a-f]+\.netlify\.app’s list$/.test(x.first?.subject || '') && wordsOf(x.first).includes('.netlify.app by email'), x.first?.subject);
}
// ═══ a name in Business details stays the one that counts ═══
{
  seed({ details: 'Corner Bakery & Cafe' });
  const w = await walk();
  eq('a name in Business details is used as before', [says(w.first).from, w.first.subject, w.page?.business], ['Corner Bakery & Cafe', 'Confirm: join Corner Bakery & Cafe’s list', 'Corner Bakery & Cafe']);
}
// ═══ the business's other emails: one rule, where every one of them takes its name ═══
{
  seed();
  eq('every email a business sends takes the same name', (await loadEmailBrand(SID)).name, 'Corner Bakery');
  const { handleStudioBrandGet } = await import('../../supabase/functions/presence/routes/studio_brand.ts');
  eq('…and the answer a new invoice’s From line reads says the name its paper will (sales 439)', (({ name, is_default }) => [name, is_default])((await (await handleStudioBrandGet({ id: SID }, {})).json()).data), ['Corner Bakery', false]);
  broken = (u) => u.includes('/presence_identity');
  eq('…also when Business details can’t be read just now', (await loadEmailBrand(SID)).name, 'Corner Bakery');
  broken = (u) => u.includes('/presence_identity') || u.includes('/clients') || u.includes('/presence_sites');
  eq('…and with nothing to be read it is the plain platform look, never an error', (await loadEmailBrand(SID)).name, 'Studio OS');
}
console.log(`\n════ NO NAME ON FILE (builder item 860): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
