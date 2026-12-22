// ── Builder item 923: a form on a live site keeps taking messages while its draft changes ──
//   deno run --allow-read --allow-env --allow-net tests/presence/live_forms_923_test.mjs
// A form posts its name (`form_id`), and the route looked that name up in the draft. So a form taken
// off a page, cut and pasted back, or placed with "Link" stopped taking messages on the live site,
// days before anyone published the change ("That form is no longer available."), and a question
// changed in the draft refused the answers to the one visitors still saw. The form is now looked for
// in the version that is live, by its own questions, and then in the draft (lib/live_forms.ts). A read
// that fails is never "no such form": it says try again. While a new version goes up (builder item 976)
// visitors can have either page in front of them, so both are asked. A real submission on the stand-in database.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const SID = '92300000-0000-4000-8000-000000000001', OTHER = '92300000-0000-4000-8000-000000000002';
const SAVED = '92300000-0000-4000-8000-0000000000aa';
const id = (n) => `92300000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const db = installFakePostgrest();
const fake = globalThis.fetch;
const emails = [];
let slow = '';   // a table whose read runs out of time: the call throws, it doesn't answer
const after = [];   // what the server finishes once the visitor has their answer: the alert, the automatic reply
globalThis.EdgeRuntime = { waitUntil: (p) => { after.push(p); } };
const settled = async () => { while (after.length) await Promise.allSettled(after.splice(0)); };
Deno.env.set('RESEND_KEY', 'test-resend-key');
/** A select of parts of a kept version, answered as PostgREST answers it (name:column->key->key). */
const parts = (row, select) => Object.fromEntries(select.split(',').map((p) => { const [, name, path] = /^([a-z_]+):(.+)$/.exec(p) || [, p, p]; return [name, path.split('->').reduce((v, k) => v?.[k] ?? null, row)]; }));
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase();
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://db.test/storage/v1/object/presence-media/')) return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });   // a photo sent with a message is put away
  if (u.startsWith('https://shop.example/')) return new Response(null, { status: 200 });   // the site's own "didn't send" page is there
  if (slow && method === 'GET' && u.includes(`/rest/v1/${slow}?`)) throw new DOMException('The signal has been aborted', 'TimeoutError');
  const r = await fake(url, init);
  const select = u.includes('/rest/v1/presence_snapshots?') ? new URL(u).searchParams.get('select') : '';
  return r.ok && method === 'GET' && select.includes('->') ? new Response(JSON.stringify((await r.json()).map((row) => parts(row, select))), { status: 200 }) : r;
};
const { handleFormSubmit, handleFormAnswers } = await import('../../supabase/functions/presence/routes/commercial.ts');
const { QUOTE_SERVICE_CHOICES } = await import('../../supabase/functions/presence/lib/forms.ts');
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');

// ═══ the site: what visitors see (live), and what its owner is working on (draft) ═══
const CONTACT = { type: 'form', id: 'contact', title: 'Write to us', kind: 'contact', confirmation_text: 'Thanks, we’ll write back.', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'Message', type: 'textarea' }] };
const withForm = (more = {}) => ({ ...structuredClone(CONTACT), ...more });
const at = (n) => new Date(Date.UTC(2026, 11, n)).toISOString();
let made = 0;
/** One version that went out: its publish row, and the copy kept of it. */
const version = ({ blocks = [], pages = [], offerings = [], industry = null, day = 20, status = 'live', site = SID, held = site, kept = true, made: when = at(day), upload = null } = {}) => {
  made++;
  return {
    pub: { id: id(made), site_id: site, kind: 'publish', status, snapshot_id: id(1000 + made), created_at: when, netlify_deploy_id: upload },
    snap: kept ? { id: id(1000 + made), site_id: held, content: { settings: { blocks, pages, ...(industry ? { industry } : {}) }, offerings }, created_at: at(day) } : null,
  };
};
const world = async ({ versions = [], blocks = [], pages = [], library = [], offerings = [], site = {} } = {}) => {
  await settled();   // an alert still on its way from the last one isn't this one's
  db.reset({
    presence_sites: [{ id: SID, client_id: null, custom_domain: 'shop.example', ...site }],
    presence_settings: [{ site_id: SID, blocks, pages }],
    presence_identity: [{ site_id: SID, business_name: 'Example Shop', email: 'front@shop.example' }],
    presence_publishes: versions.map((v) => v.pub),
    presence_snapshots: versions.map((v) => v.snap).filter(Boolean),
    presence_content_library: library,
    presence_offerings: offerings,
    presence_form_submissions: [],
  });
  emails.length = 0;
};
const EP = `https://db.test/functions/v1/presence/forms/${SID}/submit`;
const post = (fields, plain = false) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_kind: 'contact', source_page: '/', _hp: '', ...fields })) fd.append(k, v);
  return handleFormSubmit(new Request(EP, { method: 'POST', body: fd, headers: plain ? {} : { accept: 'application/json' } }), SID, visitorCors());
};
const said = async (r) => ({ status: r.status, to: r.headers.get('location'), ...(await r.json().catch(() => ({}))) });
const kept = () => db.tables.presence_form_submissions || [];
const alerts = () => emails.filter((e) => /^New /.test(String(e.subject || '')));
const SAM = { form_id: 'contact', name: 'Sam', email: 'sam@visitor.example', details: 'Do you open on Sunday?' };

// ═══ 1. the draft lost the form ═══
{
  await world({ versions: [version({ blocks: [withForm()] })] });
  const r = await said(await post(SAM));
  ok('taken off the page in the draft, the form on the live site still takes a message', r.status === 200 && r.data?.ok === true && r.data.message === 'Thanks, we’ll write back.', JSON.stringify(r));
  const row = kept()[0] || {};
  ok('…it is in the Inbox, with every answer and the form it came from', kept().length === 1 && row.name === 'Sam' && row.email === 'sam@visitor.example' && String(row.message).includes('Do you open on Sunday?') && row.fields?.__form === 'contact' && row.spam === false, JSON.stringify(row));
  await settled();
  ok('…and the business is told, as for any message', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['front@shop.example']) && alerts()[0].html.includes('Do you open on Sunday?'));

  await world({ versions: [version({ blocks: [withForm()] })], blocks: [withForm({ id: 'form_contact' })] });
  ok('cut and pasted back under another name, the form visitors see still takes one', (await post(SAM)).status === 200 && kept().length === 1);

  await world({ versions: [version({ pages: [{ slug: 'weddings', title: 'Weddings', blocks: [withForm({ id: 'weddings' })] }] })] });
  ok('on a page the draft no longer has, it still takes one', (await post({ ...SAM, form_id: 'weddings', source_page: '/weddings/' })).status === 200 && kept().length === 1);

  await world({ versions: [version({ blocks: [{ type: 'stack', id: 'stack_1', items: [{ kind: 'text', text: 'Say hello' }, { kind: 'form', form: withForm({ id: 'hello' }) }] }] })] });
  ok('inside a Blocks section, it still takes one', (await post({ ...SAM, form_id: 'hello' })).status === 200 && kept().length === 1);
}

