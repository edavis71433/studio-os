// ── Small ones about money and its emails (sales items 479 and 481) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/small_truths_479_test.mjs
//
//   A  Remind now names what the invoice asks for at that moment, and goes out in the studio's own name
//   B  Send and Void never say an invoice is gone when it only couldn't be read
//   C  "Reminder didn't send" goes when the deal is closed or deleted
//   D  money given back by hand is taken off once, and undone once
//   E  a deposit that went out before it had a pay link is reminded about as the studio reads (sales item 481)
// Made-up names; the clock is pinned; the database, Stripe and the email service are stand-ins.
import { at, calm, db, deal, everyWay, fault, inv, invoice, iso, lines, links, mail, me, press, quiet, req, rows, sentOn, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const S = await import('../../supabase/functions/presence/routes/sales.ts');
const IC = await import('../../supabase/functions/presence/routes/invoice_changes.ts');
const L = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const MIN = 60_000, DAY = 86_400_000, T = Date.parse('2026-12-03T18:00:00Z'), last = {};
const open = (over = {}) => studio((x) => ({ presence_invoices: [invoice(x, { due_date: '2026-12-01', ...sentOn(iso(T - 9 * DAY)), ...over })] }), T);

// ═══ A ═══
{
  const remind = async (x) => { last.r = await press(async () => IC.handleInvoiceRemindNow(req({}), siteOf(x), me(x), x.INV, {})); };
  let x = open(); await remind(x);
  ok('A1 the reminder goes, with the amount and the link of the invoice', last.r.status === 200 && mail.length === 1 && mail[0].html.includes('https://pay.example/five'), last.r);
  // a late fee goes on while the reminder is being written
  x = open();
  const real = globalThis.fetch; let once = true;
  globalThis.fetch = (u, i) => { if (once && String(u).includes('presence_identity?')) { once = false; Object.assign(inv(x), { amount_cents: 333000, late_fee_cents: 3000, stripe_url: 'https://pay.example/six', stripe_payment_link_id: 'plink_six' }); } return real(u, i); };
  await remind(x); globalThis.fetch = real;
  ok('A2 a late fee went on in that very minute: nothing goes with the old amount and a link that is off', !once && !mail.length && last.r.status === 409 && /just changed, so nothing was sent/.test(last.r.body.message), last.r);
  await remind(x);
  ok('A2 …and pressed again it goes with the new ones', last.r.status === 200 && mail.length === 1 && mail[0].html.includes('https://pay.example/six') && /3,330\.00/.test(mail[0].html), last.r);
  x = open(); fault({ has: 'presence_identity?', times: 9 }); await remind(x);
  ok('A3 the studio’s name can’t be read: nothing goes in the name Studio OS, and it says so', last.r.status === 502 && !mail.length && !lines(/^invremind:/).length, [last.r, lines(/./)]);
  const r = await everyWay({ seed: open, steps: [[T, remind], [T + MIN, async (q) => { if (last.r.status !== 200) await remind(q); }]], check: () => mail.length !== 1 ? `${mail.length} emails, and it said ${last.r.status}: ${last.r.body?.message}` : /Studio OS/.test(mail[0].subject) ? 'in our name' : '' });
  ok(`A4 whichever of the ${r.requests} questions gets no answer, pressed again it has gone once`, r.tried > 40 && !r.bad.length, r.bad);
}

// ═══ B ═══
{
  const send = async (x) => { last.r = await press(async () => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), x.INV, {})); }, off = async (x) => { last.r = await press(async () => S.handleSalesInvoiceVoid(siteOf(x), me(x), x.INV, {})); };
  for (const [name, go] of [['Send', send], ['Void', off]]) {
    let x = open(); fault({ has: 'presence_invoices?id=eq.', times: 9 }); await go(x);
    ok(`B1 ${name}, and the invoice can’t be read: it says that, never “no longer here”`, last.r.status === 502 && /couldn’t read that invoice/.test(last.r.body.message) && inv(x).status === 'open' && !mail.length, last.r);
    x = open(); fault({ has: 'presence_invoices?id=eq.' }); await go(x);
    ok(`B1 …one lost answer is asked again, and ${name} works`, last.r.status === 200, last.r);
    x = open({ deleted_at: iso(T) }); await go(x);
    ok('B1 …and one that is gone is still said to be gone', last.r.status === 404, last.r);
  }
  let x = open(); fault({ has: 'presence_contacts?id=eq.' }); await send(x);
  ok('B2 Send, and one question about who they are gets no answer: it goes all the same', last.r.body.data?.emailed !== false && mail.length === 1, last.r);
  x = open(); fault({ has: 'presence_identity?', times: 9 }); await send(x);
  ok('B2 …the studio’s name unread: nothing goes in our name', !mail.length && last.r.body.emailed === false, last.r);
}

