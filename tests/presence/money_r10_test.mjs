// ── Round ten money (Dec 19 2026): sales 329, 370, 350, 351 and builder 811's first parts ──
//   deno run --allow-read --allow-env --allow-net tests/presence/money_r10_test.mjs
//
// Each block failed on main (0b479c62) and passes with the fix. The database, Stripe and the mail
// service are fakes; every name and number is made up; the clock is pinned.
// 329  A proposal priced only by the month ($19.99 a month) read $0 while it was out, on the record's
//      Proposals list, on the Documents list, on its printed copy, and to the deposit an agreement makes
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-19T18:00:00Z', { ticking: true });

Deno.env.set('STRIPE_SECRET', 'sk_test_fake_r10');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-r10');
Deno.env.delete('OPS_ALERT_EMAIL');
const UNIQUE = { presence_plan_notices: [['client_id', 'kind', 'period']] };
const db = installFakePostgrest({ unique: UNIQUE });

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

// mailAnswer(b) → a status for that email (500: the service didn't take it, kept mail waits to be tried again;
// 422: refused for good), or nothing for a normal send. stripeAnswer(method, path, body) → a Response, or nothing.
const world = { stripe: [], mail: [], mailAnswer: null, stripeAnswer: null };
const fakeDb = globalThis.fetch;
let linkN = 0;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    world.stripe.push({ method, path, body: String(init.body || '') });
    if (world.stripeAnswer) { const a = world.stripeAnswer(method, path, String(init.body || '')); if (a) return a; }
    if (method === 'POST' && path === 'payment_links') { linkN++; return jres(200, { id: `plink_${linkN}`, url: `https://pay.example/${linkN}` }); }
    if (method === 'POST' && path === 'prices') return jres(200, { id: `price_${linkN + 1}` });
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') {
    const b = JSON.parse(String(init.body || '{}'));
    const status = world.mailAnswer ? world.mailAnswer(b) : null;
    if (status === 'throw') { world.mail.push({ to: String(b.to), subject: b.subject, html: b.html, status: 0 }); throw new TypeError('the mail service never answered'); }
    world.mail.push({ to: String(b.to), subject: b.subject, html: b.html, from: b.from, attachments: b.attachments || [], status: status || 200 });
    if (status) return jres(status, { message: 'mail service said no' });
    return jres(200, { id: 'm' + world.mail.length });
  }
  return fakeDb(input, init);
};

const P = '../../supabase/functions/presence';
const S = await import(`${P}/routes/sales.ts`);
const PAGES = await import(`${P}/routes/proposal_pages.ts`);
const DL = await import(`${P}/routes/documents_list.ts`);
const D = await import(`${P}/lib/documents.ts`);
const PDF = await import(`${P}/lib/doc_pdf.ts`);

const STUDIO = { id: '11111111-1111-4111-8111-111111111111', client_id: '22222222-2222-4222-8222-222222222222' };
const DEAL = '33333333-3333-4333-8333-333333333333';
const CONTACT = '44444444-4444-4444-8444-444444444444';
const PROP = '66666666-6666-4666-8666-666666666661';
const CON = '88888888-8888-4888-8888-888888888881';
const site = { id: STUDIO.id, client_id: STUDIO.client_id, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: '33333333-3333-4333-8333-333333333339', email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
const cors = {};
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const metaOf = (li) => ((Array.isArray(li) ? li : []).find((el) => el && typeof el === 'object' && el.__meta__) || {}).__meta__ || {};
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id, status: 'live', edition: 'presence' }],
    presence_deals: [{ id: DEAL, site_id: STUDIO.id, title: 'Monthly care', stage: 'proposal', contact_id: CONTACT, expected_value_cents: 14999, converted_client_id: null, retainer: null, deleted_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-10T00:00:00Z', ...(o.deal || {}) }],
    presence_contacts: [{ id: CONTACT, site_id: STUDIO.id, name: 'Monty Plan', email: o.noEmail ? null : 'monty@client.example', company: 'Plan Bakery', deleted_at: null }],
    presence_identity: [{ site_id: STUDIO.id, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: STUDIO.id, timezone: 'America/Los_Angeles' }],
    presence_proposals: o.proposals || [], presence_contracts: o.contracts || [], presence_estimates: o.estimates || [],
    presence_invoices: o.invoices || [], presence_deal_events: o.events || [], presence_plan_notices: o.notices || [], presence_settings: o.settings || [],
    presence_recurring_invoices: o.recurring || [], presence_money_returns: o.returns || [],
    ...(o.tables || {}),
  });
  world.stripe.length = 0; world.mail.length = 0; world.mailAnswer = null; world.stripeAnswer = null;
}

/** A client on this project, with an address, for the checks on their reminders. */
const clientOf = (project) => ({
  clients: [{ id: '55555555-5555-4555-8555-555555555551', name: 'Plan Bakery', email: 'monty@client.example' }],
  presence_service_links: [{ id: '55555555-5555-4555-8555-555555555552', project_id: project, agency_site_id: STUDIO.id, customer_client_id: '55555555-5555-4555-8555-555555555551', customer_site_id: null, status: 'active' }],
});

// ═══ 329 · a proposal priced only by the month reads its plan everywhere, not $0 ═══
// The page's only package: Website care, $19.99 a month (the Dec 14 live check's test deal)
const CARE_PAGE = () => ({ v: 1, design: 'photo', cover: { eyebrow: '', title: 'Website care', sub: '', photo_id: '' },
  sections: [{ id: 's2', kind: 'price', title: '', body: '', who: '', live_by: '', items: [] }],
  price: { lines: [], packages: [{ id: 'p1', name: 'Website care', blurb: '', cents: 1999, points: [], badge: '', starts: true, every: 'month' }], addons: [] } });
