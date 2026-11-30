// ── Builder item 543: each form sends its alerts where it says ──
//   deno run --allow-read --allow-env --allow-net tests/presence/form_alerts_543_test.mjs
// Every form on a site alerted one address. Now a form can name up to three people ("send its
// alerts to"): the careers form to the manager, the catering form to the events person, an
// owner and an office manager both. Left empty, the alert goes where the site's others go.
// Part A is pure (the addresses kept, and never drawn on the page); part B drives a real
// submission on a fake database and mail service. The addresses are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const SID = '54300000-0000-4000-8000-000000000001';
const db = installFakePostgrest();
const fake = globalThis.fetch;
const emails = [];
Deno.env.set('RESEND_KEY', 'test-resend-key');
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const { cleanNotify, normalizeFormDefinition, renderForm, MAX_NOTIFY } = await import(`${P}/lib/forms.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { handleFormSubmit } = await import(`${P}/routes/commercial.ts`);
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');

// ═══ A · the addresses a form keeps ═══
{
  ok('up to three plain addresses, in lower case, no repeats', JSON.stringify(cleanNotify(['Manager@Shop.example', 'events@shop.example', 'manager@shop.example', 'owner@shop.example', 'fourth@shop.example'])) === JSON.stringify(['manager@shop.example', 'events@shop.example', 'owner@shop.example']) && MAX_NOTIFY === 3);
  ok('typed words with commas work too', JSON.stringify(cleanNotify('a@shop.example, b@shop.example;c@shop.example')) === JSON.stringify(['a@shop.example', 'b@shop.example', 'c@shop.example']));
  ok('anything that isn’t a plain address is left out', JSON.stringify(cleanNotify(['not an email', 'x@y', '"a,b"@shop.example', 'Name <a@shop.example>', 'ok@shop.example'])) === JSON.stringify(['ok@shop.example']));
  ok('nothing, or nothing usable, is none', cleanNotify(null).length === 0 && cleanNotify('').length === 0 && cleanNotify(['nope']).length === 0);
  const RAW = { type: 'form', id: 'careers', title: 'Careers', kind: 'quote', notify: ['jobs@shop.example', 'bad address'], fields: [{ key: 'email', label: 'Email', type: 'email', required: true }] };
  const def = normalizeFormDefinition(RAW).form;
  ok('a form keeps its own addresses', JSON.stringify(def.notify) === JSON.stringify(['jobs@shop.example']));
  ok('a form without any keeps none (it looks exactly as before)', !('notify' in normalizeFormDefinition({ ...RAW, notify: [] }).form) && !('notify' in normalizeFormDefinition({ ...RAW, notify: undefined }).form));
  const html = renderForm(def, { esc, attr, safeHref, formEndpoint: 'https://db.test/f' });
  ok('the addresses are never drawn on the page, nor in its scripts', !html.includes('jobs@shop.example') && !/notify/.test(html));
}

// ═══ B · a real submission ═══
const FN = 'https://db.test/functions/v1/presence';
const EP = `${FN}/forms/${SID}/submit`;
const FORMS = [
  { type: 'form', id: 'careers', title: 'Careers', kind: 'quote', notify: ['manager@shop.example', 'owner@shop.example'], fields: [{ key: 'name', label: 'Name', type: 'text' }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'About you', type: 'textarea' }] },
  { type: 'form', id: 'general', title: 'Say hello', kind: 'contact', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'details', label: 'Message', type: 'textarea' }] },
];
const seed = () => {
  db.reset({
    presence_sites: [{ id: SID, client_id: null, custom_domain: 'shop.example' }],
    presence_settings: [{ site_id: SID, blocks: FORMS, pages: [] }],
    presence_identity: [{ site_id: SID, business_name: 'Example Shop', email: 'front@shop.example' }],
  });
  emails.length = 0;
};
const post = (fields) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_kind: 'contact', source_page: '/', _hp: '', ...fields })) fd.append(k, v);
  return handleFormSubmit(new Request(EP, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), SID, visitorCors());
};
const settle = async (n) => { const end = Date.now() + 3000; while (emails.length < n && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); await new Promise((r) => setTimeout(r, 60)); };
const alerts = () => emails.filter((e) => /^New /.test(String(e.subject || '')));
{
  seed();
  const r = await post({ form_id: 'careers', form_kind: 'quote', name: 'Sam', email: 'sam@applicant.example', details: 'Five years in retail.' });
  ok('the careers form takes the application', r.status === 200);
  await settle(2);
  const to = alerts().map((e) => e.to).sort();
  ok('its alert goes to each of its own people, and not to the usual address', JSON.stringify(to) === JSON.stringify(['manager@shop.example', 'owner@shop.example']), JSON.stringify(to));
  ok('…each says why it came to them', alerts().every((e) => e.html.includes('The “Careers” form on your website sends its enquiries to this address.')));
  ok('…with the enquiry in it, as every alert has', alerts().every((e) => e.html.includes('sam@applicant.example') && e.html.includes('Five years in retail.')));
}
{
  seed();
  await post({ form_id: 'general', email: 'pat@customer.example', details: 'Are you open Sunday?' });
  await settle(1);
  ok('a form without its own addresses tells the usual one, as before', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['front@shop.example']) && !alerts()[0].html.includes('sends its enquiries to this address'));
}
{
  seed();
  await post({ form_kind: 'contact', name: 'Lee', email: 'lee@customer.example', message: 'Hello there' });
  await settle(1);
  ok('the site’s own contact form tells the usual one, as before', JSON.stringify(alerts().map((e) => e.to)) === JSON.stringify(['front@shop.example']));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ EACH FORM SENDS ITS ALERTS WHERE IT SAYS (builder item 543): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
