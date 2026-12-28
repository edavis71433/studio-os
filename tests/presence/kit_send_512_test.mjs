// ── Sending a template's change on, through the real routes (builder list item 512, part two) ──
// Drives handleAgency() against the in-memory PostgREST (whole rows back, whatever select=
// says): a template is saved from one client's site and lands on two new ones; the first
// client's site changes; the template is updated from it; the review lists, per site, what
// changed; only the ticked parts are sent; a part that changed after the review is refused;
// the walls hold (another studio, a site not made from the template, another studio's site).
//   deno run --allow-read --allow-env tests/presence/kit_send_512_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { partKey } = await import('../../supabase/functions/presence/lib/kit_setup.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };

const AG = 'aaaaaaaa-0000-4000-8000-000000000001', OTHER = 'aaaaaaaa-0000-4000-8000-000000000002';
const SRC = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', SIB = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';
const NEW = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3', NEW2 = 'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4';
const THEIRS = 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4';
const MEMBER = { agency_id: AG, member_id: '11111111-1111-4111-8111-111111111111', email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const VIEWER = { ...MEMBER, member_id: '33333333-3333-4333-8333-333333333333', email: 'view@studio.example', role: 'designer' };
const THEM = { ...MEMBER, agency_id: OTHER, member_id: '22222222-2222-4222-8222-222222222222', email: 'pat@other.example' };

const QUOTE = () => ({ type: 'form', id: 'quote', title: 'Get a quote from Copper Line Plumbing', kind: 'quote', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }], rules: [], notify: ['jobs@copperline.example'] });
const reserved = (site, name, body) => ({ id: crypto.randomUUID(), site_id: site, kind: 'proposal', name, title: '', body: JSON.stringify(body), updated_at: '2026-11-01T00:00:00Z', deleted_at: null });
const blank = (site) => ({ site_id: site, auto_ack_enquiries: true, enquiry_followups: false, auto_ack_message: '', enquiry_followup_1_message: '', enquiry_followup_2_message: '', enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, invoice_remind_after_days: 2, deal_nudge_days: 3, review_request_after_days: 3 });
db.reset({
  presence_agency_clients: [SRC, SIB, NEW, NEW2].map((s) => ({ agency_id: AG, site_id: s, status: 'active' })).concat([{ agency_id: OTHER, site_id: THEIRS, status: 'active' }]),
  presence_sites: [SRC, SIB, NEW, NEW2, THEIRS].map((id) => ({ id, template_slug: 'harbor', template_version: '1.0.0' })),
  presence_identity: [
    { site_id: SRC, business_name: 'Copper Line Plumbing' }, { site_id: SIB, business_name: 'Fern Bakery' },
    { site_id: NEW, business_name: 'Ridge Plumbing Co' }, { site_id: NEW2, business_name: 'Hill Drains' }, { site_id: THEIRS, business_name: 'Harbor Dental' },
  ],
  presence_settings: [
    { ...blank(SRC), enquiry_followups: true, auto_ack_message: 'Thanks for writing to Copper Line Plumbing.', blocks: [{ type: 'richtext', body: 'Copper Line Plumbing fixes leaks.' }, QUOTE()], pages: [], nav: [] },
    { ...blank(SIB), blocks: [{ ...QUOTE(), title: 'Order a cake' }] },
    blank(NEW), blank(NEW2),
    { ...blank(THEIRS), blocks: [{ ...QUOTE(), title: 'Book a cleaning' }] },
  ],
  presence_appointment_types: [{ id: crypto.randomUUID(), site_id: SRC, name: 'Free estimate', duration_min: 30, price_cents: null, description: '', active: true, sort_order: 0, deleted_at: null }],
  presence_booking_settings: [{ site_id: SRC, enabled: true, slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, auto_confirm: false, intro: '' }],
  presence_sales_templates: [
    reserved(SRC, '__todo_lists__', [{ id: '44444444-4444-4444-8444-444444444444', name: 'Job checklist', items: [{ title: 'Call back', days: 0 }], created_at: 'x' }]),
    { id: crypto.randomUUID(), site_id: SRC, kind: 'proposal', name: 'Standard quote', title: 'Copper Line Plumbing quote', body: 'Guaranteed.', line_items: [{ label: 'Call-out', qty: 1, unit_cents: 9000 }], updated_at: '2026-11-01T00:00:00Z', deleted_at: null },
    reserved(SIB, '__from_template__', { v: 1, kit_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', name: 'Another', at: 'x', by: 'x', to_name: 'Fern Bakery', waiting: [], base: { 'form:#quote': 'abc' } }),
    reserved(THEIRS, '__from_template__', { v: 1, kit_id: '00000000-0000-4000-8000-000000000000', name: 'x', at: 'x', by: 'x', to_name: 'Harbor Dental', waiting: [], base: {} }),
  ],
  presence_starter_kits: [{ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', agency_id: AG, name: 'Just the setup', payload: { version: 1, industry_key: 'generic', offerings: [], faqs: [], voice: { tone_notes: '', preferred_vocabulary: '', never_claim: '' }, theme_tokens: {}, category_order: [], template_slug: '', seo_defaults: { seo_title_pattern: '' } } }],
});
async function call(member, method, route, body) {
  const req = new Request('http://stub.local/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } });
  const res = await handleAgency(req, route, method, member, { kind: 'client', userId: 'u-' + member.member_id, email: member.email }, {});
  return { status: res.status, body: await res.json().catch(() => null) };
}
const settingsOf = (site) => db.tables.presence_settings.find((r) => r.site_id === site);
const formOn = (site) => (settingsOf(site).blocks || []).find((b) => b && b.type === 'form' && b.id === 'quote');
const reservedOf = (site, name) => JSON.parse(db.tables.presence_sales_templates.find((r) => r.site_id === site && r.name === name && !r.deleted_at)?.body || 'null');

// ── a template, and two sites made from it ──
const saved = await call(MEMBER, 'POST', '/agency/kits', { site_id: SRC, name: 'Plumbers', with_pages: true });
const KIT = saved.body.data.id;
await call(MEMBER, 'POST', `/agency/kits/${KIT}/apply`, { site_id: NEW });
await call(MEMBER, 'POST', `/agency/kits/${KIT}/apply`, { site_id: NEW2 });
ok('setup: two sites made from it, each knowing so', reservedOf(NEW, '__from_template__')?.kit_id === KIT && reservedOf(NEW2, '__from_template__')?.kit_id === KIT && formOn(NEW)?.title === 'Get a quote from Ridge Plumbing Co' && !('notify' in formOn(NEW)));
const { sitesFromTemplate } = await import('../../supabase/functions/presence/agency/kit_send.ts');
ok('sites made from it: these two, never a site of another template or another studio', JSON.stringify((await sitesFromTemplate(AG, KIT)).map((x) => x.site_id).sort()) === JSON.stringify([NEW, NEW2].sort()) && (await sitesFromTemplate(AG, null)).length === 3 && (await sitesFromTemplate(OTHER, KIT)).length === 0);
{
  const r = await call(MEMBER, 'GET', `/agency/kits/${KIT}/changes`);
  ok('review: both sites, nothing to send straight after', r.status === 200 && r.body.data.sites.length === 2 && r.body.data.sites.every((s) => s.changes.length === 0), JSON.stringify(r.body).slice(0, 300));
  ok('review: never a site not made from it, nor another studio’s', !JSON.stringify(r.body).includes(SIB) && !JSON.stringify(r.body).includes(THEIRS));
}

// ── the first client's site changes; the template doesn't, until it's updated ──
settingsOf(SRC).blocks[1].fields.push({ key: 'phone', label: 'Phone', type: 'phone' });
settingsOf(SRC).enquiry_followup_2_message = 'One last note from Copper Line Plumbing.';
db.tables.presence_appointment_types.find((t) => t.site_id === SRC).duration_min = 45;
db.tables.presence_sales_templates.find((r) => r.site_id === SRC && r.name === '__todo_lists__').body = JSON.stringify([{ id: '44444444-4444-4444-8444-444444444444', name: 'Job checklist', items: [{ title: 'Call back', days: 0 }, { title: 'Send the quote', days: 2 }], created_at: 'x' }]);
ok('a change on its site isn’t sent anywhere by itself', (await call(MEMBER, 'GET', `/agency/kits/${KIT}/changes`)).body.data.sites.every((s) => s.changes.length === 0));
// Hill Drains changes its own quote form meanwhile, and Ridge sets its own alert address
formOn(NEW2).title = 'Ask Hill Drains for a price';
formOn(NEW).notify = ['owner@ridge.example'];
{
  ok('update: a view-only seat can’t', (await call(VIEWER, 'POST', `/agency/kits/${KIT}/refresh`)).status === 403);
  ok('update: a starter kit has no pages to send on', (await call(MEMBER, 'POST', '/agency/kits/ffffffff-ffff-4fff-8fff-ffffffffffff/refresh')).status === 409);
  const r = await call(MEMBER, 'POST', `/agency/kits/${KIT}/refresh`);
  const kit = db.tables.presence_starter_kits.find((k) => k.id === KIT);
  ok('update: the template is made again from its site, same name and id', r.status === 200 && r.body.data.sites === 2 && kit.name === 'Plumbers' && kit.payload.layout.settings.blocks[1].fields.length === 3 && kit.payload.setup.booking.types[0].duration_min === 45);
  ok('update: and is whole from then on (builder item 1238)', kit.payload.whole === true);
  ok('update: still no alert address of the old business in it', !JSON.stringify(kit.payload).includes('copperline.example'));
}

// ── the review ──
let review;
{
  const r = await call(MEMBER, 'GET', `/agency/kits/${KIT}/changes`);
  review = Object.fromEntries(r.body.data.sites.map((s) => [s.site_id, Object.fromEntries(s.changes.map((c) => [c.key, c]))]));
  const ridge = review[NEW], hill = review[NEW2];
  const todoKey = partKey('todo', 'Job checklist');
  ok('review, Ridge: the form, the booking types and the list changed, the second follow-up is new', ridge['form:#quote']?.kind === 'update' && ridge['booking:types']?.kind === 'update' && ridge[todoKey]?.kind === 'update' && ridge['followups:enquiry_followup_2_message']?.kind === 'add');
  ok('review, Ridge: its own alert address is its own business, not a change of its form', ridge['form:#quote'].kind === 'update');
  ok('review: the words read in each site’s own name', ridge['followups:enquiry_followup_2_message'].template[0] === '“One last note from Ridge Plumbing Co.”' && hill['followups:enquiry_followup_2_message'].template[0] === '“One last note from Hill Drains.”');
  ok('review, Hill: its own change to the form is shown beside the template’s', hill['form:#quote']?.kind === 'theirs' && hill['form:#quote'].site[0].startsWith('Ask Hill Drains for a price') && hill['form:#quote'].template.some((l) => l.startsWith('Phone')));
  ok('review: a viewer may look', (await call(VIEWER, 'GET', `/agency/kits/${KIT}/changes`)).status === 200);
}

// ── the walls ──
{
  const w0 = db.log.length;
  ok('walls: another studio can’t look, update or send', (await call(THEM, 'GET', `/agency/kits/${KIT}/changes`)).status === 404 && (await call(THEM, 'POST', `/agency/kits/${KIT}/refresh`)).status === 404 && (await call(THEM, 'POST', `/agency/kits/${KIT}/send`, { changes: [{ site_id: NEW, key: 'form:#quote', seen: review[NEW]['form:#quote'].seen }] })).status === 404);
  ok('walls: a view-only seat can’t send', (await call(VIEWER, 'POST', `/agency/kits/${KIT}/send`, { changes: [{ site_id: NEW, key: 'form:#quote', seen: review[NEW]['form:#quote'].seen }] })).status === 403);
  const r = await call(MEMBER, 'POST', `/agency/kits/${KIT}/send`, { changes: [{ site_id: SIB, key: 'form:#quote', seen: '' }, { site_id: THEIRS, key: 'form:#quote', seen: '' }] });
  ok('walls: a site not made from it, and another studio’s, are refused', r.status === 200 && r.body.data.sent === 0 && r.body.data.results.every((x) => x.why === 'not_from_template'));
  ok('walls: none of that wrote anything', db.log.slice(w0).filter((c) => c.method !== 'GET').length === 0, db.log.slice(w0).filter((c) => c.method !== 'GET').map((c) => c.method + ' ' + c.url).join(' | '));
  ok('send: nothing ticked is nothing sent', (await call(MEMBER, 'POST', `/agency/kits/${KIT}/send`, { changes: [] })).status === 400);
}

// ── sending the ticked ones ──
{
  const todoKey = partKey('todo', 'Job checklist');
  const w0 = db.log.length;
  const stale = { site_id: NEW, key: 'followups:enquiry_followup_2_message', seen: 'not-what-it-is-now' };
  const r = await call(MEMBER, 'POST', `/agency/kits/${KIT}/send`, { changes: [
    { site_id: NEW, key: 'form:#quote', seen: review[NEW]['form:#quote'].seen },
    { site_id: NEW, key: 'booking:types', seen: review[NEW]['booking:types'].seen },
    { site_id: NEW, key: todoKey, seen: review[NEW][todoKey].seen },
    stale,
    { site_id: NEW2, key: 'form:#quote', seen: review[NEW2]['form:#quote'].seen },
  ] });
  const res = Object.fromEntries(r.body.data.results.map((x) => [x.site_id + '|' + x.key, x]));
  ok('send: the ticked parts went', r.status === 200 && r.body.data.sent === 4 && res[NEW + '|form:#quote'].ok && res[NEW + '|booking:types'].ok && res[NEW + '|' + todoKey].ok && res[NEW2 + '|form:#quote'].ok, JSON.stringify(r.body.data.results));
  ok('send: a part that isn’t what the studio was shown is refused, never written', res[NEW + '|followups:enquiry_followup_2_message'].ok === false && res[NEW + '|followups:enquiry_followup_2_message'].why === 'changed' && settingsOf(NEW).enquiry_followup_2_message === '');
  ok('send: Ridge’s form has the new field, in its name, and keeps its own alert address', formOn(NEW).fields.length === 3 && formOn(NEW).title === 'Get a quote from Ridge Plumbing Co' && formOn(NEW).notify?.[0] === 'owner@ridge.example');
  ok('send: Hill’s own change was replaced, as ticked, with no alert address of the old business', formOn(NEW2).title === 'Get a quote from Hill Drains' && formOn(NEW2).fields.length === 3 && !JSON.stringify(formOn(NEW2)).includes('copperline'));
  ok('send: the booking type changed in place (same row), and stays off as the site had it', db.tables.presence_appointment_types.filter((t) => t.site_id === NEW && !t.deleted_at).length === 1 && db.tables.presence_appointment_types.find((t) => t.site_id === NEW).duration_min === 45);
  const todo = reservedOf(NEW, '__todo_lists__');
  ok('send: the list has the new to-do, under its own id', todo.length === 1 && todo[0].items.length === 2 && todo[0].id !== '44444444-4444-4444-8444-444444444444');
  const writes = db.log.slice(w0).filter((c) => c.method !== 'GET');
  const sites = new Set(writes.flatMap((c) => [...(c.url.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || []), ...[].concat(c.body || []).map((b) => b && b.site_id).filter(Boolean)]).filter((x) => [SRC, SIB, NEW, NEW2, THEIRS].includes(x)));
  ok('send: every write was one of the two sites made from it', [...sites].every((s) => s === NEW || s === NEW2) && sites.size === 2, [...sites].join(', '));
  ok('send: nothing turned a switch or booking on', !writes.some((c) => /"(enabled|auto_ack_enquiries|enquiry_followups|invoice_reminders|review_requests|deal_nudges|quote_expiry_reminders|invoice_overdue_repeat)":true/.test(JSON.stringify(c.body || {}))));
  const after = await call(MEMBER, 'GET', `/agency/kits/${KIT}/changes`);
  const left = Object.fromEntries(after.body.data.sites.map((s) => [s.site_id, s.changes.map((c) => c.key).sort()]));
  ok('send: what was sent is no change any more; what wasn’t still waits', JSON.stringify(left[NEW]) === JSON.stringify(['followups:enquiry_followup_2_message']) && JSON.stringify(left[NEW2]) === JSON.stringify(['booking:types', 'followups:enquiry_followup_2_message', todoKey].sort()));
  ok('send: each site’s history says what came from the template', db.tables.presence_change_events?.some((e) => e.site_id === NEW && /Sent from your “Plumbers” template: the “Get a quote from Ridge Plumbing Co” form on Home; Booking types/.test(String(e.summary || ''))));
  // the right print, sent again: nothing to send there now
  const again = await call(MEMBER, 'POST', `/agency/kits/${KIT}/send`, { changes: [{ site_id: NEW, key: 'form:#quote', seen: review[NEW]['form:#quote'].seen }] });
  ok('send again: a part already sent is refused, not written twice', again.body.data.sent === 0 && ['changed', 'no_change'].includes(again.body.data.results[0].why));
}

// ── the site it was saved from leaves the studio ──
db.tables.presence_agency_clients = db.tables.presence_agency_clients.filter((r) => r.site_id !== SRC);
ok('update: a template whose site has left can’t be updated from it', (await call(MEMBER, 'POST', `/agency/kits/${KIT}/refresh`)).status === 409);

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
