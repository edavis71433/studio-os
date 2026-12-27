// ── Round ten: a client's next job, one rule (builder items 807 and 812, sales item 369) ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/next_step_807_test.mjs
// lib/next_step.ts decides the one next step a client's page shows and Home's Needs you lists.
// Each case is a deal as the deal read sends it.
const N = await import('../../supabase/functions/presence/lib/next_step.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const D = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', P1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', K1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', I1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', C1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', S1 = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TODAY = '2026-12-19';
const lines = (c) => [{ label: 'Website', qty: 1, unit_cents: c }];
const base = (over = {}) => ({ deal: { id: D, stage: 'lead', expected_value_cents: 0, ...(over.deal || {}) }, proposals: [], contracts: [], invoices: [], today: TODAY, ...over, ...(over.deal ? { deal: { id: D, stage: 'lead', expected_value_cents: 0, ...over.deal } } : {}) });
const all = (s) => [s.title, s.words, ...(s.after || []), s.button ? s.button.label : ''].join(' ');

// ── the path ──
eq('the path is the seven steps Eric approved, in order', N.PATH.map((p) => N.PATH_LABEL[p]), ['Enquiry', 'Proposal', 'Agreement', 'Deposit', 'Build', 'Go live', 'Look after']);
ok('nothing to say with no deal and no customer', N.nextStep({}) === null);

// ── the enquiry ──
{
  const s = N.nextStep(base({ awaiting_reply: true }));
  ok('an enquiry nobody answered: Reply', s.step === 'enquiry' && s.state === 'todo' && s.button.label === 'Reply' && s.button.act === 'reply', JSON.stringify(s));
  eq('…nothing behind it', s.done, []);
  eq('…the lead tips fit it', s.note_stage, 'lead');
  const w = N.nextStep(base());
  ok('answered, or no enquiry: Write the proposal', w.step === 'proposal' && w.button.label === 'Write the proposal' && w.button.act === 'write_proposal' && w.state === 'todo');
  eq('…the enquiry is behind it', w.done, ['enquiry']);
  ok('a qualified deal with nothing written: the same, with the qualified tips', N.nextStep(base({ deal: { stage: 'qualified' } })).note_stage === 'qualified');
  ok('a reply waiting on a deal past New lead is not asked for again', N.nextStep(base({ deal: { stage: 'qualified' }, awaiting_reply: true })).button.act === 'write_proposal');
}

// ── the proposal ──
{
  const draft = N.nextStep(base({ proposals: [{ id: P1, status: 'draft', line_items: lines(300000) }] }));
  ok('a drafted proposal: Check and send', draft.step === 'proposal' && draft.button.label === 'Check and send' && draft.button.act === 'send_proposal' && draft.button.id === P1);
  const out = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent', line_items: lines(300000), expires_at: '2027-01-12T00:00:00Z' }] }));
  ok('sent: it is with them, waiting, See the proposal', out.state === 'waiting' && out.title === 'The proposal is with them.' && out.button.act === 'see_proposal' && /haven’t opened it/.test(out.words));
  eq('…the Proposal sent tips fit while it is out', out.note_stage, 'proposal');
  ok('…opened: says so', /have opened it/.test(N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent', first_viewed_at: '2026-12-18T10:00:00Z', expires_at: '2027-01-12T00:00:00Z' }] })).words));
  const exp = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent', expires_at: '2026-12-01T00:00:00Z' }] }));
  ok('past its day: expired, Revise the proposal', exp.state === 'todo' && exp.button.act === 'revise_proposal' && /expired/.test(exp.title));
  const dec = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'declined' }] }));
  ok('declined: Revise the proposal', dec.button.act === 'revise_proposal' && /declined/.test(dec.title) && dec.note_stage === null);
  const rev = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: 'new', status: 'draft' }, { id: P1, status: 'declined', line_items: [{ __meta__: { superseded_by: 'new' } }] }] }));
  ok('a revised one replaces the declined one: Check and send the new version', rev.button.act === 'send_proposal' && rev.button.id === 'new');
}