// ═══ 2. the draft changed its questions ═══
{
  const asPublished = withForm({ fields: [...CONTACT.fields, { key: 'room', label: 'Which room?', type: 'select', required: true, choices: ['Garden', 'Loft'] }] });
  const inDraft = withForm({ confirmation_text: 'New words nobody has seen yet.', fields: [CONTACT.fields[1], { key: 'room', label: 'Which room?', type: 'select', required: true, choices: ['Terrace', 'Hall'] }, { key: 'guests', label: 'How many guests?', type: 'number', required: true }] });
  await world({ versions: [version({ blocks: [asPublished] })], blocks: [inDraft] });
  const r = await said(await post({ ...SAM, room: 'Garden' }));
  ok('a message is read by the questions visitors were asked, not by the draft’s', r.status === 200 && r.data?.ok === true, JSON.stringify(r));
  const f = kept()[0]?.fields || {};
  ok('…nothing they wrote is lost: the message box and the old choice are kept', f.name === 'Sam' && f.details === 'Do you open on Sunday?' && f.room === 'Garden', JSON.stringify(f));
  ok('…and they read the thank-you words that are live', r.data?.message === 'Thanks, we’ll write back.');
  const missing = await said(await post({ ...SAM, room: '' }));
  ok('a question the live form needs is still needed', missing.status === 400 && missing.field === 'room' && kept().length === 1, JSON.stringify(missing));
}

// ═══ 3. a saved form placed with "Link" ═══
{
  const LINK = { type: 'linked', ref: SAVED };
  const library = [{ id: SAVED, site_id: SID, kind: 'section', name: 'Our form', payload: withForm() }];
  // the version kept of a publish holds the saved section itself, in the link's place
  await world({ versions: [version({ blocks: [withForm()] })], blocks: [LINK], library });
  ok('a linked form on the live site takes a message', (await post(SAM)).status === 200 && kept().length === 1);
  await world({ blocks: [{ type: 'richtext', id: 'r1', title: 'Hello', body: 'Hi' }, LINK], library });
  ok('…and so does one on a site that was never published', (await post(SAM)).status === 200 && kept().length === 1);
  await world({ pages: [{ slug: 'contact-us', title: 'Contact us', blocks: [LINK] }], library: [{ ...library[0], payload: { type: 'stack', id: 'stack_1', items: [{ kind: 'form', form: withForm() }] } }] });
  ok('…on another page, as a saved Blocks section with a form in it, too', (await post(SAM)).status === 200 && kept().length === 1);
  await world({ blocks: [LINK], library: [{ ...library[0], site_id: OTHER }] });
  ok('another site’s saved section is never read for it', (await said(await post(SAM))).error === 'not_found' && !kept().length);
  await world({ blocks: [LINK] });
  ok('a link whose saved section is gone holds no form', (await said(await post(SAM))).error === 'not_found' && !kept().length);
}

// ═══ 4. no live version, a new one going out, and a form taken away for good ═══
{
  await world({ blocks: [withForm()] });
  ok('a site that was never published works from its draft, as before', (await post(SAM)).status === 200 && kept().length === 1);
  await world({ pages: [{ slug: 'about-us', title: 'About us', blocks: [] }, { slug: 'contact-us', title: 'Contact us', blocks: [withForm()] }] });
  ok('…from any of its pages', (await post(SAM)).status === 200 && kept().length === 1);
  await world({ versions: [version({ blocks: [] })], blocks: [withForm()] });
  ok('a form that is only in the draft yet (its publish is just going through) takes one, as before', (await post(SAM)).status === 200 && kept().length === 1);

  await world({ versions: [version({ blocks: [withForm()], day: 18 }), version({ blocks: [], day: 20 })] });
  const gone = await said(await post(SAM));
  ok('taken away and then published, it refuses as before: an older version is never asked', gone.status === 404 && gone.error === 'not_found' && gone.message === 'That form is no longer available.' && !kept().length, JSON.stringify(gone));
  const plain = await post(SAM, true);
  ok('…and with scripts off, the visitor lands on the Contact page, as before', plain.status === 303 && plain.headers.get('location') === 'https://shop.example/contact/');

  await world({ versions: [version({ blocks: [], day: 18 }), version({ blocks: [withForm()], day: 20, status: 'failed' })] });
  ok('a publish that failed isn’t what visitors see', (await post(SAM)).status === 404 && !kept().length);
  await world({ versions: [version({ blocks: [withForm()], site: OTHER })] });
  ok('another site’s live version is never read for it', (await post(SAM)).status === 404 && !kept().length);
  await world({ versions: [version({ blocks: [withForm()], held: OTHER })] });
  ok('…nor a kept copy that isn’t this site’s', (await post(SAM)).status === 404 && !kept().length);

  const off = version({ blocks: [], day: 21 }); off.pub.snapshot_id = null; off.snap = null;   // the holding page of a site taken offline
  await world({ versions: [version({ blocks: [withForm()], day: 20 }), off] });
  ok('a site taken offline since: a visitor with the page still open is heard', (await post(SAM)).status === 200 && kept().length === 1);
}

