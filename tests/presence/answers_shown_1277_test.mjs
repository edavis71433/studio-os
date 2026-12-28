// ── Builder item 1277: Messages and the alert email show every answer, each with its question ──
//   deno run --allow-read --allow-env --allow-net tests/presence/answers_shown_1277_test.mjs
// A form with a box for a longer text gave the business that text alone: the service, the budget, the
// date and every tick were in the form's own table and nowhere anyone was told to look. The message a
// form leaves now carries every answered question under the visitor's own words, so whatever shows a
// message shows them: Messages, the alert email, the studio's list of its customers' enquiries, Spam.
// What goes back to the visitor (the automatic reply, a follow-up, the quote under a reply) stays their
// own words, as it was. Real sends on the stand-in database; every name and address is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-27T18:00:00Z');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const SID = '12770000-0000-4000-8000-000000000001', CID = '12770000-0000-4000-8000-0000000000c1';
const db = installFakePostgrest();
const fake = globalThis.fetch;
const emails = [];
let refuse = '';   // a table whose read is refused
const after = [];
globalThis.EdgeRuntime = { waitUntil: (p) => { after.push(p); } };
const settled = async () => { while (after.length) await Promise.allSettled(after.splice(0)); };
Deno.env.set('RESEND_KEY', 'test-resend-key');
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase();
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (refuse && method === 'GET' && u.includes(`/rest/v1/${refuse}?`)) return new Response('{"message":"no"}', { status: 500, headers: { 'Content-Type': 'application/json' } });
  return fake(url, init);
};
const P = '../../supabase/functions/presence';
const { normalizeFormDefinition, validateFormValues, getFormPreset } = await import(`${P}/lib/forms.ts`);
const { ownWords } = await import(`${P}/lib/form_answers.ts`);
const { handleFormSubmit, handleFormInbox, handleFormReply } = await import(`${P}/routes/commercial.ts`);
const { readSiteEnquiries } = await import(`${P}/agency/site_enquiries.ts`);
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');

// ═══ the forms ═══
const QUOTE = structuredClone(getFormPreset('quote').def);
const BIG = {
  type: 'form', id: 'big', title: 'Tell us about it', kind: 'contact',
  fields: [
    { key: 'name', label: 'Your name', type: 'text', required: true },
    { key: 'email', label: 'Email', type: 'email', required: true },
    { key: 'phone', label: 'Phone', type: 'phone' },
    { key: 'field_4', label: 'How many lamps?', type: 'number' },
    { key: 'field_5', label: 'When do you need them', type: 'date' },
    { key: 'field_6', label: 'Kind of lamp', type: 'radio', choices: ['Porch lantern', 'Table lamp'] },
    { key: 'field_7', label: 'What to do', type: 'checkbox', multiple: true, choices: ['Clean it', 'New glass', 'New wiring'] },
    { key: 'message', label: 'Tell us more', type: 'textarea' },
    { key: 'field_9', label: 'Where does it hang?', type: 'textarea' },
    { key: 'field_10', label: 'How did we do last time', type: 'rating', max: 5 },
    { key: 'field_11', label: 'Name of the building', type: 'text' },
    { key: 'field_12', label: 'I agree to be called about this.', type: 'consent' },
    { key: 'field_13', label: 'Which glass', type: 'text' },
  ],
  rules: [{ when: { field: 'field_6', op: 'equals', value: 'Table lamp' }, then: { action: 'hide', target: 'field_13' } }],
};
const def = (raw) => { const n = normalizeFormDefinition(raw); if (!n.ok) throw new Error(n.error); return n.form; };
const read = (raw, values) => validateFormValues(def(raw), values).sub;