// ── sales item 369: they accepted, the agreement is next ──
{
  const s = N.nextStep(base({ deal: { stage: 'proposal', expected_value_cents: 300000 }, proposals: [{ id: P1, status: 'accepted', line_items: lines(300000), total_cents: 300000 }] }));
  ok('369: accepted with no agreement, the step says Write the agreement', s.step === 'agreement' && s.state === 'todo' && /Write the agreement/.test(s.title), s.title);
  ok('369: …one button, Check and send, that drafts it from the accepted proposal', s.button.label === 'Check and send' && s.button.act === 'write_agreement' && s.button.id === P1);
  ok('369: …never the Proposal sent tips ("Follow up two days after it goes out")', s.note_stage === null && !/Follow up|two days/i.test(all(s)));
  eq('369: …Enquiry and Proposal are behind it', s.done, ['enquiry', 'proposal']);
  ok('…the deposit is named as going with it', /deposit invoice goes with it/.test(s.words));
  const plan = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'accepted', line_items: [{ __meta__: { recurring: { label: 'Care', cents: 15000, every: 'month' } } }], total_cents: 0 }] }));
  ok('a monthly-only proposal: no deposit promised', !/deposit/.test(plan.words));
  const dc = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'accepted', total_cents: 300000 }], contracts: [{ id: K1, status: 'draft' }] }));
  ok('a drafted agreement after they accept: Check and send it', dc.button.act === 'send_agreement' && dc.button.id === K1 && /Write the agreement/.test(dc.title));
  const remake = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'accepted', total_cents: 300000 }], contracts: [{ id: K1, status: 'draft', waits: { error: 'agreement_before_choice' } }] }));
  ok('a draft written before they chose is made again', remake.button.act === 'write_agreement' && /made again/.test(remake.words));
  const choose = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent' }], contracts: [{ id: K1, status: 'draft', waits: { error: 'choose_first' } }] }));
  ok('they choose first: the proposal is with them, the drafted agreement waits', choose.step === 'proposal' && choose.state === 'waiting' && choose.button.act === 'see_proposal');
}

// ── builder item 812: after the agreement goes out ──
{
  const dep = { id: I1, status: 'open', purpose: 'deposit', amount_cents: 150000, not_sent: false };
  const s = N.nextStep(base({ deal: { stage: 'contract', expected_value_cents: 300000 }, proposals: [{ id: P1, status: 'accepted', total_cents: 300000 }], contracts: [{ id: K1, status: 'sent' }], invoices: [dep] }));
  ok('812: the agreement is with them, waiting', s.step === 'agreement' && s.state === 'waiting' && s.title === 'The agreement is with them.');
  ok('812: the advice says the deposit invoice is out with it', /deposit right there/.test(s.words) && /\$1,500/.test(s.words) && /went out with the agreement/.test(s.words), s.words);
  ok('812: never "Request the deposit"', !/request the deposit|ask for the deposit/i.test(all(s)), all(s));
  ok('812: one button, See the invoice', s.button.label === 'See the invoice' && s.button.act === 'see_invoice' && s.button.id === I1);
  eq('812: the Agreement out tips fit while it is out', s.note_stage, 'contract');
  const signed = N.nextStep(base({ deal: { stage: 'contract' }, contracts: [{ id: K1, status: 'signed' }], invoices: [dep], invoice_reminders: true }));
  ok('812: signed with the deposit open: the deposit invoice is waiting for them', signed.step === 'deposit' && signed.state === 'waiting' && /waiting for them/.test(signed.title) && signed.button.act === 'see_invoice' && !/request/i.test(all(signed)));
  ok('…reminders named only as the switch says: on', /Reminders go to them on their own/.test(signed.words));
  ok('…off', /Reminders are off/.test(N.nextStep(base({ deal: { stage: 'contract' }, contracts: [{ id: K1, status: 'signed' }], invoices: [dep], invoice_reminders: false })).words));
  ok('…not known: not named', !/Reminders/.test(N.nextStep(base({ deal: { stage: 'contract' }, contracts: [{ id: K1, status: 'signed' }], invoices: [dep] })).words));
  const paying = N.nextStep(base({ deal: { stage: 'contract' }, contracts: [{ id: K1, status: 'signed' }], invoices: [{ ...dep, processing_since: '2026-12-18T00:00:00Z' }] }));
  ok('a deposit payment on its way says so', /on its way/.test(paying.title));
  const paid = N.nextStep(base({ deal: { stage: 'won' }, proposals: [{ id: P1, status: 'accepted', line_items: lines(300000) }], contracts: [{ id: K1, status: 'signed' }], invoices: [{ ...dep, status: 'paid' }] }));
  ok('paid: Start building', paid.step === 'build' && paid.button.label === 'Start building' && paid.button.act === 'start_building' && /paid the deposit/.test(paid.title));
  eq('…Deposit and all before it behind', paid.done, ['enquiry', 'proposal', 'agreement', 'deposit']);
  const noDep = N.nextStep(base({ deal: { stage: 'won' }, contracts: [{ id: K1, status: 'signed' }] }));
  ok('signed with no deposit: Start building', noDep.button.act === 'start_building' && /signed/.test(noDep.title));
  const voided = N.nextStep(base({ deal: { stage: 'contract' }, contracts: [{ id: K1, status: 'sent' }], invoices: [{ ...dep, status: 'void' }] }));
  ok('a voided deposit is not waiting: the agreement is out, See the agreement', voided.button.act === 'see_agreement' && !/deposit right there/.test(voided.words));
  ok('a won deal made by hand: Start building', N.nextStep(base({ deal: { stage: 'won' } })).button.act === 'start_building');
}