// ═══ 5. a read that fails is never "no such form" ═══
{
  const linked = { blocks: [{ type: 'linked', ref: SAVED }], library: [{ id: SAVED, site_id: SID, kind: 'section', name: 'Our form', payload: withForm() }] };
  const QUOTE = { type: 'form', id: 'quote', title: 'Request a quote', kind: 'quote', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'service', label: 'What do you need?', type: 'select', required: true, choices: [...QUOTE_SERVICE_CHOICES] }] };
  const CASES = [
    ['the list of publishes', 'presence_publishes', { versions: [version({ blocks: [withForm()] })] }, SAM],
    ['the live version', 'presence_snapshots', { versions: [version({ blocks: [withForm()] })] }, SAM],
    ['the draft', 'presence_settings', { blocks: [withForm()] }, SAM],
    ['the saved sections', 'presence_content_library', linked, SAM],
    ['the services', 'presence_offerings', { blocks: [QUOTE], offerings: [{ id: id(1), site_id: SID, name: 'Drain cleaning', is_visible: true, sort_order: 0, deleted_at: null, created_at: at(1) }] }, { form_id: 'quote', email: 'sam@visitor.example', service: 'Drain cleaning' }],
  ];
  for (const [what, table, w, fields] of CASES) {
    await world(w);
    db.fail.add(table);
    const r = await said(await post(fields)), p = await post(fields, true);
    ok(`${what} can’t be read: the visitor is asked to try again, and nothing is taken as gone`, r.status === 502 && r.error === 'read_failed' && r.message === 'That didn’t send — please try again.' && !kept().length, JSON.stringify(r));
    ok('…with scripts off, on the site’s own “didn’t send” page', p.status === 303 && p.headers.get('location') === 'https://shop.example/not-sent/#ns-try_again', String(p.headers.get('location')));
    db.fail.delete(table);
    slow = table;
    const t = await said(await post(fields).catch((e) => new Response(JSON.stringify({ error: `threw ${e}` }), { status: 599 })));
    slow = '';
    ok('…a read that runs out of time says the same', t.status === 502 && t.error === 'read_failed' && !kept().length, JSON.stringify(t));
    ok('…and the same message goes through once it can be read', (await post(fields)).status === 200 && kept().length === 1);
  }
  await world({ versions: [version({ blocks: [withForm()] })] });
  db.fail.add('presence_sites');
  const s = await said(await post(SAM));
  ok('the site itself can’t be read: try again, not “closed”', s.status === 502 && s.error === 'read_failed' && !kept().length, JSON.stringify(s));
  await world({ site: { id: OTHER } });
  ok('a site that isn’t there is still not found', (await post(SAM)).status === 404);
}

// ═══ 6. the alert, the spam checks and the automatic reply are as they were ═══
{
  const live = version({ blocks: [withForm({ notify: ['manager@shop.example'] })] });
  await world({ versions: [live], blocks: [withForm({ notify: ['new.manager@shop.example'] })] });
  await post(SAM); await settled();
  ok('the alert goes where the owner says now, published or not, as before', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['new.manager@shop.example']), JSON.stringify(alerts().map((e) => e.to)));
  await world({ versions: [live], blocks: [withForm()] });
  await post(SAM); await settled();
  ok('…back to the usual address when they took the form’s own away', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['front@shop.example']), JSON.stringify(alerts().map((e) => e.to)));
  await world({ versions: [live], blocks: [{ type: 'linked', ref: SAVED }], library: [{ id: SAVED, site_id: SID, kind: 'section', name: 'Our form', payload: withForm({ notify: ['saved@shop.example'] }) }] });
  await post(SAM); await settled();
  ok('…to the saved section’s own, when the form is a link', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['saved@shop.example']), JSON.stringify(alerts().map((e) => e.to)));
  await world({ versions: [live] });
  await post(SAM); await settled();
  ok('…and to the live form’s own people when the draft has lost it', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['manager@shop.example']) && alerts()[0].html.includes('The “Write to us” form'), JSON.stringify(alerts().map((e) => e.to)));

  await world({ versions: [live] });
  const bot = await said(await post({ ...SAM, _hp: 'http://buy.example' }));
  await settled();
  ok('a robot is thanked and filed as spam, and nobody is told', bot.status === 200 && kept().length === 1 && kept()[0].spam === true && !alerts().length, JSON.stringify(kept()[0]));

  await world({ versions: [live] });
  db.tables.presence_settings[0].auto_ack_enquiries = true;
  await post(SAM); await settled();
  ok('the automatic reply goes to the visitor, where the owner has it on', emails.some((e) => e.to === 'sam@visitor.example' || (Array.isArray(e.to) && e.to[0] === 'sam@visitor.example')), JSON.stringify(emails.map((e) => e.to)));

  await world({ versions: [live] });
  const first = await post(SAM);
  kept()[0].created_at = new Date().toISOString();   // the stand-in's own clock starts at a fixed day
  const again = await post(SAM);
  ok('the same message sent twice is kept once', first.status === 200 && again.status === 200 && kept().length === 1);
}

// ═══ 7. "What do you need?" offers the services of the page it is on ═══
{
  const QUOTE = { type: 'form', id: 'quote', title: 'Request a quote', kind: 'quote', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'service', label: 'What do you need?', type: 'select', required: true, choices: [...QUOTE_SERVICE_CHOICES] }] };
  const NOW = [{ id: id(1), site_id: SID, name: 'Drain clearing', is_visible: true, sort_order: 0, deleted_at: null, created_at: at(1) }];
  const live = version({ blocks: [QUOTE], offerings: [{ name: 'Boiler repair', sort_order: 1 }, { name: 'Drain cleaning', sort_order: 0 }] });
  const ask = async (service) => (await post({ form_id: 'quote', form_kind: 'quote', email: 'sam@visitor.example', service })).status;
  await world({ versions: [live], blocks: [QUOTE], offerings: NOW });
  ok('a service renamed or taken off in the draft is still one a visitor can pick', (await ask('Drain cleaning')) === 200 && (await ask('Boiler repair')) === 200 && kept().length === 2, JSON.stringify(kept().map((k) => k.fields)));
  ok('…and so are the four a page published long ago offers', (await ask('Ongoing work')) === 200);
  ok('…a word the page never offered is refused', (await ask('Free money')) === 400);
  await world({ blocks: [QUOTE], offerings: NOW });
  ok('on a site that was never published, the services are the draft’s, as before', (await ask('Drain clearing')) === 200 && (await ask('Drain cleaning')) === 400);
}

