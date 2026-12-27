// ── Sales item 482: a line on Home that says all of it, names the customer and opens the deal; and a retainer's lines in
// the deal's Activity ──
//   deno run --allow-read --allow-env --allow-net tests/presence/plan_notice_482_test.mjs
// On the code as it was, Home cut a line at 90 letters in the middle of a word, just before the reason; the line was
// headed by its own words; its Open went to the whole Pipeline; and setting up a retainer or canceling it left nothing
// in the deal's Activity. Stripe, the mail service and the database are stand-ins. Every name and number is made up.
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_482');
Deno.env.set('SITE_URL', 'https://app.example');
const { SITE_A, SITE_B, CLIENT_A, CUST, AGENCY, DEAL_BAD, DEAL_NEW, DEAL_ONE, INV, PERSON, S, W, rid, uuid, db, net, mod, ok, done, quiet, fresh, A, as, req, call, row, cors } = await import('./harbor_world.mjs');
const { fakeStripe } = await (async () => {
  const seen = [], over = globalThis.fetch;
  const f = { seen, refuse: null };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname !== 'api.stripe.com') return over(url, init);
    const path = u.pathname.replace('/v1/', ''), method = String(init.method || 'GET').toUpperCase();
    seen.push(`${method} ${path}`);
    const out = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
    if (f.refuse && f.refuse(method, path)) return out({ error: { message: 'no' } }, 400);
    if (path === 'prices') return out({ id: 'price_1' });
    if (path === 'payment_links') return out({ id: 'plink_1', url: 'https://pay.example/retainer' });
    if (method === 'GET' && path.startsWith('subscriptions/')) return out(f.live || { id: 'sub_1', status: 'active', metadata: {} });
    return out({ id: 'x', status: 'canceled' });
  };
  return { fakeStripe: f };
})();
const { cutAtWord } = await mod('lib/cut_words.ts').catch(() => ({ cutAtWord: () => '' }));
const { withDeals } = await mod('lib/notice_deal.ts').catch(() => ({ withDeals: async (_s, l) => l }));
const { buildNeedsYou, staleDealNotices, dealNoticeIds, firstSentence = () => '' } = await mod('agency/needs_you.ts');
const { computeStudioNeeds } = await mod('agency/routes.ts');
const { describeSystemEvent } = await mod('crm/deal_activity.ts');
const { applyRetainerSync } = await mod('commerce/retainers.ts');
const { handleClientRetainerCancel } = await mod('routes/client_retainers.ts');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NOW = '2026-12-22T20:00:00Z';

// ═══ 1. Words that are cut ═══
const LONG = 'The agreement is signed, but the payment plan’s later parts weren’t made as invoices, because the deposit on the deal isn’t the plan’s first part (it was changed, or part of it was paid before the signature)';
{
  const c = cutAtWord('Your file came through, but it is no place for passwords, logins or card numbers', 60);
  ok('1: a line is cut at the end of a word, and says there is more', c === 'Your file came through, but it is no place for passwords…', c);
  ok('…never longer than it may be', [20, 60, 90, 140].every((n) => cutAtWord(LONG, n).length <= n));
  ok('…a line that fits is left as it is', cutAtWord('Short and whole.', 90) === 'Short and whole.' && cutAtWord('exactly ten', 11) === 'exactly ten');
  ok('…a word that ends right at the edge is kept', cutAtWord('one two three four', 14) === 'one two three…', cutAtWord('one two three four', 14));
  ok('…one long word is cut where it must be, never through a small picture', cutAtWord('x'.repeat(30), 10) === 'x'.repeat(9) + '…' && !/[\uD800-\uDBFF]…/.test(cutAtWord('x'.repeat(8) + '😀'.repeat(5), 10)));
  ok('…nothing gives nothing', cutAtWord(null, 10) === '' && cutAtWord('  ', 10) === '');
  ok('the first sentence isn’t ended by the dot in an amount or an address', firstSentence('$1,250.00 went back to them. The invoice stays paid.') === '$1,250.00 went back to them' && firstSentence('They booked on booking.example. Call them.') === 'They booked on booking.example');
  ok('…nor by “Co.” or “St.”', firstSentence('Harbor Co. asked for changes. Look at them.') === 'Harbor Co. asked for changes' && firstSentence('The shop on St. Mark’s opened. Say hello.') === 'The shop on St. Mark’s opened');
  ok('…and keeps the mark that closes what they said', firstSentence('They wrote “Call me.” It came today.') === 'They wrote “Call me”', firstSentence('They wrote “Call me.” It came today.'));
  ok('…a line with no full stop is all of it', firstSentence('No full stop here') === 'No full stop here' && firstSentence('') === '');
}