// ── builder item 812: a deal with an invoice on it doesn't read $0 or New lead ──
{
  const s = N.nextStep(base({ deal: { stage: 'lead', expected_value_cents: 0 }, invoices: [{ id: I1, status: 'open', amount_cents: 260000, not_sent: false }] }));
  ok('812: an invoice on a New lead deal: the step is past the enquiry', s.step === 'deposit' && s.state === 'waiting' && s.button.act === 'see_invoice');
  eq('812: …worth what it bills, not $0', s.value_cents, 260000);
  const unsent = N.nextStep(base({ deal: { stage: 'lead' }, invoices: [{ id: I1, status: 'open', amount_cents: 260000, not_sent: true }] }));
  ok('an invoice written and not sent: Send the invoice', unsent.state === 'todo' && unsent.button.act === 'send_invoice' && /Not sent yet|not sent yet/.test(unsent.words));
  const paid = N.nextStep(base({ deal: { stage: 'lead' }, invoices: [{ id: I1, status: 'paid', amount_cents: 260000 }] }));
  ok('all paid: Start building', paid.button.act === 'start_building');
  eq('a part payment row is not a second invoice', N.dealWorth(base({ invoices: [{ id: I1, status: 'open', amount_cents: 100000 }, { id: 'x', status: 'paid', amount_cents: 40000, payment_for: I1 }] })), 100000);
  eq('the deal’s own value wins', N.dealWorth(base({ deal: { expected_value_cents: 480000 }, invoices: [{ id: I1, status: 'open', amount_cents: 100 }] })), 480000);
  eq('…then the accepted proposal', N.dealWorth(base({ proposals: [{ id: P1, status: 'accepted', total_cents: 345000 }] })), 345000);
}

