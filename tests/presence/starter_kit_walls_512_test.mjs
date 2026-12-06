// ── The walls around a template's set-up (builder list item 512) ──────────────
// "Save as a template" now reads far more of a site than its pages: its booking types
// and booking settings, follow-up words and switches, to-do lists, checklists and
// proposal templates, all from tables that also hold private things (the owner's
// calendar address, the "log this email" address, domain notes, sent proposals) and
// beside other clients' rows. This suite drives the real handleAgency() against the
// in-memory PostgREST, with two studios and three of their clients, every one of them
// holding marked rows, and proves:
//   · saving reads only the one site, and the template holds none of another studio's
//     or another client's rows, and none of its own site's records or private addresses;
//   · a form's own alert addresses and thank-you link stay behind;
//   · a studio can't save from, or apply to, a site that isn't its own, nor apply
//     another studio's template;
//   · landing writes only the new site, carries nothing private, turns nothing on, and
//     the new site keeps which template it came from and what waits.
// The pretend server hands back WHOLE rows (it ignores select=), so a column the code
// didn't name would show up here.
//   deno run --allow-read --allow-env tests/presence/starter_kit_walls_512_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { SETUP_SWITCHES } = await import('../../supabase/functions/presence/lib/kit_setup.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };

const AG = 'aaaaaaaa-0000-4000-8000-000000000001', OTHER = 'aaaaaaaa-0000-4000-8000-000000000002';
const SRC = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';      // my client, saved as the template
const SIB = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';      // my other client
const NEW = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';      // my new client, made from the template
const THEIRS = 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4';   // another studio's client
const SITES = { SRC, SIB, NEW, THEIRS };
const MEMBER = { agency_id: AG, member_id: '11111111-1111-4111-8111-111111111111', email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const THEM = { ...MEMBER, agency_id: OTHER, member_id: '22222222-2222-4222-8222-222222222222', email: 'pat@other.example' };

// every site's own rows; a private or record value carries MK_<site> so a leak can't hide
function seed() {
  const reserved = (site, name, body) => ({ id: crypto.randomUUID(), site_id: site, kind: 'proposal', name, title: '', body: JSON.stringify(body), created_by: 'x', updated_at: '2026-11-01T00:00:00Z', deleted_at: null });
  const t = {
    presence_agency_clients: [
      { agency_id: AG, site_id: SRC, status: 'active' }, { agency_id: AG, site_id: SIB, status: 'active' }, { agency_id: AG, site_id: NEW, status: 'active' },
      { agency_id: OTHER, site_id: THEIRS, status: 'active' },
    ],
    presence_sites: [
      { id: SRC, template_slug: 'harbor', template_version: '1.0.0', client_id: 'cl-src' }, { id: SIB, template_slug: 'meadow', client_id: 'cl-sib' },
      { id: NEW, template_slug: 'atelier', template_version: '1.0.0', client_id: 'cl-new' }, { id: THEIRS, template_slug: 'slate', client_id: 'cl-theirs' },
    ],
    presence_identity: [
      { site_id: SRC, business_name: 'Copper Line Plumbing', email: 'MK_SRC_identity@copperline.example', phone: '555-0100-MK_SRC' },
      { site_id: SIB, business_name: 'Fern Bakery', email: 'MK_SIB_identity@fern.example' },
      { site_id: NEW, business_name: 'Ridge Plumbing Co', email: 'owner@ridge.example' },
      { site_id: THEIRS, business_name: 'Harbor Dental', email: 'MK_THEIRS_identity@harbor.example' },
    ],
    presence_settings: [
      { site_id: SRC, industry_key: 'plumbing', auto_ack_enquiries: true, enquiry_followups: true, invoice_reminders: true, invoice_overdue_repeat: false, quote_expiry_reminders: false, review_requests: true, deal_nudges: false,
        auto_ack_message: 'Thanks for writing to Copper Line Plumbing.', enquiry_followup_1_message: 'Still need a hand from Copper Line Plumbing?', enquiry_followup_2_message: '',
        enquiry_followup_1_days: 2, enquiry_followup_2_days: 6, invoice_remind_after_days: 2, deal_nudge_days: 3, review_request_after_days: 4,
        google_tag_id: 'MK_SRC_gtag', mailing_address: 'MK_SRC_mailing',
        blocks: [
          { type: 'richtext', title: 'Welcome', body: 'Copper Line Plumbing fixes leaks.' },
          { type: 'form', id: 'quote', title: 'Get a quote', kind: 'quote', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }], rules: [], notify: ['mk_src_notify@copperline.example'], redirect_url: 'https://mk-src-redirect.example/thanks' },
        ],
        pages: [{ slug: 'jobs', title: 'Jobs', blocks: [{ type: 'stack', items: [{ kind: 'form', form: { type: 'form', id: 'apply', title: 'Apply', kind: 'contact', fields: [{ key: 'email', label: 'Email', type: 'email' }], rules: [], notify: ['mk_src_jobs@copperline.example'] } }] }] }],
        nav: [{ label: 'Jobs', href: '/jobs/' }, { label: 'Call', href: 'tel:555-0100' }] },
      { site_id: SIB, auto_ack_message: 'MK_SIB_words', enquiry_followups: true, blocks: [{ type: 'form', id: 'order', fields: [{ key: 'x', label: 'MK_SIB_form', type: 'text' }], rules: [], notify: ['mk_sib@fern.example'] }] },
      { site_id: NEW, auto_ack_enquiries: true, enquiry_followups: false, invoice_reminders: false, review_requests: false, auto_ack_message: '', enquiry_followup_1_message: '', enquiry_followup_2_message: '', enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, invoice_remind_after_days: 2, deal_nudge_days: 3, review_request_after_days: 3 },
      { site_id: THEIRS, auto_ack_message: 'MK_THEIRS_words', enquiry_followups: true },
    ],
    presence_appointment_types: [
      { id: crypto.randomUUID(), site_id: SRC, name: 'Free estimate', duration_min: 30, price_cents: null, description: 'Copper Line Plumbing comes to you', active: true, sort_order: 0, deleted_at: null },
      { id: crypto.randomUUID(), site_id: SRC, name: 'MK_SRC_removedtype', duration_min: 30, active: true, sort_order: 1, deleted_at: '2026-10-01T00:00:00Z' },
      { id: crypto.randomUUID(), site_id: SIB, name: 'MK_SIB_type', duration_min: 30, active: true, sort_order: 0, deleted_at: null },
      { id: crypto.randomUUID(), site_id: THEIRS, name: 'MK_THEIRS_type', duration_min: 30, active: true, sort_order: 0, deleted_at: null },
    ],
    presence_booking_settings: [
      { site_id: SRC, enabled: true, weekly: [[{ start: '07:15', end: '16:45' }], [], [], [], [], [], []], closed_dates: ['2026-12-24'], timezone: 'America/Denver', slot_interval_min: 60, buffer_min: 15, lead_time_hours: 12, max_days_ahead: 21, auto_confirm: false, intro: 'Copper Line Plumbing will confirm your time.' },
      { site_id: SIB, enabled: true, intro: 'MK_SIB_intro', slot_interval_min: 30 },
      { site_id: THEIRS, enabled: true, intro: 'MK_THEIRS_intro', slot_interval_min: 30 },
    ],
    presence_sales_templates: [
      { id: crypto.randomUUID(), site_id: SRC, kind: 'proposal', name: 'Standard quote', title: 'Copper Line Plumbing quote', body: 'Work guaranteed for a year.', line_items: [{ label: 'Call-out', qty: 1, unit_cents: 9000 }, { __meta__: { tax_pct: 8, revised_from: 'MK_SRC_trail' } }], created_by: 'MK_SRC_author', updated_at: '2026-11-02T00:00:00Z', deleted_at: null },
      { id: crypto.randomUUID(), site_id: SRC, kind: 'contract', name: 'MK_SRC_contract', body: 'MK_SRC_contract', updated_at: '2026-11-02T00:00:00Z', deleted_at: null },
      reserved(SRC, '__todo_lists__', [{ id: '33333333-3333-4333-8333-333333333333', name: 'Job checklist', items: [{ title: 'Call Copper Line Plumbing’s customer back', days: 0 }], created_at: 'x' }]),
      reserved(SRC, '__project_templates__', [{ id: '44444444-4444-4444-8444-444444444444', name: 'Bathroom refit', created_at: 'x', milestones: [{ title: 'Survey', tasks: [{ title: 'Measure up', due_days: 2 }] }] }]),
      reserved(SRC, '__booking_options__', { self_manage: true, calendar_url: 'https://mk-src-calendar.example/private.ics', calendar_host: 'mk-src-calendar.example' }),
      reserved(SRC, '__email_log__', { address: 'MK_SRC_emaillog@in.example' }),
      reserved(SRC, '__domain_notes__', { note: 'MK_SRC_domainnote' }),
      reserved(SRC, '__calendar_feed__', { token: 'MK_SRC_feed' }),
      reserved(SRC, '__copied_from__', { from: 'MK_SRC_copied', sections: [], media: [], kept: false }),
      { id: crypto.randomUUID(), site_id: SIB, kind: 'proposal', name: 'MK_SIB_proposal', title: 'MK_SIB_proposal', body: '', line_items: [], updated_at: '2026-11-01T00:00:00Z', deleted_at: null },
      reserved(SIB, '__todo_lists__', [{ id: '55555555-5555-4555-8555-555555555555', name: 'MK_SIB_todo', items: [{ title: 'MK_SIB_todo', days: 1 }], created_at: 'x' }]),
      { id: crypto.randomUUID(), site_id: THEIRS, kind: 'proposal', name: 'MK_THEIRS_proposal', title: 'MK_THEIRS_proposal', body: '', line_items: [], updated_at: '2026-11-01T00:00:00Z', deleted_at: null },
      reserved(THEIRS, '__todo_lists__', [{ id: '66666666-6666-4666-8666-666666666666', name: 'MK_THEIRS_todo', items: [{ title: 'MK_THEIRS_todo', days: 1 }], created_at: 'x' }]),
    ],
    presence_offerings: [{ id: crypto.randomUUID(), site_id: SRC, name: 'Leak repair', category: 'Repairs', description: '', price_text: '', sort_order: 0, is_visible: true, deleted_at: null }, { id: crypto.randomUUID(), site_id: SIB, name: 'MK_SIB_offering', is_visible: true, deleted_at: null }],
    presence_faqs: [{ id: crypto.randomUUID(), site_id: THEIRS, question: 'MK_THEIRS_faq', answer: 'MK_THEIRS_faq', is_visible: true, deleted_at: null }],
    presence_contacts: [{ id: crypto.randomUUID(), site_id: SRC, email: 'MK_SRC_contact@x.example', name: 'MK_SRC_contact' }, { id: crypto.randomUUID(), site_id: THEIRS, email: 'MK_THEIRS_contact@x.example' }],
    presence_form_submissions: [{ id: crypto.randomUUID(), site_id: SRC, message: 'MK_SRC_enquiry', email: 'MK_SRC_lead@x.example' }],
    presence_appointments: [{ id: crypto.randomUUID(), site_id: SRC, customer_name: 'MK_SRC_appt', customer_email: 'MK_SRC_appt@x.example', status: 'confirmed' }],
    presence_reviews: [{ id: crypto.randomUUID(), site_id: SRC, body: 'MK_SRC_review', status: 'approved' }],
    presence_deals: [{ id: crypto.randomUUID(), site_id: SRC, title: 'MK_SRC_deal' }],
    presence_deal_tasks: [{ id: crypto.randomUUID(), site_id: SRC, title: 'MK_SRC_dealtask' }],
    presence_invoices: [{ id: crypto.randomUUID(), site_id: SRC, number: 'MK_SRC_invoice' }],
    presence_proposals: [{ id: crypto.randomUUID(), site_id: SRC, title: 'MK_SRC_sentproposal', line_items: [] }],
    presence_starter_kits: [{ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', agency_id: OTHER, name: 'MK_THEIRS_kit', payload: { version: 1, industry_key: 'dental', offerings: [{ name: 'MK_THEIRS_kitoffering', category: 'x', description: '', price_text: '', sort_order: 0 }], faqs: [], voice: { tone_notes: '', preferred_vocabulary: '', never_claim: '' }, theme_tokens: {}, category_order: [], template_slug: '', seo_defaults: { seo_title_pattern: '' } } }],
  };
  db.reset(t);
}
async function call(member, method, route, body) {
  const req = new Request('http://stub.local/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } });
  const res = await handleAgency(req, route, method, member, { kind: 'client', userId: 'u-' + member.member_id, email: member.email }, {});
  return { status: res.status, body: await res.json().catch(() => null) };
}
const markers = (s, who) => (String(s).match(new RegExp(`MK_${who}_[A-Za-z]+|mk[-_]${who.toLowerCase()}[-_][a-z]+`, 'g')) || []);
const anyMarker = (s) => /MK_[A-Z]+_|mk[-_](src|sib|theirs)[-_]/.test(String(s));
const otherSites = (s, mine) => Object.entries(SITES).filter(([, id]) => id !== mine && String(s).includes(id)).map(([k]) => k);

// ── saving a template ──
seed();
const before = db.log.length;
const saved = await call(MEMBER, 'POST', '/agency/kits', { site_id: SRC, name: 'Plumbers', with_pages: true });
const kitRow = db.tables.presence_starter_kits.find((k) => k.agency_id === AG);
const payload = JSON.stringify(kitRow?.payload || {});
ok('save: 200, kept in this studio’s own templates', saved.status === 200 && kitRow && kitRow.name === 'Plumbers' && kitRow.created_from_site === SRC);
ok('save: it says what the set-up holds', saved.body.data.kind === 'template' && saved.body.data.setup && saved.body.data.setup.booking_types === 1 && saved.body.data.setup.forms === 2 && saved.body.data.setup.todo_lists === 1 && saved.body.data.setup.proposals === 1 && saved.body.data.setup.project_templates === 1);
const reads = db.log.slice(before).filter((c) => c.method === 'GET');
ok('save: every read named the one site saved, never another client or studio', reads.length > 5 && reads.every((c) => otherSites(c.url, SRC).length === 0), reads.filter((c) => otherSites(c.url, SRC).length).map((c) => c.url).join(' | '));
ok('save: none of another client’s rows (my other client, another studio’s)', !markers(payload, 'SIB').length && !markers(payload, 'THEIRS').length, [...markers(payload, 'SIB'), ...markers(payload, 'THEIRS')].join(', '));
ok('save: none of its own site’s records or private addresses: contacts, enquiries, bookings, reviews, deals, invoices, sent proposals, the calendar, the email log, domain notes, business details', !markers(payload, 'SRC').length, markers(payload, 'SRC').join(', '));
ok('save: a form’s own alert addresses and thank-you link stayed behind', !payload.includes('mk_src_notify') && !payload.includes('mk_src_jobs') && !payload.includes('mk-src-redirect'));
ok('save: never the booking hours, closed dates or time zone', !payload.includes('07:15') && !payload.includes('2026-12-24') && !payload.includes('America/Denver'));
ok('save: what it should keep is there (booking type, forms, words, list, checklist, proposal template)', ['Free estimate', 'Get a quote', 'Still need a hand from Copper Line Plumbing?', 'Job checklist', 'Bathroom refit', 'Standard quote'].every((w) => payload.includes(w)));
ok('save: which follow-ups were on is kept, as a list (never written anywhere yet)', JSON.stringify(kitRow.payload.setup.followups.on) === JSON.stringify(['auto_ack_enquiries', 'enquiry_followups', 'invoice_reminders', 'review_requests']) && kitRow.payload.setup.booking.on === true);
ok('save: nothing was written to any site', db.writes('presence_').filter((c) => !c.url.startsWith('/rest/v1/presence_starter_kits')).length === 0);

// ── the walls between studios ──
{
  const n0 = db.tables.presence_starter_kits.length, w0 = db.log.length;
  ok('save: another studio’s site is not found, and nothing is kept', (await call(MEMBER, 'POST', '/agency/kits', { site_id: THEIRS, name: 'Theirs', with_pages: true })).status === 404 && db.tables.presence_starter_kits.length === n0);
  ok('save: …nor mine for them', (await call(THEM, 'POST', '/agency/kits', { site_id: SRC, name: 'Mine now', with_pages: true })).status === 404 && db.tables.presence_starter_kits.length === n0);
  ok('apply: another studio can’t use my template, even on its own site', (await call(THEM, 'POST', `/agency/kits/${kitRow.id}/apply`, { site_id: THEIRS })).status === 404);
  ok('apply: my template can’t land on another studio’s site', (await call(MEMBER, 'POST', `/agency/kits/${kitRow.id}/apply`, { site_id: THEIRS })).status === 404);
  ok('apply: …nor theirs on mine', (await call(MEMBER, 'POST', '/agency/kits/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/apply', { site_id: NEW })).status === 404);
  const writes = db.log.slice(w0).filter((c) => c.method !== 'GET');
  ok('walls: none of that wrote anything at all', writes.length === 0, writes.map((c) => c.method + ' ' + c.url).join(' | '));
}

// ── landing it on my new client ──
{
  const w0 = db.log.length;
  const r = await call(MEMBER, 'POST', `/agency/kits/${kitRow.id}/apply`, { site_id: NEW });
  ok('apply: 200', r.status === 200, JSON.stringify(r.body).slice(0, 300));
  const writes = db.log.slice(w0).filter((c) => c.method !== 'GET');
  const stray = writes.filter((c) => {
    const bodies = Array.isArray(c.body) ? c.body : [c.body || {}];
    const sitesInBody = bodies.map((b) => b && b.site_id).filter(Boolean);
    return sitesInBody.some((s) => s !== NEW) || otherSites(c.url, NEW).length > 0 || (!sitesInBody.length && !c.url.includes(NEW));
  });
  ok('apply: every write was the new site’s own', writes.length > 4 && stray.length === 0, stray.map((c) => c.method + ' ' + c.url).join(' | '));
  const mine = JSON.stringify(Object.fromEntries(Object.entries(db.tables).map(([t, rows]) => [t, (rows || []).filter((x) => x && (x.site_id === NEW || x.id === NEW))])));
  ok('apply: the new site holds none of another client’s rows', !markers(mine, 'SIB').length && !markers(mine, 'THEIRS').length);
  ok('apply: …and nothing private or recorded from the site the template came from', !anyMarker(mine), (mine.match(/MK_[A-Z]+_[A-Za-z]+|mk[-_][a-z]+[-_][a-z]+/g) || []).join(', '));
  const types = db.tables.presence_appointment_types.filter((x) => x.site_id === NEW);
  ok('apply: the booking types came, in the new business’s name', types.length === 1 && types[0].name === 'Free estimate' && types[0].description === 'Ridge Plumbing Co comes to you');
  const book = db.tables.presence_booking_settings.find((x) => x.site_id === NEW);
  ok('apply: how booking works came, with booking OFF and none of the old hours', book && book.enabled === false && book.slot_interval_min === 60 && book.buffer_min === 15 && !('weekly' in book) && !('timezone' in book) && book.intro === 'Ridge Plumbing Co will confirm your time.');
  const st = db.tables.presence_settings.find((x) => x.site_id === NEW);
  ok('apply: no switch was turned on', SETUP_SWITCHES.every((k) => st[k] !== true || k === 'auto_ack_enquiries') && st.enquiry_followups === false && st.invoice_reminders === false && st.review_requests === false);
  ok('apply: no write anywhere set a switch or booking on', !writes.some((c) => { const b = JSON.stringify(c.body || {}); return /"enabled":true/.test(b) || SETUP_SWITCHES.some((k) => new RegExp(`"${k}":true`).test(b)); }));
  ok('apply: the words and days came, in the new business’s name', st.auto_ack_message === 'Thanks for writing to Ridge Plumbing Co.' && st.enquiry_followup_1_message === 'Still need a hand from Ridge Plumbing Co?' && st.enquiry_followup_1_days === 2 && st.enquiry_followup_2_days === 6 && st.review_request_after_days === 4);
  const own = (name) => db.tables.presence_sales_templates.filter((x) => x.site_id === NEW && x.name === name && !x.deleted_at);
  const todo = JSON.parse(own('__todo_lists__')[0]?.body || '[]'), proj = JSON.parse(own('__project_templates__')[0]?.body || '[]');
  ok('apply: the to-do list and the checklist came, each with its own new id', todo.length === 1 && todo[0].name === 'Job checklist' && todo[0].id !== '33333333-3333-4333-8333-333333333333' && todo[0].items[0].title === 'Call Ridge Plumbing Co’s customer back' && proj.length === 1 && proj[0].id !== '44444444-4444-4444-8444-444444444444');
  const prop = own('Standard quote')[0];
  ok('apply: the proposal template came, without the trail, made by whoever applied it', prop && prop.kind === 'proposal' && prop.title === 'Ridge Plumbing Co quote' && !JSON.stringify(prop.line_items).includes('revised_from') && prop.created_by === 'eric@studio.example');
  ok('apply: no private row of the old site came: no calendar, email log, domain notes, feed', ['__booking_options__', '__email_log__', '__domain_notes__', '__calendar_feed__'].every((n) => own(n).length === 0));
  const forms = JSON.stringify(st.blocks || []) + JSON.stringify(st.pages || []);
  ok('apply: the forms came on their pages, alerting the new site’s own address', forms.includes('Get a quote') && forms.includes('"apply"') && !forms.includes('notify') && !forms.includes('redirect_url'));
  const rec = JSON.parse(own('__from_template__')[0]?.body || 'null');
  ok('apply: the new site keeps which template it came from and what waits, never the old business’s name', rec && rec.kit_id === kitRow.id && rec.name === 'Plumbers' && JSON.stringify(rec.waiting) === JSON.stringify(['booking', 'enquiry_followups', 'invoice_reminders', 'review_requests']) && rec.to_name === 'Ridge Plumbing Co' && !JSON.stringify(rec).includes('Copper Line'));
  ok('apply: …and how each part landed, for a later change to the template', ['form:#quote', 'form:jobs#apply', 'booking:types', 'booking:window', 'followups:auto_ack_message', 'todo:job checklist', 'project:bathroom refit', 'proposal:standard quote'].every((k) => typeof rec.base[k] === 'string'));
  ok('apply: the answer says what landed and what waits', r.body.data.setup && r.body.data.setup.applied.types === 1 && r.body.data.setup.applied.proposals === 1 && r.body.data.setup.waiting.includes('booking'));
  // a second time: everything is the new site's own now, so nothing lands twice
  const again = await call(MEMBER, 'POST', `/agency/kits/${kitRow.id}/apply`, { site_id: NEW });
  ok('apply again: fill-only-empty, nothing twice', again.status === 200 && db.tables.presence_appointment_types.filter((x) => x.site_id === NEW).length === 1 && own('Standard quote').length === 1 && JSON.parse(own('__todo_lists__')[0].body).length === 1);
  ok('apply again: the record still points at the template', JSON.parse(own('__from_template__')[0].body).kit_id === kitRow.id);
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
