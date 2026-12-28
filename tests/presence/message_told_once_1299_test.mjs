// ── Builder item 1299: a message that is there is told about once: never not at all, and never twice ──
//   deno run --allow-read --allow-env --allow-net tests/presence/message_told_once_1299_test.mjs
// A visitor's message could be saved though the answer about it was an error. The visitor was asked to try again, the
// second try was taken for one that had arrived already, and nobody ever told the owner. Drives the real
// routes/commercial.ts with a pretend database that holds one row for each number, and a sending service that sends one
// email for each key, as the real one does. Every name and address is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(got)} for ${JSON.stringify(want)}`);
const SID = '12990000-0000-4000-8000-000000000001', CLIENT = '12990000-0000-4000-8000-0000000000c1';
Deno.env.set('RESEND_KEY', 'test-resend-key');
// what the real tables hold to: one row for each number, one notice for each thing, one person for each email
const db = installFakePostgrest({ unique: { presence_form_submissions: [['id']], presence_plan_notices: [['client_id', 'kind', 'period']], presence_contacts: [['id'], { cols: ['site_id', 'email'], where: (r) => !!r.email && !r.deleted_at }] } });
const fake = globalThis.fetch, J = { 'Content-Type': 'application/json' };
const NOON = '2026-11-10T18:00:00Z';
pinClock(NOON);

// what goes wrong, and when
let onSave = null;     // { landed, status }: the next save of a message is made or not, and answered with this (0: no answer)
let lands = null;      // …with `late`, it is made only when this is called
let blind = 0;         // the next so many looks at the messages after that fail
let dead = false;      // nothing gets through any more: the worker was stopped
let badMail = [];      // for the next alerts: 'taken' (it goes, and the answer is lost) or 'lost' (it doesn't go)
let blindEmail = 0;    // the next so many reads of the business's own details fail
let hits = new Map(), stored = [], removed = [], sent = [], keys = new Map(), saves = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase();
  if (dead) throw new TypeError('the worker was stopped');
  if (u.includes('/rest/v1/rpc/rate_hit')) {
    const { p_bucket, p_window, p_max } = JSON.parse(init.body), k = `${p_bucket}|${p_window}`;
    hits.set(k, (hits.get(k) || 0) + 1);
    return new Response(String(hits.get(k) <= p_max), { status: 200, headers: J });
  }
  if (u.startsWith('https://api.resend.com/')) {
    const mail = JSON.parse(String(init.body)), key = new Headers(init.headers).get('Idempotency-Key'), was = key && keys.get(key);
    const how = /^New /.test(mail.subject) ? badMail.shift() : '';
    if (how === 'lost') throw new TypeError('connection closed');
    // one key is one email for a day: the same message gets the first answer again, another message under it is refused
    if (was) return was === init.body ? new Response('{"id":"e1"}', { status: 200, headers: J }) : new Response('{"name":"invalid_idempotent_request"}', { status: 409, headers: J });
    if (key) keys.set(key, init.body);
    sent.push(mail);
    if (how === 'taken') throw new TypeError('connection closed before the answer');
    return new Response('{"id":"e1"}', { status: 200, headers: J });
  }
  if (u === 'https://db.test/storage/v1/object/presence-media' && method === 'DELETE') { removed.push(...JSON.parse(String(init.body)).prefixes); return new Response('[]', { status: 200 }); }
  if (u.startsWith('https://db.test/storage/v1/object/presence-media/')) { stored.push(u.split('/object/presence-media/')[1]); return new Response('{}', { status: 200, headers: J }); }
  if (u.includes('/rest/v1/presence_identity') && blindEmail > 0) { blindEmail--; return new Response('{"message":"busy"}', { status: 503 }); }
  if (u.includes('/rest/v1/presence_form_submissions')) {
    if (method === 'GET' && blind > 0 && saves) { blind--; return new Response('{"message":"busy"}', { status: 503 }); }
    if (method === 'POST') {
      saves++;
      init = { ...init, body: JSON.stringify({ created_at: new Date().toISOString(), ...JSON.parse(init.body) }) };   // dated by this test's clock
      const how = onSave; onSave = null;
      if (how) {
        if (how.landed) await (await fake(url, init)).body?.cancel();
        if (how.stop) dead = true;
        if (how.late) lands = () => fake(url, init);
        if (!how.status) throw new TypeError('connection closed before the answer');
        return new Response('{"message":"no"}', { status: how.status });
      }
    }
  }
  return fake(url, init);
};
const { handleFormSubmit } = await import('../../supabase/functions/presence/routes/commercial.ts');
const { later } = await import('../../supabase/functions/presence/lib/message_once.ts');
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');
later.waits = [5, 10, 150];

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const FORM = { type: 'form', id: 'quote', title: 'Request a quote', kind: 'quote', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email' }, { key: 'phone', label: 'Phone', type: 'phone' }, { key: 'details', label: 'What do you need?', type: 'textarea' }, { key: 'photos', label: 'Photos', type: 'file' }] };
const seed = () => {
  db.reset({
    presence_sites: [{ id: SID, client_id: CLIENT, custom_domain: 'shop.example', netlify_site_id: 'nf-1' }],
    presence_settings: [{ site_id: SID, blocks: [FORM], pages: [], auto_ack_enquiries: true }],
    presence_identity: [{ site_id: SID, business_name: 'Example Shop', email: 'owner@shop.example' }],
  });
  onSave = null; blind = 0; dead = false; badMail = []; blindEmail = 0; hits = new Map(); stored = []; removed = []; sent = []; keys = new Map(); saves = 0;
};
const WHO = { name: 'Ana', email: 'ana@customer.example' }, BY_PHONE = { name: 'Ben', phone: '(818) 555-0142' };
const plain = (who = WHO, more = {}) => ({ ...who, message: 'Can you mend a lamp?', ...more });
const custom = (who = WHO, more = {}) => ({ form_id: 'quote', form_kind: 'quote', ...who, details: 'Can you mend a lamp?', ...more });
const send = async (fields, photo = false, page = false) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_kind: 'contact', source_page: '/', _hp: '', ...fields })) fd.append(k, v);
  if (photo) fd.append('photos', new File([JPEG], 'lamp.jpg', { type: 'image/jpeg' }));
  return (await handleFormSubmit(new Request(`https://db.test/functions/v1/presence/forms/${SID}/submit`, { method: 'POST', body: fd, headers: page ? {} : { accept: 'application/json' } }), SID, visitorCors()).catch((e) => ({ status: `threw ${e.message}` }))).status;
};
// what goes on after the answer is handed to the server's own keeper, as on the live server: this waits for all of it
const after = []; globalThis.EdgeRuntime = { waitUntil: (p) => { after.push(p); } };
const settle = async () => { while (after.length) await Promise.allSettled(after.splice(0)); };
const rows = (t) => db.tables[t] || [];
const told = () => ({
  messages: rows('presence_form_submissions').filter((r) => !r.spam).length,
  alerts: sent.filter((m) => /^New /.test(m.subject)).map((m) => m.to),
  replies: sent.filter((m) => !/^New /.test(m.subject)).length,
  notices: rows('presence_plan_notices').filter((n) => n.kind === 'website_enquiry').length,
  people: rows('presence_contacts').length,
});
const ONCE = { messages: 1, alerts: ['owner@shop.example'], replies: 1, notices: 1, people: 1 };