// ── after the sale ──
{
  const cust = (website, over = {}) => base({ deal: { stage: 'won', converted_client_id: C1, created_project_id: 'p1' }, customer: { client_id: C1, website }, project: { id: 'p1', status: 'active' }, ...over });
  const none = N.nextStep(cust({ state: 'none', live: false, site_id: null }));
  ok('a customer with no website: Make their website, through the one box', none.step === 'build' && none.button.act === 'start_building' && /website/.test(none.title));
  const left = N.nextStep(cust({ state: 'ours', live: false, site_id: S1, left: 2 }));
  ok('their website with 2 things left: Finish 2 things', left.step === 'golive' && left.button.label === 'Finish 2 things' && left.button.act === 'finish_site' && left.button.id === S1);
  ok('…then Publish', N.nextStep(cust({ state: 'ours', live: false, site_id: S1, left: 0 })).button.label === 'Publish');
  ok('…one thing reads in the singular', N.nextStep(cust({ state: 'ours', live: false, site_id: S1, left: 1 })).button.label === 'Finish 1 thing');
  ok('…what is left not known: Open their website', N.nextStep(cust({ state: 'ours', live: false, site_id: S1 })).button.label === 'Open their website');
  // accepted, signed and paid: sales item 401 ticks a step for its paper, not its place
  const PAPERS = { proposals: [{ id: P1, status: 'accepted', line_items: lines(300000) }], contracts: [{ id: K1, status: 'signed' }], invoices: [{ id: I1, status: 'paid', purpose: 'deposit', amount_cents: 150000 }] };
  const liveSite = N.nextStep(cust({ state: 'ours', live: true, site_id: S1 }, PAPERS));
  ok('live: Set up monthly care', liveSite.step === 'lookafter' && liveSite.state === 'todo' && liveSite.button.label === 'Set up monthly care' && liveSite.button.act === 'monthly_care');
  eq('…everything before Look after is behind it', liveSite.done, ['enquiry', 'proposal', 'agreement', 'deposit', 'build', 'golive']);
  const care = N.nextStep(cust({ state: 'ours', live: true, site_id: S1 }, { ...PAPERS, deal: { stage: 'won', converted_client_id: C1, retainer: { status: 'active' } } }));
  ok('care running: nothing waits, the whole path done', care.state === 'done' && care.done.length === 7);
  ok('a recurring invoice counts as care', N.nextStep(cust({ state: 'elsewhere', live: false, site_id: S1 }, { recurring: [{ status: 'active' }] })).state === 'done');
  ok('hosted elsewhere: looked after, no Go live', N.nextStep(cust({ state: 'elsewhere', site_id: S1 })).step === 'lookafter');
  ok('in the Trash: Open the Trash', N.nextStep(cust({ state: 'ours', in_trash: true, site_id: S1 })).button.act === 'open_trash');
  const added = N.nextStep({ customer: { client_id: C1, website: { state: 'none' } }, today: TODAY });
  ok('a customer added with no deal starts at Build', added.step === 'build' && added.button.act === 'start_building');
  // sales item 379: a customer added by hand had no enquiry, proposal, agreement or deposit, so none is ticked
  const hand = (website, over = {}) => N.nextStep({ customer: { client_id: C1, website }, by_hand: true, today: TODAY, ...over });
  eq('379: added by hand, no website: nothing ticked', hand({ state: 'none' }).done, []);
  eq('379: …their website built here and not live: Build', [hand({ state: 'ours', live: false, site_id: S1 }).step, hand({ state: 'ours', live: false, site_id: S1 }).done], ['golive', ['build']]);
  eq('379: …live: Build and Go live', hand({ state: 'ours', live: true, site_id: S1 }).done, ['build', 'golive']);
  eq('379: …hosted elsewhere, with nothing built here: nothing', hand({ state: 'elsewhere' }).done, []);
  eq('379: …a finished project: Build', hand({ state: 'none' }, { project: { id: 'p1', status: 'complete' } }).done, ['build']);
  eq('379: …with care running, Look after is ticked too', hand({ state: 'ours', live: true, site_id: S1 }, { care_active: true }).done, ['build', 'golive', 'lookafter']);
  eq('379: a customer who came through a deal keeps their ticks', added.done, ['enquiry', 'proposal', 'agreement', 'deposit']);
  const bare = N.nextStep(base({ deal: { stage: 'won', converted_client_id: C1, created_project_id: 'p1' } }));
  ok('a converted deal read without the customer: Open their project', bare.button.act === 'open_project' && bare.button.id === 'p1');
}

