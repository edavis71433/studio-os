// ── Sales items 293 and 294 (Nov 30 test): the client's link ─────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/link_looks_293_294_test.mjs
// 293 the owner opening the client's link wrote "They opened your proposal" on the deal and Opened in
//     Documents; and the accept line said "Proposal accepted" with no choice and no total.
// 294 a deleted deal's link said "This link isn't working. We couldn't find that", with no studio name.
// Every check drives the real handlers, with the clock pinned. Made-up names only.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.delete('STRIPE_SECRET');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5'), PROP = uuid('8'), THEIRS = uuid('c'), CU = uuid('d'), MATE = uuid('6'), GONE = uuid('7');
// the studio's owner signs in to the studio's site; a client signs in to their own (row-level security, roughly)
// a teammate owns no site; their active seat on the studio's site is what makes them the studio
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' }, 'jwt-client': { id: CU, email: 'client@example.org' }, 'jwt-mate': { id: MATE, email: 'mate@example.com' }, 'jwt-gone': { id: GONE, email: 'gone@example.com' } }, ownSite: { 'jwt-owner': SITE, 'jwt-client': THEIRS } });
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') return new Response(JSON.stringify({ id: 'em_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return pg(url, init);
};
const DA = await import('../../supabase/functions/presence/crm/deal_activity.ts');
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body, jwt) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7', ...(jwt ? { 'x-dds-user-jwt': jwt } : {}) } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d), ahead = (d) => daysFrom(PINNED_NOW, d);
const tokenFor = (id, t) => SALES.signSalesToken({ t, id, site_id: SITE, exp: Math.floor(Date.now() / 1000) + 86400 }, SALES.linkSecret());
const T = (name) => db.tables[name] || [];
const row = (name, id) => T(name).find((x) => x.id === id);
const opened = () => T('presence_deal_events').filter((e) => e.kind === 'doc_opened');
const LINES = [{ label: 'Website', qty: 1, unit_cents: 240000 }, { __meta__: { discount: { mode: 'percent', value: 10 } } }];
const world = () => db.reset({
  presence_sites: [{ id: SITE, client_id: OWNER }, { id: THEIRS, client_id: uuid('e') }],
  presence_identity: [{ site_id: SITE, business_name: 'Brightline Studio', email: 'hello@brightline.example' }],
  presence_deals: [{ id: DEAL, site_id: SITE, title: 'Blue Finch Café website', stage: 'proposal', contact_id: CT, expected_value_cents: 0, deleted_at: null }],
  presence_contacts: [{ id: CT, site_id: SITE, name: 'Riley Park', email: 'riley@example.org', company: 'Blue Finch Café' }],
  presence_proposals: [{ id: PROP, site_id: SITE, deal_id: DEAL, title: 'Website', line_items: LINES, subtotal_cents: 240000, currency: 'usd', terms: '', status: 'sent', version: 1, sent_at: ago(2), expires_at: ahead(28), first_viewed_at: null, decided_note: '', deleted_at: null }],
  presence_estimates: [], presence_contracts: [], presence_invoices: [], presence_deal_events: [], presence_sign_evidence: [],
  presence_site_members: [{ id: uuid('9'), site_id: SITE, user_id: MATE, email: 'mate@example.com', role: 'business_owner', status: 'active' },
    { id: uuid('a'), site_id: SITE, user_id: GONE, email: 'gone@example.com', role: 'business_owner', status: 'removed' }],
});