// ═══ A · the message a form leaves ═══
const Q = { name: 'Sam Lee', email: 'sam@visitor.example', phone: '', service: 'A new project', budget: '$1,000–$5,000', details: 'Seven lanterns, please.' };
{
  const s = read(QUOTE, Q);
  ok('a quote request: their words first, then every other answer with its question', s.message === 'Seven lanterns, please.\n\nWhat do you need? A new project\nRough budget: $1,000–$5,000', JSON.stringify(s.message));
  const b = read(BIG, { name: 'Sam Lee', email: 'sam@visitor.example', phone: '555-0100', field_4: '7', field_5: '2027-02-03', field_6: 'Porch lantern', field_7: ['Clean it', 'New glass'], message: 'They are old.\n\nVery old.', field_9: 'By the door,\non the left', field_10: '4', field_11: 'Mill House', field_12: 'yes', field_13: 'Clear' });
  ok('every kind of answer is there, in the form’s own order', b.message === ['They are old.', '', 'Very old.', '', 'How many lamps? 7', 'When do you need them: 2027-02-03', 'Kind of lamp: Porch lantern', 'What to do: Clean it, New glass', 'Where does it hang?', 'By the door,', 'on the left', 'How did we do last time: 4', 'Name of the building: Mill House', 'I agree to be called about this. Yes', 'Which glass: Clear'].join('\n'), JSON.stringify(b.message));
  ok('who wrote isn’t said twice: name, email and phone stand in their own places', !/Your name|Email:|Phone:/.test(b.message) && b.name === 'Sam Lee' && b.phone === '555-0100');
  const few = read(BIG, { name: 'Sam Lee', email: 'sam@visitor.example', field_6: 'Table lamp', message: 'Hello', field_13: 'Clear' });
  ok('a question left blank isn’t listed, nor one its rule had hidden', few.message === 'Hello\n\nKind of lamp: Table lamp', JSON.stringify(few.message));
  const only = read(BIG, { name: 'Sam Lee', email: 'sam@visitor.example', message: 'Hello' });
  ok('with nothing else answered it is their words alone', only.message === 'Hello');
  const guess = read({ type: 'form', id: 'g', title: 'G', fields: [{ key: 'a', label: 'Which lamp', type: 'text' }, { key: 'e', label: 'Email', type: 'email' }, { key: 'm', label: 'More', type: 'textarea' }] }, { a: 'Brass', e: 'sam@visitor.example', m: 'Hi' });
  ok('an answer that only stands in for a name keeps its question', guess.message === 'Hi\n\nWhich lamp: Brass', JSON.stringify(guess.message));
  const none = read(BIG, { name: 'Sam Lee', email: 'sam@visitor.example', field_6: 'Porch lantern', field_12: 'yes' });
  ok('a form sent without the long text lists every answer, a tick of consent too', none.message === 'Your name: Sam Lee\nEmail: sam@visitor.example\nKind of lamp: Porch lantern\nI agree to be called about this. Yes', JSON.stringify(none.message));
}

// ═══ B · a real send: Messages, the alert email, and what goes back to the visitor ═══
const EP = `https://db.test/functions/v1/presence/forms/${SID}/submit`;
const site = { id: SID, client_id: CID, custom_domain: 'shop.example' };
const seed = async (rows = [], settings = {}) => {
  await settled();
  db.reset({
    presence_sites: [site],
    presence_settings: [{ site_id: SID, blocks: [QUOTE, BIG], pages: [], auto_ack_enquiries: true, ...settings }],
    presence_identity: [{ site_id: SID, business_name: 'Example Lamps', email: 'front@shop.example' }],
    presence_form_submissions: rows,
  });
  emails.length = 0; refuse = '';
};
const post = (fields) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_kind: 'contact', source_page: '/', _hp: '', ...fields })) for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  return handleFormSubmit(new Request(EP, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), SID, visitorCors());
};
const inbox = async (q = '') => (await (await handleFormInbox(site, {}, new Request(`https://db.test/functions/v1/presence/forms/inbox${q}`))).json()).data;
const alerts = () => emails.filter((e) => /^New /.test(String(e.subject || '')));
const acks = () => emails.filter((e) => JSON.stringify(e.to).includes('visitor.example'));
{
  await seed();
  const r = await post({ form_id: 'quote', ...Q, details: 'Seven lanterns, <b>please</b>.', budget: '$1,000–$5,000' });
  await settled();
  ok('the send is taken', r.status === 200, String(r.status));
  const [m] = (await inbox()).submissions;
  ok('Messages shows the chosen service and budget under their words, each with its question', m.message === 'Seven lanterns, <b>please</b>.\n\nWhat do you need? A new project\nRough budget: $1,000–$5,000', JSON.stringify(m?.message));
  const html = alerts()[0]?.html || '';
  ok('the alert email shows the same', html.includes('What do you need? A new project<br>Rough budget: $1,000–$5,000'), html.slice(0, 600));
  ok('…with everything a visitor typed made harmless', html.includes('Seven lanterns, &lt;b&gt;please&lt;/b&gt;.') && !html.includes('<b>please</b>'));
  // the same email's plain part, as a reader with no pictures or colours gets it: each answer on its own line, what a
  // visitor typed as they typed it (it is plain text, so nothing in it can act)
  const plain = alerts()[0]?.text || '';
  ok('…and so does its plain part, one answer a line', plain.includes('Seven lanterns, <b>please</b>.\n\nWhat do you need? A new project\nRough budget: $1,000–$5,000'), plain.slice(0, 600));
  ok('one alert, with both parts', alerts().length === 1 && !!html && !!plain);
  const back = acks()[0]?.html || '';
  ok('the automatic reply quotes their own words back, not a list of their answers', /You wrote:/.test(back) && back.includes('Seven lanterns, &lt;b&gt;please&lt;/b&gt;.') && !/budget|What do you need/i.test(back), back.slice(0, 800));
}
{
  await seed();
  await post({ form_id: 'big', form_kind: 'contact', name: 'Sam', email: 'sam@visitor.example', field_4: '7', field_7: ['Clean it', 'New glass'], field_11: '<img src=x onerror=alert(1)>', message: 'Old lamps' });
  await settled();
  const html = alerts()[0]?.html || '';
  ok('another box’s words are made harmless in the email too', html.includes('Name of the building: &lt;img src=x onerror=alert(1)&gt;') && !html.includes('<img src=x'), html.slice(0, 700));
  ok('a tick box’s choices are all there', html.includes('What to do: Clean it, New glass'));
  const plain = alerts()[0]?.text || '';
  ok('…in the plain part too, with every question', plain.includes('Name of the building: <img src=x onerror=alert(1)>') && plain.includes('What to do: Clean it, New glass'), plain.slice(0, 700));
}