// ── money that needs the studio comes first while the path waits ──
{
  const late = { id: I1, number: 12, status: 'open', amount_cents: 120000, due_date: '2026-12-03', not_sent: false };
  const s = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent', expires_at: '2027-01-12' }], invoices: [late], invoice_reminders: false }));
  ok('an overdue invoice while the proposal waits: Remind now', s.state === 'todo' && s.button.act === 'remind_invoice' && s.button.id === I1 && s.title === 'Invoice #0012 is overdue.' && /\$1,200 was due Dec 3/.test(s.words), JSON.stringify(s));
  ok('…on the path’s own step, with its own key', s.step === 'proposal' && s.key === `proposal:overdue:${I1}`);
  // one press has one name: the words send people to Remind now, which is what it is called on the invoice's own row
  ok('…the button has the name its words use', /unless you press Remind now\.$/.test(s.words) && s.button.label === 'Remind now', JSON.stringify([s.words, s.button]));
  ok('…due today is not overdue', N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent', expires_at: '2027-01-12' }], invoices: [{ ...late, due_date: TODAY }] })).button.act === 'see_proposal');
  ok('…a payment on its way is not chased', N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent', expires_at: '2027-01-12' }], invoices: [{ ...late, processing_since: '2026-12-18T00:00:00Z' }] })).button.act === 'see_proposal');
  const job = N.nextStep(base({ proposals: [{ id: P1, status: 'draft' }], invoices: [late] }));
  ok('a job of the studio’s own on the path stays first', job.button.act === 'send_proposal');
  const unsent = N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'sent', expires_at: '2027-01-12' }], invoices: [{ ...late, due_date: null, not_sent: true }] }));
  ok('an invoice written and not sent, while the path waits: Send the invoice', unsent.button.act === 'send_invoice' && /not sent yet/.test(unsent.title));
  const cust = base({ deal: { stage: 'won', converted_client_id: C1, retainer: { status: 'active' } }, customer: { client_id: C1, website: { state: 'ours', live: true, site_id: S1 } }, invoices: [late] });
  ok('care running with an overdue invoice: Remind now', N.nextStep(cust).button.act === 'remind_invoice');
}

// ── sales item 329: a plan they accepted is the monthly care to set up ──
{
  const planOnly = { id: P1, status: 'accepted', total_cents: 0, line_items: [{ __meta__: { recurring: { label: 'Care', cents: 15000, every: 'month' } } }] };
  const s = N.nextStep(base({ deal: { stage: 'won' }, proposals: [planOnly], contracts: [{ id: K1, status: 'signed' }] }));
  ok('329: a plan-only proposal signed: Set up the retainer, at Deposit', s.step === 'deposit' && s.button.label === 'Set up the retainer' && s.button.act === 'monthly_care' && /\$150 a month/.test(s.words), JSON.stringify(s));
  ok('329: …the deal read’s own plan field counts the same', N.nextStep(base({ deal: { stage: 'won' }, proposals: [{ id: P1, status: 'accepted', total_cents: 0, plan: { cents: 15000, every: 'month' } }], contracts: [{ id: K1, status: 'signed' }] })).button.label === 'Set up the retainer');
  ok('329: …a retainer already set up: Start building', N.nextStep(base({ deal: { stage: 'won', retainer: { status: 'pending' } }, proposals: [planOnly], contracts: [{ id: K1, status: 'signed' }] })).button.act === 'start_building');
  const cust = (extra = {}) => base({ deal: { stage: 'won', converted_client_id: C1, ...extra }, proposals: [{ ...planOnly, total_cents: 300000 }], customer: { client_id: C1, website: { state: 'ours', live: true, site_id: S1 } } });
  const la = N.nextStep(cust());
  ok('329: live with a plan accepted: Set up the retainer, named with the plan', la.step === 'lookafter' && la.button.label === 'Set up the retainer' && /\$150 a month/.test(la.words));
  const pend = N.nextStep(cust({ retainer: { status: 'pending' } }));
  ok('329: a retainer waiting for their yes: waiting, See the plan', pend.state === 'waiting' && pend.button.label === 'See the plan');
}