// ═══ 2. The line on Home, and where it opens ═══
const member = { id: rid('8', 1), agency_id: AGENCY, email: 'owner@studio-a.example', user_id: uuid('7'), role: 'owner', status: 'active', home_site_id: SITE_A };
const PLAN = `plannotmade:${DEAL_NEW}:2026-12-20T18:00:00`;
const line = (n, kind, period, headline, body) => ({ id: rid('0', n), site_id: SITE_A, client_id: CLIENT_A, kind, period, headline, body, status: 'active', created_at: '2026-12-21T18:00:00Z' });
const home = async () => (await quiet(() => computeStudioNeeds(member, A().principal, 'jwt-a', NOW, { fresh: true, today: '2026-12-22', tzo: 480 })));
const rowsOfHome = (h) => [...(h?.items || h?.rows || []), ...(h?.rest || [])];
{
  fresh();
  db.tables.presence_plan_notices.push(line(20, 'invoice_void_paid', PLAN, 'The later parts weren’t made: Pine Street Books website', `${LONG}. Set up the plan on the deal so the client is asked for them.`));
  db.tables.presence_plan_notices.push(line(21, 'invoice_void_paid', `bounced:${INV}:g1`, 'A bank payment didn’t go through: Deposit ($1,200.00)', 'The bank sent it back. The client was told.'));
  db.tables.presence_plan_notices.push(line(22, 'deal_followup', `declined:${DEAL_NEW}`, 'They passed on the proposal — Pine Street Books website', 'The client declined. A quick note helps.'));
  const h = await home(), rows = rowsOfHome(h);
  const plan = rows.find((r) => r.key === `notice:${rid('0', 20)}`), bank = rows.find((r) => r.key === `notice:${rid('0', 21)}`), no = rows.find((r) => r.key === `notice:${rid('0', 22)}`);
  ok('2: the line about the plan is on Home', !!plan, JSON.stringify(rows.map((r) => r.key)));
  ok('…it carries the customer’s name, as every other row does', plan?.name === 'Pine Street Books', plan?.name);
  ok('…with its own words beside the name', plan?.what === 'the later parts weren’t made: Pine Street Books website', plan?.what);
  ok('…and the whole reason, to its last word', plan?.when === LONG, plan?.when);
  ok('…Open goes to that deal, at Billing, where the plan is set up', plan?.href === `/pipeline.html?deal=${DEAL_NEW}&dtab=billing`, plan?.href);
  ok('a line that names an invoice is named by its deal’s customer too', bank?.name === 'Harbor Bakery', bank?.name);
  ok('…and opens that deal at Billing', bank?.href === `/pipeline.html?deal=${DEAL_BAD}&dtab=billing`, bank?.href);
  ok('a no to a proposal opens the deal it was for', no?.href === `/pipeline.html?deal=${DEAL_NEW}` && no?.name === 'Pine Street Books', JSON.stringify(no));
  // the Inbox and the bell read the same lines
  const feed = (await quiet(() => W.buildPortalFeed('jwt-a', A().site, A().principal))).notices;
  ok('the Inbox’s own list opens them the same way', feed.find((n) => n.period === PLAN)?.href === `/pipeline.html?deal=${DEAL_NEW}&dtab=billing` && feed.find((n) => n.period.startsWith('bounced:'))?.href === `/pipeline.html?deal=${DEAL_BAD}&dtab=billing`, JSON.stringify(feed.map((n) => n.href)));
}
{
  // what can't be read leaves the line as it was: headed by its own words, still opening the deal its key names
  fresh();
  db.tables.presence_plan_notices.push(line(20, 'invoice_void_paid', PLAN, 'The later parts weren’t made: Pine Street Books website', `${LONG}. Set up the plan.`));
  db.tables.presence_plan_notices.push(line(21, 'invoice_void_paid', `bounced:${INV}:g1`, 'A bank payment didn’t go through: Deposit', 'The bank sent it back.'));
  net.failWhen = (m, url) => /presence_deals\?.*contact_id$/.test(url) || /presence_invoices\?.*select=id,deal_id/.test(url);
  const rows = rowsOfHome(await home()); net.failWhen = null;
  const plan = rows.find((r) => r.key === `notice:${rid('0', 20)}`), bank = rows.find((r) => r.key === `notice:${rid('0', 21)}`);
  ok('2: with the names unread, the line is headed by its own words, whole', plan?.name === 'The later parts weren’t made: Pine Street Books website' && plan?.what === LONG.replace(/^T/, 't') && plan?.href.includes(DEAL_NEW), JSON.stringify(plan));
  ok('…and an invoice that couldn’t be read never sends anybody to another deal', !!bank && bank.href === '/pipeline.html', JSON.stringify(bank));
}
{
  // main's line about somebody taken off the contact list names its deal too (sales item 417)
  fresh();
  db.tables.presence_plan_notices.push(line(20, 'deal_followup', `removed:${DEAL_NEW}:${rid('7', 9)}:20261221180000`, 'Reminders to Ana Pine have stopped', 'They’re off your contact list, so our reminders about their deal have stopped. Send it yourself from the deal.'));
  const r = rowsOfHome(await home()).find((x) => x.key === `notice:${rid('0', 20)}`);
  ok('2: “Reminders to … have stopped” carries the customer’s name like the others, and still opens the deal', r?.name === 'Pine Street Books' && r?.what === 'Reminders to Ana Pine have stopped' && r?.href === `/pipeline.html?deal=${DEAL_NEW}`, JSON.stringify(r));
}
{
  // another studio's invoice is never followed
  fresh();
  db.tables.presence_invoices.push({ id: rid('b', 77), site_id: SITE_B, deal_id: rid('d', 77), title: 'Theirs', amount_cents: 100, status: 'open' });
  const [n] = await withDeals(SITE_A, [{ kind: 'invoice_void_paid', period: `bounced:${rid('b', 77)}:g0` }]);
  ok('2: a key that names another studio’s invoice finds no deal', !!n && !n.deal_id, JSON.stringify(n));
  // each kind of key
  const D = DEAL_NEW.toLowerCase();
  const opens = async (kind, period) => W.noticeHrefFor((await withDeals(SITE_A, [{ kind, period }]))[0]);
  db.tables.presence_estimates.push({ id: rid('4', 1), site_id: SITE_A, deal_id: DEAL_NEW, approval_id: rid('f', 8), title: 'Extra', status: 'draft' });
  db.tables.presence_proposals.push({ id: rid('4', 2), site_id: SITE_A, deal_id: DEAL_NEW, title: 'P', status: 'sent' });
  const bill = `/pipeline.html?deal=${D}&dtab=billing`, over = `/pipeline.html?deal=${D}`;
  const got = {};
  for (const [kind, period, want] of [
    ['deal_followup', `extradone:${rid('4', 1)}`, bill], ['deal_followup', `extrawork:${rid('f', 8)}`, bill], ['deal_followup', `remindfail:${rid('4', 2)}`, over], ['deal_followup', `deal:${D}:w3`, over],
    ['invoice_void_paid', `paidtwice:${INV}:pi_1`, `/pipeline.html?deal=${DEAL_BAD}&dtab=billing`], ['invoice_paid', `paid:${INV}`, `/pipeline.html?deal=${DEAL_BAD}&dtab=billing`], ['deal_followup', `invremind:${INV}:due`, `/pipeline.html?deal=${DEAL_BAD}&dtab=billing`],
    ['deal_signed', `signed:${D}`, `${over}#convert`], ['deal_signed', `accepted:${D}`, over], ['invoice_paid', `refund:${D}:re_1`, bill], ['retainer_status', `retainer:${D}:past_due:w1`, bill],
    ['invoice_void_paid', 'straysub:sub_9', '/pipeline.html'], ['deal_followup', 'pictures:once', '/visual-studio.html'], ['client_said_paid', `saidpaid:${INV}:2026`, '/invoices.html'], ['invoice_void_paid', `trashbill:${CUST}:2026-12-20`, '/sites.html'],
  ]) got[period] = [await opens(kind, period), want];
  const wrong = Object.entries(got).filter(([, [a, b]]) => a !== b);
  ok('2: every line about a deal opens that deal; the others open where they did', !wrong.length, JSON.stringify(wrong));
}
{
  // the plan is set up: Home stops asking for it
  fresh();
  db.tables.presence_plan_notices.push(line(20, 'invoice_void_paid', PLAN, 'The later parts weren’t made: X', 'Set up the plan.'), line(21, 'invoice_void_paid', `plannotmade:${DEAL_ONE}:2026`, 'The later parts weren’t made: Y', 'Set up the plan.'));
  const r = await quiet(() => call(S.handleSalesSchedule(req('POST', `/sales/deals/${DEAL_NEW}/schedule`, { total_cents: 200000, mode: 'installments', count: 2, first_due_date: '2027-01-10', interval_days: 30, send_first: false }), A().site, A().principal, DEAL_NEW, cors)));
  ok('2: setting the plan up takes the line down, that deal’s only', r.status === 201 && row('presence_plan_notices', rid('0', 20))?.status === 'dismissed' && row('presence_plan_notices', rid('0', 21))?.status === 'active', `${r.status} ${r.text.slice(0, 200)}`);
}
{
  // the older rules stand: which lines go with their deal is as it was
  const D = DEAL_NEW, deals = { [D]: { stage: 'lost', deleted_at: null } };
  const ns = [{ kind: 'deal_signed', period: `signed:${D}` }, { kind: 'invoice_void_paid', period: PLAN }, { kind: 'invoice_void_paid', period: `refundfailed:${D}:re_1` }];
  ok('2: money lines stay on a lost deal, as before', same(staleDealNotices(ns, deals), [ns[0]]) && same(dealNoticeIds(ns), [D]));
  const plain = buildNeedsYou({ nowIso: NOW, own: { notices: [{ id: 'z', kind: 'upload_warning', period: 'file:1', tier: 'needs_you', headline: 'A file may hold passwords', body: 'The portal keeps files for your client to open, and it is no place for passwords, logins or card numbers. Ask them for a safer way.', href: '/files.html' }] } }).find((r) => r.key === 'notice:z');
  ok('2: a line with no deal keeps its own heading, and its sentence is whole', plain?.name === 'A file may hold passwords' && plain?.what === 'the portal keeps files for your client to open, and it is no place for passwords, logins or card numbers', JSON.stringify(plain));
}

