// ── Sales item 321 (live check, Dec 7): Withdraw a sent proposal ───────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/withdraw_proposal_321_test.mjs
// A sent proposal had no Withdraw, so the test one stayed sent on Proposal Tester until it ran out
// on Jan 6, 2027. Agreements have Take it back (181) and estimates are withdrawn with their deal
// (182); a proposal nobody has answered can now be withdrawn from the deal. Its link says it is
// closed and whom to ask, Accept refuses it, the deal's history says so, and Revise still makes a
// fresh version from it. Every check drives the real handlers. Made-up names; the clock is pinned.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.delete('STRIPE_SECRET');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
const restoreClock = pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5');
const OLD = uuid('6'), NEW = uuid('7'), V2 = uuid('8'), NOTE = uuid('9');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') { mail.push(JSON.parse(String(init.body || '{}'))); return new Response(JSON.stringify({ id: 'em_' + mail.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return pg(url, init);
};
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const DL = await import('../../supabase/functions/presence/routes/documents_list.ts');
const DA = await import('../../supabase/functions/presence/crm/deal_activity.ts');
const LIFE = await import('../../supabase/functions/presence/lib/sales_lifecycle.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d), ahead = (d) => daysFrom(PINNED_NOW, d);
const T = (name) => db.tables[name] || [];
const row = (name, id) => T(name).find((x) => x.id === id);
const now = () => Math.floor(Date.now() / 1000);
const secret = SALES.linkSecret();
const LI = [{ label: 'Set-up, test', qty: 1, unit_cents: 100 }];
const prop = (id, status, made, over = {}) => ({ id, site_id: SITE, deal_id: DEAL, title: id === OLD ? 'A new website for Tester Co' : 'Website care, test', line_items: LI, subtotal_cents: 100, currency: 'usd', terms: '',
  status, version: 1, sent_at: ago(made), expires_at: ahead(30 - made), first_viewed_at: null, created_at: ago(made), remind_count: 0, withdrawn_at: null, withdrawn_why: '', deleted_at: null, ...over });
const world = (proposals, over = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }],
    presence_identity: [{ site_id: SITE, business_name: 'Brightline Studio', email: 'hello@brightline.example' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Tester Co website', stage: 'proposal', contact_id: CT, expected_value_cents: 0, deleted_at: null }],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', company: 'Tester Co' }],
    presence_proposals: proposals,
    presence_contracts: [], presence_invoices: [], presence_deal_events: [], presence_estimates: [], presence_sign_evidence: [],
    presence_plan_notices: [{ id: NOTE, client_id: OWNER, site_id: SITE, kind: 'deal_followup', period: `remind:${NEW}`, status: 'active', headline: 'Reminder sent — Website care, test', body: '' }],
    ...over,
  });
  mail.length = 0;
};
const withdraw = async (id) => res(await SALES.handleSalesProposalWithdraw(site, owner, id, cors));
const view = async (token) => res(await SALES.handleSalesPublicView(req('GET', '/x'), token, cors));
const flow = (p) => SALES.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600, ...(p ? { p } : {}) }, secret);

// ═══ Withdraw takes back a sent proposal ═══
world([prop(NEW, 'sent', 4)]);
{
  const r = await withdraw(NEW);
  const p = row('presence_proposals', NEW);
  ok('321: Withdraw takes back a sent proposal nobody has answered', r.status === 200 && p.status === 'withdrawn' && p.withdrawn_why === 'studio' && Date.parse(p.withdrawn_at) === Date.parse(PINNED_NOW), JSON.stringify(r.body));
  const notes = T('presence_deal_events').filter((e) => e.kind === 'note');
  eq('321: the deal’s history says so', notes.map((e) => DA.dealChangeLine(e.detail)), ['Proposal withdrawn: Website care, test']);
  ok('321: its reminder row, if one was up, comes down', row('presence_plan_notices', NOTE).status === 'dismissed');
  const again = await withdraw(NEW);
  ok('321: pressing it again changes nothing and says it is done', again.status === 200 && again.body?.already === true && T('presence_deal_events').filter((e) => e.kind === 'note').length === 1);
}