// ═══ 8. the built-in call back form of a health practice (builder item 555) ═══
{
  const SAM_CALL = { form_id: 'call_back', name: 'Sam', phone: '(555) 010-0142', best_time: 'Evening' };
  const OWN = { type: 'form', id: 'call_back', title: 'Request a call back', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'phone', label: 'Phone', type: 'phone', required: true }, { key: 'office', label: 'Which office?', type: 'text', required: true }] };
  await world({ versions: [version({ industry: 'dental' })], blocks: [] });
  ok('a health practice’s live Contact page: its call back form sends, though no form of that name is kept', (await post(SAM_CALL)).status === 200 && kept()[0]?.phone === '(555) 010-0142');
  await world({ versions: [version({ industry: 'dental' })], blocks: [OWN] });
  ok('…and still does while a call back form of the owner’s, with a question of its own, waits in the draft', (await post(SAM_CALL)).status === 200 && kept().length === 1);
  await world({ versions: [version({ industry: 'dental', blocks: [OWN] })] });
  const own = await said(await post({ ...SAM_CALL, office: 'Burbank' }));
  ok('…the owner’s own, once it is live, is read by its own questions', own.status === 200 && kept()[0]?.fields?.office === 'Burbank', JSON.stringify(own));
  await world({ versions: [version({ industry: 'plumber' })], blocks: [OWN] });
  const other = await said(await post({ ...SAM_CALL, office: 'Burbank' }));
  ok('a business that has no such page: the owner’s, from the draft, as before', other.status === 200 && kept()[0]?.fields?.office === 'Burbank', JSON.stringify(other));
}