const CARE = { label: 'Website care', cents: 1999, every: 'month' };
// as a page saved before this fix kept it: its one-time lines only (none), no plan
const pageProp = (over = {}) => ({ id: PROP, site_id: STUDIO.id, deal_id: DEAL, title: 'Website care', line_items: [], subtotal_cents: 0, currency: 'usd', terms: '', status: 'sent', version: 1, sent_at: '2026-12-14T15:08:00Z', expires_at: '2027-01-13T15:08:00Z', decided_at: null, created_at: '2026-12-14T15:00:00Z', deleted_at: null, page: CARE_PAGE(), ...over });
{
  // the page editor's save keeps the plan with the lines, as the accept does
  seed({ proposals: [pageProp({ status: 'draft', sent_at: null, expires_at: null })] });
  const r = await res(await PAGES.handleProposalPagePut(req('PUT', `/sales/proposals/${PROP}/page`, { page: CARE_PAGE() }), site, PROP, cors));
  const saved = db.tables.presence_proposals[0];
  ok('329: saving a page whose package is $19.99 a month keeps the plan with its lines (was none until they accepted, so it read $0 while out)', r.status === 200 && JSON.stringify(metaOf(saved.line_items).recurring) === JSON.stringify(CARE), JSON.stringify({ status: r.status, li: saved.line_items }));

  // the deal read: an old row (no plan kept) is read with its plan, so the record and Pipeline say it
  seed({ proposals: [pageProp()] });
  const d = await res(await S.handleSalesDeal(req('GET', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  const p = d.body?.data?.proposals?.[0] || {};
  ok('329: the deal read gives a sent $19.99 a month proposal its plan (the record’s Proposals list read $0)', d.status === 200 && JSON.stringify(p.plan) === JSON.stringify({ cents: 1999, every: 'month' }) && p.total_cents === 0, JSON.stringify({ status: d.status, plan: p.plan, total: p.total_cents }));
  ok('329: …and its lines carry the plan, which Pipeline’s Billing row reads (it read “— $0” while it waited)', JSON.stringify(metaOf(p.line_items).recurring) === JSON.stringify(CARE), JSON.stringify(p.line_items));

  // the Documents list: the proposal and its agreement
  seed({ proposals: [pageProp()], contracts: [{ id: CON, site_id: STUDIO.id, deal_id: DEAL, title: 'Service agreement', body: 'Plan: $19.99 a month', status: 'sent', sent_at: '2026-12-14T15:10:00Z', created_at: '2026-12-14T15:09:00Z', deleted_at: null }] });
  const l = await res(await DL.handleDocumentsList(req('GET', '/sales/documents?today=2026-12-19'), site, cors));
  const items = l.body?.data?.items || [];
  const lp = items.find((x) => x.kind === 'proposal') || {}, lc = items.find((x) => x.kind === 'contract') || {};
  ok('329: Documents gives the sent proposal its plan and a first year’s worth (was $0)', JSON.stringify(lp.plan) === JSON.stringify({ cents: 1999, every: 'month' }) && lp.value_cents === 23988, JSON.stringify(lp));
  ok('329: …and its agreement reads the plan too (an agreement’s amount is its proposal’s, so it read $0)', JSON.stringify(lc.plan) === JSON.stringify({ cents: 1999, every: 'month' }) && lc.amount_cents === 0 && lc.value_cents === 23988, JSON.stringify(lc));

  // the deposit an agreement makes: a plan has no deposit, even before they accept
  seed({ proposals: [pageProp()] });
  const plan = await S.depositPlanFor(site, { id: CON, deal_id: DEAL, body: 'A deposit of 50% of the project fee is due when you sign.' });
  ok('329: sending an agreement while the $19.99 a month proposal is out mints no deposit from the deal’s typed $149.99 (was a $75 deposit)', plan.mint === false && !plan.amount_cents, JSON.stringify(plan));

  // the printed copy, and its PDF
  const accepted = { title: 'Website care', status: 'accepted', currency: 'usd', line_items: [{ __meta__: { recurring: CARE } }], decided_name: 'Monty Plan', decided_at: '2026-12-14T15:09:00Z' };
  const html = D.renderProposalDocument(accepted, { name: 'Test Studio' }, null);
  ok('329: the printed proposal’s total says $19.99 a month (was “Total $0.00” and “No line items.”)', /\$19\.99 a month/.test(html) && !/\$0\.00/.test(html) && !/No line items/.test(html), html.match(/class="n">[^<]*/g)?.join(' | '));
  const pdf = new TextDecoder().decode(PDF.proposalPdf(accepted, { name: 'Test Studio' }, null));
  ok('329: …and so does its PDF', /\$19\.99 a month/.test(pdf) && !/\$0\.00/.test(pdf) && !/No line items/.test(pdf));
  const both = D.renderProposalDocument({ ...accepted, line_items: [{ label: 'Set-up', qty: 1, unit_cents: 50000 }, { __meta__: { recurring: { label: 'Care plan', cents: 15000, every: 'month' } } }] }, { name: 'Test Studio' }, null);
  ok('329: a one-time price with a plan still prints its total, then the plan', /\$500\.00/.test(both) && /Then: Care plan/.test(both) && /\$150\.00 a month/.test(both));
}

// ═══ 370 · the money words on a plan-only deal ═══
{
  const PS = await import(`${P}/lib/agreement_words.ts`);
  // the accept's line, which Home and the bell read for "Set up the retainer" (home-r10 keys on this phrase)
  ok('370: the plan accept’s line says to set up the retainer, plan only and with a one-time fee', /set up the retainer/i.test(S.planWords({ one_time_cents: 0, plan: { cents: 1999, every: 'month' } })) && /set up the retainer/i.test(S.planWords({ one_time_cents: 240000, plan: { cents: 15000, every: 'month' } })));
  // the agreement drafted from a plan-only proposal: every package the studio ships, as the deal page holds them
  // the deal page's agreement code: pipeline.html, and agreement-kit.js once sales-r10 moves it there (round ten)
  const kitUrl = new URL('../../agreement-kit.js', import.meta.url);
  const kit = (() => { try { return Deno.readTextFileSync(kitUrl); } catch { return ''; } })();
  const pipe = Deno.readTextFileSync(new URL('../../pipeline.html', import.meta.url)) + '\n' + kit;
  const a = pipe.indexOf('/* ==== agreement packages: start'), b = pipe.indexOf('/* ==== agreement packages: end ==== */');
  const PKGS = new Function(`${pipe.slice(a, b)}\nreturn DDS_AGREEMENT_PACKAGES;`)();
  const plan = { label: 'The project', cents: 1999, every: 'month' };
  const bodies = Object.entries(PKGS).map(([k, v]) => [k, PS.planIntoAgreement(v.body, plan, 0).text]);
  const leftDeposit = bodies.filter(([, t]) => /initial deposit is non-refundable|unused deposit|deposit received/.test(t)).map(([k]) => k);
  ok('370: a plan-only agreement’s ending terms name no deposit (said “the initial deposit is non-refundable” and “a pro-rata refund of any unused deposit”)', bodies.length === 3 && !leftDeposit.length, leftDeposit.join(','));
  const stillSaid = bodies.flatMap(([, t]) => (t.match(/[^.\n]*\bdeposit\b[^.\n]*/gi) || [])).filter((s) => !/\bno deposit\b/i.test(s));
  ok('370: …its only deposit words say there is none', !stillSaid.length, stillSaid.slice(0, 3).join(' | '));
  ok('370: …and its ending terms say what happens to the plan’s payments instead', bodies.every(([, t]) => /\(b\) plan payments already made are non-refundable;/.test(t) && /pro-rata refund of the plan payment for the rest of the current month\./.test(t)));
  const doubled = bodies.filter(([, t]) => /\b[Tt]he The project\b/.test(t)).map(([k]) => k);
  ok('370: a plan named “The project” reads “The project is $19.99 a month” (was “The The project”)', !doubled.length && bodies.every(([, t]) => /The project is \$19\.99 a month/.test(t)), doubled.join(','));
  const both = PS.planIntoAgreement(PKGS.growth.body, plan, 240000).text;
  ok('370: …and with a one-time fee, “Then the project is $19.99 a month” (was “the The project”)', /Then the project is \$19\.99 a month/.test(both) && !/the The project/.test(both));
  // the deal page drafts the same words, word for word
  const fnSrc = (name) => { const i = pipe.indexOf(`function ${name}(`); if (i < 0) return ''; let depth = 0, j = pipe.indexOf('{', i); for (; j < pipe.length; j++) { if (pipe[j] === '{') depth++; else if (pipe[j] === '}' && --depth === 0) break; } return pipe.slice(i, j + 1); };
  const halfSrc = (pipe.match(/\nconst HALF_PASSAGES=\{[^\n]*\};/) || [''])[0], moneySrc = (pipe.match(/\nconst docMoney=[^\n]*;/) || [''])[0];
  const pagePlan = new Function(halfSrc + moneySrc + '\n' + fnSrc('planIntoAgreement') + '\nreturn planIntoAgreement;')();
  const same = Object.values(PKGS).every((v) => [0, 240000].every((once) => pagePlan(v.body, plan, once).text === PS.planIntoAgreement(v.body, plan, once).text && pagePlan(v.body, { label: 'care plan', cents: 15000, every: 'year' }, once).text === PS.planIntoAgreement(v.body, { label: 'care plan', cents: 15000, every: 'year' }, once).text));
  ok('370: the deal page’s agreement says the same, word for word', same);
  // sending a plan-only agreement: no deposit, and no "set the deal value"
  const acceptedPlan = pageProp({ status: 'accepted', decided_at: '2026-12-14T15:09:00Z', line_items: [{ __meta__: { recurring: CARE } }] });
  seed({ proposals: [acceptedPlan] });
  const dp = await S.depositPlanFor(site, { id: CON, deal_id: DEAL, body: bodies[0][1] });
  ok('370: sending a plan-only agreement asks no deposit and doesn’t say the deal needs a value (was warning “no_value”)', dp.mint === false && !dp.warning, JSON.stringify(dp));
}

// ═══ 350 · money and sales emails say what really happened ═══
const LC = await import(`${P}/commerce/lifecycle.ts`);
const C = await import(`${P}/routes/commerce.ts`);
const CR = await import(`${P}/commerce/charge_returns.ts`);
const PT = await import(`${P}/routes/pay_thanks.ts`);
const SI = await import(`${P}/routes/service_intake.ts`);
const notices = () => db.tables.presence_plan_notices || [];
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));
{
  // L03 #3b: the "Still there for you" reminder
  const DOC = '66666666-6666-4666-8666-666666666662';
  const sentProp = { id: DOC, site_id: STUDIO.id, deal_id: DEAL, title: 'Website care', line_items: [], status: 'sent', version: 1, sent_at: '2026-12-14T15:08:00Z', expires_at: '2027-01-13T15:08:00Z', created_at: '2026-12-14T15:00:00Z', deleted_at: null, reminded_at: null, remind_count: 0 };
  const claim = () => notices().find((n) => n.period === `remind:${DOC}`);
  const sends = () => world.mail.filter((m) => /^Still there for you/.test(m.subject)).length;
  seed({ proposals: [sentProp] });
  world.mailAnswer = (b) => (/^Still there for you/.test(b.subject) ? 500 : null);
  const r1 = await quiet(() => LC.runSalesDocReminders(20)); await settle();
  ok('350 (L03 #3b): a “Still there for you” email that didn’t go isn’t counted, and its once-only mark comes off to try again (was counted, its one reminder spent)', r1.reminded === 0 && !claim() && notices().some((n) => n.period === `retry:1:remind:${DOC}`), JSON.stringify({ r1, periods: notices().map((n) => n.period) }));
  await quiet(() => LC.runSalesDocReminders(20)); await quiet(() => LC.runSalesDocReminders(20)); await settle();
  const fail = notices().find((n) => n.period === `remindfail:${DOC}`);
  ok('350 (L03 #3b): after three tries the studio is told in true words, and it stops trying', sends() === 3 && !!fail && fail.status === 'active' && /didn’t send/.test(fail.headline) && !!claim() && !/^Reminder sent/.test(claim().headline), JSON.stringify({ sends: sends(), fail, claim: claim() }));
  await quiet(() => LC.runSalesDocReminders(20)); await settle();
  ok('350 (L03 #3b): …and no fourth try', sends() === 3);
  seed({ proposals: [sentProp] });
  const r2 = await quiet(() => LC.runSalesDocReminders(20)); await settle();
  ok('350 (L03 #3b): one that goes is counted, once', r2.reminded === 1 && sends() === 1 && /^Reminder sent/.test(claim()?.headline || ''), JSON.stringify(r2));
}
{
  // L03 #7: a no-card trial that runs out
  const TC = '99999999-9999-4999-8999-999999999991', TS = '99999999-9999-4999-8999-999999999992';
  db.reset({
    presence_entitlements: [{ client_id: TC, product: 'presence', status: 'active', trial_ends_at: '2026-12-18T18:00:00Z', stripe_subscription_id: null, updated_at: '2026-12-01T00:00:00Z', grace_until: null, note: null, lapsed_at: null, last_swept_at: null }],
    presence_sites: [{ id: TS, client_id: TC, status: 'live' }],
    clients: [{ id: TC, email: 'trial@bakery.example', name: 'Trial Bakery' }],
    presence_plan_notices: [],
  });
  world.mail.length = 0; world.mailAnswer = null;
  await quiet(() => LC.runLifecycleSweep(5)); await settle();
  const kinds = () => notices().filter((n) => n.client_id === TC).map((n) => n.kind);
  ok('350 (L03 #7): a trial that runs out is told “Your trial has ended” (was “Your subscription has ended”)', kinds().includes('trial_ended') && !kinds().includes('account_lapsed') && world.mail.some((m) => /trial has ended/.test(m.subject)) && !world.mail.some((m) => /subscription has ended/.test(m.subject)), JSON.stringify({ kinds: kinds(), subjects: world.mail.map((m) => m.subject) }));
  db.tables.presence_entitlements[0].last_swept_at = null;
  await quiet(() => LC.runLifecycleSweep(5)); await settle();
  ok('350 (L03 #7): …and the next run doesn’t follow it with “Your subscription has ended”', !kinds().includes('account_lapsed') && !world.mail.some((m) => /subscription has ended/.test(m.subject)) && world.mail.filter((m) => /trial has ended/.test(m.subject)).length === 1, JSON.stringify(world.mail.map((m) => m.subject)));
}
{
  // 04 #13a and L12 #15: the studio's "Deposit received" email
  const INV = '55555555-5555-4555-8555-555555555551';
  const paid = { id: INV, site_id: STUDIO.id, deal_id: DEAL, title: 'Deposit', amount_cents: 120000, purpose: 'deposit', status: 'paid', paid_ref: '', stripe_payment_link_id: null, receipt_sent_at: null, paid_at: '2026-12-19T17:55:00Z', deleted_at: null };
  const line = (at) => ({ id: crypto.randomUUID(), site_id: STUDIO.id, client_id: STUDIO.client_id, kind: 'invoice_paid', period: `paid:${INV}`, status: 'active', headline: 'Deposit — Deposit ($1,200.00)', body: 'The deposit landed. You can start the work.', created_at: at, updated_at: at });
  const studioMail = () => world.mail.filter((m) => m.to === 'owner@studio.example' && /received/.test(m.subject));
  seed({ invoices: [paid] });
  await quiet(() => C.invoicePaidEcho(INV)); await settle();
  ok('350 (04 #13a): a deposit paid with nothing signed says “They’ve paid”, never “They’ve signed and paid”', studioMail().length === 1 && !/signed and paid/.test(studioMail()[0].html) && /They’ve paid/.test(studioMail()[0].html), studioMail()[0]?.html?.slice(0, 400));
  seed({ invoices: [paid], contracts: [{ id: CON, site_id: STUDIO.id, deal_id: DEAL, title: 'Agreement', status: 'signed', signed_at: '2026-12-18T00:00:00Z', deleted_at: null, created_at: '2026-12-17T00:00:00Z' }] });
  await quiet(() => C.invoicePaidEcho(INV)); await settle();
  ok('350 (04 #13a): …and with the agreement signed it says “They’ve signed and paid”', /signed and paid/.test(studioMail()[0]?.html || ''));
  const since = { subject: 'paidmail:since', checked_at: '2026-12-19T12:00:00Z', outcome: 'same' };
  seed({ invoices: [paid], notices: [line('2026-12-19T17:58:00Z')], tables: { presence_stripe_checks: [since] } });
  await quiet(() => C.invoicePaidEcho(INV)); await settle();
  ok('350 (L12 #15): a run cut between the line and the email: the retry emails the studio (it rode the line’s “new”, so it was lost)', studioMail().length === 1, JSON.stringify(world.mail.map((m) => m.subject)));
  await quiet(() => C.invoicePaidEcho(INV)); await settle();
  ok('350 (L12 #15): …once', studioMail().length === 1);
  seed({ invoices: [{ ...paid, paid_at: '2026-12-10T17:55:00Z' }], notices: [line('2026-12-10T17:58:00Z')], tables: { presence_stripe_checks: [since] } });
  await quiet(() => C.invoicePaidEcho(INV)); await settle();
  ok('350 (L12 #15): a payment told days ago isn’t emailed about again', studioMail().length === 0);
  // PR 712 review S2: a line an hour old, told by the code before this change (before its first run), isn't told again
  seed({ invoices: [paid], notices: [line('2026-12-19T17:00:00Z')], tables: { presence_stripe_checks: [{ ...since, checked_at: '2026-12-19T17:30:00Z' }] } });
  await quiet(() => C.invoicePaidEcho(INV)); await settle();
  ok('review S2: a payment told an hour before this change first ran isn’t emailed about again', studioMail().length === 0, JSON.stringify(world.mail.map((m) => m.subject)));
  seed({ invoices: [paid], notices: [line('2026-12-19T17:00:00Z')], tables: { presence_stripe_checks: [] } });
  await quiet(() => C.invoicePaidEcho(INV)); await settle();
  ok('review S2: …and on the first run the mark is written, so nothing before it is retried', studioMail().length === 0 && (db.tables.presence_stripe_checks || []).some((r) => r.subject === 'paidmail:since'));
}
{
  // L02 #19f: a refund email the mail service hasn't taken yet
  const INV = '55555555-5555-4555-8555-555555555552';
  seed({ invoices: [{ id: INV, site_id: STUDIO.id, deal_id: DEAL, customer_client_id: null, title: 'Website build', amount_cents: 100000, purpose: 'service', status: 'paid', number: 13, paid_at: '2026-12-02T10:00:00Z', paid_ref: 'pi_r10aaaa', paid_method: '', refunded_cents: 0, dispute_status: null, deleted_at: null, created_at: '2026-11-20T10:00:00Z' }] });
  const ch = { id: 'ch_r10aaaa', object: 'charge', amount: 100000, amount_captured: 100000, amount_refunded: 100000, refunded: true, disputed: false, currency: 'usd', payment_intent: 'pi_r10aaaa', payment_method_details: { type: 'card' }, metadata: {}, livemode: false, created: Math.floor(Date.parse('2026-12-02T10:00:00Z') / 1000) };
  const re = { id: 're_r10aaaa1', object: 'refund', amount: 100000, charge: 'ch_r10aaaa', payment_intent: 'pi_r10aaaa', currency: 'usd', created: Math.floor(Date.parse('2026-12-19T17:00:00Z') / 1000), status: 'succeeded', reason: 'requested_by_customer' };
  world.stripeAnswer = (method, path) => (method === 'GET' && path === 'charges/ch_r10aaaa' ? jres(200, ch) : method === 'GET' && path.startsWith('refunds') ? jres(200, { object: 'list', data: [re] }) : method === 'GET' ? jres(404, { error: { message: 'none' } }) : null);
  world.mailAnswer = (b) => (/refund/i.test(String(b.subject)) ? 500 : null);
  await quiet(() => CR.syncChargeRefunds('ch_r10aaaa')); await settle();
  const ln = notices().find((n) => /^refund:/.test(n.period));
  ok('350 (L02 #19f): the refund line doesn’t say “We emailed them” while the email only waits to be tried again', !!ln && !/We emailed/.test(ln.body) && /waiting to go out/.test(ln.body), ln?.body);
}
{
  // L15 #13a: "The invoice is attached as a PDF" with no PDF
  const INV = '55555555-5555-4555-8555-555555555553';
  seed({ invoices: [{ id: INV, site_id: STUDIO.id, deal_id: DEAL, title: 'Website build', amount_cents: 50000, purpose: 'service', status: 'open', number: 14, due_date: '2027-01-02', stripe_url: 'https://pay.example/9', deleted_at: null, created_at: '2026-12-19T17:00:00Z' }] });
  db.fail.add('presence_invoices');   // the invoice can't be read back, so no PDF can be made
  await quiet(() => S.emailInvoice(STUDIO.id, DEAL, 'Website build', 'https://pay.example/9', 50000, INV)); await settle();
  db.fail.delete('presence_invoices');
  const m = world.mail.find((x) => x.to === 'monty@client.example');
  ok('350 (L15 #13a): an invoice email with no PDF on it doesn’t say “attached as a PDF”', !!m && !m.attachments.length && !/attached as a PDF/.test(m.html) && /View it online/.test(m.html), m ? m.html.replace(/<[^>]+>/g, ' ').slice(0, 300) : 'no mail');
}
{
  // L15 #13b: "Their signed copy is already on its way to them", before it is sent
  const HASH = 'c0'.repeat(32);
  const tok = await S.signSalesToken({ t: 'contract', id: CON, site_id: STUDIO.id, exp: Math.floor(Date.now() / 1000) + 30 * 86400 }, S.linkSecret());
  const signIt = async (answer) => {
    seed({ deal: { stage: 'contract' }, contracts: [{ id: CON, site_id: STUDIO.id, deal_id: DEAL, proposal_id: null, title: 'Service agreement', body: 'Plan: $19.99 a month. No deposit.', content_hash: HASH, terms_snapshot: {}, status: 'sent', sent_at: '2026-12-18T00:00:00Z', created_at: '2026-12-17T00:00:00Z', deleted_at: null }] });
    db.fail.add('rpc/rate_hit');
    world.mailAnswer = (b) => (/^Your signed copy/.test(String(b.subject)) ? answer : null);
    const r = await quiet(async () => res(await S.handleSalesContractSign(req('POST', `/sales/contracts/${CON}/sign`, { token: tok, presented_hash: HASH, signer_name: 'Monty Plan', signer_email: 'monty@client.example' }), CON, cors)));
    await settle();
    return { r, studio: world.mail.find((x) => x.to === 'owner@studio.example' && /^Signed/.test(x.subject)) };
  };
  const refused = await signIt(422);
  ok('350 (L15 #13b): when their signed copy didn’t go, the studio isn’t told it is “on its way” (it was said before the copy was sent)', refused.r.status === 200 && !!refused.studio && !/on its way/.test(refused.studio.html) && /didn’t go/.test(refused.studio.html), refused.studio ? refused.studio.html.replace(/<[^>]+>/g, ' ').slice(0, 400) : JSON.stringify(refused.r));
  const went = await signIt(null);
  ok('350 (L15 #13b): …and when it went, it says it went', !!went.studio && /signed copy went to them/.test(went.studio.html), went.studio ? went.studio.html.replace(/<[^>]+>/g, ' ').slice(0, 400) : 'no mail');
}
{
  // L15 #13d: "Invoice sent" in the deal's history when the deposit's pay link failed
  seed({ deal: { expected_value_cents: 300000, stage: 'proposal' }, contracts: [{ id: CON, site_id: STUDIO.id, deal_id: DEAL, title: 'Agreement', body: 'A 50% deposit is due at signing.', terms: '', status: 'draft', content_hash: 'h', deleted_at: null, created_at: '2026-12-18T00:00:00Z' }] });
  world.stripeAnswer = (method, path) => (method === 'POST' && (path === 'payment_links' || path === 'prices') ? jres(500, { error: { message: 'Stripe is down' } }) : null);
  const sent = await quiet(async () => res(await S.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, {}), site, owner, CON, cors)));
  const dep = (db.tables.presence_invoices || []).find((i) => i.purpose === 'deposit');
  const said = (db.tables.presence_deal_events || []).filter((e) => e.kind === 'invoice_sent');
  ok('350 (L15 #13d): a deposit whose pay link failed isn’t “Invoice sent” in the deal’s history (the Billing tab said Not sent)', sent.status === 200 && !!dep && !dep.stripe_url && !said.length, JSON.stringify({ status: sent.status, dep: dep && dep.stripe_url, said: said.length }));
}
{
  // L13 #14k: the thank-you page's read says whether it is paid
  const INV = '55555555-5555-4555-8555-555555555554';
  const thanks = async (over) => {
    seed({ invoices: [{ id: INV, site_id: STUDIO.id, deal_id: DEAL, customer_client_id: null, title: 'Website build', amount_cents: 50000, currency: 'usd', status: 'open', paid_ref: '', processing_since: null, deleted_at: null, ...over }] });
    return res(await PT.handlePayThanks(new Request(`https://fn.test/functions/v1/presence/public/pay/thanks?paid=${INV}`), cors));
  };
  const onWay = await quiet(() => thanks({ processing_since: '2026-12-19T17:50:00Z' }));
  const done = await quiet(() => thanks({ status: 'paid', paid_at: '2026-12-19T17:50:00Z' }));
  ok('350 (L13 #14k): the thank-you read says a bank payment is still on its way, and a paid one is paid (it answered the same)', onWay.body?.data?.paid === false && onWay.body?.data?.state === 'processing' && done.body?.data?.paid === true && done.body?.data?.state === 'paid', JSON.stringify([onWay.body?.data, done.body?.data]));
}
{
  // L15 #16 and L15 #2: support emails
  const REQ = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const staff = { kind: 'staff', userId: '33333333-3333-4333-8333-33333333333a', email: 'helper@studio.example', tenantId: null, role: 'staff', jwt: 'jwt', requestId: 't' };
  seed({ tables: { presence_support_requests: [], presence_support_messages: [] } });
  const made = await quiet(async () => res(await SI.handleSupport(req('POST', '/support', { subject: 'Logo on the home page', body: 'Their logo is blurry.' }), 'jwt', site, staff, cors)));
  await settle();
  ok('350 (L15 #16): a request the studio files itself sends the studio’s own person no “we’ve got your request”', made.status === 201 && !world.mail.some((m) => m.to === 'helper@studio.example'), JSON.stringify({ status: made.status, to: world.mail.map((m) => m.to) }));
  // the studio's first reply went five minutes ago
  const fiveAgo = new Date(Date.now() - 5 * 60_000).toISOString();
  seed({ tables: { presence_support_requests: [{ id: REQ, site_id: STUDIO.id, project_id: null, subject: 'Hours', body: 'Change our hours', status: 'in_progress', priority: 'normal', requester: 'monty@client.example', requester_kind: 'public', created_at: '2026-12-19T17:00:00Z', updated_at: fiveAgo, deleted_at: null }],
    presence_support_messages: [{ id: crypto.randomUUID(), site_id: STUDIO.id, request_id: REQ, body: 'Here is the link to check.', author: staff.email, author_kind: 'staff', created_at: fiveAgo, deleted_at: null }] } });
  const second = await quiet(async () => res(await SI.handleSupportMessage(req('POST', `/support/${REQ}/messages`, { body: 'One more thing: I need your logo by Friday.' }), 'jwt', site, staff, REQ, cors)));
  await settle(200);
  const replies = world.mail.filter((m) => m.to === 'monty@client.example');
  ok('350 (L15 #2): a second studio reply within 15 minutes is emailed too (it was never sent)', second.status === 201 && replies.length === 1 && /logo by Friday/.test(replies[0]?.html || ''), JSON.stringify({ status: second.status, subjects: replies.map((m) => m.subject) }));
}