// ── review S4, S5: true words, and a deposit the agreement asks for that isn't on the deal ──
{
  ok('S4: a declined proposal points at where Not a fit lives', /not a fit on the Pipeline/.test(N.nextStep(base({ deal: { stage: 'proposal' }, proposals: [{ id: P1, status: 'declined' }] })).words));
  const acc = { id: P1, status: 'accepted', total_cents: 300000, line_items: lines(300000) };
  const signed = { id: K1, status: 'signed', body: 'A deposit of 50% is due when you sign.' };
  const s = N.nextStep(base({ deal: { stage: 'won' }, proposals: [acc], contracts: [signed] }));
  ok('S5: signed, the agreement asks for a deposit, none on the deal: says so, Request a deposit', s.step === 'deposit' && s.state === 'todo' && /No deposit invoice/.test(s.title) && s.button.act === 'request_deposit', JSON.stringify(s));
  ok('S5: …a voided one counts as none', N.nextStep(base({ deal: { stage: 'won' }, proposals: [acc], contracts: [signed], invoices: [{ id: I1, status: 'void', purpose: 'deposit', amount_cents: 150000 }] })).button.act === 'request_deposit');
  ok('S5: words that ask for no deposit: Start building', N.nextStep(base({ deal: { stage: 'won' }, proposals: [acc], contracts: [{ ...signed, body: 'There is no one-time project fee and no deposit.' }] })).button.act === 'start_building');
  ok('S5: a schedule whose first part isn’t at signing: Start building', N.nextStep(base({ deal: { stage: 'won' }, proposals: [{ ...acc, line_items: [...lines(300000), { __meta__: { schedule: [{ pct: 50, when: 'done' }, { pct: 50, when: 'date', date: '2027-02-01' }] } }] }], contracts: [signed] })).button.act === 'start_building');
  ok('S5: a schedule whose first part is at signing asks, whatever the words', N.nextStep(base({ deal: { stage: 'won' }, proposals: [{ ...acc, line_items: [...lines(300000), { __meta__: { schedule: [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }] } }] }], contracts: [{ ...signed, body: 'Payment in two parts.' }] })).button.act === 'request_deposit');
  ok('S5: the deposit paid: Start building', N.nextStep(base({ deal: { stage: 'won' }, proposals: [acc], contracts: [signed], invoices: [{ id: I1, status: 'paid', purpose: 'deposit', amount_cents: 150000 }] })).button.act === 'start_building');
}

// ── closed, keys and links ──
{
  const lost = N.nextStep(base({ deal: { stage: 'lost' } }));
  ok('not a fit: closed, no button', lost.state === 'closed' && lost.button === null && lost.note_stage === 'lost');
  const a = N.nextStep(base({ awaiting_reply: true })), b = N.nextStep(base());
  ok('the key changes with the job', a.key !== b.key && a.key === 'enquiry:reply' && b.key === 'proposal:write');
  eq('Home’s row goes to the client’s page, on the next step', N.nextHref({ deal: { id: D } }), `/crm.html?deal=${D}&next=1`);
  eq('…a customer with no deal by their record', N.nextHref({ customer: { client_id: C1 } }), `/crm.html?client_id=${C1}&next=1`);
  ok('every button the rule makes is one the page knows', [base(), base({ awaiting_reply: true }), base({ proposals: [{ id: P1, status: 'accepted', total_cents: 1 }] })].every((f) => N.PAGE_ACTS.includes(N.nextStep(f).button.act)));
}

// ── the words: plain, no dashes or arrows (Writing for Eric) ──
{
  const cases = [base(), base({ awaiting_reply: true }), base({ proposals: [{ id: P1, status: 'sent', expires_at: '2027-01-01' }] }), base({ proposals: [{ id: P1, status: 'accepted', total_cents: 100000 }] }),
    base({ contracts: [{ id: K1, status: 'sent' }], invoices: [{ id: I1, status: 'open', purpose: 'deposit', amount_cents: 50000 }] }), base({ deal: { stage: 'won' } })];
  ok('no em-dashes, arrows or brackets in what a person reads', cases.every((f) => !/[—→()]/.test(all(N.nextStep(f)))), cases.map((f) => all(N.nextStep(f))).find((t) => /[—→()]/.test(t)));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