// ═══ 9. a new version on its way up (builder item 976) ═══
// The host shows the new pages a moment before the publish is marked live, and longer when the upload
// runs past the 30 seconds it is waited for. A message from one of them was read by the version before:
// the answer to a new question was dropped, and one without a question just taken off was refused.
{
  const MIN = 60_000, ago = (ms) => new Date(Date.now() - ms).toISOString();
  const more = (...f) => withForm({ fields: [...CONTACT.fields, ...f] });
  const GUESTS = { key: 'guests', label: 'How many guests?', type: 'number' };
  const ROOM = { key: 'room', label: 'Which room?', type: 'select', required: true, choices: ['Garden', 'Loft'] };
  const live = (o) => version({ made: ago(2 * 24 * 60 * MIN), ...o });
  const coming = (o) => version({ status: 'deploying', made: ago(20_000), ...o });
  const last = () => kept().at(-1)?.fields || {};

  // a question that is new, and one just taken off
  await world({ versions: [live({ blocks: [withForm()] }), coming({ blocks: [more(GUESTS)] })], blocks: [more(GUESTS)] });
  ok('an answer to a brand new question is kept while its version goes up', (await post({ ...SAM, guests: '12' })).status === 200 && last().guests === '12' && last().details === 'Do you open on Sunday?', JSON.stringify(last()));
  ok('…and a page opened before still sends, as it is', (await post({ ...SAM, details: 'From the page as it was' })).status === 200 && kept().length === 2 && last().guests === undefined);
  await world({ versions: [live({ blocks: [more(ROOM)] }), coming({ blocks: [withForm()] })], blocks: [withForm()] });
  const off = await said(await post(SAM));
  ok('a required question just taken off is not asked of a page that no longer has it', off.status === 200 && kept().length === 1, JSON.stringify(off));
  const blank = await said(await post({ ...SAM, room: '' }));
  ok('…a page that still has it, left blank, is refused as before', blank.status === 400 && blank.field === 'room' && kept().length === 1, JSON.stringify(blank));
  ok('…and its answer is kept when it is given', (await post({ ...SAM, room: 'Loft' })).status === 200 && last().room === 'Loft', JSON.stringify(last()));
  await world({ versions: [live({ blocks: [withForm()] }), coming({ blocks: [more({ ...GUESTS, required: true })] })] });
  const need = await said(await post({ ...SAM, guests: '' }));
  ok('a new question that needs an answer, left blank on the new page, is refused', need.status === 400 && need.field === 'guests' && !kept().length, JSON.stringify(need));
  ok('…while the page as it was, which never asked, still sends', (await post(SAM)).status === 200 && kept().length === 1);

  // the same questions, with other choices
  await world({ versions: [live({ blocks: [more(ROOM)] }), coming({ blocks: [more({ ...ROOM, choices: ['Terrace', 'Hall'] })] })] });
  ok('a choice either page offers is taken', (await post({ ...SAM, room: 'Garden' })).status === 200 && (await post({ ...SAM, room: 'Terrace' })).status === 200 && kept().map((k) => k.fields.room).join() === 'Garden,Terrace', JSON.stringify(kept().map((k) => k.fields)));
  const roof = await said(await post({ ...SAM, room: 'Roof' }));
  ok('…and one neither offers is refused', roof.status === 400 && roof.field === 'room' && kept().length === 2, JSON.stringify(roof));
  const DAYS = { key: 'days', label: 'Which days?', type: 'checkbox', choices: ['Monday', 'Tuesday'] };
  await world({ versions: [live({ blocks: [more(DAYS)] }), coming({ blocks: [more({ ...DAYS, choices: ['Monday', 'Tuesday', 'Friday'] })] })] });
  await post({ ...SAM, days: 'Friday' });
  ok('a box that is new among the ticks is kept, not dropped without a word', last().days === 'Friday', JSON.stringify(last()));

  // the whole form
  await world({ versions: [live({ blocks: [] }), coming({ blocks: [withForm({ confirmation_text: 'New words.', notify: ['new@shop.example'] })] })] });
  const fresh = await said(await post(SAM));
  await settled();
  ok('a form that is new with this version takes a message, whatever the draft holds since', fresh.status === 200 && fresh.data?.message === 'New words.' && kept().length === 1, JSON.stringify(fresh));
  ok('…and its own people are told', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['new@shop.example']), JSON.stringify(alerts().map((e) => e.to)));
  await world({ versions: [live({ blocks: [withForm()] }), coming({ blocks: [] })] });
  ok('a form this version takes away is heard until it is gone', (await post(SAM)).status === 200 && kept().length === 1);
  await world({ versions: [live({ blocks: [withForm()] }), coming({ blocks: [withForm()] })] });
  ok('a form neither has is refused', (await said(await post({ ...SAM, form_id: 'other' }))).error === 'not_found' && !kept().length);
  await world({ versions: [coming({ blocks: [withForm()] })] });
  ok('the first version a site ever sends up is asked too, before anything is live', (await post(SAM)).status === 200 && kept().length === 1);
  await world({ versions: [live({ blocks: [withForm()] }), coming({ blocks: [more(GUESTS)] })] });
  ok('a post nobody’s page would send is read as before, and what neither asks is dropped', (await post({ ...SAM, shoe_size: '44' })).status === 200 && last().shoe_size === undefined && last().name === 'Sam', JSON.stringify(last()));

  // the services of a quote form are each version's own
  const QUOTE = { type: 'form', id: 'quote', title: 'Request a quote', kind: 'quote', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'service', label: 'What do you need?', type: 'select', required: true, choices: [...QUOTE_SERVICE_CHOICES] }] };
  await world({ versions: [live({ blocks: [QUOTE], offerings: [{ name: 'Drain cleaning', sort_order: 0 }] }), coming({ blocks: [QUOTE], offerings: [{ name: 'Heat pumps', sort_order: 0 }] })] });
  const ask = async (service) => (await post({ form_id: 'quote', form_kind: 'quote', email: 'sam@visitor.example', service })).status;
  ok('a service either page offers is taken, and one neither offers is refused', (await ask('Drain cleaning')) === 200 && (await ask('Heat pumps')) === 200 && (await ask('Free money')) === 400 && kept().length === 2, JSON.stringify(kept().map((k) => k.fields)));

  // a photo asked for only by the new page
  await world({ versions: [live({ blocks: [withForm()] }), coming({ blocks: [more({ key: 'photo', label: 'A photo', type: 'file', required: true })] })] });
  const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1])], 'garden.jpg', { type: 'image/jpeg' });
  const sent = await said(await post({ ...SAM, photo: jpg }));
  ok('a photo the new page asks for is kept with the message', sent.status === 200 && last().photo === 'garden.jpg' && last().__files?.length === 1, JSON.stringify([sent, last()]));
  const none = await said(await post({ ...SAM, photo: new File([], '') }));
  ok('…and one it needs, left out, is asked for', none.status === 400 && none.field === 'photo' && kept().length === 1, JSON.stringify(none));

  // a health practice's built-in call back form, and a form of the owner's that takes its name
  const CALL = { form_id: 'call_back', name: 'Sam', phone: '(555) 010-0142' };
  const OWN = { type: 'form', id: 'call_back', title: 'Call me', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'phone', label: 'Phone', type: 'phone', required: true }, { key: 'office', label: 'Which office?', type: 'select', required: true, choices: ['Burbank', 'Glendale'] }] };
  await world({ versions: [live({ industry: 'dental' }), coming({ industry: 'dental', blocks: [OWN] })], blocks: [OWN] });
  ok('the built-in call back form still sends while a form of its name goes up, and so does that one', (await post(CALL)).status === 200 && (await post({ ...CALL, office: 'Burbank' })).status === 200 && kept().map((k) => k.fields.office || '').join() === ',Burbank', JSON.stringify(kept().map((k) => k.fields)));
  await world({ versions: [live({ industry: 'plumber' }), coming({ industry: 'dental' })] });
  ok('…and the built-in one sends as soon as its page is there', (await post(CALL)).status === 200 && kept().length === 1);

  // only a version that can still go live counts
  const taken = (o) => ({ versions: [live({ blocks: [more(ROOM)] }), coming({ blocks: [more(GUESTS)], ...o })] });
  const heard = async (w) => { await world(w); const r = await said(await post({ ...SAM, guests: '12' })); return r.status === 200 && last().guests === '12' ? 'taken' : r.status === 400 && r.field === 'room' && !kept().length ? 'refused' : JSON.stringify(r); };
  ok('a version still being uploaded, or that the host is still putting up, is asked', (await heard(taken())) === 'taken' && (await heard(taken({ made: ago(5 * MIN) }))) === 'taken' && (await heard(taken({ made: ago(20 * MIN), upload: 'dep_1' }))) === 'taken');
  ok('a publish that failed leaves none of its questions behind', (await heard(taken({ status: 'failed' }))) === 'refused' && (await heard(taken({ status: 'failed', upload: 'dep_1' }))) === 'refused');
  ok('…nor one that stopped part-way, once it is too old to go live', (await heard(taken({ made: ago(16 * MIN) }))) === 'refused' && (await heard(taken({ made: ago(61 * MIN), upload: 'dep_1' }))) === 'refused');
  ok('a version that is only waiting, or still being drawn, isn’t on any page yet', (await heard(taken({ status: 'queued' }))) === 'refused');
  ok('another site’s version on its way up is never read, nor a kept copy that isn’t this site’s', (await heard(taken({ site: OTHER }))) === 'refused' && (await heard(taken({ held: OTHER }))) === 'refused');
  ok('the site going offline has no questions to ask', (await heard({ versions: [live({ blocks: [more(ROOM)] }), (() => { const v = coming(); v.pub.snapshot_id = null; v.snap = null; return v; })()] })) === 'refused');

  // the rest is judged once, as ever
  await world({ versions: [live({ blocks: [withForm()] }), coming({ blocks: [more(GUESTS)] })] });
  await post({ ...SAM, guests: '3', _hp: 'http://buy.example' }); await settled();
  ok('a robot is thanked and filed as spam once, and nobody is told', kept().length === 1 && kept()[0].spam === true && !alerts().length, JSON.stringify(kept()));
  for (const table of ['presence_publishes', 'presence_snapshots']) {
    await world({ versions: [live({ blocks: [] }), coming({ blocks: [withForm()] })] });
    db.fail.add(table);
    const r = await said(await post(SAM));
    db.fail.delete(table);
    ok(`the version on its way up can’t be read (${table}): the visitor is asked to try again`, r.status === 502 && r.error === 'read_failed' && !kept().length, JSON.stringify(r));
  }
}

