// ── A template's set-up (builder list item 512) — the pure rules ──────────────
// Nov 29 review, file 11 finding 1: "Save as a template" copied pages, look, services
// and FAQs, and nothing of how the business runs. lib/kit_setup.ts decides what else
// travels (booking types and how booking works, follow-up words and days, the review
// ask, saved to-do lists and project checklists, proposal templates) and what landing
// it may touch. These checks lock its three rules:
//   1. nothing is sent and nothing goes live: no switch is ever turned on, booking stays
//      off, and what the template had on is listed as waiting;
//   2. fill-only-empty: the site's own words, days, lists, templates and types are kept;
//   3. set-up only: no business facts, no private addresses, no Studio OS settings rows,
//      no trail to another client's records, and a form's own alert addresses stay behind.
//   deno run --allow-read tests/presence/kit_setup_512_test.mjs
const { buildSetup, normalizeSetup, planSetup, setupSummary, setupBase, formPrints, formsOf, mergeSaved, normalizeFromTemplate, stillWaiting, proposalItems, printOf, typePrint, partKey, SETUP_SWITCHES, SETUP_COLUMNS, WAITING_WORDS, isReservedName } = await import('../../supabase/functions/presence/lib/kit_setup.ts');
const { formsForCopy } = await import('../../supabase/functions/presence/lib/site_layout.ts');
const { savedTodoLists } = await import('../../supabase/functions/presence/lib/todo_templates.ts');
const { savedTemplates } = await import('../../supabase/functions/presence/lib/project_templates.ts');
const { composeDoNext } = await import('../../supabase/functions/presence/lib/do_next.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };
const U = (n) => `0000000${n}-0000-4000-8000-00000000000${n}`.slice(-36);
const ID1 = '11111111-1111-4111-8111-111111111111', ID2 = '22222222-2222-4222-8222-222222222222';

// a source site's rows, as whole rows (more columns than a template may take)
const SRC = {
  types: [
    { id: ID1, site_id: 'src', name: 'Free estimate at Copper Line', duration_min: 30, price_cents: null, description: 'Copper Line Plumbing comes to you', active: true, sort_order: 0, created_at: 'x' },
    { id: ID2, site_id: 'src', name: 'Drain clean', duration_min: 60, price_cents: 12000, description: '', active: false, sort_order: 1 },
    { id: U(3), site_id: 'src', name: 'Removed one', duration_min: 30, active: true, sort_order: 2, deleted_at: '2026-11-01T00:00:00Z' },
  ],
  booking: { site_id: 'src', enabled: true, weekly: [[{ start: '08:00', end: '17:00' }]], closed_dates: ['2026-12-25'], timezone: 'America/Denver', slot_interval_min: 45, buffer_min: 15, lead_time_hours: 24, max_days_ahead: 30, auto_confirm: true, intro: 'Pick a time and Copper Line Plumbing will confirm.', calendar_url: 'https://calendar.example/private/feed.ics' },
  settings: {
    site_id: 'src', auto_ack_enquiries: true, enquiry_followups: true, invoice_reminders: false, invoice_overdue_repeat: false, quote_expiry_reminders: true, review_requests: true, deal_nudges: false,
    auto_ack_message: 'Thanks for writing to Copper Line Plumbing. We reply within the hour.', enquiry_followup_1_message: 'Still need a plumber? Copper Line Plumbing can come today.', enquiry_followup_2_message: '',
    enquiry_followup_1_days: 2, enquiry_followup_2_days: 5, invoice_remind_after_days: 2, deal_nudge_days: 3, review_request_after_days: 5,
    blocks: [{ type: 'richtext', body: 'not set-up' }], google_tag_id: 'G-SECRET', mailing_address: '1 Private Way',
  },
  todo: [
    { id: ID1, name: 'New job at Copper Line', items: [{ title: 'Call Copper Line Plumbing back', days: 0 }, { title: 'Send the quote', days: 2 }], created_at: 'x' },
    { id: 'not-an-id', name: 'Broken', items: [{ title: 'x', days: 1 }] },
  ],
  projects: [{ id: ID2, name: 'Bathroom refit', created_at: 'x', milestones: [{ title: 'Survey', tasks: [{ title: 'Measure up', due_days: 1 }, { title: 'Pick the tiles', client_action_required: true }] }] }],
  proposals: [
    { id: U(4), site_id: 'src', kind: 'proposal', name: 'Copper Line standard quote', title: 'Your quote from Copper Line Plumbing', body: 'Copper Line Plumbing guarantees the work for a year.', line_items: [{ label: 'Call-out', qty: 1, unit_cents: 9000 }, { label: 'Labour per hour', qty: 2.5, unit_cents: 8000 }, { __meta__: { tax_pct: 8, revised_from: U(9), superseded_by: U(8), discount: { mode: 'percent', value: 10 } } }], created_by: 'someone@example.com' },
    { id: U(5), kind: 'proposal', name: '__booking_options__', body: '{"calendar_url":"https://calendar.example/private"}' },
    { id: U(6), kind: 'proposal', name: '__email_log__', body: '{"address":"log-123@in.example"}' },
    { id: U(7), kind: 'contract', name: 'Service agreement', body: 'An agreement, not a proposal' },
    { id: U(8), kind: 'proposal', name: 'Old quote', deleted_at: '2026-10-01T00:00:00Z', line_items: [] },
    { id: U(9), kind: 'proposal', name: 'copper line standard quote', title: 'a second one by the same name', line_items: [] },
  ],
};
const setup = buildSetup({ types: SRC.types, booking: SRC.booking, settings: SRC.settings, todo_lists: SRC.todo, project_templates: SRC.projects, proposals: SRC.proposals });
const json = JSON.stringify(setup);

// ── what a template keeps ──
ok('booking types: the live ones, cleaned; a removed one stays behind', setup.booking.types.length === 2 && setup.booking.types[0].name === 'Free estimate at Copper Line' && setup.booking.types[1].price_cents === 12000 && setup.booking.types[1].active === false);
ok('booking types: only what a type is, never its row (id, site, dates)', setup.booking.types.every((t) => Object.keys(t).sort().join() === 'active,description,duration_min,name,price_cents,sort_order'));
ok('how booking works: slot, gap, notice, how far ahead, confirm, the intro', JSON.stringify(setup.booking.window) === JSON.stringify({ slot_interval_min: 45, buffer_min: 15, lead_time_hours: 24, max_days_ahead: 30, auto_confirm: true, intro: 'Pick a time and Copper Line Plumbing will confirm.' }) && setup.booking.on === true);
ok('never the hours, closed dates, time zone or the private calendar address', !json.includes('08:00') && !json.includes('2026-12-25') && !json.includes('America/Denver') && !json.includes('calendar.example'));
ok('follow-ups: which were on, the words, the days', JSON.stringify(setup.followups.on) === JSON.stringify(['auto_ack_enquiries', 'enquiry_followups', 'quote_expiry_reminders', 'review_requests']) && setup.followups.words.enquiry_followup_1_message.startsWith('Still need') && setup.followups.days.enquiry_followup_1_days === 2 && setup.followups.days.review_request_after_days === 5);
ok('follow-ups: no other setting rides along (sections, ad tags, the mailing address)', !json.includes('not set-up') && !json.includes('G-SECRET') && !json.includes('Private Way'));
ok('to-do lists and checklists: the saved ones, cleaned; a malformed one is left out', setup.todo_lists.length === 1 && setup.todo_lists[0].items.length === 2 && setup.project_templates.length === 1 && setup.project_templates[0].milestones[0].tasks.length === 2);
ok('proposal templates: the real ones only, one per name', setup.proposals.length === 1 && setup.proposals[0].name === 'Copper Line standard quote');
ok('never one of Studio OS’s own rows (__names__ hold private addresses), a contract or a removed one', !json.includes('__booking_options__') && !json.includes('log-123') && !json.includes('Service agreement') && !json.includes('Old quote'));
ok('a proposal template keeps its lines, discount and tax, never the trail to the proposals it came from', (() => {
  const meta = setup.proposals[0].line_items.find((l) => l.__meta__);
  return setup.proposals[0].line_items.filter((l) => l.label).length === 2 && meta && meta.__meta__.tax_pct === 8 && meta.__meta__.discount.value === 10 && !('revised_from' in meta.__meta__) && !('superseded_by' in meta.__meta__) && !json.includes(U(9));
})());
ok('who made a row never travels', !json.includes('someone@example.com'));
ok('a stored set-up reads back the same, and anything malformed is no set-up', JSON.stringify(normalizeSetup(JSON.parse(json))) === json && normalizeSetup({ v: 2 }) === null && normalizeSetup('x') === null);
ok('a site with nothing set up keeps an empty set-up', (() => { const e = buildSetup({}); return e.booking.types.length === 0 && e.booking.window === null && e.followups === null && !e.todo_lists.length && !e.proposals.length; })());
ok('the settings columns read: every switch, word and day, nothing else', SETUP_COLUMNS.length === 15 && SETUP_SWITCHES.every((k) => SETUP_COLUMNS.includes(k)) && !SETUP_COLUMNS.includes('blocks'));
ok('reserved names are any __like_this__', isReservedName('__todo_lists__') && isReservedName(' __x__ ') && !isReservedName('Quote __draft'));

// ── what landing may touch ──
const fresh = { types: 0, booking: { row: false, on: false }, settings: { auto_ack_enquiries: true, enquiry_followups: false, review_requests: false, quote_expiry_reminders: false, auto_ack_message: '', enquiry_followup_1_message: '', enquiry_followup_2_message: '', enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, invoice_remind_after_days: 2, deal_nudge_days: 3, review_request_after_days: 3 }, todo_lists: null, project_templates: null, proposal_names: [] };
const names = { from: 'Copper Line Plumbing', to: 'Ridge Plumbing Co' };
const p = planSetup(setup, fresh, names);
ok('RULE 1: no switch is ever written, even with every one on in the template', SETUP_SWITCHES.every((k) => !(k in p.settings)) && !('enabled' in (p.window || {})));
ok('RULE 1: what the template had on waits, the reply already on here does not', JSON.stringify(p.waiting) === JSON.stringify(['booking', 'enquiry_followups', 'quote_expiry_reminders', 'review_requests']));
ok('a new site gets the booking types, as the template had them', p.types.length === 2 && p.types[0].active === true && p.types[1].active === false);
ok('…with the old business’s name swapped for the new one', p.types[0].name === 'Free estimate at Copper Line' && p.types[0].description === 'Ridge Plumbing Co comes to you' && p.window.intro === 'Pick a time and Ridge Plumbing Co will confirm.');
ok('a new site gets the words, days, lists, checklists and proposal templates', p.settings.auto_ack_message === 'Thanks for writing to Ridge Plumbing Co. We reply within the hour.' && p.settings.enquiry_followup_1_days === 2 && p.settings.enquiry_followup_2_days === 5 && p.settings.review_request_after_days === 5 && !('enquiry_followup_2_message' in p.settings) && p.todo_lists.length === 1 && p.project_templates.length === 1 && p.proposals.length === 1);
ok('the name swap reaches list items and proposal words', p.todo_lists[0].items[0].title === 'Call Ridge Plumbing Co back' && p.proposals[0].title === 'Your quote from Ridge Plumbing Co' && p.proposals[0].body === 'Ridge Plumbing Co guarantees the work for a year.');
ok('a proposal lands without the trail, still', JSON.stringify(p.proposals[0].line_items).indexOf('revised_from') === -1 && p.proposals[0].line_items.some((l) => l.label === 'Labour per hour' && l.qty === 2.5));
{
  const takes = planSetup(setup, { ...fresh, booking: { row: true, on: true } }, names);
  ok('a site that takes bookings: types land switched off, its own booking settings are kept, nothing waits', takes.types.every((t) => t.active === false) && takes.window === null && !takes.waiting.includes('booking') && takes.skipped.some((s) => s.startsWith('how booking works')));
  const own = planSetup(setup, { ...fresh, types: 2 }, names);
  ok('RULE 2: a site with its own booking types keeps them and gets none', own.types.length === 0 && own.skipped.some((s) => s.includes('2 of its own')) && !own.waiting.includes('booking'));
  const words = planSetup(setup, { ...fresh, settings: { ...fresh.settings, auto_ack_message: 'Our own words', enquiry_followup_1_days: 4, enquiry_followup_2_days: 9, review_request_after_days: 7, enquiry_followups: true } }, names);
  ok('RULE 2: the site’s own words and days are kept; a pair it changed is left whole', !('auto_ack_message' in words.settings) && !('enquiry_followup_1_days' in words.settings) && !('enquiry_followup_2_days' in words.settings) && !('review_request_after_days' in words.settings) && words.settings.enquiry_followup_1_message.startsWith('Still need'));
  ok('a switch already on here does not wait', !words.waiting.includes('enquiry_followups'));
  const lists = planSetup(setup, { ...fresh, todo_lists: [{ id: ID1, name: 'new job at copper line', items: [{ title: 'Mine', days: null }], created_at: 'x' }], project_templates: Array.from({ length: 20 }, (_, i) => ({ id: U(i % 9 + 1).replace(/^0/, String(i % 10)), name: `P${i}`, milestones: [{ title: 'm', tasks: [] }] })), proposal_names: ['RIDGE PLUMBING CO standard quote'] }, { from: 'Copper Line', to: 'Copper Line' });
  ok('RULE 2: a list or template under a name the site uses is kept as theirs', lists.todo_lists.length === 0 && lists.skipped.some((s) => s.includes('to-do list')));
  const named = buildSetup({ proposals: [{ kind: 'proposal', name: 'Copper Line Plumbing quote', line_items: [] }] });
  ok('RULE 2: …and the swap is made before the name is compared', planSetup(named, { ...fresh, proposal_names: ['ridge plumbing co QUOTE'] }, names).proposals.length === 0 && planSetup(named, fresh, names).proposals[0].name === 'Ridge Plumbing Co quote');
  const unread = planSetup(setup, { types: null, booking: null, settings: null, todo_lists: undefined, project_templates: undefined, proposal_names: null }, names);
  ok('a part that couldn’t be read is left alone, and says so', !unread.types.length && !unread.window && !Object.keys(unread.settings).length && !unread.todo_lists.length && !unread.project_templates.length && !unread.proposals.length && unread.skipped.length === 6 && !unread.waiting.length);
  const sameName = planSetup(setup, fresh, { from: '', to: 'Ridge' });
  ok('no old name, no swap', sameName.settings.auto_ack_message === 'Thanks for writing to Copper Line Plumbing. We reply within the hour.');
}
{
  const many = buildSetup({ proposals: Array.from({ length: 30 }, (_, i) => ({ kind: 'proposal', name: `Quote ${i}`, line_items: [] })), types: Array.from({ length: 70 }, (_, i) => ({ name: `T${i}`, duration_min: 30 })) });
  ok('capped: 20 proposal templates, 60 booking types', many.proposals.length === 20 && many.booking.types.length === 60);
}

// ── forms travel without their own people ──
{
  const blocks = [
    { type: 'form', id: 'quote', title: 'Get a quote', kind: 'quote', fields: [{ key: 'name', label: 'Name', type: 'text' }], rules: [], notify: ['owner@copperline.example', 'sam@copperline.example'], redirect_url: 'https://copperline.example/thanks', confirmation_text: 'Thanks!' },
    { type: 'stack', items: [{ kind: 'text', text: 'Hi' }, { kind: 'form', form: { type: 'form', id: 'careers', title: 'Work with us', kind: 'contact', fields: [{ key: 'email', label: 'Email', type: 'email' }], rules: [], notify: ['jobs@copperline.example'] } }] },
    { type: 'newsletter', notify: 'kept: not a form', collect: true },
    { type: 'richtext', body: 'Email owner@copperline.example' },
  ];
  const before = JSON.stringify(blocks);
  const out = formsForCopy(blocks);
  ok('a form’s own alert addresses and thank-you link stay behind', !JSON.stringify(out).includes('sam@copperline.example') && !JSON.stringify(out).includes('jobs@copperline.example') && !JSON.stringify(out).includes('copperline.example/thanks') && out[0].confirmation_text === 'Thanks!');
  ok('…in a Form block inside a Blocks section too, and the rest of each form is kept', out[1].items[1].form.fields[0].key === 'email' && !('notify' in out[1].items[1].form) && out[0].fields.length === 1);
  ok('…and nothing that isn’t a form changes, nor the value it was given', out[2].notify === 'kept: not a form' && out[3].body === 'Email owner@copperline.example' && JSON.stringify(blocks) === before);
  const deep = JSON.stringify(formsForCopy({ pages: [{ slug: 'jobs', blocks }], library: [{ payload: blocks[0] }, { payload: blocks[1] }] }));
  ok('in saved sections and on every page', !deep.includes('sam@copperline.example') && !deep.includes('jobs@copperline.example') && deep.includes('Email owner@copperline.example'));
  const settings = { blocks: out, pages: [{ slug: 'contact', blocks: [blocks[0]] }] };
  const keys = formsOf(settings).map((f) => f.key);
  ok('forms are found and named by where they sit', JSON.stringify(keys) === JSON.stringify(['form:#quote', 'form:#careers', 'form:contact#quote']));
  const prints = formPrints(settings);
  ok('a form prints the same with or without its own alert addresses', prints['form:#quote'] === prints['form:contact#quote']);
  ok('a changed form prints differently', formPrints({ blocks: [{ ...out[0], title: 'Get a price' }] })['form:#quote'] !== prints['form:#quote']);
}

// ── Add a page (item 216) copies a page between clients too: the same rule ──
{
  const { landSavedPage } = await import('../../supabase/functions/presence/lib/saved_pages.ts');
  const saved = { v: 1, title: 'Jobs', from_name: 'Copper Line Plumbing', library: [], media: [], outline: ['form'], summary: { sections: 1, photos: 0 },
    blocks: [{ type: 'form', id: 'apply', title: 'Work at Copper Line Plumbing', kind: 'contact', fields: [{ key: 'email', label: 'Email', type: 'email' }], rules: [], notify: ['jobs@copperline.example'], redirect_url: 'https://copperline.example/thanks' }] };
  const landed = landSavedPage({ pages: [], nav: [] }, saved, { title: 'Jobs', slug: '', map: {}, toName: 'Ridge Plumbing Co' });
  ok('Add a page: a saved page’s form lands without the old business’s alert addresses or thank-you link', !JSON.stringify(landed).includes('copperline.example') && landed.page.blocks[0].title === 'Work at Ridge Plumbing Co');
}

// ── how much a template carries ──
{
  const s = setupSummary(setup, 3);
  ok('summary: forms, types, follow-ups, the review ask, lists, checklists, proposals', JSON.stringify(s) === JSON.stringify({ forms: 3, booking_types: 2, booking_on: true, followups: true, review_ask: true, switches_on: 5, todo_lists: 1, project_templates: 1, proposals: 1 }));
  const plain = setupSummary(buildSetup({ settings: { enquiry_followup_1_days: 3, enquiry_followup_2_days: 7 } }), 0);
  ok('summary: standard follow-ups with nothing on are no follow-ups', plain.followups === false && plain.review_ask === false && plain.switches_on === 0);
  ok('summary: no set-up at all', JSON.stringify(setupSummary(null, 0)) === JSON.stringify({ forms: 0, booking_types: 0, booking_on: false, followups: false, review_ask: false, switches_on: 0, todo_lists: 0, project_templates: 0, proposals: 0 }));
}

// ── what landed, printed ──
{
  const base = setupBase(p);
  ok('each part that lands is printed under its own key', ['booking:types', 'booking:window', 'followups:auto_ack_message', 'followups:enquiry_followup_1_days', 'todo:new job at copper line', 'project:bathroom refit', 'proposal:copper line standard quote'].every((k) => typeof base[k] === 'string'));
  ok('…and a part that didn’t land isn’t', !('followups:enquiry_followup_2_message' in base) && !Object.keys(setupBase(planSetup(setup, { ...fresh, types: 4 }, names))).includes('booking:types'));
  const nb = setupBase(p, 'Ridge Plumbing Co');
  const named = setupBase(planSetup(buildSetup({ todo_lists: [{ id: ID1, name: 'Copper Line Plumbing jobs', items: [{ title: 'x', days: 1 }], created_at: 'x' }] }), fresh, names), 'Ridge Plumbing Co');
  ok('a named part’s key ignores the business name too', Object.keys(named).join() === partKey('todo', 'Copper Line Plumbing jobs', 'Copper Line Plumbing') && partKey('todo', 'Ridge Plumbing Co jobs', 'Ridge Plumbing Co') === partKey('todo', 'Copper Line Plumbing jobs', 'Copper Line Plumbing'));
  ok('a print ignores the business name: the landed words print as the template’s own', nb['followups:auto_ack_message'] === printOf(setup.followups.words.auto_ack_message, 'Copper Line Plumbing') && nb['booking:types'] === typePrint(setup.booking.types, 'Copper Line Plumbing') && nb['followups:auto_ack_message'] !== base['followups:auto_ack_message']);
  ok('…and a business that changes its name prints the same words alike', printOf({ w: 'Thanks from Ridge Co' }, 'Ridge Co') === printOf({ w: 'Thanks from Hill Co' }, 'Hill Co') && printOf({ w: 'Thanks from Ridge Co' }, 'Ridge Co') !== printOf({ w: 'Thanks again from Ridge Co' }, 'Ridge Co'));
  ok('a print ignores key order', printOf({ a: 1, b: [1, { c: 2, d: 3 }] }) === printOf({ b: [1, { d: 3, c: 2 }], a: 1 }) && printOf({ a: 1 }) !== printOf({ a: 2 }));
  ok('booking types print the same whether on or off, in any order', typePrint([{ name: 'B', duration_min: 30, active: true }, { name: 'A', duration_min: 60 }]) === typePrint([{ name: 'A', duration_min: 60, active: false }, { name: 'B', duration_min: 30, active: false }]));
}

// ── merging into a site's saved lists ──
{
  let n = 0; const id = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;
  const cur = [{ id: ID1, name: 'Mine', items: [{ title: 'x', days: null }], created_at: 'x' }, { junk: true }];
  const m = mergeSaved(cur, [{ name: 'mine', items: [{ title: 'y', days: 1 }] }, { name: 'New one', items: [{ title: 'z', days: 2 }] }], savedTodoLists, 20, id, '2026-12-06T00:00:00Z');
  ok('merge: the site’s own stay as they are, a name it uses is never added twice', m.list.length === 3 && m.list[0].name === 'Mine' && m.list[1].junk === true && JSON.stringify(m.added) === '["New one"]');
  ok('merge: what is added gets its own new id and date', savedTodoLists(m.list).find((l) => l.name === 'New one').id === 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001' && m.list[2].created_at === '2026-12-06T00:00:00Z');
  const full = Array.from({ length: 20 }, (_, i) => ({ id: id(), name: `L${i}`, milestones: [{ title: 'm', tasks: [] }], created_at: 'x' }));
  ok('merge: never past the most a site keeps', mergeSaved(full, [{ name: 'One more', milestones: [] }], savedTemplates, 20, id, 'x').added.length === 0);
}

// ── the record on the new site ──
{
  const rec = normalizeFromTemplate({ v: 1, kit_id: ID1.toUpperCase(), name: 'Plumbers', at: '2026-12-06T00:00:00Z', by: 'eric@studio.example', from_name: 'Copper Line Plumbing', to_name: 'Ridge Plumbing Co', waiting: ['enquiry_followups', 'booking', 'nonsense', 'booking'], base: { 'form:#quote': 'abc123', 'booking:types': 'ff', 'weird:key': 'aa', 'todo:x': 'not hex!' } });
  ok('record: read safely — known waits once each, known parts with real prints', rec.kit_id === ID1 && JSON.stringify(rec.waiting) === '["enquiry_followups","booking"]' && JSON.stringify(Object.keys(rec.base)) === '["form:#quote","booking:types"]');
  ok('record: anything without a template id is no record', normalizeFromTemplate({ kit_id: 'x' }) === null && normalizeFromTemplate(null) === null);
  ok('still waiting: only what is still off here', JSON.stringify(stillWaiting(rec, { settings: { enquiry_followups: true }, bookingOn: false })) === '["booking"]' && stillWaiting(rec, { settings: { enquiry_followups: false }, bookingOn: true }).join() === 'enquiry_followups');
  ok('still waiting: what couldn’t be read is not nagged about', stillWaiting(rec, { settings: null, bookingOn: null }).length === 0 && stillWaiting(null, { settings: {}, bookingOn: false }).length === 0);
  ok('every wait has words', [...SETUP_SWITCHES, 'booking'].every((k) => typeof WAITING_WORDS[k] === 'string' && WAITING_WORDS[k].length > 5));
}

// ── the client's Do next list ──
{
  const S = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const facts = (template) => ({ siteId: S, needs: [], health: null, search: null, reviews: null, ai: null, ideas: [], special: [], template });
  const now = '2026-12-09T18:00:00Z';   // no main holiday that week
  const list = composeDoNext(facts({ name: 'Plumbers', waiting: ['enquiry_followups', 'review_requests', 'booking'] }), { decided: {} }, now);
  const replies = list.items.find((i) => i.key === 'template:replies'), book = list.items.find((i) => i.key === 'template:booking');
  ok('Do next: the replies the template had on, to turn on in Settings', replies && replies.source === 'template' && replies.title === 'Turn on follow-ups to quiet enquiries' && replies.href === `/settings.html?client=${S}#automations` && replies.sub.startsWith('The “Plumbers” template had it on.'));
  ok('Do next: online booking, to turn on in the website’s Bookings', book && book.title === 'Turn on online booking' && book.href === `/presence.html?client=${S}#bookings`);
  ok('Do next: the office’s switches are the owner’s to choose, never listed here', !JSON.stringify(list.items).includes('review ask'));
  ok('Do next: nothing waiting, nothing listed', composeDoNext(facts(null), { decided: {} }, now).items.length === 0 && composeDoNext(facts({ name: 'X', waiting: ['deal_nudges'] }), { decided: {} }, now).items.length === 0);
  ok('Do next: Not relevant puts one away for good', !composeDoNext(facts({ name: 'Plumbers', waiting: ['booking'] }), { decided: { 'template:booking': { state: 'not_relevant', at: '2026-12-01T00:00:00Z', by: null, title: '' } } }, now).items.length);
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
