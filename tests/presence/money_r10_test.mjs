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

const world = { stripe: [], mail: [], mailFail: null };
const fakeDb = globalThis.fetch;
let linkN = 0;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    world.stripe.push({ method, path, body: String(init.body || '') });
    if (method === 'POST' && path === 'payment_links') { linkN++; return jres(200, { id: `plink_${linkN}`, url: `https://pay.example/${linkN}` }); }
    if (method === 'POST' && path === 'prices') return jres(200, { id: `price_${linkN + 1}` });
    return jres(200, { id: 'x' });
  }
  if (u.hostname === 'api.resend.com') {
    const b = JSON.parse(String(init.body || '{}'));
    world.mail.push({ to: String(b.to), subject: b.subject, html: b.html, attachments: b.attachments || [] });
    if (world.mailFail && world.mailFail(b)) return jres(500, { message: 'mail down' });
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
  world.stripe.length = 0; world.mail.length = 0; world.mailFail = null;
}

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
  const PS = await import(`${P}/lib/proposal_schedule.ts`);
  // the accept's line, which Home and the bell read for "Set up the retainer" (home-r10 keys on this phrase)
  ok('370: the plan accept’s line says to set up the retainer, plan only and with a one-time fee', /set up the retainer/i.test(S.planWords({ one_time_cents: 0, plan: { cents: 1999, every: 'month' } })) && /set up the retainer/i.test(S.planWords({ one_time_cents: 240000, plan: { cents: 15000, every: 'month' } })));
  // the agreement drafted from a plan-only proposal: every package the studio ships, as the deal page holds them
  const pipe = Deno.readTextFileSync(new URL('../../pipeline.html', import.meta.url));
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

restoreClock();
const failed = results.filter((x) => !x.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