// ═══ 10. the owner's own list of a form's answers (builder item 979) ═══
// "Answers" on a form looked only in the draft, so it said "That form isn't on your site any more." for a form
// still on the live site, and for one placed with "Link". Visitors were counted on the draft's pages, too.
{
  const ask = async (q) => { try { return await said(await handleFormAnswers(new Request(`https://db.test/functions/v1/presence/forms/answers${q}`), { id: SID }, {})); } catch (e) { return { threw: e.name }; } };
  const cols = (r) => (r.data?.form?.fields || []).map((f) => f.key).join();
  const day = (n) => new Date(Date.now() - n * 86400_000).toISOString();
  const sentIn = (more = {}) => ({ id: id(7000 + ++made), site_id: SID, spam: false, status: 'new', created_at: day(1), name: 'Sam', email: 'sam@visitor.example', phone: '', fields: { name: 'Sam', email: 'sam@visitor.example', details: 'Do you open on Sunday?', __form: 'contact', ...more } });
  const visit = (path, who) => ({ site_id: SID, kind: 'pageview', path, ts: day(2), visitor_hash: who });
  const go = async (w, rows = [sentIn()], visits = []) => { await world(w); db.tables.presence_form_submissions = rows; db.tables.presence_visits = visits; };
  const GUESTS = { key: 'guests', label: 'How many guests?', type: 'number' };

  await go({ versions: [version({ blocks: [withForm()] })] }, [sentIn()], [visit('/', 'a'), visit('/', 'b'), visit('/about/', 'c')]);
  const lost = await ask('?form=contact');
  ok('taken off the draft, a form that is still live shows its answers', lost.status === 200 && lost.data.rows.length === 1 && lost.data.rows[0].values.details === 'Do you open on Sunday?' && cols(lost) === 'name,email,details' && lost.data.form.title === 'Write to us', JSON.stringify(lost));
  ok('…with who saw its page', JSON.stringify(lost.data?.last30) === '{"seen":2,"sent":1}', JSON.stringify(lost.data?.last30));

  const LINKED = { blocks: [{ type: 'linked', ref: SAVED }], library: [{ id: SAVED, site_id: SID, kind: 'section', name: 'Our form', payload: withForm() }] };
  await go(LINKED);
  const link = await ask('?form=contact');
  ok('…and so does one placed with “Link”', link.status === 200 && link.data.rows.length === 1 && cols(link) === 'name,email,details', JSON.stringify(link));

  // a question changed in the draft: visitors still answer the old one
  await go({ versions: [version({ blocks: [withForm()] })], blocks: [withForm({ title: 'Say hello', fields: [CONTACT.fields[1], GUESTS] })] });
  const both = await ask('?form=contact');
  ok('a question taken off in the draft keeps its answers while the live form still asks it, after the draft’s own', cols(both) === 'email,guests,name,details' && both.data.rows[0].values.name === 'Sam' && both.data.rows[0].values.details === 'Do you open on Sunday?' && both.data.form.title === 'Say hello', JSON.stringify(both));
  await go({ versions: [version({ blocks: [withForm({ fields: [...CONTACT.fields, GUESTS] })], day: 18 }), version({ blocks: [withForm()], day: 20 })], blocks: [withForm()] });
  ok('…and once it is published it goes, as before', cols(await ask('?form=contact')) === 'name,email,details');

  // two pages with a form of one name: the asked page's questions first
  const TWO = { blocks: [withForm()], pages: [{ slug: 'parties', title: 'Parties', blocks: [withForm({ title: 'Book a party', fields: [CONTACT.fields[1], GUESTS] })] }] };
  await go(TWO, [sentIn(), sentIn({ guests: '12' })]);
  const home = await ask('?form=contact'), party = await ask('?form=contact&page=parties');
  ok('two pages with a form of one name: each opens on its own questions, and no answer is left out', cols(home) === 'name,email,details,guests' && home.data.form.title === 'Write to us' && cols(party) === 'email,guests,name,details' && party.data.form.title === 'Book a party' && party.data.rows.map((r) => r.values.guests).sort().join() === ',12', JSON.stringify([cols(home), cols(party)]));

  // who saw it: the pages visitors have, not the draft's
  await go({ versions: [version({ blocks: [withForm()] })], pages: [{ slug: 'write', title: 'Write', blocks: [withForm()] }] }, [sentIn()], [visit('/', 'a'), visit('/', 'b'), visit('/', 'c'), visit('/write/', 'd')]);
  ok('moved to another page and not published yet, its visitors are the ones of the page it is still on', (await ask('?form=contact&page=write')).data?.last30?.seen === 3, JSON.stringify(await ask('?form=contact&page=write')));
  await go({ versions: [version({ blocks: [] })], blocks: [withForm()] }, [], [visit('/', 'a')]);
  ok('a form nobody has been shown yet was seen by nobody', JSON.stringify((await ask('?form=contact')).data?.last30) === '{"seen":0,"sent":0}', JSON.stringify(await ask('?form=contact')));
  await go({ versions: [version({ pages: [{ slug: 'contact_sections', title: 'Contact', serves: 'contact', blocks: [withForm()] }] })], pages: [{ slug: 'contact_sections', title: 'Contact', serves: 'contact', blocks: [withForm()] }] }, [sentIn()], [visit('/contact/', 'a'), visit('/', 'b')]);
  ok('a form under the Contact page’s own words is counted at that page’s address', (await ask('?form=contact&page=contact_sections')).data?.last30?.seen === 1, JSON.stringify(await ask('?form=contact&page=contact_sections')));
  await go({ versions: [version({ pages: [{ slug: 'our-privacy', title: 'Privacy', serves: 'privacy', blocks: [withForm()] }, { slug: 'staff', title: 'Staff', serves: 'contact', access: 'password', blocks: [withForm()] }] })] }, [sentIn()], [visit('/our-privacy/', 'a'), visit('/privacy/', 'b'), visit('/staff/', 'c'), visit('/contact/', 'd')]);
  ok('…one on a page that stands in for the privacy page, at both; one behind a password, at its own only', (await ask('?form=contact')).data?.last30?.seen === 3, JSON.stringify(await ask('?form=contact')));
  await go({ blocks: [], pages: [{ slug: 'write', title: 'Write', blocks: [withForm()] }] }, [sentIn()], [visit('/write/', 'a'), visit('/write', 'b'), visit('/', 'c')]);
  ok('a site with no version kept goes by its draft, as before', (await ask('?form=contact')).data?.last30?.seen === 2);

  // gone is gone, and a read that fails is never "gone"
  await go({ versions: [version({ blocks: [withForm()], day: 18 }), version({ blocks: [], day: 20 })] });
  const gone = await ask('?form=contact');
  ok('taken away and published, it says so, as before', gone.status === 404 && gone.message === 'That form isn’t on your site any more.', JSON.stringify(gone));
  await go({ versions: [version({ blocks: [withForm()], site: OTHER })] });
  ok('…and another site’s version is never read for it', (await ask('?form=contact')).status === 404);
  for (const [what, table, w] of [['the list of publishes', 'presence_publishes', { versions: [version({ blocks: [withForm()] })] }], ['the live version', 'presence_snapshots', { versions: [version({ blocks: [withForm()] })] }], ['the draft', 'presence_settings', { blocks: [withForm()] }], ['the saved sections', 'presence_content_library', LINKED]]) {
    await go(w);
    db.fail.add(table);
    const r = await ask('?form=contact');
    ok(`${what} can’t be read: it stops and says try again, never “isn’t on your site”`, r.threw === 'ReadFailed', JSON.stringify(r));
    db.fail.delete(table);
  }
}

