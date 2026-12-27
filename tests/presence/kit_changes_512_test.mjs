// ── Sending a template's change on (builder list item 512, part two) — the pure rules ──
// lib/kit_changes.ts decides, part by part, what a template's change is for one site made
// from it: still as it landed (update), new (add), changed there too (theirs), no longer in
// the template (gone), taken away there (missing), or nothing at all. And how a sent part is
// written: a form in place keeping the site's own alert addresses, booking types by name,
// a list by name. These checks lock it, with the business renamed on the way.
//   deno run --allow-read tests/presence/kit_changes_512_test.mjs
const { templateParts, siteParts, diffParts, replaceForm, bookingTypeOps, replaceSaved, proposalForSend, SENDABLE } = await import('../../supabase/functions/presence/lib/kit_changes.ts');
const { buildSetup, planSetup, setupBase, formPrints, partKey } = await import('../../supabase/functions/presence/lib/kit_setup.ts');
const { formsForCopy, swapName } = await import('../../supabase/functions/presence/lib/site_layout.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };
const ID1 = '11111111-1111-4111-8111-111111111111', ID2 = '22222222-2222-4222-8222-222222222222', ID3 = '33333333-3333-4333-8333-333333333333';

// a template, saved from Copper Line Plumbing
const QUOTE = { type: 'form', id: 'quote', title: 'Get a quote from Copper Line Plumbing', kind: 'quote', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email' }], rules: [] };
const layout = { v: 1, from_name: 'Copper Line Plumbing', from_label: 'x', template_slug: 'harbor', custom_css: '', library: [], media: [],
  settings: { blocks: [{ type: 'richtext', body: 'Hi' }, QUOTE], pages: [{ slug: 'jobs', title: 'Jobs', blocks: [{ type: 'stack', items: [{ kind: 'form', form: { type: 'form', id: 'apply', title: 'Apply', kind: 'contact', fields: [{ key: 'email', label: 'Email', type: 'email' }], rules: [] } }] }] }] } };
const setup = buildSetup({
  types: [{ name: 'Free estimate', duration_min: 30, description: 'Copper Line Plumbing comes to you', active: true, sort_order: 0 }],
  booking: { enabled: true, slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, auto_confirm: false, intro: 'Book Copper Line Plumbing' },
  settings: { enquiry_followups: true, auto_ack_message: 'Thanks for writing to Copper Line Plumbing.', enquiry_followup_1_message: '', enquiry_followup_2_message: '', enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, review_request_after_days: 5 },
  todo_lists: [{ id: ID1, name: 'Copper Line Plumbing jobs', items: [{ title: 'Call back', days: 0 }], created_at: 'x' }],
  proposals: [{ kind: 'proposal', name: 'Standard quote', title: 'Copper Line Plumbing quote', body: 'A year’s guarantee.', line_items: [{ label: 'Call-out', qty: 1, unit_cents: 9000 }] }],
});
const kit = { layout, setup };

// the site made from it: Ridge Plumbing Co, as the template landed there (part one)
const TO = 'Ridge Plumbing Co';
const sw = (v) => swapName(v, 'Copper Line Plumbing', TO);
const landedSettings = { blocks: sw(formsForCopy(layout.settings.blocks)), pages: sw(formsForCopy(layout.settings.pages)) };
const plan = planSetup(setup, { types: 0, booking: { row: false, on: false }, settings: { auto_ack_enquiries: true }, todo_lists: null, project_templates: null, proposal_names: [] }, { from: 'Copper Line Plumbing', to: TO });
const base = { ...formPrints(landedSettings, TO), ...setupBase(plan, TO) };
const site = (over = {}) => ({
  name: TO,
  settings: { ...landedSettings, ...plan.settings, enquiry_followups: false, ...(over.settings || {}) },
  types: over.types || plan.types.map((t, i) => ({ id: [ID1, ID2][i], site_id: 's', ...t })),
  booking: over.booking === undefined ? { enabled: false, ...plan.window } : over.booking,
  todo_lists: over.todo_lists || plan.todo_lists.map((l) => ({ id: ID2, created_at: 'x', ...l })),
  project_templates: [],
  proposals: over.proposals || plan.proposals.map((p) => ({ id: ID3, kind: 'proposal', ...p })),
});

// ── as it landed: nothing to send ──
{
  const t = templateParts(kit, TO), s = siteParts(site());
  const changes = diffParts(t, s, base);
  ok('straight after it lands: the site and the template agree on every part', changes.length === 0, JSON.stringify(changes.map((c) => c.key + ':' + c.kind)));
  ok('every part that landed is one the template and the site both name', Object.keys(base).every((k) => t.has(k) && s.has(k)), Object.keys(base).filter((k) => !t.has(k) || !s.has(k)).join(', '));
  ok('a named part is found under one key, whatever the business is called', t.has(partKey('todo', 'Copper Line Plumbing jobs', 'Copper Line Plumbing')) && s.has(partKey('todo', 'Ridge Plumbing Co jobs', TO)));
  ok('…and the template’s words read in this site’s name', t.get('followups:auto_ack_message').lines[0] === '“Thanks for writing to Ridge Plumbing Co.”' && t.get(partKey('todo', 'Copper Line Plumbing jobs', 'Copper Line Plumbing')).label === 'The “Ridge Plumbing Co jobs” to-do list');
  ok('a switch is never a part: what is on stays each site’s own choice', [...t.keys()].every((k) => !/followups:(auto_ack_enquiries|enquiry_followups|invoice_reminders|review_requests|deal_nudges|quote_expiry_reminders|invoice_overdue_repeat)$/.test(k)));
  const renamed = diffParts(templateParts(kit, 'Hill Plumbing'), siteParts({ ...site(), name: 'Hill Plumbing', settings: sw2(site().settings) }), base);
  function sw2(v) { return swapName(v, TO, 'Hill Plumbing'); }
  ok('a business that renamed itself (and its words) still agrees with the template', renamed.length === 0, JSON.stringify(renamed.map((c) => c.key)));
}

// ── the template changes ──
const kit2 = structuredClone(kit);
kit2.layout.settings.blocks[1].fields.push({ key: 'phone', label: 'Phone', type: 'phone' });   // the quote form gains a field
kit2.setup.booking.types[0].duration_min = 45;                                                  // the estimate takes longer
kit2.setup.followups.words.enquiry_followup_1_message = 'Still need Copper Line Plumbing?';      // new words where there were none
kit2.setup.todo_lists[0].items.push({ title: 'Send the quote', days: 2 });
kit2.setup.proposals.push({ name: 'Boiler quote', title: 'Boiler', body: '', line_items: [] });   // a new proposal template
kit2.setup.followups.words.auto_ack_message = '';                                                // back to the standard reply
{
  const t = templateParts(kit2, TO), s = siteParts(site());
  const ch = Object.fromEntries(diffParts(t, s, base).map((c) => [c.key, c]));
  ok('a changed form still as it landed here: update, sendable', ch['form:#quote']?.kind === 'update' && ch['form:#quote'].sendable && ch['form:#quote'].template.some((l) => l.startsWith('Phone')));
  ok('the booking types: update', ch['booking:types']?.kind === 'update' && ch['booking:types'].template[0] === 'Free estimate, 45 min');
  ok('new words where the site has none: add', ch['followups:enquiry_followup_1_message']?.kind === 'add' && ch['followups:enquiry_followup_1_message'].template[0] === '“Still need Ridge Plumbing Co?”' && ch['followups:enquiry_followup_1_message'].seen === '');
  ok('a new proposal template: add', ch[partKey('proposal', 'Boiler quote')]?.kind === 'add' && ch[partKey('proposal', 'Boiler quote')].sendable);
  ok('words the template went back to the standard on: gone, kept here, never sent', ch['followups:auto_ack_message']?.kind === 'gone' && !ch['followups:auto_ack_message'].sendable);
  ok('a part neither changed is no change', !ch['booking:window'] && !ch['form:jobs#apply']);
  // builder item 1205: nothing is sent unseen. A form's thank-you words are shown, a change these lines can't show is said,
  // and a part with a phone number, an email or an address in it is marked before it is sent
  const seen = (patch) => {
    const k = structuredClone(kit2); Object.assign(k.layout.settings.blocks[1], patch.form || {}); Object.assign(k.setup.booking.types[0], patch.type || {}); Object.assign(k.setup.followups.words, patch.words || {});
    return Object.fromEntries(diffParts(templateParts(k, TO), s, base).map((c) => [c.key, c]));
  };
  const thanks = seen({ form: { confirmation_text: 'Thanks from Copper Line Plumbing. In a hurry? Ring (555) 201-0143.' }, words: { enquiry_followup_1_message: 'Ring us on (555) 201-0144.' } });
  ok('the words after sending a form are shown, in this site’s name', thanks['form:#quote'].template.includes('After sending: “Thanks from Ridge Plumbing Co. In a hurry? Ring (555) 201-0143.”'), JSON.stringify(thanks['form:#quote'].template));
  ok('a part with a phone number in it is marked, and only that', ['form:#quote', 'followups:enquiry_followup_1_message'].every((x) => thanks[x].reach === true) && !('reach' in thanks['booking:types']) && !Object.values(ch).some((c) => 'reach' in c));
  const unseen = seen({ type: { duration_min: 30, description: 'A visit from Copper Line Plumbing, tools and all' } })['booking:types'];
  ok('a change these lines can’t show is said, not shown as two that are the same', unseen?.kind === 'update' && unseen.template.join() === [...unseen.site, 'and a change that isn’t shown here'].join() && !Object.values(ch).some((c) => (c.template || []).includes('and a change that isn’t shown here')), JSON.stringify(unseen));
  ok('each change carries the site’s print it was shown', Object.values(ch).every((c) => typeof c.seen === 'string') && ch['form:#quote'].seen === s.get('form:#quote').print);

  // the site changed some of them itself
  const mine = site({ settings: { blocks: [landedSettings.blocks[0], { ...landedSettings.blocks[1], title: 'Ask Ridge for a price' }] }, todo_lists: [{ id: ID2, name: 'Ridge Plumbing Co jobs', items: [{ title: 'Call back within the hour', days: 0 }], created_at: 'x' }] });
  const ch2 = Object.fromEntries(diffParts(t, siteParts(mine), base).map((c) => [c.key, c]));
  ok('changed on the site too: theirs, both shown, sendable only when ticked', ch2['form:#quote']?.kind === 'theirs' && ch2['form:#quote'].site[0].startsWith('Ask Ridge for a price') && ch2['form:#quote'].template[0].startsWith('Get a quote from Ridge Plumbing Co') && ch2['form:#quote'].sendable);
  ok('…a list too', ch2[partKey('todo', 'Copper Line Plumbing jobs', 'Copper Line Plumbing')]?.kind === 'theirs');
  // the site removed the quote form
  const gone = site({ settings: { blocks: [landedSettings.blocks[0]] } });
  const ch3 = Object.fromEntries(diffParts(t, siteParts(gone), base).map((c) => [c.key, c]));
  ok('a form the site took away is never put back', ch3['form:#quote']?.kind === 'missing' && !ch3['form:#quote'].sendable);
  // a form new in the template can't be placed for the site: the editor adds one
  const kit3 = structuredClone(kit); kit3.layout.settings.blocks.push({ type: 'form', id: 'callback', title: 'Call me back', kind: 'contact', fields: [{ key: 'phone', label: 'Phone', type: 'phone' }], rules: [] });
  const ch4 = Object.fromEntries(diffParts(templateParts(kit3, TO), siteParts(site()), base).map((c) => [c.key, c]));
  ok('a new form is said, not sent', ch4['form:#callback']?.kind === 'add' && !ch4['form:#callback'].sendable);
  // the site's own from the start is never offered over
  const own = Object.fromEntries(diffParts(templateParts(kit2, TO), siteParts(site({ proposals: [...plan.proposals.map((p) => ({ id: ID3, ...p })), { id: ID1, name: 'Boiler quote', title: 'Our own boiler quote', body: '', line_items: [] }] })), base).map((c) => [c.key, c]));
  ok('a part the site had of its own (never from the template) is never offered over', !own[partKey('proposal', 'Boiler quote')]);
  ok('only update, add and theirs can be sent', [...SENDABLE].sort().join() === 'add,theirs,update');
}

// ── writing a sent part ──
{
  const t = templateParts(kit2, TO);
  const withAlerts = { blocks: [landedSettings.blocks[0], { ...landedSettings.blocks[1], notify: ['owner@ridge.example'], redirect_url: 'https://ridge.example/thanks' }], pages: landedSettings.pages };
  const p = replaceForm(withAlerts, 'form:#quote', t.get('form:#quote').value);
  ok('a form is replaced where it sits, keeping the site’s own alert addresses and thank-you link', p && p.blocks[1].fields.length === 3 && p.blocks[1].notify?.[0] === 'owner@ridge.example' && p.blocks[1].redirect_url === 'https://ridge.example/thanks' && p.blocks[0].body === 'Hi' && !('pages' in p));
  const kitP = structuredClone(kit); kitP.layout.settings.pages[0].blocks[0].items[0].form.title = 'Work with Copper Line Plumbing';
  const pp = replaceForm(landedSettings, 'form:jobs#apply', templateParts(kitP, TO).get('form:jobs#apply').value);
  ok('…inside a Blocks section on its page too', pp && pp.pages[0].blocks[0].items[0].form.title === 'Work with Ridge Plumbing Co' && pp.pages[0].blocks[0].items[0].kind === 'form' && !('blocks' in pp));
  ok('…and a form that isn’t there is not placed anywhere', replaceForm(landedSettings, 'form:#nothere', t.get('form:#quote').value) === null && replaceForm(landedSettings, 'form:nopage#quote', t.get('form:#quote').value) === null);
  ok('a sent form never carries the template site’s alert addresses either', !JSON.stringify(replaceForm(landedSettings, 'form:#quote', { ...t.get('form:#quote').value, notify: ['x@copper.example'] })).includes('copper.example'));
  const ops = bookingTypeOps([{ id: ID1, name: 'Free estimate', duration_min: 30, active: false }, { id: ID2, name: 'Old type', duration_min: 15, active: true }], [{ name: 'free estimate', duration_min: 45, price_cents: null, description: '', sort_order: 0, active: true }, { name: 'Drain clean', duration_min: 60, price_cents: 9000, description: '', sort_order: 1, active: true }]);
  ok('booking types: one by the same name is changed (switched on or off as the site had it), one new is added, one gone is removed', ops.change.length === 1 && ops.change[0].id === ID1 && ops.change[0].set.duration_min === 45 && !('active' in ops.change[0].set) && ops.add.length === 1 && ops.add[0].name === 'Drain clean' && JSON.stringify(ops.remove) === JSON.stringify([ID2]));
  let n = 0; const id = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;
  const lists = [{ id: ID2, name: 'Ridge Plumbing Co jobs', items: [{ title: 'Call back', days: 0 }], created_at: 'x' }, { junk: 1 }];
  const out = replaceSaved(lists, 'todo', 'ridge plumbing co JOBS', [{ title: 'Call back', days: 0 }, { title: 'Send the quote', days: 2 }], id, 'now');
  ok('a list is replaced by name, keeping its id and the rest as they were', out.length === 2 && out[0].id === ID2 && out[0].items.length === 2 && out[1].junk === 1);
  const added = replaceSaved(lists, 'project', 'Bathroom refit', [{ title: 'Survey', tasks: [] }], id, 'now');
  ok('…or added under a new id', added.length === 3 && added[2].id === 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001' && added[2].milestones.length === 1);
  ok('…never past the most a site keeps', replaceSaved(Array.from({ length: 20 }, (_, i) => ({ id: id(), name: `L${i}`, items: [{ title: 'x', days: null }], created_at: 'x' })), 'todo', 'One more', [], id, 'now') === null);
  const sent = proposalForSend({ title: 'T', body: 'B', line_items: [{ label: 'A', qty: 1, unit_cents: 100 }, { __meta__: { revised_from: ID1, tax_pct: 5 } }] });
  ok('a proposal template is sent with its lines cleaned, never a trail', JSON.stringify(sent.line_items).includes('tax_pct') && !JSON.stringify(sent.line_items).includes('revised_from') && sent.title === 'T');
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