// ═══ C · the same words about something else are a second message ═══
{
  await seed();
  await post({ form_id: 'quote', ...Q });
  for (const r of db.tables.presence_form_submissions) r.created_at = new Date().toISOString();   // the stand-in dates a row by a clock of its own
  await post({ form_id: 'quote', ...Q });
  await settled();
  ok('the very same send again within ten minutes is kept once, as before', db.tables.presence_form_submissions.length === 1);
  await post({ form_id: 'quote', ...Q, service: 'Ongoing work' });
  await settled();
  ok('the same words for another service are a message of their own (they were dropped without a word)', db.tables.presence_form_submissions.length === 2);
}

// ═══ D · the spam check goes by the visitor's own words, as it did ═══
{
  await seed([], { blocks: [{ type: 'form', id: 'links', title: 'Links', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email' }, { key: 'a', label: 'A shop you like', type: 'text' }, { key: 'b', label: 'Another one', type: 'text' }, { key: 'c', label: 'One more', type: 'text' }, { key: 'm', label: 'More', type: 'textarea' }] }] });
  await post({ form_id: 'links', name: 'Sam', email: 'sam@visitor.example', a: 'https://one.example', b: 'https://two.example', c: 'https://three.example', m: 'Like these' });
  await settled();
  const row = db.tables.presence_form_submissions[0];
  ok('addresses a form asked for don’t make a message spam', row && row.spam === false, JSON.stringify(row?.fields));
}

// ═══ E · messages that arrived before this change ═══
const old = (n, more = {}) => ({ id: `12770000-0000-4000-9000-${String(n).padStart(12, '0')}`, site_id: SID, form_kind: 'quote', name: 'Sam Lee', email: 'sam@visitor.example', phone: '', message: 'Seven lanterns, please.', source_page: '/', status: 'new', spam: false, created_at: new Date(Date.now() - n * 3600_000).toISOString(), fields: { name: 'Sam Lee', email: 'sam@visitor.example', budget: '$5,000+', details: 'Seven lanterns, please.', service: 'Ongoing work', __form: 'quote' }, ...more });
{
  const custom = old(2, { message: 'Old lamps', fields: { name: 'Sam Lee', email: 'sam@visitor.example', field_4: '7', field_11: 'Mill House', message: 'Old lamps', __form: 'big' } });
  const gone = old(3, { fields: { name: 'Sam Lee', email: 'sam@visitor.example', party_size: '7', field_3: 'Porch', details: 'Seven lanterns, please.', __form: 'taken_away' } });
  const plain = old(4, { message: 'Hello', fields: {} });
  await seed([old(1), custom, gone, plain, old(5, { spam: true })]);
  const list = (await inbox()).submissions.map((x) => x.message);
  ok('an older message gets its answers too, in the form’s order and with its questions', list[0] === 'Seven lanterns, please.\n\nWhat do you need? Ongoing work\nRough budget: $5,000+', JSON.stringify(list[0]));
  ok('…a question the owner wrote themselves too', list[1] === 'Old lamps\n\nHow many lamps? 7\nName of the building: Mill House', JSON.stringify(list[1]));
  ok('…and one whose form is gone names what it can', list[2] === 'Seven lanterns, please.\n\nParty size: 7\nAnother answer: Porch' || list[2] === 'Seven lanterns, please.\n\nAnother answer: Porch\nParty size: 7', JSON.stringify(list[2]));
  ok('a message from the plain contact form is as it was', list[3] === 'Hello');
  ok('what is stored isn’t changed', db.tables.presence_form_submissions.every((r) => !/budget:/i.test(r.message)));
  ok('Spam shows them as well', (await inbox('?spam=1')).spam[0].message.includes('Rough budget: $5,000+'));
  const studio = await readSiteEnquiries([SID], { [SID]: 'Example Lamps' }, new Map());
  ok('the studio’s list of its customers’ enquiries shows them too', studio.enquiries[0].message === list[0], JSON.stringify(studio.enquiries[0]?.message));
  refuse = 'presence_settings';
  const still = (await inbox())?.submissions || [];
  ok('when the form can’t be read, the message still comes, with the words we have', still.length === 4 && /Budget: \$5,000\+/.test(still[0].message), JSON.stringify(still[0]?.message));
  refuse = '';
}

// ═══ F · what goes back to the visitor later: a reply and a follow-up quote their own words ═══
{
  const whole = old(96, { form_kind: 'quote', message: 'Seven lanterns, please.\n\nWhat do you need? Ongoing work\nRough budget: $5,000+' });
  await seed([whole], { enquiry_followups: true });
  const owner = { kind: 'staff', userId: '12770000-0000-4000-8000-0000000000a1', email: 'owner@shop.example', role: 'owner', jwt: 'jwt', requestId: 't' };
  const { runEnquiryFollowups } = await import(`${P}/commerce/lifecycle.ts`);
  const loud = [console.error, console.warn]; console.error = console.warn = () => {};
  const f = await runEnquiryFollowups(20);
  const chased = acks()[0]?.html || '';
  ok('a follow-up goes, and quotes their own words alone', f.sent === 1 && chased.includes('Seven lanterns, please.') && !/budget|What do you need/i.test(chased), JSON.stringify(f));
  emails.length = 0;
  const r = await handleFormReply(new Request(`https://db.test/functions/v1/presence/forms/inbox/${whole.id}/reply`, { method: 'POST', body: JSON.stringify({ body: 'Yes, we can.' }) }), 'jwt', site, owner, whole.id, {});
  [console.error, console.warn] = loud;
  const reply = acks()[0]?.html || '';
  ok('a reply from Messages goes, and quotes the same', r.status === 200 && reply.includes('Yes, we can.') && reply.includes('Seven lanterns, please.') && !/budget|What do you need/i.test(reply), `${r.status} ${reply.length}`);
  ok('a message that is only a list of answers is quoted whole, as before', ownWords('Your name: Sam\nBest time to call: Morning', { name: 'Sam', best_time: 'Morning', __form: 'call_back' }) === 'Your name: Sam\nBest time to call: Morning');
  // they began with their own name on a line of its own: the name is an answer too, and must not be all that is quoted
  const signed = 'Sam Lee\n\nSeven lanterns, please.';
  ok('a message that begins with their own name is quoted whole', ownWords(signed, { name: 'Sam Lee', message: signed, __form: 'quote' }) === signed, ownWords(signed, { name: 'Sam Lee', message: signed, __form: 'quote' }));
  ok('…and without the answers under it, when there are some', ownWords(`${signed}\n\nRough budget: $5,000+`, { name: 'Sam Lee', message: signed, budget: '$5,000+', __form: 'quote' }) === signed);
}

await settled();
const passed = results.filter(Boolean).length;
console.log(`\n════ EVERY ANSWER, WITH ITS QUESTION (builder item 1277): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