// ═══ 351 · sweeps that read the oldest N rows across all sites ═══
const ago = (days) => new Date(Date.now() - days * 86400_000).toISOString();
const ahead = (hours) => new Date(Date.now() + hours * 3600_000).toISOString();
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const uid = (p, i) => `${p}-0000-4000-8000-${String(i).padStart(12, '0')}`;
const SITE_B = '11111111-1111-4111-8111-11111111111b', CLIENT_B = '22222222-2222-4222-8222-22222222222b';
{
  // 03 #1b: the quiet-deal nudge
  const off = many(120, (i) => ({ id: uid('aaaaaaaa', i), site_id: STUDIO.id, title: `Old deal ${i}`, stage: 'proposal', contact_id: null, converted_client_id: null, deleted_at: null, updated_at: ago(20 - i / 100), next_step_at: null, created_at: ago(40) }));
  const mine = { id: uid('bbbbbbbb', 1), site_id: SITE_B, title: 'Quiet proposal', stage: 'proposal', contact_id: null, converted_client_id: null, deleted_at: null, updated_at: ago(5), next_step_at: null, created_at: ago(30) };
  seed({ tables: { presence_sites: [{ id: STUDIO.id, client_id: STUDIO.client_id }, { id: SITE_B, client_id: CLIENT_B }], presence_deals: [...off, mine], presence_settings: [{ site_id: STUDIO.id, deal_nudges: false }, { site_id: SITE_B, deal_nudges: true, deal_nudge_days: 3 }], presence_deal_tasks: [] } });
  const r = await quiet(() => LC.runDealFollowups(20)); await settle();
  ok('351 (03 #1b): a quiet deal on a site that turned the nudge on is nudged, though 120 older deals sit on a site with it off (it read the oldest 100 of every site)', r.nudged === 1 && notices().some((n) => n.period.startsWith(`deal:${mine.id}:`)), JSON.stringify(r));
}
{
  // L03 #6c and #13: booking reminders
  const appt = (i, hours) => ({ id: uid('cccccccc', i), site_id: STUDIO.id, type_name: 'Haircut', status: 'confirmed', slot_start: ahead(hours), slot_end: ahead(hours + 1), slot_start_local: '2026-12-20T09:00', duration_min: 60, price_cents: null, customer_name: `Guest ${i}`, customer_email: `guest${i}@example.org`, updated_at: ago(2), created_at: ago(3) });
  const reminded = many(55, (i) => appt(i, 10));
  const ledger = reminded.map((a) => ({ id: crypto.randomUUID(), site_id: STUDIO.id, client_id: STUDIO.client_id, kind: 'booking_reminder', period: `remind:${a.id}:day_before`, status: 'dismissed', headline: 'Reminder sent', body: 'x', created_at: ago(0.1) }));
  const fresh = appt(99, 12);
  seed({ notices: ledger, tables: { presence_appointments: [...reminded, fresh] } });
  const r = await quiet(() => LC.runBookingReminders(50)); await settle();
  ok('351 (L03 #6c): the 56th booking of the day gets its day-before note (it read the next 50 across every site)', r.reminded === 1 && world.mail.some((m) => m.to === 'guest99@example.org'), JSON.stringify({ r, to: world.mail.map((m) => m.to) }));
  seed({ tables: { presence_appointments: [fresh] } });
  db.failMethod.set('presence_plan_notices', 'GET');
  const crashed = await quiet(() => LC.runBookingReminders(50).then(() => false, () => true));
  db.failMethod.delete('presence_plan_notices');
  ok('351 (L03 #13): a failed read of the booking reminders’ own ledger stops the run calmly (it threw)', crashed === false && !world.mail.length);
}
{
  // L03 #6b: "Send it?" about an unsent part
  const today = '2026-12-19';
  const old = many(110, (i) => ({ id: uid('dddddddd', i), site_id: STUDIO.id, deal_id: DEAL, title: `Part ${i}`, amount_cents: 10000, purpose: 'service', status: 'open', due_date: '2026-10-01', stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null, payment_for: null, send_on_due: false, deleted_at: null, created_at: ago(90) }));
  const asked = old.map((d) => ({ id: crypto.randomUUID(), site_id: STUDIO.id, client_id: STUDIO.client_id, kind: 'deal_followup', period: LC.draftNudgePeriod(d.id, '2026-10-01'), status: 'active', headline: 'x', body: 'x', created_at: ago(60) }));
  const next = { ...old[0], id: uid('dddddddd', 999), title: 'Part 2 of 2', due_date: '2026-12-20' };
  seed({ invoices: [...old, next], notices: asked });
  const r = await quiet(() => LC.runDraftInvoiceNudges(Date.now(), 20)); await settle();
  ok('351 (L03 #6b): a part due tomorrow is asked about, though 110 older ones were asked already (it read the 100 oldest)', r.raised === 1 && notices().some((n) => n.period === LC.draftNudgePeriod(next.id, '2026-12-20')), JSON.stringify(r) + today);
}
{
  // L05 #8: the 30-day sweep
  const DS = await import(`${P}/lib/deleted_sweep.ts`);
  const kept = many(55, (i) => ({ id: uid('eeeeeeee', i), site_id: STUDIO.id, title: `Kept ${i}`, contact_id: null, deleted_at: ago(60 - i / 100), created_at: ago(90) }));
  const gone = { id: uid('eeeeeeee', 999), site_id: STUDIO.id, title: 'Never billed', contact_id: null, deleted_at: ago(35), created_at: ago(90) };
  seed({ invoices: kept.map((d, i) => ({ id: uid('ffffffff', i), site_id: STUDIO.id, deal_id: d.id, amount_cents: 100, status: 'paid', deleted_at: null })), tables: { presence_deals: [...kept, gone] } });
  const r = await quiet(() => DS.runDeletedSweep(new Date().toISOString(), 50));
  ok('351 (L05 #8): a deleted deal past its 30 days is removed, though 55 older ones must be kept (it read the 50 oldest)', r.deals === 1 && !db.tables.presence_deals.some((d) => d.id === gone.id) && db.tables.presence_deals.length === 55, JSON.stringify(r));
}
{
  // L07 #15: the waiting-booking reminder
  const OA = await import(`${P}/lib/owner_alerts.ts`);
  const pend = (i, made) => ({ id: uid('abababab', i), site_id: STUDIO.id, type_name: 'Consult', status: 'pending', slot_start: ahead(72), slot_start_local: '2026-12-22T10:00', customer_name: `Guest ${i}`, customer_email: `g${i}@example.org`, timezone: 'America/Los_Angeles', created_at: made });
  const older = many(55, (i) => pend(i, ago(4 - i / 100)));
  const ledger = older.map((a) => ({ id: crypto.randomUUID(), site_id: STUDIO.id, client_id: STUDIO.client_id, kind: 'new_booking', period: `waiting:${a.id}`, status: 'dismissed', headline: 'x', body: 'x', created_at: ago(3) }));
  const fresh = pend(99, ago(1.2));
  seed({ notices: ledger, tables: { presence_appointments: [...older, fresh] } });
  const r = await quiet(() => OA.runBookingWaitingNudges(50)); await settle();
  ok('351 (L07 #15): a booking waiting since yesterday is reminded, though 55 older ones were (it read the oldest 50)', r.nudged === 1 && notices().some((n) => n.period === `waiting:${fresh.id}`), JSON.stringify(r));
}
{
  // L05 #15e: client reminders
  const CRM = await import(`${P}/lib/client_reminders.ts`);
  const PROJ = uid('12121212', 1);
  const loose = many(60, (i) => ({ id: uid('34343434', i), site_id: STUDIO.id, project_id: null, title: `Loose ${i}`, status: 'todo', client_visible: true, client_action_required: true, deleted_at: null, asked_at: ago(10 - i / 100), created_at: ago(10), last_reminded_at: null }));
  const real = { id: uid('34343434', 999), site_id: STUDIO.id, project_id: PROJ, title: 'Send us your logo', status: 'todo', client_visible: true, client_action_required: true, deleted_at: null, asked_at: ago(4), created_at: ago(4), last_reminded_at: null };
  // builder item 697: the mark is written once the email went, so the project has a client with an address
  seed({ tables: { presence_tasks: [...loose, real], presence_projects: [{ id: PROJ, site_id: STUDIO.id, status: 'active', client_visible: true, deleted_at: null }], ...clientOf(PROJ) } });
  await quiet(() => CRM.runClientReminders(50, new Date().toISOString())); await settle();
  ok('351 (L05 #15e): a client’s to-do on a project is reminded, though 60 older to-dos with no project can never be (it read the 50 oldest)', !!db.tables.presence_tasks.find((t) => t.id === real.id).last_reminded_at && world.mail.length === 1 && /Send us your logo/.test(world.mail[0].subject), JSON.stringify(db.tables.presence_tasks.find((t) => t.id === real.id)));
}
{
  // L03 #6e and opt-g: the daily Stripe check
  const SC = await import(`${P}/commerce/stripe_check.ts`);
  const ended = many(110, (i) => ({ id: uid('56565656', i), site_id: STUDIO.id, title: `Ended ${i}`, contact_id: null, retainer: { status: 'canceled', amount_cents: 10000 }, deleted_at: null, created_at: ago(400 - i) }));
  const live = { id: uid('56565656', 999), site_id: STUDIO.id, title: 'Monthly care', contact_id: null, retainer: { status: 'active', amount_cents: 1999, interval: 'month', stripe_subscription_id: 'sub_r10live' }, deleted_at: null, created_at: ago(5) };
  seed({ tables: { presence_deals: [...ended, live], presence_stripe_checks: [] } });
  await quiet(() => SC.runStripeCheck({ invoices: 0, processing: 0, retainers: 3, receipts: 0, returns: 0, refs: 0 }, Date.now()));
  ok('351 (L03 #6e): a running retainer is checked against Stripe, though 110 older deals had one that ended (it read the first 100 ever)', world.stripe.some((c) => c.path.includes('sub_r10live')), JSON.stringify(world.stripe.map((c) => c.path).slice(0, 5)));
  const OLDPAID = uid('78787878', 1);
  seed({ invoices: [{ id: OLDPAID, site_id: STUDIO.id, deal_id: DEAL, title: 'Old', amount_cents: 5000, purpose: 'service', status: 'paid', paid_ref: '', paid_method: '', payment_for: null, paid_at: '2026-10-01T00:00:00Z', deleted_at: null }], tables: { presence_stripe_checks: [] } });
  world.stripeAnswer = (method, path) => (method === 'GET' && path.includes('search') ? jres(200, { object: 'search_result', data: [], has_more: false }) : null);
  for (const d of [0, 2, 4, 6]) await quiet(() => SC.runStripeCheck({ invoices: 0, processing: 0, retainers: 0, receipts: 0, returns: 0, refs: 5 }, Date.now() + d * 86400_000));
  const asks = world.stripe.filter((c) => c.path.includes('search')).length;
  ok('351 (L03 opt-g, review S3): an old paid invoice Stripe holds no payment for is asked twice, days apart, then never again (it was asked every day)', asks === 2 && (db.tables.presence_stripe_checks || []).some((r) => r.subject === `paidnone:${OLDPAID}`), `asked ${asks} times`);
  // a search that fails marks nothing
  seed({ invoices: [{ id: OLDPAID, site_id: STUDIO.id, deal_id: DEAL, title: 'Old', amount_cents: 5000, purpose: 'service', status: 'paid', paid_ref: '', paid_method: '', payment_for: null, paid_at: '2026-10-01T00:00:00Z', deleted_at: null }], tables: { presence_stripe_checks: [] } });
  world.stripeAnswer = (method, path) => (method === 'GET' && path.includes('search') ? jres(500, { error: { message: 'down' } }) : null);
  await quiet(() => SC.runStripeCheck({ invoices: 0, processing: 0, retainers: 0, receipts: 0, returns: 0, refs: 5 }, Date.now()));
  ok('review S6: a Stripe search that fails writes no “no payment” mark', !(db.tables.presence_stripe_checks || []).some((r) => /^paid(none|empty):/.test(r.subject)), JSON.stringify(db.tables.presence_stripe_checks));
}