for (const [form, make, photo] of [['the contact form', plain, false], ['a form with a photo', custom, true]]) {
  const whole = () => { const paths = rows('presence_form_submissions').flatMap((r) => (r.fields?.__files || []).map((f) => f.path)); return !photo || (paths.length === 1 && stored.includes(paths[0]) && !removed.includes(paths[0]) && (stored.length - removed.length) === 1); };

  seed(); eq(`${form}: a message that arrives: thanked, and everybody is told once`, [await send(make(), photo), (await settle(), told())], [200, ONCE]);
  await send(make(), photo); await settle();
  eq('…and the same send again tells nobody twice', told(), ONCE);
  seed(); rows('presence_settings')[0].auto_ack_message = 'We read every message.'; await send(make(), photo); await settle();
  { const m = sent.find((x) => x.to === WHO.email) || {}; ok(`${form}: the reply has the owner’s own words, and quotes what the visitor wrote`, /Hi Ana,[^]*We read every message\.[^]*You wrote:[^]*Can you mend a lamp\?/.test(m.html || '') && !/lamp\.jpg/.test(m.html || ''), String(m.html || 'no reply').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400)); }

  for (const [how, x] of [['an error', { status: 500 }], ['nothing', {}]]) {
    seed(); onSave = { landed: true, ...x };
    eq(`${form}: saved, and answered with ${how}: thanked, and everybody is told once`, [await send(make(), photo), (await settle(), told()), whole()], [200, ONCE, true]);
    seed(); onSave = { landed: true, ...x }; blind = 99;
    const first = await send(make(), photo); blind = 0;
    const second = await send(make(), photo); await settle();
    eq(`${form}: saved, answered with ${how}, and no telling whether it was: asked to try again, and the second try tells everybody once`, [first, second, told(), whole()], [502, 200, ONCE, true]);
    seed(); onSave = { landed: true, ...x }; blind = 2;
    eq(`${form}: …and a visitor who goes away instead: everybody is told once all the same, and Health has nothing to say`, [await send(make(), photo), (await settle(), told()), whole(), rows('ops_errors').length], [502, ONCE, true, 0]);
  }
  seed(); onSave = { landed: false, late: true };
  const slow = await send(make(), photo), quick = await send(make(), photo); await (await lands()).body?.cancel(); await settle();
  eq(`${form}: the first send lands only after the second: one message, one set of photos, told about once`, [slow, quick, told(), whole()], [502, 200, ONCE, true]);

  seed(); onSave = { landed: false, status: 500 };
  const no = await send(make(), photo); await settle();
  eq(`${form}: not saved: asked to try again, and nobody is told`, [no, told()], [502, { messages: 0, alerts: [], replies: 0, notices: 0, people: 0 }]);
  await send(make(), photo); await settle();
  eq('…and the next try is told about once', told(), ONCE);

  for (const [who, name] of [[WHO, 'an email'], [BY_PHONE, 'a phone number']]) {
    seed();
    const two = await Promise.all([send(make(who), photo), send(make(who), photo)]); await settle();
    eq(`${form}, with ${name}: two sends at the same moment are one message, told about once`, [two, told(), whole()], [[200, 200], { ...ONCE, replies: who === WHO ? 1 : 0 }, true]);
  }

  // the worker stops right after the save: the visitor hears nothing, and tries again
  seed(); onSave = { landed: true, status: 0, stop: true };
  await send(make(), photo); await settle(); dead = false;
  const next = await send(make(), photo); await settle();
  eq(`${form}: the server stopped right after the save, and the second try tells everybody once`, [next, told()], [200, ONCE]);

  // over midnight, when the day's one reply to an address starts again
  seed(); pinClock('2026-11-10T23:58:00Z'); await send(make(), photo); await settle();
  pinClock('2026-11-11T00:03:00Z'); await send(make(), photo); await settle();
  eq(`${form}: a second try after midnight brings no second reply`, told(), ONCE);
  pinClock(NOON);

  // the alert itself
  for (const [how, what] of [['taken', 'went, and its answer was lost'], ['lost', 'never reached the sending service']]) {
    seed(); badMail = [how]; await send(make(), photo); await settle();
    eq(`${form}: an alert that ${what}: the owner has it once`, told(), ONCE);
  }
  seed(); blindEmail = 1; await send(make(), photo); await settle();
  eq(`${form}: the business’s own address can’t be read at first: it is told a little later`, told().alerts, ['owner@shop.example']);

  // kept as spam first (the hidden box), then the same words sent properly
  seed(); await send(make(WHO, { _hp: 'x' })); await settle();
  eq(`${form}: a send kept as spam tells nobody`, [rows('presence_form_submissions').length, told().alerts], [1, []]);
  await send(make(), photo); await settle();
  eq('…and the same words sent properly aren’t taken for it', told(), ONCE);

  // the same words a quarter of an hour later are a message of their own
  seed(); await send(make(), photo); await settle(); pinClock('2026-11-10T18:15:00Z'); await send(make(), photo); await settle();
  eq(`${form}: the same words a quarter of an hour later are a message of their own`, [told().messages, told().alerts.length], [2, 2]);
  pinClock(NOON);
}

// the owner has put it in Spam in the meantime: a second try doesn't bring it back, nor tell them
seed(); onSave = { landed: true, status: 0 }; blind = 99; await send(plain()); rows('presence_form_submissions')[0].spam = true; blind = 0;
{ const r = await send(plain()); await settle(); eq('a message its owner put in Spam since: the second try is thanked, and tells nobody', [r, rows('presence_form_submissions').length, told().alerts], [200, 1, []]); }
// a page without scripts gets a page
seed(); onSave = { landed: true, status: 500 };
{ const r = await send(plain(), false, true); await settle(); eq('sent from a page with scripts off: the thank-you page, and everybody is told once', [r, told()], [303, ONCE]); }
// people of a form's own, each once
seed(); rows('presence_settings')[0].blocks = [{ ...FORM, notify: ['one@shop.example', 'two@shop.example'] }]; badMail = ['taken', 'lost'];
await send(custom()); await settle(); await send(custom()); await settle();
eq('a form with its own people: each has it once', told().alerts.sort(), ['one@shop.example', 'two@shop.example']);

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