// ═══ …and nothing else ═══
for (const [status, error, words] of [
  ['accepted', 'already_accepted', /accepted this proposal, so it stays on the record/],
  ['declined', 'already_declined', /declined this proposal, so there’s nothing to withdraw/],
  ['draft', 'not_sent', /never sent\. Delete the draft instead/],
]) {
  world([prop(NEW, status, 4)]);
  const r = await withdraw(NEW);
  ok(`321: ${status === 'accepted' ? 'an' : 'a'} ${status} proposal isn’t withdrawn, and says why`, r.status === 409 && r.body?.error === error && words.test(r.body?.message || '') && row('presence_proposals', NEW).status === status, JSON.stringify(r.body));
}
world([prop(V2, 'sent', 2, { line_items: [...LI, { __meta__: { revised_from: NEW } }] }), prop(NEW, 'sent', 4, { line_items: [...LI, { __meta__: { superseded_by: V2 } }] })]);
{
  const r = await withdraw(NEW);
  ok('321: one a newer version replaced isn’t either: its link already opens the newer one', r.status === 409 && r.body?.error === 'superseded' && row('presence_proposals', NEW).status === 'sent', JSON.stringify(r.body));
}
world([]);
ok('321: one that isn’t there says so', (await withdraw(NEW)).status === 404);

// ═══ The client's link says it is closed, and Accept refuses it ═══
world([prop(NEW, 'sent', 4)]);
{
  await withdraw(NEW);
  const own = await view(await flow(NEW));
  ok('321: its own link shows it closed, with whom to ask', own.status === 200 && own.body?.data?.proposal?.id === NEW && own.body?.data?.proposal?.status === 'withdrawn' && own.body?.data?.proposal?.studio_email === 'hello@brightline.example', JSON.stringify(own.body?.data?.proposal && { s: own.body.data.proposal.status, em: own.body.data.proposal.studio_email }));
  const old = await view(await flow(null));
  ok('321: a link sent before, naming no proposal, shows it closed too, not "The agreement is on its way"', old.body?.data?.proposal?.id === NEW && old.body?.data?.proposal?.status === 'withdrawn', JSON.stringify(old.body?.data?.proposal?.status));
  const d = await res(await SALES.handleSalesProposalDecide(req('POST', `/sales/proposals/${NEW}/decide`, { token: await flow(NEW), decision: 'accepted', name: 'Sam Lee' }), NEW, cors));
  ok('321: Accept from its link is refused, in words', d.status === 409 && d.body?.error === 'withdrawn' && /withdrew this proposal/.test(d.body?.message || '') && row('presence_proposals', NEW).status === 'withdrawn', JSON.stringify(d.body));
  const gate = LIFE.flowSignGate(LIFE.currentProposal([row('presence_proposals', NEW)]));
  ok('321: and nothing can be signed from the deal’s link while it is all there is', gate?.error === 'withdrawn', JSON.stringify(gate));
  const rv = await res(await SALES.handleSalesProposalRevise(req('POST', `/sales/proposals/${NEW}/revise`, {}), site, owner, NEW, cors));
  ok('321: Revise still makes a fresh version from it', rv.status === 201 && rv.body?.data?.status === 'draft', JSON.stringify(rv.body));
}
world([prop(NEW, 'sent', 4), prop(OLD, 'accepted', 12)]);
{
  await withdraw(NEW);
  const old = await view(await flow(null));
  ok('321: beside an accepted proposal, the deal’s link still opens the accepted one', old.body?.data?.proposal?.id === OLD, JSON.stringify(old.body?.data?.proposal?.id));
  const items = (await res(await DL.handleDocumentsList(req('GET', `/sales/documents?today=${PINNED_NOW.slice(0, 10)}`), site, cors))).body?.data?.items || [];
  const it = items.find((x) => x.id === NEW) || {};
  eq('321: on Documents it reads Withdrawn, with no Remind', [it.state, !!it.can_remind], ['withdrawn', false]);
  const rm = await res(await DL.handleDocumentRemind(req('POST', '/sales/documents/remind', { kind: 'proposal', id: NEW }), site, owner, cors));
  ok('321: …and Remind sends nothing', rm.status === 409 && mail.length === 0, JSON.stringify(rm.body));
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