// ═══ 11. two forms of one name, on two pages (builder item 979) ═══
// A page copied with a form inside a Blocks section, or the ready-made Contact page added twice, gives two pages a
// form of one name. The first one's questions read both pages' messages: an answer only the second asks for was
// dropped, and a question only the first needs refused them. The page a message names decides now.
{
  const GUESTS = { key: 'guests', label: 'How many guests?', type: 'number', required: true };
  const ROOM = { key: 'room', label: 'Which room?', type: 'text', required: true };
  const HOME = withForm({ notify: ['home@shop.example'], fields: [...CONTACT.fields, ROOM] });
  const PARTY = withForm({ title: 'Book a party', confirmation_text: 'See you at the party.', notify: ['party@shop.example'], fields: [...CONTACT.fields, GUESTS] });
  const party = (blocks = [PARTY], slug = 'parties') => ({ slug, title: 'Parties', blocks });
  const two = (more = {}) => version({ blocks: [HOME], pages: [{ slug: 'about-us', title: 'About us', blocks: [] }, party()], ...more });
  const last = () => kept().at(-1)?.fields || {};
  const to = () => JSON.stringify(alerts().map((e) => e.to));
  const FROM_PARTY = { ...SAM, source_page: '/parties/' };

  await world({ versions: [two()], blocks: [HOME], pages: [party()] });
  const r = await said(await post({ ...FROM_PARTY, guests: '12' }));
  await settled();
  ok('a message from the second page is read by that page’s own questions: its answer is kept, and the first page’s question isn’t asked of it', r.status === 200 && last().guests === '12' && kept().length === 1, JSON.stringify([r, last()]));
  ok('…with its own thank-you words, form name and people to tell', r.data?.message === 'See you at the party.' && to() === JSON.stringify(['party@shop.example']) && alerts()[0]?.html.includes('The “Book a party” form'), JSON.stringify([r, to()]));
  emails.length = 0;
  const h = await said(await post({ ...SAM, room: 'Garden' }));
  await settled();
  ok('…and one from the first page by the first’s', h.status === 200 && last().room === 'Garden' && h.data?.message === 'Thanks, we’ll write back.' && to() === JSON.stringify(['home@shop.example']), JSON.stringify([h, last(), to()]));
  const no = await said(await post({ ...FROM_PARTY, guests: '' })), noRoom = await said(await post({ ...SAM, room: '' }));
  ok('what each page needs is still needed there', no.status === 400 && no.field === 'guests' && noRoom.status === 400 && noRoom.field === 'room' && kept().length === 2, JSON.stringify([no, noRoom]));
  ok('the page’s address counts however it is written', (await post({ ...FROM_PARTY, source_page: '/parties', details: 'Without its last slash', guests: '3' })).status === 200 && last().guests === '3' && (await post({ ...FROM_PARTY, source_page: '/parties/index.html', details: 'With its file’s name', guests: '4' })).status === 200 && last().guests === '4', JSON.stringify(last()));
  ok('with scripts off a page doesn’t name itself: its questions tell which one it was', (await post({ ...SAM, details: 'No scripts here', guests: '5' }, true)).headers.get('location') === 'https://shop.example/thanks/' && last().guests === '5', JSON.stringify(last()));

  // the same questions on both, needed on one only
  const NEEDS = withForm({ fields: [{ ...CONTACT.fields[0], required: true }, CONTACT.fields[1], CONTACT.fields[2]] });
  await world({ versions: [version({ blocks: [NEEDS], pages: [party([withForm()])] })] });
  const bare = { ...SAM, name: '' };
  const strict = await said(await post(bare));
  ok('the same questions on both, one of them needed on the first page only: left blank there, it is refused', strict.status === 400 && strict.field === 'name' && !kept().length, JSON.stringify(strict));
  ok('…and on the second page it isn’t', (await post({ ...bare, source_page: '/parties/' })).status === 200 && kept().length === 1);
  // a link to the form opens the first of that name over any other page (lib/popup.ts)
  const over = await said(await post({ ...bare, source_page: '/about-us/' }));
  ok('opened by a link over a page without one, it is the first page’s form', over.status === 400 && over.field === 'name' && kept().length === 1, JSON.stringify(over));
  ok('…filled in, it is taken', (await post({ ...SAM, source_page: '/about-us/' })).status === 200 && kept().length === 2);

  // whose people are told, when the draft has moved on
  const told = async (draft) => { await world({ versions: [two()], ...draft }); await post({ ...FROM_PARTY, guests: '12' }); await settled(); await post({ ...SAM, room: 'Garden' }); await settled(); return to(); };   // one alert out before the next
  const say = (f, who) => ({ ...f, notify: [who] });
  ok('its alerts go where the owner says now, on each page', (await told({ blocks: [say(HOME, 'home.now@shop.example')], pages: [party([say(PARTY, 'party.now@shop.example')])] })) === JSON.stringify(['party.now@shop.example', 'home.now@shop.example']), to());
  ok('…on a page whose address changed in the draft, too', (await told({ blocks: [say(HOME, 'home.now@shop.example')], pages: [party([say(PARTY, 'party.now@shop.example')], 'events')] })) === JSON.stringify(['party.now@shop.example', 'home.now@shop.example']), to());
  ok('…and a form the draft has lost keeps its own, not the other page’s', (await told({ blocks: [], pages: [party([say(PARTY, 'party.now@shop.example')])] })) === JSON.stringify(['party.now@shop.example', 'home@shop.example']), to());
  await world({ versions: [version({ blocks: [say(HOME, 'home@shop.example')] })], pages: [{ slug: 'write', title: 'Write', blocks: [say(HOME, 'home.now@shop.example')] }] });
  await post({ ...SAM, room: 'Garden' }); await settled();
  ok('…one the owner moved to another page goes with it', to() === JSON.stringify(['home.now@shop.example']), to());

  // sections under the Contact page's own words, a new version on its way up, and a site that was never published
  await world({ versions: [version({ blocks: [HOME], pages: [{ slug: 'contact_sections', title: 'Contact', serves: 'contact', blocks: [PARTY] }] })] });
  ok('a form under the Contact page’s own words is that page’s', (await post({ ...SAM, source_page: '/contact/', guests: '6' })).status === 200 && last().guests === '6', JSON.stringify(last()));
  await world({ versions: [version({ blocks: [HOME], pages: [party([withForm()])], made: new Date(Date.now() - 86400_000).toISOString() }), two({ status: 'deploying', made: new Date(Date.now() - 20_000).toISOString() })] });
  const upNow = await said(await post({ ...FROM_PARTY, guests: '7' })), asItWas = await said(await post({ ...FROM_PARTY, details: 'From the page as it was' })), missing = await said(await post({ ...FROM_PARTY, guests: '' }));
  ok('while a new version goes up, that page is read by its old or its new questions, and no other page’s', upNow.status === 200 && kept()[0]?.fields.guests === '7' && asItWas.status === 200 && kept().length === 2 && missing.status === 400 && missing.field === 'guests', JSON.stringify([upNow, asItWas, missing]));
  await world({ blocks: [HOME], pages: [party()] });
  ok('a site that was never published: by its draft’s pages, the same way', (await post({ ...FROM_PARTY, guests: '8' })).status === 200 && last().guests === '8' && (await post({ ...SAM, room: 'Loft' })).status === 200 && last().room === 'Loft', JSON.stringify(last()));
}

