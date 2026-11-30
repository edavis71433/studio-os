// ── Sales items from the full hands-on test of Nov 30 2026: the simpler workflows (server halves) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_fixes_nov30_c_test.mjs
// Real handlers and rules on the in-memory PostgREST, Stripe and Resend faked; every name is made up.
//   275  a proposal page starts from the deal (one package at its value) or the services ticked on Start
//   276  the AI first draft writes from the page's own packages and add-ons, not the services list
//   279  a recurring invoice can be saved, not started: paused until the owner starts it; nothing goes out
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.set('STRIPE_SECRET', 'sk_test_fake');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { withClock } from './clock.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE },
  unique: { presence_invoices: [{ cols: ['recurring_id', 'recurring_on'], where: (r) => !!r.recurring_id }] } });
const pg = globalThis.fetch;
const mail = [], stripe = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const j = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.resend.com') { mail.push(JSON.parse(String(init.body || '{}'))); return j({ id: `em_${mail.length}` }); }
  if (u.hostname === 'api.stripe.com') { stripe.push(u.pathname); return j({ id: `x_${stripe.length}`, url: 'https://pay.example.test/x' }); }
  return pg(url, init);
};
const P = await import('../../supabase/functions/presence/lib/proposal_page.ts');
const A = await import('../../supabase/functions/presence/lib/sales_ai.ts');
const RI = await import('../../supabase/functions/presence/routes/recurring_invoices.ts');
const R = await import('../../supabase/functions/presence/lib/recurring_invoices.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });

// ═══ 275: where a proposal page starts ═══
{
  const services = [{ name: 'SEO: Homepage rewrite', price_cents: 40000 }, { name: 'Website build', price_cents: 380000 }, { name: 'Logo refresh', price_cents: 45000 }, { name: 'Full site + SEO', price_cents: 560000 }, { name: 'Starter site', price_cents: 240000 }, { name: 'Blog set-up', price_cents: 60000 }];
  const facts = { dealTitle: 'Proposal Tester', dealValueCents: 480000, client: { name: 'Eric Test', business: 'Tester Co' }, studio: { name: 'Example Studio' }, services };
  const deal = P.seedPage({ ...facts, start: 'deal' });
  ok('275: from the deal, one package at the deal’s value (it took the first six services, whatever the deal was for)', deal.price.packages.length === 1 && deal.price.packages[0].cents === 480000 && deal.price.packages[0].name === P.DEAL_PACKAGE_NAME && deal.price.packages[0].starts === true, JSON.stringify(deal.price));
  ok('275: …with no add-ons or lines from the catalogue, and never the deal’s own title as a label', deal.price.addons.length === 0 && deal.price.lines.length === 0 && !JSON.stringify(deal.price).includes('Proposal Tester'));
  const picked = P.pickServices(services, ['starter site', 'Website build', 'Full site + SEO', 'Website build', 'Not a service']);
  ok('275: the ticked services, matched by name in any capitals, each once, in the order ticked', picked.map((s) => s.name).join(' | ') === 'Starter site | Website build | Full site + SEO', JSON.stringify(picked));
  ok('275: at most four (a page holds four packages)', P.pickServices(services, services.map((s) => s.name)).length === 4);
  const page = P.seedPage({ ...facts, start: 'picked', picked });
  ok('275: the ticked services become the packages, the middle of three starting chosen and Most chosen', page.price.packages.map((p) => `${p.name}:${p.cents}:${p.starts ? 'S' : ''}${p.badge ? 'M' : ''}`).join(' | ') === 'Starter site:240000: | Website build:380000:SM | Full site + SEO:560000:', JSON.stringify(page.price.packages));
  ok('275: …and nothing else from the catalogue comes along', page.price.addons.length === 0 && page.price.lines.length === 0);
  const none = P.seedPage({ ...facts, start: 'picked', picked: [] });
  ok('275: ticked but none matched: one package at the deal’s value rather than an empty price', none.price.packages.length === 1 && none.price.packages[0].cents === 480000);
  const older = P.seedPage({ ...facts });
  ok('275: an older page that sends neither still starts as before (first three, next three)', older.price.packages.length === 3 && older.price.addons.length === 3);
}

// ═══ 276: the first draft is about the page's own offer ═══
{
  const offer = A.cleanOffer({ packages: [{ name: 'Starter site', blurb: 'A clean site', points: ['5 pages', ''], cents: 240000 }, { name: '' }], addons: [{ name: 'Extra page', detail: 'One more page' }], lines: ['Domain and hosting set-up', 42] });
  ok('276 rule: the offer keeps names, a line and points, and drops what has no name', offer && offer.packages.length === 1 && offer.packages[0].points.join() === '5 pages' && offer.addons.length === 1 && offer.lines.join() === 'Domain and hosting set-up', JSON.stringify(offer));
  ok('276 rule: never a price (the cents a page might send are not kept)', !JSON.stringify(offer).includes('240000'));
  ok('276 rule: an offer that names nothing is no offer', A.cleanOffer({ packages: [{ name: ' ' }] }) === null && A.cleanOffer(null) === null);
  const facts = { business: 'Example Studio', services: [{ name: 'SEO: Homepage rewrite', price_cents: 40000 }], person: { name: 'Eric Test' }, deal: { title: 'Proposal Tester' }, upcoming: [], thread: [], timeline: [], offer };
  const text = A.factsText(facts);
  ok('276: the facts say what this page offers', text.includes('The package: Starter site (A clean site): 5 pages.') && text.includes('Add-ons they can tick: Extra page (One more page).') && text.includes('Always included: Domain and hosting set-up.'), text);
  ok('276: …and leave out the services list, which made it write about search work on a page selling websites', !text.includes('SEO: Homepage rewrite') && !text.includes('What it sells'), text);
  const m = A.proposalWordsMessages(facts, 'photo');
  ok('276: the draft is asked to write about the packages and add-ons this proposal offers', m.system.includes('drawn from the packages and add-ons this proposal offers') && m.system.includes('"when" is a plan for the work this proposal offers'), m.system);
  const plain = A.factsText({ ...facts, offer: null });
  ok('276: with no offer, the services list is there as before', plain.includes('What it sells: SEO: Homepage rewrite'));
}

// ═══ 279: Save, start later ═══
await withClock('2026-11-30T20:00:00Z', async () => {   // noon on Nov 30 in Burbank
  const TODAY = '2026-11-30';
  const world = (contact = { id: CT, site_id: SITE, name: 'Riley Park', email: 'riley@example.org', company: 'Blue Finch Café' }) => {
    db.reset({ presence_sites: [{ id: SITE, client_id: OWNER }], presence_deals: [{ id: DEAL, site_id: SITE, title: 'Blue Finch Café website', stage: 'won', contact_id: CT, expected_value_cents: 600000, converted_client_id: null, converted_site_id: null, deleted_at: null }], presence_contacts: [contact] });
    mail.length = 0; stripe.length = 0;
  };
  const start = (body) => RI.handleRecurringStart(req('POST', `/sales/deals/${DEAL}/recurring`, body), site, owner, DEAL, cors).then(res);
  const act = (id, a) => RI.handleRecurringAction(req('POST', `/sales/recurring/${id}/${a}`, {}), site, owner, id, a, cors).then(res);
  const events = (action) => (db.tables.presence_deal_events || []).filter((e) => e.kind === 'recurring_invoice' && (!action || e.detail.action === action));
  world();
  const r = await start({ title: 'Website care', amount_cents: 50000, every: 'month', first_on: TODAY, start: false });
  const s = (db.tables.presence_recurring_invoices || [])[0];
  ok('279: saved, not started: paused until the owner starts it', r.status === 201 && r.body?.data?.saved === true && s && s.status === 'paused' && s.paused_reason === 'not_started', JSON.stringify(r.body));
  ok('279: …nothing goes out, though its first date is today (Start sends one at once)', r.body?.data?.sent === null && (db.tables.presence_invoices || []).length === 0 && mail.length === 0 && stripe.length === 0);
  ok('279: the deal says it was saved, not started', events('saved').length === 1 && events('started').length === 0 && R.recurringEventLine(events('saved')[0].detail) === 'Recurring invoice saved, not started — Website care, $500.00 every month', R.recurringEventLine(events('saved')[0]?.detail));
  const go = await act(s.id, 'resume');
  ok('279: Start (resume) makes it active, from today', go.status === 200 && go.body?.data?.status === 'active' && go.body.data.paused_reason === '' && go.body.data.next_on === TODAY, JSON.stringify(go.body));
  ok('279: …and the deal says it started', events('started').length === 1);
  world({ id: CT, site_id: SITE, name: 'Riley Park', email: '', company: 'Blue Finch Café' });
  const noEmail = await start({ title: 'Website care', amount_cents: 50000, every: 'month', first_on: '2026-12-01', start: false });
  ok('279: it can be saved before the client’s email is on the deal (Start asks for it then)', noEmail.status === 201 && db.tables.presence_recurring_invoices[0].status === 'paused', JSON.stringify(noEmail.body));
  const blocked = await act(db.tables.presence_recurring_invoices[0].id, 'resume');
  ok('279: …and Start says to add the email first', blocked.status === 422 && blocked.body?.error === 'no_email');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