// ═══ 293: the studio's own look marks nothing opened; the client's does ═══
world();
ok('293: the owner signed in to the studio is the studio', await SALES.studioLooks(req('GET', '/x', undefined, 'jwt-owner'), SITE));
ok('293: a client signed in to their own site is not', !(await SALES.studioLooks(req('GET', '/x', undefined, 'jwt-client'), SITE)));
ok('293: no sign-in, or a made-up one, is not', !(await SALES.studioLooks(req('GET', '/x'), SITE)) && !(await SALES.studioLooks(req('GET', '/x', undefined, 'jwt-nobody'), SITE)));
ok('293: a teammate with a seat at the studio is the studio too', await SALES.studioLooks(req('GET', '/x', undefined, 'jwt-mate'), SITE));
ok('293: …but not once their seat is gone', !(await SALES.studioLooks(req('GET', '/x', undefined, 'jwt-gone'), SITE)));
ok('293: a seat at the studio says nothing about another business', !(await SALES.studioLooks(req('GET', '/x', undefined, 'jwt-mate'), THEIRS)));
for (const t of ['flow', 'proposal']) {
  world();
  const v = await res(await SALES.handleSalesPublicView(req('GET', '/x', undefined, 'jwt-owner'), await tokenFor(t === 'flow' ? DEAL : PROP, t), cors));
  ok(`293: the owner's look at the ${t} link shows the page`, v.status === 200 && (v.body?.data?.proposal?.id === PROP || v.body?.data?.id === PROP), JSON.stringify(v.body?.data && Object.keys(v.body.data)));
  ok(`293: …and marks nothing opened (${t})`, !row('presence_proposals', PROP).first_viewed_at && opened().length === 0);
  const c = await res(await SALES.handleSalesPublicView(req('GET', '/x', undefined, 'jwt-client'), await tokenFor(t === 'flow' ? DEAL : PROP, t), cors));
  ok(`293: the client opening it, signed in to their own portal or not, still counts (${t})`, c.status === 200 && !!row('presence_proposals', PROP).first_viewed_at && opened().length === 1);
}

// ═══ 293: the accept line says what they chose and the total ═══
world();
{
  const d = await res(await SALES.handleSalesProposalDecide(req('POST', `/sales/proposals/${PROP}/decide`, { token: await tokenFor(PROP, 'proposal'), decision: 'accepted', name: 'Riley Park' }), PROP, cors));
  ok('293: the accept stands', d.status === 200 && row('presence_proposals', PROP).status === 'accepted', JSON.stringify(d.body));
  const ev = T('presence_deal_events').find((e) => e.kind === 'proposal_decided');
  ok('293: its history entry keeps the total, after the discount', ev?.detail?.total_cents === 216000, JSON.stringify(ev?.detail));
  const line = DA.describeSystemEvent(ev);
  ok('293: and reads with it: "Proposal accepted: $2,160"', /^Proposal accepted: \$2,160\b/.test(line), line);
  ok('293: a choice on a page proposal is named too', DA.acceptedWhat({ chose: 'Growth and Online ordering for pickup', total_cents: 436590 }) === ': Growth and Online ordering for pickup, $4,365.90');
  ok('293: an accept from before says what it always said', DA.acceptedWhat({}) === '');
}

// ═══ 294: a deleted deal's link is closed, and says whom to ask ═══
world();
{
  const del = await res(await SALES.handleSalesDeal(req('DELETE', `/sales/deals/${DEAL}`), site, owner, DEAL, cors));
  ok('294: the deal goes, and its proposal is withdrawn with it', del.status === 200 && row('presence_proposals', PROP).status === 'withdrawn', JSON.stringify(del.body));
  const v = await res(await SALES.handleSalesPublicView(req('GET', '/x'), await tokenFor(DEAL, 'flow'), cors));
  ok('294: the one-link page says it is closed, not that the link is broken', v.status === 200 && v.body?.data?.closed === true && v.body.data.withdrawn === true, JSON.stringify(v.body));
  ok('294: …with the studio’s email to ask', v.body?.data?.studio_email === 'hello@brightline.example');
  const p = await res(await SALES.handleSalesPublicView(req('GET', '/x'), await tokenFor(PROP, 'proposal'), cors));
  ok('294: the proposal’s own link says withdrawn, with the studio’s email', p.status === 200 && p.body?.data?.status === 'withdrawn' && p.body.data.studio_email === 'hello@brightline.example', JSON.stringify(p.body?.data && { s: p.body.data.status, e: p.body.data.studio_email }));
  const gone = await res(await SALES.handleSalesPublicView(req('GET', '/x'), await tokenFor(uuid('f'), 'flow'), cors));
  ok('294: a deal that never was is still not found', gone.status === 404);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