// ═══ 12. a health practice's own form that has the built-in one's name (builder item 979) ═══
// The Contact page, the card on Home and "Message us" carry the built-in call back form. A form of the
// owner's named call_back judged its messages too: its extra question refused them on pages that never ask it.
{
  const OFFICE = { key: 'office', label: 'Which office?', type: 'text', required: true };
  const ASKS = [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'phone', label: 'Phone', type: 'phone', required: true }];
  const OWN = { type: 'form', id: 'call_back', title: 'Call our office', kind: 'contact', confirmation_text: 'We’ll ring you.', notify: ['desk@shop.example'], fields: [...ASKS, OFFICE] };
  const CALL = { form_id: 'call_back', name: 'Sam', phone: '(555) 010-0142' };
  const last = () => kept().at(-1)?.fields || {};
  const to = () => JSON.stringify(alerts().map((e) => e.to));
  const dental = (own = OWN, more = {}) => version({ industry: 'dental', blocks: [own], ...more });

  await world({ versions: [dental()], blocks: [OWN] });
  const built = await said(await post({ ...CALL, best_time: 'Evening', source_page: '/contact/' }));
  await settled();
  ok('the Contact page’s built-in form isn’t held to the questions of the owner’s own', built.status === 200 && last().best_time === 'Evening' && built.data?.message === 'Thank you. We’ll call you back soon.', JSON.stringify([built, last()]));
  ok('…and its alert goes to the business, not to the other form’s people', to() === JSON.stringify(['front@shop.example']), to());
  ok('…nor “Message us” and the card on the page that has the owner’s own', (await post({ ...CALL, name: 'Ana', source_page: '/' })).status === 200 && kept().length === 2, JSON.stringify(last()));
  await settled(); emails.length = 0;
  const own = await said(await post({ ...CALL, office: 'Burbank', source_page: '/' }));
  await settled();
  ok('the owner’s own is read by its own questions, with its own words and people', own.status === 200 && last().office === 'Burbank' && own.data?.message === 'We’ll ring you.' && to() === JSON.stringify(['desk@shop.example']), JSON.stringify([own, last(), to()]));
  const blank = await said(await post({ ...CALL, office: '', source_page: '/' }));
  ok('…what it needs is still needed there', blank.status === 400 && blank.field === 'office' && kept().length === 3, JSON.stringify(blank));
  const bare = await said(await post({ ...CALL, phone: '', source_page: '/contact/' }));
  ok('…and so is what the built-in one needs', bare.status === 400 && bare.field === 'phone' && kept().length === 3, JSON.stringify(bare));

  // the owner's own asks a question a page sends nothing for while it is blank
  const PICK = { ...OWN, fields: [...ASKS, { key: 'office', label: 'Which office?', type: 'radio', required: true, choices: ['Burbank', 'Glendale'] }] };
  await world({ versions: [dental(PICK)], blocks: [PICK] });
  ok('a question the built-in page never asked is no reason to refuse it', (await post({ ...CALL, source_page: '/contact/' })).status === 200 && kept().length === 1);
  await world({ versions: [version({ industry: 'plumber', blocks: [PICK] })], blocks: [PICK] });
  const plumber = await said(await post({ ...CALL, source_page: '/contact/' }));
  ok('…on the site of a business without that page, it is still needed', plumber.status === 400 && plumber.field === 'office' && !kept().length, JSON.stringify(plumber));

  // the starter's own five questions, under the owner's words
  const SAME = { ...OWN, fields: [...ASKS, { key: 'best_time', label: 'Best time to call', type: 'radio', choices: ['Morning', 'Afternoon', 'Evening', 'Any time'] }] };
  await world({ versions: [dental(SAME)], blocks: [SAME] });
  const alike = await said(await post({ ...CALL, best_time: 'Morning', source_page: '/' }));
  await settled();
  ok('both ask the same: the owner’s own words and people, as before', alike.status === 200 && alike.data?.message === 'We’ll ring you.' && to() === JSON.stringify(['desk@shop.example']), JSON.stringify([alike, to()]));

  // …and the owner's list of the answers has a column for all of them
  await world({ versions: [dental()], blocks: [OWN] });
  db.tables.presence_visits = [['/', 'a'], ['/contact/', 'b']].map(([path, who]) => ({ site_id: SID, kind: 'pageview', path, ts: new Date(Date.now() - 86400_000).toISOString(), visitor_hash: who }));
  await post({ ...CALL, best_time: 'Evening', source_page: '/contact/' });
  const list = await said(await handleFormAnswers(new Request('https://db.test/functions/v1/presence/forms/answers?form=call_back'), { id: SID }, {}));
  ok('its answers have a column for what the built-in one asks, and count who saw either', (list.data?.form?.fields || []).map((f) => f.key).join() === 'name,phone,office,best_time' && list.data.rows[0].values.best_time === 'Evening' && list.data.last30.seen === 2, JSON.stringify(list));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ A LIVE FORM KEEPS TAKING MESSAGES (builder items 923 and 976): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