// ═══ builder 811 · Invoices shows the repeating bills; the late fee tick; Refund in Stripe ═══
{
  const IL = await import(`${P}/routes/invoices_list.ts`);
  const REC = uid('9a9a9a9a', 1), RDEAL = uid('9b9b9b9b', 1), ENDED = uid('9b9b9b9b', 2);
  seed({
    recurring: [{ id: REC, site_id: STUDIO.id, deal_id: DEAL, title: 'Hosting', amount_cents: 4000, currency: 'usd', every: 'month', next_on: '2027-01-01', status: 'active', deleted_at: null, created_at: ago(40) }],
    invoices: [{ id: uid('9c9c9c9c', 1), site_id: STUDIO.id, deal_id: DEAL, title: 'Website build', amount_cents: 100000, purpose: 'service', status: 'paid', paid_at: ago(3), paid_method: '', paid_ref: 'pi_r10card', created_at: ago(10), deleted_at: null, number: 21 }],
    tables: { presence_deals: [
      { id: DEAL, site_id: STUDIO.id, title: 'Monthly care', stage: 'won', contact_id: CONTACT, expected_value_cents: 0, converted_client_id: null, retainer: null, deleted_at: null, created_at: ago(60) },
      { id: RDEAL, site_id: STUDIO.id, title: 'Care plan', stage: 'won', contact_id: CONTACT, converted_client_id: null, retainer: { status: 'active', amount_cents: 15000, interval: 'month', current_period_end: '2027-01-03T18:00:00Z' }, deleted_at: null, created_at: ago(50) },
      { id: ENDED, site_id: STUDIO.id, title: 'Old plan', stage: 'won', contact_id: CONTACT, converted_client_id: null, retainer: { status: 'canceled', amount_cents: 9000, interval: 'month' }, deleted_at: null, created_at: ago(400) },
    ] },
  });
  const r = await res(await IL.handleSalesInvoicesList(req('GET', '/sales/invoices?today=2026-12-19'), site, cors));
  const rep = r.body?.data?.repeating || [];
  const rec = rep.find((x) => x.kind === 'recurring'), ret = rep.find((x) => x.kind === 'retainer');
  ok('811: Invoices gets the bills that repeat, a recurring invoice and a running retainer, with who they are for (it had none)', r.status === 200 && rep.length === 2 && rec?.id === REC && rec.every === 'month' && rec.next_on === '2027-01-01' && ret?.deal_id === RDEAL && ret.amount_cents === 15000 && ret.next_on === '2027-01-03' && ret.business === 'Plan Bakery', JSON.stringify(rep));
  const paidRow = (r.body?.data?.items || []).find((x) => x.status === 'paid');
  ok('811: a paid invoice Stripe took carries its payment, for “Refund a card payment in Stripe”', paidRow?.stripe_payment === 'pi_r10card', JSON.stringify(paidRow));
  // the invoice form's late fee tick
  seed({ settings: [{ site_id: STUDIO.id, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 }] });
  const d = await res(await S.handleSalesDeal(req('GET', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  ok('811: the deal read says the studio’s late fee, for the form’s tick', JSON.stringify(d.body?.data?.late_fee) === JSON.stringify({ mode: 'flat', value: 2500, days: 7 }), JSON.stringify(d.body?.data?.late_fee));
  const made = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', amount_cents: 50000, title: 'Logo', late_fee: false, send: false }), site, owner, DEAL, cors)));
  const inv = (db.tables.presence_invoices || []).find((i) => i.title === 'Logo');
  ok('811: an invoice made with the late fee unticked never gets one (its fee is waived ahead)', made.status >= 200 && made.status < 300 && !!inv?.late_fee_waived_at && LC.lateFeeDue({ ...inv, stripe_url: 'https://pay.example/1', due_date: '2026-11-01' }, { late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 }, '2026-12-19') === 0, JSON.stringify({ status: made.status, body: made.body, inv }));
  seed({ settings: [{ site_id: STUDIO.id, late_fee_mode: 'flat', late_fee_value: 2500, late_fee_days: 7 }] });
  const made2 = await quiet(async () => res(await S.handleSalesInvoice(req('POST', `/sales/deals/${DEAL}/invoice`, { purpose: 'service', amount_cents: 60000, title: 'Photos', late_fee: true, send: false }), site, owner, DEAL, cors)));
  const inv2 = (db.tables.presence_invoices || []).find((i) => i.title === 'Photos');
  ok('811: …and ticked, it is as before', made2.status >= 200 && made2.status < 300 && !!inv2 && !inv2.late_fee_waived_at, JSON.stringify({ status: made2.status, body: made2.body }));
}

// ═══ 329 · the client's portal: a proposal's true total, and its plan ═══
{
  const CD = await import(`${P}/routes/client_delivery.ts`);
  const CUST = '22222222-2222-4222-8222-22222222222c', CSITE = '11111111-1111-4111-8111-11111111111c';
  const P2 = '66666666-6666-4666-8666-666666666663';
  seed({
    deal: { converted_client_id: CUST, stage: 'won' },
    proposals: [
      pageProp({ status: 'accepted', decided_at: '2026-12-14T15:09:00Z', line_items: [{ __meta__: { recurring: CARE } }] }),
      { id: P2, site_id: STUDIO.id, deal_id: DEAL, title: 'Logo', line_items: [{ label: 'Logo', qty: 1, unit_cents: 100000 }, { __meta__: { discount: { mode: 'percent', value: 10 } } }], subtotal_cents: 100000, status: 'sent', version: 1, created_at: '2026-12-15T00:00:00Z', deleted_at: null, page: null },
    ],
  });
  const r = await res(await CD.handleClientDocuments(req('GET', '/client/documents'), { id: CSITE, client_id: CUST, status: 'live', edition: 'presence' }, owner, cors));
  const docs = r.body?.data?.documents || [];
  const plan = docs.find((d) => d.id === PROP), logo = docs.find((d) => d.id === P2);
  ok('329: the client’s portal gives a $19.99 a month proposal its plan (it read $0, so nothing)', r.status === 200 && JSON.stringify(plan?.plan) === JSON.stringify({ cents: 1999, every: 'month' }), JSON.stringify(plan));
  ok('329: …and a proposal’s amount is its total after the discount (it read the stored subtotal)', logo?.amount === 900 && logo?.plan === null, JSON.stringify(logo));
}

// ═══ PR 712 review fixes ═══
{
  // M1: a failed read of the deal's proposals is a failed price, never "no proposal"
  seed({ proposals: [pageProp({ status: 'accepted', decided_at: '2026-12-14T15:09:00Z', line_items: [{ __meta__: { recurring: CARE } }] })], contracts: [{ id: CON, site_id: STUDIO.id, deal_id: DEAL, title: 'Agreement', body: 'A 50% deposit is due at signing.', terms: '', status: 'draft', content_hash: 'h', deleted_at: null, created_at: '2026-12-18T00:00:00Z' }] });
  db.failMethod.set('presence_proposals', 'GET');
  const plan = await quiet(() => S.depositPlanFor(site, { id: CON, deal_id: DEAL, body: 'A 50% deposit is due at signing.' }));
  const sent = await quiet(async () => res(await S.handleSalesContractSend(req('POST', `/sales/contracts/${CON}/send`, {}), site, owner, CON, cors)));
  db.failMethod.delete('presence_proposals');
  ok('review M1: a proposals read that fails asks no deposit of the typed value, and says it couldn’t read', plan.mint === false && plan.unread === true && !plan.amount_cents, JSON.stringify(plan));
  ok('review M1: …and the agreement isn’t sent: a try-again answer, nothing minted, still a draft', sent.status === 503 && /couldn’t read this deal’s price/.test(sent.body?.message || '') && db.tables.presence_contracts[0].status === 'draft' && !(db.tables.presence_invoices || []).length, JSON.stringify({ status: sent.status, body: sent.body }));
  // a discount and a plan on a plan-only proposal: still no deposit
  seed({ proposals: [pageProp({ status: 'accepted', decided_at: '2026-12-14T15:09:00Z', line_items: [{ __meta__: { recurring: CARE, discount: { mode: 'percent', value: 10 } } }] })] });
  const dp2 = await S.depositPlanFor(site, { id: CON, deal_id: DEAL, body: 'No deposit.' });
  ok('review S6: a plan-only proposal with a discount still asks no deposit and no deal value', dp2.mint === false && !dp2.warning && !dp2.unread, JSON.stringify(dp2));
}
{
  // M3: a reminder whose answer never came isn't sent again (it may have gone)
  const DOC = '66666666-6666-4666-8666-666666666664';
  seed({ proposals: [{ id: DOC, site_id: STUDIO.id, deal_id: DEAL, title: 'Website care', line_items: [], status: 'sent', version: 1, sent_at: '2026-12-14T15:08:00Z', expires_at: '2027-01-13T15:08:00Z', created_at: '2026-12-14T15:00:00Z', deleted_at: null, reminded_at: null, remind_count: 0 }] });
  world.mailAnswer = (b) => (/^Still there for you/.test(String(b.subject)) ? 'throw' : null);
  for (let i = 0; i < 3; i++) { await quiet(() => LC.runSalesDocReminders(20)); await settle(); }
  const tries = world.mail.filter((m) => /^Still there for you/.test(String(m.subject))).length;
  ok('review M3: a reminder whose send got no answer isn’t tried again (it may have reached them)', tries === 1 && notices().some((n) => n.period === `remind:${DOC}`) && !notices().some((n) => /^retry:/.test(n.period)), `tried ${tries}`);
  // sales item 210: nor is one that a gateway in front of the mail service answered for: the service had it, and was slow to say so
  const doc = { ...db.tables.presence_proposals.find((x) => x.id === DOC) }, wrong = [];
  for (const status of [502, 504, 520, 522, 524]) {
    seed({ proposals: [{ ...doc }] });
    world.mailAnswer = (b) => (/^Still there for you/.test(String(b.subject)) ? status : null);
    for (let i = 0; i < 3; i++) await quiet(() => LC.runSalesDocReminders(20));
    await settle();
    const got = world.mail.filter((m) => /^Still there for you/.test(String(m.subject))).length;
    if (got !== 1 || !notices().some((n) => n.period === `remind:${DOC}`) || notices().some((n) => /^retry:|^remindfail:/.test(n.period))) wrong.push(`${status}: ${got} emails`);
  }
  ok('210: …nor is one that a gateway answered for: 502, 504, 520, 522 or 524 (it was tried three times, and each may have reached them)', wrong.length === 0, wrong.join(', '));
}
{
  // M4: a failed "already answered" read drops questionnaires this run
  const CRM = await import(`${P}/lib/client_reminders.ts`);
  const PROJ = uid('12121212', 2), SV = uid('13131313', 1);
  seed({ tables: { presence_surveys: [{ id: SV, site_id: STUDIO.id, project_id: PROJ, title: 'Your goals', status: 'active', client_visible: true, deleted_at: null, asked_at: ago(4), created_at: ago(4), last_reminded_at: null }], presence_survey_responses: [{ id: uid('14141414', 1), survey_id: SV, status: 'submitted', deleted_at: null }], presence_projects: [{ id: PROJ, site_id: STUDIO.id, status: 'active', client_visible: true, deleted_at: null }], ...clientOf(PROJ) } });
  db.fail.add('presence_survey_responses');
  await quiet(() => CRM.runClientReminders(50, new Date().toISOString())); await settle();
  db.fail.delete('presence_survey_responses');
  ok('review M4: a failed read of who answered reminds nobody about a questionnaire (it read as none answered)', !db.tables.presence_surveys[0].last_reminded_at && world.mail.length === 0, JSON.stringify(db.tables.presence_surveys[0]));
}
{
  // S1: a Settings read that fails still shows the late fee tick
  seed({});
  db.fail.add('presence_settings');
  const d = await quiet(async () => res(await S.handleSalesDeal(req('GET', `/sales/deals/${DEAL}`), site, owner, DEAL, cors)));
  db.fail.delete('presence_settings');
  ok('review S1: a late fee setting that couldn’t be read says so, so the form still offers the tick', d.status === 200 && d.body?.data?.late_fee_unread === true, JSON.stringify({ lf: d.body?.data?.late_fee, u: d.body?.data?.late_fee_unread }));
}
{
  // S5: the portal's documents say when the list was cut
  const CD = await import(`${P}/routes/client_delivery.ts`);
  const CUST = '22222222-2222-4222-8222-22222222222d';
  seed({ deal: { converted_client_id: CUST, stage: 'won' }, proposals: many(101, (i) => ({ id: uid('15151515', i), site_id: STUDIO.id, deal_id: DEAL, title: `P${i}`, line_items: [], subtotal_cents: 0, status: 'sent', version: 1, created_at: ago(i), deleted_at: null })) });
  const r = await res(await CD.handleClientDocuments(req('GET', '/client/documents'), { id: '11111111-1111-4111-8111-11111111111d', client_id: CUST, status: 'live', edition: 'presence' }, owner, cors));
  ok('review S5: a portal documents list past its read says it is partial (it was a quiet partial shelf)', r.status === 200 && r.body?.data?.partial === true && r.body.data.documents.filter((x) => x.kind === 'proposal').length === 100, JSON.stringify({ partial: r.body?.data?.partial, n: r.body?.data?.documents?.length }));
}
{
  // S6: another studio's repeating bills stay out of Repeating
  const IL = await import(`${P}/routes/invoices_list.ts`);
  const OTHER = '11111111-1111-4111-8111-1111111111ff';
  seed({ recurring: [{ id: uid('9d9d9d9d', 1), site_id: OTHER, deal_id: uid('9e9e9e9e', 1), title: 'Their hosting', amount_cents: 4000, every: 'month', status: 'active', deleted_at: null, created_at: ago(10) }],
    tables: { presence_deals: [{ id: uid('9e9e9e9e', 2), site_id: OTHER, title: 'Their plan', contact_id: null, converted_client_id: null, retainer: { status: 'active', amount_cents: 9900, interval: 'month' }, deleted_at: null, created_at: ago(20) }] } });
  const r = await res(await IL.handleSalesInvoicesList(req('GET', '/sales/invoices?today=2026-12-19'), site, cors));
  ok('review S6: another studio’s recurring invoices and retainers never show in this studio’s Repeating', r.status === 200 && Array.isArray(r.body?.data?.repeating) && r.body.data.repeating.length === 0, JSON.stringify(r.body?.data?.repeating));
  // the 30-day sweep's contacts: past the ones a deal still names
  const DS = await import(`${P}/lib/deleted_sweep.ts`);
  const named = many(55, (i) => ({ id: uid('16161616', i), site_id: STUDIO.id, name: `Kept ${i}`, deleted_at: ago(60 - i / 100) }));
  const loose = { id: uid('16161616', 999), site_id: STUDIO.id, name: 'Gone', deleted_at: ago(35) };
  // the deals that name them are deleted too, but kept (each has an invoice), so they keep naming them
  const keptDeals = named.map((c, i) => ({ id: uid('17171717', i), site_id: STUDIO.id, contact_id: c.id, deleted_at: ago(70), created_at: ago(90) }));
  seed({ invoices: keptDeals.map((d, i) => ({ id: uid('18181818', i), site_id: STUDIO.id, deal_id: d.id, amount_cents: 100, status: 'paid', deleted_at: null })), tables: { presence_contacts: [...named, loose], presence_deals: keptDeals } });
  const sw = await quiet(() => DS.runDeletedSweep(new Date().toISOString(), 50));
  ok('review S6: the 30-day sweep removes a deleted contact past 55 older ones a deal still names', sw.contacts === 1 && !db.tables.presence_contacts.some((c) => c.id === loose.id) && sw.contacts_waiting === 55, JSON.stringify(sw));
}

restoreClock();
const failed = results.filter((x) => !x.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