// ═══ C ═══
{
  const HASH = 'a'.repeat(64);
  const seed = () => studio((x) => ({ presence_deals: [deal(x, { stage: 'contract' })],
    presence_contracts: [{ id: x.REC, site_id: x.SITE, deal_id: x.DEAL, proposal_id: null, title: 'Service agreement', body: 'The work.', content_hash: HASH, terms_snapshot: {}, status: 'sent', created_at: iso(T - 9 * DAY), sent_at: iso(T - 8 * DAY), signed_at: null, deleted_at: null, updated_at: iso(T - 8 * DAY) }],
    presence_plan_notices: [x.REC, x.INV].map((id, k) => ({ id: k ? x.WHERE : x.DOC, site_id: x.SITE, client_id: x.CLIENT, kind: 'deal_followup', period: `remindfail:${id}`, headline: 'Reminder didn’t send — Service agreement', body: 'It didn’t go.', status: 'active', created_at: iso(T - DAY) })) }), T);
  let x = seed(); last.r = await press(async () => S.handleSalesDealStage(req({ to: 'lost', reason: 'price' }), siteOf(x), me(x), x.DEAL, {}));
  ok('C1 closed as Not a fit: “Reminder didn’t send” about its agreement goes from Home', last.r.status === 200 && !lines(`remindfail:${x.REC}`, 'active').length, [last.r, lines(/./)]);
  ok('C1 …and one about something else stays', lines(`remindfail:${x.INV}`, 'active').length === 1, lines(/./));
  x = seed(); last.r = await press(async () => S.handleSalesDeal(new Request('https://x/d', { method: 'DELETE' }), siteOf(x), me(x), x.DEAL, {}));
  ok('C2 …the same when the deal is deleted', last.r.status === 200 && !lines(`remindfail:${x.REC}`, 'active').length, [last.r, lines(/./)]);
}

// ═══ D ═══
{
  const paid = () => open({ status: 'paid', paid_at: iso(T - DAY), paid_method: 'check', paid_note: '', amount_cents: 100000, refunded_cents: 0, dispute_status: null });
  const back = async (x) => { last.r = await press(async () => IC.handleInvoiceMoneyBack(new Request('https://x/m?today=2026-12-03', { method: 'POST', body: JSON.stringify({ amount_cents: 40000, method: 'check', on: '2026-12-03' }) }), siteOf(x), me(x), x.INV, {})); };
  const off = () => rows('presence_money_returns').reduce((n, r) => n + r.counted_cents, 0), wrong = (x) => off() !== inv(x).refunded_cents ? `the invoice says ${inv(x).refunded_cents}, the figures ${off()}` : '';
  let r = await everyWay({ seed: paid, steps: [[T, back], [T + MIN, async (x) => { if (last.r.status !== 200) await back(x); }]], check: (x) => wrong(x) || (off() !== 40000 ? `${off()} given back` : '') });
  ok(`D1 money given back by hand: whichever of the ${r.requests} questions gets no answer, it comes off once, everywhere`, r.tried > 15 && !r.bad.length, r.bad);
  const undo = async (x) => { const it = rows('presence_money_returns')[0]; if (it) last.r = await press(async () => IC.handleInvoiceMoneyBackUndo(req({ return_id: it.id }), siteOf(x), me(x), x.INV, {})); };
  r = await everyWay({ seed: paid, on: 1, steps: [[T, back], [T + MIN, undo], [T + 2 * MIN, undo]], check: (x) => rows('presence_money_returns').length > 1 ? 'two of them' : wrong(x) });
  ok(`D2 …and taken back again, the invoice and the figures still agree (${r.requests} questions)`, r.tried > 15 && !r.bad.length, r.bad);
}

