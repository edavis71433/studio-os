// ── Builder item 923: a form on a live site keeps taking messages while its draft changes ──
//   deno run --allow-read --allow-env --allow-net tests/presence/live_forms_923_test.mjs
// A form posts its name (`form_id`), and the route looked that name up in the draft. So a form taken
// off a page, cut and pasted back, or placed with "Link" stopped taking messages on the live site,
// days before anyone published the change ("That form is no longer available."), and a question
// changed in the draft refused the answers to the one visitors still saw. The form is now looked for
// in the version that is live, by its own questions, and then in the draft (lib/live_forms.ts). A read
// that fails is never "no such form": it says try again. A real submission on the stand-in database.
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
  if (u.startsWith('https://shop.example/')) return new Response(null, { status: 200 });   // the site's own "didn't send" page is there
  if (slow && method === 'GET' && u.includes(`/rest/v1/${slow}?`)) throw new DOMException('The signal has been aborted', 'TimeoutError');
  const r = await fake(url, init);
  const select = u.includes('/rest/v1/presence_snapshots?') ? new URL(u).searchParams.get('select') : '';
  return r.ok && method === 'GET' && select.includes('->') ? new Response(JSON.stringify((await r.json()).map((row) => parts(row, select))), { status: 200 }) : r;
};
const { handleFormSubmit } = await import('../../supabase/functions/presence/routes/commercial.ts');
const { QUOTE_SERVICE_CHOICES } = await import('../../supabase/functions/presence/lib/forms.ts');
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');

// ═══ the site: what visitors see (live), and what its owner is working on (draft) ═══
const CONTACT = { type: 'form', id: 'contact', title: 'Write to us', kind: 'contact', confirmation_text: 'Thanks, we’ll write back.', fields: [{ key: 'name', label: 'Your name', type: 'text' }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'Message', type: 'textarea' }] };
const withForm = (more = {}) => ({ ...structuredClone(CONTACT), ...more });
const at = (n) => new Date(Date.UTC(2026, 11, n)).toISOString();
let made = 0;
/** One version that went out: its publish row, and the copy kept of it. */
const version = ({ blocks = [], pages = [], offerings = [], industry = null, day = 20, status = 'live', site = SID, held = site, kept = true } = {}) => {
  made++;
  return {
    pub: { id: id(made), site_id: site, kind: 'publish', status, snapshot_id: id(1000 + made), created_at: at(day) },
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

const passed = results.filter(Boolean).length;
console.log(`\n════ A LIVE FORM KEEPS TAKING MESSAGES (builder item 923): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
