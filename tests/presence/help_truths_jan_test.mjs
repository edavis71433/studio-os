// ── Help's answers, held to what the app does (builder items 1381, 1382, 1385) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/help_truths_jan_test.mjs
// The Dec 28 check of the written Help asked 47 everyday questions and read the code behind the answers: three of them
// sent a studio the wrong way. Each part here asks the question and follows the answer to the code it speaks of.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + String(note).slice(0, 400) : ''}`); };
const P = '../../supabase/functions/presence', read = (f) => Deno.readTextFileSync(new URL('../../' + f, import.meta.url));
const { answerHelp, helpAnswerFor } = await import(`${P}/lib/help_assistant.ts`), { PORTAL_PARTS } = await import(`${P}/lib/portal_settings.ts`);
const sureOf = (q, who = 'studio') => { const a = answerHelp(q, who); return a.sure ? a.id : `not sure (${a.near.map((n) => n.id).join(', ')})`; };
const steps = (id, who = 'studio') => helpAnswerFor(id, who).steps.map((s) => s.text).join(' / ');

// ═══ 1381: what clients see is set in Settings, Client portal ═══
{
  const a = answerHelp('What can my clients see?', 'studio'), inside = answerHelp('What can my clients see?', 'client');
  ok('1381: the answer, its button and its link open Client portal in Settings', a.sure && a.go.href === '/settings.html#portalParts' && a.links[0].href === '/settings.html#portalParts' && /Settings, Client portal has a switch for each part/.test(a.answer), JSON.stringify([a.go, a.links]));
  ok('1381: …inside a client it opens that client’s own switches', inside.go.href === '/settings.html#portalParts' && inside.go.scoped === true, JSON.stringify(inside.go));
  ok('1381: …and its steps end at the switches, which the portal goes by', /Open Settings, then Client portal \/ Turn off the part/.test(steps('client_view')) && PORTAL_PARTS.includes('invoices') && PORTAL_PARTS.includes('messages'));
  const cards = read('settings.html').match(/key: 'team',[\s\S]{0,700}?agencyDesc: '[^']*'/)[0];
  ok('1381: the Sharing & access card says who can sign in, and no longer what clients see', /agencyDesc: 'Who can sign in to each client’s site, and with which role\./.test(cards) && !/desc: '[^']*clients? can see/i.test(cards), cards);
}

// ═══ 1382: online booking names the switch it waits for ═══
{
  const core = read('presence-core.js'), SWITCH = 'Accept bookings on my website';
  for (const who of ['studio', 'client', 'site']) ok(`1382: the steps turn the switch on before the section goes on a page (${who})`, steps('booking', who).endsWith(`Press Bookings / Set your services and hours / Turn on ${SWITCH} / Add an Online booking section to a page, then publish`), steps('booking', who));
  ok('1382: …by the name the switch and the section have in the editor', core.includes(`el("span", null, "${SWITCH}")`) && core.includes('name: "Online booking", bookingSimple: true') && answerHelp('How do I set up online booking?', 'studio').answer.includes(SWITCH));
}

// ═══ 1385: a question about stopping or undoing something is never answered with how to do it ═══
{
  const WAYS = { 'how do I stop a client seeing their invoices': 'portal_hide', 'turn off invoices for one client': 'portal_hide', 'hide a part of the portal': 'portal_hide', 'how do I hide messages from my clients': 'portal_hide',
    'how do I withdraw a proposal': 'proposal_withdraw', 'change the price on a proposal': 'proposal_withdraw', 'cancel a quote I sent': 'proposal_withdraw',
    'how do I remove a teammate': 'team_remove', 'take away my assistant’s access, turn off her login': 'team_remove', 'delete an employee': 'team_remove',
    'how do I void an agreement': 'agreement_back', 'how do I undo a payment': 'payment_undo', 'undo a payment on an invoice': 'payment_undo',
    'how do I cancel a booking': 'booking_cancel', 'how do I turn off booking': 'booking_cancel', 'cancel an appointment': 'booking_cancel', 'pause bookings': 'booking_cancel',
    'how do I put a password on my site': 'site_password', 'password protect a page': 'site_password' };
  const wrong = Object.entries(WAYS).filter(([q, id]) => sureOf(q) !== id).map(([q]) => `${q}: ${sureOf(q)}`);
  ok('1385: the ways back each get their own answer', wrong.length === 0, wrong.join(' | '));
  const UNSURE = ['how do I turn off reminders for one invoice', 'I lost my phone', 'hide a teammate', 'undo a teammate', 'change a teammate', 'change a booking', 'hide a proposal', 'hide an invoice'];
  const guessed = UNSURE.filter((q) => answerHelp(q, 'studio').sure).map((q) => `${q}: ${sureOf(q)}`);
  ok('1385: what no answer covers is "not sure", so the AI can read it and the question is kept', guessed.length === 0, guessed.join(' | '));
  const STILL = { 'send a proposal': 'proposal', 'invite a teammate': 'team', 'set up booking': 'booking', 'send an invoice': 'invoice_send', 'where are my contracts': 'documents', 'change my password': 'password', 'turn off emails': 'emails_off', 'turn off invoice reminders': 'emails_off', 'undo a change': 'howto:undo', 'void an invoice': 'invoice_void', 'delete a customer': 'customer_delete', 'change my phone number': 'business_facts' };
  const lost = Object.entries(STILL).filter(([q, id]) => sureOf(q) !== id).map(([q]) => `${q}: ${sureOf(q)}`);
  ok('1385: …and how to do each thing is still answered', lost.length === 0, lost.join(' | '));
  // each button named is a button on the page it is on
  const on = { 'settings.html': ['data-revoke="', '>Restore<'], 'people.js': ['data-pp="remove"'], 'pipeline.html': ['data-withdraw-prop=', '>Withdraw</button>', '>Revise ', 'data-withdraw-con=', '>Take it back</button>'], 'invoices.html': ["['undo','Undo the payment']", "['stripe','Refund a card payment in Stripe']"], 'presence-core.js': ['"sitePasswordBtn"', '"Add a visitor password…"', '"Cancel booking"', 'Who can see it', 'bk-enabled'] };
  const gone = Object.entries(on).flatMap(([f, list]) => { const t = read(f); return list.filter((w) => !t.includes(w)).map((w) => `${f}: ${w}`); });
  ok('1385: every button the new answers name is on its page', gone.length === 0, gone.join(' | '));
  const named = helpAnswerFor('portal_hide', 'studio').answer.toLowerCase(), WORD = { book: 'booking' };
  ok('1385: the portal’s parts are all named', PORTAL_PARTS.every((p) => named.includes(WORD[p] || p)), PORTAL_PARTS.filter((p) => !named.includes(WORD[p] || p)).join());
}
ok('asking to restore a teammate never gets, without a doubt, how to invite one', (() => { const a = answerHelp('How do I restore a teammate?', 'studio'); return !(a.sure && a.id === 'team'); })());
const good = results.filter(Boolean).length;
console.log(`\n════ HELP TRUTHS (1381, 1382, 1385): ${good}/${results.length} ${good === results.length ? 'PASSED' : 'FAILED'} ════`);
if (good !== results.length) Deno.exit(1);