// ═══ E ═══
{
  const seed = (over) => studio((x) => ({ presence_settings: [settings(x, { invoice_reminders: true })], presence_invoices: [invoice(x, { title: 'Deposit', due_date: '2026-12-01', stripe_url: null, stripe_payment_link_id: null, first_sent_at: iso(T - 9 * DAY), created_at: iso(T - 9 * DAY), ...over })] }), T);
  const round = () => quiet(() => L.runInvoiceReminders());
  const history = () => rows('presence_deal_events').filter((e) => e.detail?.changes?.[0]?.field === 'pay_link');
  let x = seed(); await round(); await round();
  ok('E1 it went out nine days ago with no pay link: it gets one, the deal’s history says so, and nothing goes on that day', links.size === 1 && inv(x).stripe_url && !mail.length && history().length === 1 && inv(x).first_sent_at === iso(T - 9 * DAY), [inv(x), mail.length, history()]);
  at(T + DAY); await round(); const early = mail.length; at(T + 2 * DAY); await round(); await round();
  ok('E1 …and its reminder goes two days later, as the setting has it, once', !early && mail.length === 1 && mail[0].html.includes(inv(x).stripe_url), [early, mail.length]);
  // a late fee as well: never in the minute it gets its first link, and its days count from then
  const fees = { invoice_reminders: true, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 3 };
  x = seed(); Object.assign(rows('presence_settings')[0], fees); const fee = async (d) => { at(T + d * DAY); await round(); return inv(x).late_fee_cents; }, was = inv(x).amount_cents;
  const by = [await fee(0), await fee(1), await fee(2), await fee(3), await fee(4)];
  ok('E4 long overdue, with a late fee set: none on the day it gets its link, one three days later, once', by.join() === '0,0,0,2500,2500' && inv(x).amount_cents === was + 2500, [by, inv(x).amount_cents]);
  x = seed({ due_date: null, first_sent_at: iso(T - 40 * DAY), created_at: iso(T - 40 * DAY) }); await round(); const at0 = mail.length; at(T + 6 * DAY); await round(); const at6 = mail.length; at(T + 7 * DAY); await round();
  ok('E5 with no due date it is the same: the week counts from its link', !at0 && !at6 && mail.length === 1, [at0, at6, mail.length]);
  x = seed({ first_sent_at: iso(T - 3 * 3_600_000), created_at: iso(T - 2 * DAY) }); await round();
  ok('E6 one that went out this morning just gets its link: there is nothing to tell', links.size === 1 && !history().length && !mail.length, [links.size, history()]);
  // whatever gets no answer as its link is made: no email and no fee before their time, and it is one link and one line
  const steps = [[T, round], [T + 30 * MIN, round], [T + DAY, round]], first = await everyWay({ seed: () => { const w = seed(); Object.assign(rows('presence_settings')[0], fees); return w; }, steps, check: (w) => mail.length ? `${mail.length} emails within a day` : inv(w).late_fee_cents ? 'a fee within a day' : !inv(w).stripe_url ? 'no link' : history().length === 1 ? '' : `${history().length} lines in the history` });
  ok(`E7 whichever of the ${first.requests} questions gets no answer: one link, one line, no email and no fee within the day`, first.tried > 15 && !first.bad.length, first.bad);
  x = seed({ first_sent_at: null }); await round();
  ok('E2 one that never went out is left alone', !mail.length && !links.size && !inv(x).stripe_url, mail.length);
  x = seed(); Object.assign(rows('presence_settings')[0], { invoice_reminders: false }); await round(); at(T + 3 * DAY); await round();
  ok('E3 reminders off: it gets its link, and nothing goes', !mail.length && !!inv(x).stripe_url, mail.length);

  // the late fee's email speaks of a Pay button in earlier emails only when one had it
  const OLD = 'The Pay button in our earlier emails no longer works.', quietFees = { ...fees, invoice_reminders: false };
  const sentLine = (w, auto) => ({ id: w.DOC, deal_id: w.DEAL, site_id: w.SITE, kind: 'invoice_sent', actor: 'x', actor_kind: 'user', detail: { invoice_id: w.INV, ...(auto ? { auto } : {}) }, created_at: iso(T - 9 * DAY) });
  const feeMail = async (w, set, days, before = () => {}) => { Object.assign(rows('presence_settings')[0], set); for (const d of days) { at(T + d * DAY); if (d === days.at(-1)) before(); await round(); } calm(); return mail.filter((m) => /late fee/i.test(m.subject)); };
  x = seed(); let f = await feeMail(x, quietFees, [0, 3]);
  ok('E8 it went out with no link, and nothing of ours went since: the fee’s email asks for the new amount and names no earlier button', f.length === 1 && f[0].html.includes(inv(x).stripe_url) && !/earlier email/.test(f[0].html), f.map((m) => m.html));
  x = seed({ first_sent_at: iso(T - 3 * 3_600_000), created_at: iso(T - 2 * DAY) }); f = await feeMail(x, quietFees, [0, 3]);
  ok('E8 …the same when its link came within the day', f.length === 1 && !/earlier email/.test(f[0].html), f.map((m) => m.html));
  x = seed(); f = await feeMail(x, fees, [0, 2, 3]);
  ok('E8 a reminder with a Pay button went in between: the email says that that one is off', f.length === 1 && f[0].html.includes(OLD), f.map((m) => m.html));
  const withLink = { stripe_url: 'https://pay.example/five', stripe_payment_link_id: 'plink_five' };
  x = seed(withLink); rows('presence_deal_events').push(sentLine(x)); f = await feeMail(x, quietFees, [2]);
  ok('E8 an ordinary invoice, sent with its button: said as before', f.length === 1 && f[0].html.includes(OLD), f.map((m) => m.html));
  x = seed(withLink); rows('presence_deal_events').push(sentLine(x, 'contract_send')); f = await feeMail(x, quietFees, [2]);
  ok('E8 a deposit that only went with its agreement, whose button signs: no earlier button is named', f.length === 1 && !/earlier email/.test(f[0].html), f.map((m) => m.html));
  x = seed(withLink); rows('presence_deal_events').push(sentLine(x)); f = await feeMail(x, quietFees, [2], () => fault({ has: 'kind=eq.invoice_sent&select=detail', times: 9 }));
  ok('E8 nobody can say: it says "if"', f.length === 1 && /If an earlier email of ours has a Pay button, it no longer works/.test(f[0].html), f.map((m) => m.html));

  // Stripe makes no link: the history isn't written and taken back every hour
  x = seed(); const from = db.log.length; for (let i = 0; i < 4; i++) { fault({ method: 'POST', has: 'payment_links', times: 9 }); at(T + i * 3_600_000); await round(); calm(); }
  const wrote = db.log.slice(from).filter((q) => q.method !== 'GET' && q.url.includes('presence_deal_events')).length;
  ok('E9 Stripe makes none for four rounds: nothing is written in the deal’s history', !wrote && !history().length && !inv(x).stripe_url, [wrote, history()]);
  at(T + 5 * 3_600_000); await round();
  ok('E9 …and when it does, it is there with its line', history().length === 1 && !!inv(x).stripe_url, history());
}
done();