// ═══ 3. A retainer in the deal's Activity ═══
const lines = (d) => (db.tables.presence_deal_events || []).filter((e) => e.deal_id === d && !(e.kind === 'invoice_paid')).map((e) => describeSystemEvent(e));
const inHistory = async (d) => ((await quiet(() => call(S.handleSalesDeal(req('GET', `/sales/deals/${d}`), A().site, A().principal, d, cors)))).body?.data?.timeline || []).map((t) => t.text);
const press = (h, d, b) => quiet(() => call(h(req('POST', '/x', b || {}), A().site, A().principal, d, cors)));
const setRetainer = (d, x) => { row('presence_deals', d).retainer = { status: 'active', amount_cents: 15000, interval: 'month', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', stripe_payment_link_id: 'plink_1', checkout_url: 'https://pay.example/r', current_period_end: '2027-01-05T00:00:00.000Z', canceled_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...x }; };
{
  fresh();
  const made = await press(S.handleSalesRetainer, DEAL_NEW, { amount_cents: 15000, interval: 'month' });
  ok('3: setting up a retainer leaves a line, with the price and whether its link went', made.status === 201 && same(lines(DEAL_NEW), ['Retainer set up: $150 a month. Its link was emailed to them']), `${made.status} ${JSON.stringify(lines(DEAL_NEW))}`);
  ok('…and the deal’s Activity shows it', (await inHistory(DEAL_NEW)).includes('Retainer set up: $150 a month. Its link was emailed to them'), JSON.stringify(await inHistory(DEAL_NEW)));
  const twice = await press(S.handleSalesRetainer, DEAL_NEW, { amount_cents: 15000, interval: 'month' });
  ok('…the same press again gives the same link and no second line', twice.body?.data?.reused === true && lines(DEAL_NEW).length === 1, JSON.stringify(lines(DEAL_NEW)));
  const gone = await press(S.handleSalesRetainerCancel, DEAL_NEW);
  ok('3: canceling it before they approved says so', gone.status === 200 && lines(DEAL_NEW)[1] === 'Retainer canceled before they approved it', JSON.stringify(lines(DEAL_NEW)));
  const again = await press(S.handleSalesRetainerCancel, DEAL_NEW);
  ok('…a second press writes nothing more', again.body?.data?.already === true && lines(DEAL_NEW).length === 2);
}
{
  fresh(); row('presence_contacts', PERSON).email = '';
  await press(S.handleSalesRetainer, DEAL_NEW, { amount_cents: 120000, interval: 'year' });
  ok('3: with no email on file the line says the link wasn’t emailed', same(lines(DEAL_NEW), ['Retainer set up: $1,200 a year. Its link wasn’t emailed']), JSON.stringify(lines(DEAL_NEW)));
  fresh(); fakeStripe.refuse = (m, p) => p === 'payment_links';
  const no = await press(S.handleSalesRetainer, DEAL_NEW, { amount_cents: 15000, interval: 'month' });
  ok('…a set-up that failed leaves none', no.status === 502 && !lines(DEAL_NEW).length, `${no.status} ${JSON.stringify(lines(DEAL_NEW))}`);
  fresh(); setRetainer(DEAL_NEW); fakeStripe.refuse = () => true;
  const still = await press(S.handleSalesRetainerCancel, DEAL_NEW); fakeStripe.refuse = null;
  ok('…and a cancel Stripe refused leaves none', still.status === 502 && !lines(DEAL_NEW).length, `${still.status} ${JSON.stringify(lines(DEAL_NEW))}`);
  const off = await press(S.handleSalesRetainerCancel, DEAL_NEW);
  ok('3: canceling a running one', off.status === 200 && same(lines(DEAL_NEW), ['Retainer canceled']), JSON.stringify(lines(DEAL_NEW)));
}
{
  fresh(); setRetainer(DEAL_NEW);
  await press(S.handleSalesRetainerAmount, DEAL_NEW, { amount_cents: 20000, starts_on: '2027-02-15' });
  await quiet(() => call(S.handleSalesRetainerAmount(req('DELETE', '/x'), A().site, A().principal, DEAL_NEW, cors)));
  ok('3: a new price, and taking it back, each leave a line', same(lines(DEAL_NEW), ['Retainer changes to $200 a month from Feb 15, 2027', 'Retainer change taken back. It stays $150 a month']), JSON.stringify(lines(DEAL_NEW)));
}
const sub = (type, over = {}) => ({ id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'active', metadata: { purpose: 'service_retainer', deal_id: DEAL_NEW, site_id: SITE_A }, ...over });
{
  fresh(); setRetainer(DEAL_NEW, { status: 'pending', stripe_subscription_id: null, stripe_customer_id: null });
  fakeStripe.live = sub('', { items: { data: [{ price: { unit_amount: 15000, recurring: { interval: 'month' } } }] } });
  const hear = (type, o) => quiet(() => applyRetainerSync(type, o));
  await hear('customer.subscription.created', sub());
  await hear('customer.subscription.updated', sub());
  ok('3: their yes leaves one line, however many messages Stripe sends', same(lines(DEAL_NEW), ['They approved the retainer: $150 a month']), JSON.stringify(lines(DEAL_NEW)));
  fakeStripe.live = { ...fakeStripe.live, status: 'past_due' };
  await hear('customer.subscription.updated', sub('', { status: 'past_due' })); await hear('customer.subscription.updated', sub('', { status: 'past_due' }));
  ok('3: a card that didn’t go through leaves one', lines(DEAL_NEW).length === 2 && lines(DEAL_NEW)[1] === 'Retainer payment didn’t go through: $150 a month', JSON.stringify(lines(DEAL_NEW)));
  fakeStripe.live = null;
  await hear('customer.subscription.deleted', sub('', { status: 'canceled', cancellation_details: { reason: 'payment_failed' } })); await hear('customer.subscription.deleted', sub('', { status: 'canceled' }));
  ok('3: and its end says why, once', lines(DEAL_NEW).length === 3 && lines(DEAL_NEW)[2] === 'Retainer ended: their card kept failing', JSON.stringify(lines(DEAL_NEW)));
  ok('…all of it in the deal’s Activity', same((await inHistory(DEAL_NEW)).slice().sort(), lines(DEAL_NEW).slice().sort()), JSON.stringify(await inHistory(DEAL_NEW)));
}
{
  // the studio's own cancel, then Stripe's message about it: one line
  fresh(); setRetainer(DEAL_NEW);
  await press(S.handleSalesRetainerCancel, DEAL_NEW);
  await quiet(() => applyRetainerSync('customer.subscription.deleted', sub('', { status: 'canceled' })));
  ok('3: Stripe’s word after the studio’s own cancel adds none', same(lines(DEAL_NEW), ['Retainer canceled']), JSON.stringify(lines(DEAL_NEW)));
  // the client stops theirs from the portal
  fresh(); setRetainer(DEAL_BAD);
  const c = as('jwt-cust');
  const r = await quiet(() => call(handleClientRetainerCancel(req('POST', '/x', {}), c.site, c.principal, DEAL_BAD, cors)));
  ok('3: a client who cancels from their portal leaves a line that says it was them', r.status === 200 && same(lines(DEAL_BAD), ['They canceled their retainer']), `${r.status} ${JSON.stringify(lines(DEAL_BAD))}`);
}
{
  // ending the work together writes its line too; the ones written before read "note"
  ok('3: a retainer set to end with the customer reads in words, the old lines too', describeSystemEvent({ kind: 'note', detail: { kind: 'note', text: 'Retainer set to end Jan 5: we’re ending our work together', via: 'app' }, created_at: NOW }) === 'Retainer set to end Jan 5: we’re ending our work together'
    && describeSystemEvent({ kind: 'recurring_invoice', detail: { of: 'retainer', action: 'ending', text: 'Retainer set to end Jan 5: we’re ending our work together' }, created_at: NOW }) === 'Retainer set to end Jan 5: we’re ending our work together');
  ok('…a recurring invoice’s own lines read as they did', /^Recurring invoice started/.test(describeSystemEvent({ kind: 'recurring_invoice', detail: { action: 'started', title: 'Care', amount_cents: 5000, every: 'month' }, created_at: NOW })) && describeSystemEvent({ kind: 'recurring_invoice', detail: { action: 'stopped' }, created_at: NOW }) === 'Recurring invoice stopped');
  // the money never counts a line as a charge
  const { retainerPayments } = await mod('lib/invoice_billing.ts');
  ok('…and none of them is counted as money', retainerPayments([{ kind: 'recurring_invoice', detail: { of: 'retainer', action: 'approved', amount_cents: 15000 }, created_at: NOW }]).length === 0);
}
done('A LINE ON HOME, AND A RETAINER’S HISTORY (sales 482)');
