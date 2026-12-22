// ── Sales item 422, one of its small ones: a proposal is good through its last day ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/proposal_last_day_422_test.mjs
// A proposal runs 30 days. Its page said "Good until Dec 22", but it ran out at the minute it had been
// sent, and so did its link: a client who pressed Accept that afternoon was told it had expired. Estimates
// have run to the end of the studio's 30th day since Dec 13 (lib/estimates.ts); proposals do too now, the
// link lasts past that, and the client's page names the studio's date wherever the client is.
// Made-up names only; the clock is pinned. It sets its own mornings and evenings, so PINNED_AT=evening, which moves
// every one of them, says nothing about it.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.delete('STRIPE_SECRET');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5'), PR = uuid('6'), EST = uuid('7');
let undo = pinClock('2026-11-22T18:03:00Z');   // 10:03 in the morning in Burbank
const at = (iso) => { undo(); undo = pinClock(iso); };
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const mail = [];
globalThis.fetch = async (url, init = {}) => {
  if (new URL(String(url)).hostname === 'api.resend.com') { mail.push(JSON.parse(String(init.body || '{}'))); return new Response(JSON.stringify({ id: 'em_' + mail.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return pg(url, init);
};
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const EST_ROUTES = await import('../../supabase/functions/presence/routes/estimates.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const quiet = async (f) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await f(); } finally { console.error = e; console.warn = w; } };
const LI = [{ label: 'Website', qty: 1, unit_cents: 240000 }];
const world = (tz = 'America/Los_Angeles') => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }],
    presence_identity: [{ site_id: SITE, business_name: 'Brightline Studio', email: 'hello@brightline.example' }],
    presence_locations: tz ? [{ site_id: SITE, timezone: tz }] : [],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Tester Co website', stage: 'proposal', contact_id: CT, expected_value_cents: 240000, deleted_at: null }],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', company: 'Tester Co' }],
    presence_proposals: [{ id: PR, site_id: SITE, deal_id: DEAL, title: 'A new website', line_items: LI, subtotal_cents: 240000, currency: 'usd', terms: '', status: 'draft', version: 1, sent_at: null, expires_at: null, first_viewed_at: null, created_at: '2026-11-22T17:00:00Z', remind_count: 0, deleted_at: null }],
    presence_estimates: [{ id: EST, site_id: SITE, deal_id: DEAL, title: 'An estimate', line_items: LI, subtotal_cents: 240000, currency: 'usd', terms: '', status: 'sent', version: 1, sent_at: '2026-11-22T18:00:00Z', expires_at: '2026-12-23T07:59:59.000Z', first_viewed_at: null, created_at: '2026-11-22T17:00:00Z', deleted_at: null }],
    presence_contracts: [], presence_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_sign_evidence: [],
  });
  mail.length = 0;
};
const proposal = () => db.tables.presence_proposals[0];
const tokOf = (s) => decodeURIComponent(/[?&]t=([^&"]+)/.exec(String(s || ''))?.[1] || '');
/** Sent from the deal, on this moment: the link that was in the client's email. */
const send = async (when, tz) => { at(when); world(tz); const r = await quiet(async () => res(await SALES.handleSalesProposalSend(req('POST', `/sales/proposals/${PR}/send`, {}), site, owner, PR, cors))); return { r, t: tokOf(mail[0]?.html) }; };
const view = (t) => quiet(async () => res(await SALES.handleSalesPublicView(req('GET', '/x'), t, cors)));
const accept = (t) => quiet(async () => res(await SALES.handleSalesProposalDecide(req('POST', `/sales/proposals/${PR}/decide`, { token: t, decision: 'accepted', name: 'Sam Lee' }), PR, cors)));

// ═══ 1 · when it runs out ═══
for (const [name, when, tz, want] of [
  ['sent in the morning in Burbank: to the end of its 30th day there', '2026-11-22T18:03:00Z', 'America/Los_Angeles', '2026-12-23T07:59:59.000Z'],
  ['sent at 7:30 in the evening, when it is the next day in London: the studio’s day counts', '2026-11-23T03:30:00Z', 'America/Los_Angeles', '2026-12-23T07:59:59.000Z'],
  ['a studio in New York: its own midnight', '2026-11-22T18:03:00Z', 'America/New_York', '2026-12-23T04:59:59.000Z'],
  ['a studio that gave no time zone: Pacific, as everywhere else', '2026-11-22T18:03:00Z', '', '2026-12-23T07:59:59.000Z'],
]) {
  const { r } = await send(when, tz);
  ok(`1 ${name}`, r.status === 200 && proposal().status === 'sent' && proposal().expires_at === want, JSON.stringify([r.status, proposal().status, proposal().expires_at]));
}

// ═══ 2 · its last day, on the client's page ═══
{
  const { t } = await send('2026-11-22T18:03:00Z');
  at('2026-12-23T04:00:00Z');   // 8 in the evening of Dec 22 in Burbank, ten hours after the minute it was sent
  const v = await view(t), p = v.body?.data?.proposal;
  ok('2 on the evening of its last day the link still opens it, and it isn’t called expired', v.status === 200 && p?.id === PR && p?.expired === false, JSON.stringify([v.status, v.body?.error, p?.expired]));
  ok('2a …and the page is told the studio’s date', p?.expires_on === '2026-12-22', JSON.stringify(p?.expires_on));
  const a = await accept(t);
  ok('2b Accept is taken', a.status === 200 && proposal().status === 'accepted', JSON.stringify([a.status, a.body, proposal().status]));
}
{
  const { t } = await send('2026-11-22T18:03:00Z');
  at('2026-12-23T08:01:00Z');   // a minute past midnight there
  const v = await view(t), p = v.body?.data?.proposal, a = await accept(t);
  ok('2c a minute past the studio’s midnight the page still opens and says it has expired', v.status === 200 && p?.expired === true && p?.expires_on === '2026-12-22', JSON.stringify([v.status, v.body?.error, p?.expired]));
  ok('2d …and nothing can be accepted', a.status === 409 && a.body?.error === 'expired' && proposal().status === 'sent', JSON.stringify([a.status, a.body]));
}
{
  const { t } = await send('2026-10-15T07:00:10Z');   // ten seconds past midnight in Burbank, and the clocks go back before the end
  ok('2e sent just after midnight, with the clocks going back in between: to the end of Nov 14', proposal().expires_at === '2026-11-15T07:59:59.000Z', JSON.stringify(proposal().expires_at));
  at('2026-11-15T07:59:00Z');
  const v = await view(t);
  ok('2f …and its link lasts as long as it does', v.status === 200 && v.body?.data?.proposal?.expired === false, JSON.stringify([v.status, v.body?.error]));
}
{
  at('2026-11-22T18:03:00Z'); world();
  const secret = SALES.linkSecret(), exp = Math.floor(Date.now() / 1000) + 3600;
  Object.assign(proposal(), { status: 'sent', sent_at: '2026-11-22T18:03:00Z', expires_at: '2026-12-23T07:59:59.000Z' });
  const old = await view(await SALES.signSalesToken({ t: 'proposal', id: PR, site_id: SITE, exp }, secret)), est = await view(await SALES.signSalesToken({ t: 'estimate', id: EST, site_id: SITE, exp }, secret));
  ok('2g a link of the older kind is told the date too', old.status === 200 && old.body?.data?.expires_on === '2026-12-22', JSON.stringify([old.status, old.body?.data?.expires_on]));
  ok('2h so is an estimate’s page', est.status === 200 && est.body?.data?.kind === 'estimate' && est.body?.data?.expires_on === '2026-12-22', JSON.stringify([est.status, est.body?.data?.expires_on]));
  proposal().expires_at = null;
  const none = await view(await SALES.signSalesToken({ t: 'proposal', id: PR, site_id: SITE, exp }, secret));
  ok('2i one with no end names no date', none.status === 200 && !none.body?.data?.expires_on && none.body?.data?.expired === false, JSON.stringify([none.status, none.body?.data?.expires_on]));
}
// an estimate was good through its last day already, but its link wasn't: it ended 30 days to the minute after it was made
for (const [name, sent, until, late] of [
  ['2j an estimate’s link opens on the evening of its last day', '2026-11-22T18:03:00Z', '2026-12-23T07:59:59.000Z', '2026-12-23T04:00:00Z'],
  ['2k …and in its last minute, sent just after midnight with the clocks going back in between', '2026-10-15T07:00:10Z', '2026-11-15T07:59:59.000Z', '2026-11-15T07:59:00Z'],
]) {
  at(sent); world();
  Object.assign(db.tables.presence_estimates[0], { sent_at: sent, expires_at: until });
  const t = tokOf(await EST_ROUTES.estimateLink(SITE, EST));
  at(late);
  const v = await view(t);
  ok(name, v.status === 200 && v.body?.data?.kind === 'estimate' && v.body?.data?.id === EST && v.body?.data?.expired === false, JSON.stringify([v.status, v.body?.error]));
}

// ═══ 3 · what the page writes, for a client in another time zone ═══
{
  const page = await Deno.readTextFile(new URL('../../sign.html', import.meta.url));
  const line = (start) => page.split('\n').find((l) => l.trimStart().startsWith(start)) || '';
  class InNewYork extends Date { toLocaleDateString(l, o) { return super.toLocaleDateString(l, { ...o, timeZone: 'America/New_York' }); } }   // the client's clock, whatever this machine's is
  const words = new Function('p', 'e', 'Date', `${line('const dayOf=')}\n${line('const goodUntil=')}\n${line('const proposalMeta=')}\n${line('const until=')}\nreturn [proposalMeta(p).find((x) => /^Good until/.test(x)) || '', until];`);
  const doc = { expires_at: '2026-12-23T07:59:59.000Z', expires_on: '2026-12-22' };
  let said = ['', '']; try { said = words(doc, doc, InNewYork); } catch (e) { said = [String(e?.message || e), '']; }
  ok('3 a client in New York reads the studio’s last day, not the day after', said[0] === 'Good until Dec 22, 2026', JSON.stringify(said));
  ok('3a …on an estimate too', said[1] === 'December 22, 2026', JSON.stringify(said));
  let before = ['', '']; try { before = words({ expires_at: '2026-12-22T20:00:00.000Z' }, { expires_at: '2026-12-22T20:00:00.000Z' }, InNewYork); } catch (e) { before = [String(e?.message || e), '']; }
  ok('3b an answer from before this still names a date', before[0] === 'Good until Dec 22, 2026' && before[1] === 'December 22, 2026', JSON.stringify(before));
}

undo();
console.log(`\nA proposal is good through its last day (sales item 422): ${pass} passed, ${fail} failed`);
if (fail) { for (const n of failed) console.log('FAILED:', n); Deno.exit(1); }
