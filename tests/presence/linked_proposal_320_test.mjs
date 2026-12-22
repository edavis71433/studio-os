// ── Sales item 320 (live check, Dec 7): a link opens the proposal it was sent for ─────────
//   deno run --allow-read --allow-env --allow-net tests/presence/linked_proposal_320_test.mjs
// On a deal that already had an accepted proposal, a new proposal's link opened the old one's
// "The agreement is on its way", so the client never saw the new one: the deal's one link names
// the deal, and its page showed the accepted proposal ahead of everything. A link made for a
// proposal (Send, Copy link, Remind and the automatic reminders) now names it too, and the page,
// the sign check and the Documents list all read it. Made-up names only; the clock is pinned.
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
const OLD = uuid('6'), NEW = uuid('7'), V2 = uuid('8'), GONE = uuid('9'), OTHER = uuid('a'), CON = uuid('b');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') {
    await new Promise((r) => setTimeout(r, 30));   // sales item 336: the mail service takes a moment, so an email a reminder didn't wait for is missing here every time, not 2 runs in 6
    mail.push(JSON.parse(String(init.body || '{}')));
    return new Response(JSON.stringify({ id: 'em_' + mail.length }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return pg(url, init);
};
const LIFE = await import('../../supabase/functions/presence/lib/sales_lifecycle.ts');
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');
const DL = await import('../../supabase/functions/presence/routes/documents_list.ts');
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');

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
const tokOf = (s) => decodeURIComponent(/[?&]t=([^&"]+)/.exec(String(s || ''))?.[1] || '');
const linkOf = async (s) => SALES.verifySalesToken(tokOf(s), secret, now());

// ═══ The rule, pure: which proposal a link opens ═══
const LI = [{ label: 'Website', qty: 1, unit_cents: 240000 }];
const P = (id, status, m = null) => ({ id, status, deleted_at: null, line_items: m ? [...LI, { __meta__: m }] : LI });
const pick = (rows, p) => { const r = LIFE.linkedProposal(rows, p); return [r.proposal?.id ?? null, r.pending]; };
const deal = [P(NEW, 'sent'), P(OLD, 'accepted')];   // newest first, as the deal read gives them
eq('320: the new proposal’s link opens the new proposal, not the older accepted one', pick(deal, NEW), [NEW, false]);
eq('320: a link naming no proposal (sent before this, or for the agreement) reads as before: the accepted one', pick(deal, undefined), [OLD, false]);
eq('320: the accepted one’s own link still opens it', pick(deal, OLD), [OLD, false]);
eq('320: a proposal that isn’t on the deal: the deal’s current one', pick(deal, OTHER), [OLD, false]);
eq('320: revised, the link follows to the newest version', pick([P(V2, 'sent', { revised_from: NEW }), P(NEW, 'sent', { superseded_by: V2 }), P(OLD, 'accepted')], NEW), [V2, false]);
eq('320: …even when the old one’s replaced mark was never written (item 160)', pick([P(V2, 'sent', { revised_from: NEW }), P(NEW, 'sent'), P(OLD, 'accepted')], NEW), [V2, false]);
eq('320: a new version still in draft reads as being updated', pick([P(V2, 'draft', { revised_from: NEW }), P(NEW, 'sent', { superseded_by: V2 }), P(OLD, 'accepted')], NEW), [null, true]);
eq('320: replaced by a version that is gone: being updated, as the deal’s link says', pick([P(NEW, 'sent', { superseded_by: GONE }), P(OLD, 'accepted')], NEW), [null, true]);
eq('320: two versions naming each other never loop', pick([P(V2, 'sent', { superseded_by: NEW }), P(NEW, 'sent', { superseded_by: V2 })], NEW), [null, true]);
eq('320: a proposal a newer one replaced opens the newer one, never the older accepted one', pick([P(V2, 'sent'), P(NEW, 'sent'), P(OLD, 'accepted')], NEW), [V2, false]);
eq('320: withdrawn, its link opens it, closed', pick([P(NEW, 'withdrawn'), P(OLD, 'accepted')], NEW), [NEW, false]);
{
  const g = LIFE.flowSignGate(LIFE.linkedProposal([P(NEW, 'withdrawn'), P(OLD, 'accepted')], NEW));
  ok('320: …and nothing can be signed from its link', g?.error === 'withdrawn' && /withdrew this proposal/.test(g?.message || ''), JSON.stringify(g));
  ok('320: from the new one’s link the agreement waits for its answer', LIFE.flowSignGate(LIFE.linkedProposal(deal, NEW))?.error === 'accept_first');
  ok('320: from the accepted one’s link, or one naming none, it doesn’t, as before', LIFE.flowSignGate(LIFE.linkedProposal(deal, OLD)) === null && LIFE.flowSignGate(LIFE.linkedProposal(deal, undefined)) === null);
}

// ═══ Documents: a proposal sent after an accepted one is out, not Replaced ═══
{
  const dated = (id, status, made) => ({ id, deal_id: DEAL, status, created_at: ago(made), deleted_at: null, line_items: LI });
  eq('320: a proposal sent after the accepted one is still out on Documents', DL.replacedBy('proposal', dated(NEW, 'sent', 4), [dated(OLD, 'accepted', 12)]), null);
  eq('320: one sent before a proposal that was accepted still reads Replaced (218)', DL.replacedBy('proposal', dated(OLD, 'sent', 12), [dated(NEW, 'accepted', 4)]), 'accepted');
}

// ═══ The link itself ═══
{
  const t = await SALES.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600, p: NEW }, secret);
  eq('320: a flow link carries the proposal it was sent for', (await SALES.verifySalesToken(t, secret, now()))?.p, NEW);
  ok('320: a proposal id that isn’t one is refused', (await SALES.verifySalesToken(await SALES.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600, p: 'nope' }, secret), secret, now())) === null);
  ok('320: …and so is one riding any other kind of link', (await SALES.verifySalesToken(await SALES.signSalesToken({ t: 'proposal', id: NEW, site_id: SITE, exp: now() + 3600, p: NEW }, secret), secret, now())) === null);
  eq('320: flowLink names the proposal when given one, and only then', [(await linkOf(await SALES.flowLink(SITE, DEAL, NEW)))?.p, (await linkOf(await SALES.flowLink(SITE, DEAL)))?.p ?? 'none'], [NEW, 'none']);
}

// ═══ The live case: Proposal Tester, an accepted website proposal, then a care plan sent ═══
const CARE = [{ label: 'Set-up, test', qty: 1, unit_cents: 100 }, { __meta__: { recurring: { label: 'Website care, test', cents: 100, every: 'month' } } }];
const world = (over = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }],
    presence_identity: [{ site_id: SITE, business_name: 'Brightline Studio', email: 'hello@brightline.example' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Tester Co website', stage: 'contract', contact_id: CT, expected_value_cents: 240000, deleted_at: null }],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Sam Lee', email: 'sam@example.org', company: 'Tester Co' }],
    presence_proposals: [
      { id: OLD, site_id: SITE, deal_id: DEAL, title: 'A new website for Tester Co', line_items: LI, subtotal_cents: 240000, currency: 'usd', terms: '', status: 'accepted', version: 1, sent_at: ago(12), decided_at: ago(10), expires_at: ahead(18), first_viewed_at: ago(11), created_at: ago(12), remind_count: 0, deleted_at: null },
      { id: NEW, site_id: SITE, deal_id: DEAL, title: 'Website care, test', line_items: CARE, subtotal_cents: 100, currency: 'usd', terms: '', status: 'sent', version: 1, sent_at: ago(4), expires_at: ahead(26), first_viewed_at: null, created_at: ago(4), remind_count: 0, deleted_at: null },
    ],
    presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, title: 'Service agreement', body: 'Terms.', content_hash: 'h1', status: 'draft', created_at: ago(9), deleted_at: null }],
    presence_invoices: [], presence_deal_events: [], presence_plan_notices: [], presence_estimates: [], presence_sign_evidence: [],
    ...over,
  });
  mail.length = 0;
};
const view = async (token) => res(await SALES.handleSalesPublicView(req('GET', '/x'), token, cors));
const plain = () => SALES.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600 }, secret);

world();
{
  const s = await res(await SALES.handleSalesProposalSend(req('POST', `/sales/proposals/${NEW}/send`), site, owner, NEW, cors));
  const v = await view(tokOf(s.body?.url));
  ok('320: Copy link on the new proposal opens the new proposal', s.status === 200 && s.body?.already_sent === true && v.status === 200 && v.body?.data?.proposal?.id === NEW && v.body?.data?.proposal?.status === 'sent', JSON.stringify({ url: s.body?.url, shown: v.body?.data?.proposal?.id }));
  ok('320: …with nothing of the agreement to read until they answer it', v.body?.data?.contract === null && v.body?.data?.contract_pending === false);   // sales item 371: the draft here is the first job's, so the extra's page doesn't say its agreement is on its way
  ok('320: …and the client opening it marks it opened', !!row('presence_proposals', NEW).first_viewed_at);
  const old = await view(await plain());
  ok('320: a link sent before this opens what it always did: the accepted one, the agreement on its way', old.body?.data?.proposal?.id === OLD && old.body?.data?.contract_pending === true, JSON.stringify(old.body?.data?.proposal?.id));
  const d = await res(await SALES.handleSalesProposalDecide(req('POST', `/sales/proposals/${NEW}/decide`, { token: tokOf(s.body?.url), decision: 'accepted', name: 'Sam Lee' }), NEW, cors));
  ok('320: the client accepts the new proposal from its link; the first stays accepted', d.status === 200 && row('presence_proposals', NEW).status === 'accepted' && row('presence_proposals', OLD).status === 'accepted', JSON.stringify(d.body));
  // PR 679 (sales 234 part two): accepting sets the deal's value and keeps the old one on the record;
  // sales item 331: with the first year of its plan, $1 set-up and 12 months of $1 a month, $13;
  // sales item 371: added to the $2,400 already agreed in the first proposal, which it never replaces: $2,413
  const ev = T('presence_deal_events').find((e) => e.kind === 'proposal_decided' && e.detail?.proposal_id === NEW);
  ok('320: …the deal keeps its stage; its value adds the new proposal to the one already agreed, the old value kept', row('presence_deals', DEAL).stage === 'contract' && row('presence_deals', DEAL).expected_value_cents === 241300 && ev?.detail?.value_was_cents === 240000 && ev?.detail?.value_backfilled_cents === 241300 && ev?.detail?.value_first_year?.cents === 100 && ev?.detail?.value_first_year?.every === 'month', JSON.stringify({ value: row('presence_deals', DEAL).expected_value_cents, detail: ev?.detail }));
}

world({ presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, title: 'Service agreement', body: 'Terms.', content_hash: 'h1', status: 'sent', sent_at: ago(8), created_at: ago(9), deleted_at: null }] });
{
  const signAs = async (token) => res(await SALES.handleSalesContractSign(req('POST', `/sales/contracts/${CON}/sign`, { token, name: 'Sam Lee', email: 'sam@example.org', presented_hash: 'h1', agree: true }), CON, cors));
  const fresh = await res(await SALES.handleSalesProposalSend(req('POST', `/sales/proposals/${NEW}/send`), site, owner, NEW, cors));
  const viaNew = await signAs(tokOf(fresh.body?.url));
  ok('320: the sign check reads the same proposal as the page: from the new one’s link, accept it first', viaNew.status === 409 && viaNew.body?.error === 'accept_first', JSON.stringify(viaNew.body));
  const viaOld = await signAs(await plain());
  ok('320: …while the agreement’s own link, naming no proposal, isn’t held by it', viaOld.body?.error !== 'accept_first', JSON.stringify(viaOld.body));
}

world({ presence_proposals: [
  { id: OLD, site_id: SITE, deal_id: DEAL, title: 'A new website for Tester Co', line_items: LI, subtotal_cents: 240000, currency: 'usd', terms: '', status: 'accepted', version: 1, sent_at: ago(12), decided_at: ago(10), expires_at: ahead(18), first_viewed_at: ago(11), created_at: ago(12), deleted_at: null },
  { id: NEW, site_id: SITE, deal_id: DEAL, title: 'Website care, test', line_items: CARE, subtotal_cents: 100, currency: 'usd', terms: '', status: 'withdrawn', version: 1, sent_at: ago(4), expires_at: ahead(26), first_viewed_at: null, created_at: ago(4), deleted_at: null },
] });
{
  const v = await view(await SALES.signSalesToken({ t: 'flow', id: DEAL, site_id: SITE, exp: now() + 3600, p: NEW }, secret));
  ok('320: a withdrawn proposal’s link shows it closed, and whom to ask', v.body?.data?.proposal?.id === NEW && v.body?.data?.proposal?.status === 'withdrawn' && v.body?.data?.proposal?.studio_email === 'hello@brightline.example', JSON.stringify(v.body?.data?.proposal && { id: v.body.data.proposal.id, status: v.body.data.proposal.status, em: v.body.data.proposal.studio_email }));
  ok('320: …and opening it marks nothing opened', !row('presence_proposals', NEW).first_viewed_at && !T('presence_deal_events').some((e) => e.kind === 'doc_opened'));
}

// ═══ Remind and the automatic reminders open it too ═══
world();
{
  const r = await res(await DL.handleDocumentRemind(req('POST', '/sales/documents/remind', { kind: 'proposal', id: NEW }), site, owner, cors));
  const tok = await linkOf(mail[0]?.html);
  ok('320: Remind on the new proposal goes: the older accepted one replaces nothing', r.status === 200 && mail.length === 1, JSON.stringify(r.body));
  ok('320: …and its link opens the new proposal', tok?.p === NEW && (await view(tokOf(mail[0]?.html))).body?.data?.proposal?.id === NEW, JSON.stringify(tok));
}
world();
{
  await LC.runSalesDocReminders(20);   // it waits for its own email (sales item 350), so the test doesn't guess how long
  const m = mail.find((x) => /^Still there for you/.test(x.subject || ''));
  ok('320: the automatic reminder goes for the new proposal, and its link opens it', !!m && (await linkOf(m.html))?.p === NEW, JSON.stringify(mail.map((x) => x.subject)));
}
world({
  presence_settings: [{ site_id: SITE, auto_ack_enquiries: false, invoice_reminders: false, invoice_remind_after_days: 2, deal_nudges: false, deal_nudge_days: 3, review_requests: false, review_request_after_days: 3,
    auto_ack_message: '', enquiry_followups: false, enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, enquiry_followup_1_message: '', enquiry_followup_2_message: '', invoice_overdue_repeat: false, quote_expiry_reminders: true }],
});
row('presence_proposals', NEW).expires_at = ahead(5);
row('presence_proposals', NEW).sent_at = ago(1);
row('presence_proposals', NEW).created_at = ago(1);
{
  await LC.runSalesDocReminders(20);   // it waits for its own email (sales item 350), so the test doesn't guess how long
  const m = mail.find((x) => /^Good until /.test(x.subject || ''));
  ok('320: the week-before-it-runs-out note opens the proposal running out', !!m && (await linkOf(m.html))?.p === NEW, JSON.stringify(mail.map((x) => x.subject)));
}

// ═══ Sales item 330 (Dec 12 live check): after accepting a new proposal, the page goes on to what it needs ═══
// Withdraw test: an agreement signed Dec 6 for the earlier work, with its deposit, then a care plan accepted. The page
// went straight to that old signed agreement, with Pay as the next step.
const OLDDEP = uuid('c'), CON2 = uuid('d');
const signedWorld = (over = {}) => world({
  presence_contracts: [{ id: CON, site_id: SITE, deal_id: DEAL, title: 'Service agreement', body: 'Terms.', content_hash: 'h1', status: 'signed', signed_at: ago(8), signer_name: 'Sam Lee', signer_email: 'sam@example.org', created_at: ago(9), deleted_at: null }],
  presence_invoices: [{ id: OLDDEP, site_id: SITE, deal_id: DEAL, title: 'Deposit', amount_cents: 120000, currency: 'usd', purpose: 'deposit', status: 'open', stripe_url: 'https://pay.example.test/old', processing_since: null, paid_at: null, created_at: ago(9), deleted_at: null }],
  ...over,
});
signedWorld();
{
  const s = await res(await SALES.handleSalesProposalSend(req('POST', `/sales/proposals/${NEW}/send`), site, owner, NEW, cors));
  const t = tokOf(s.body?.url);
  const before = (await view(t)).body?.data || {};
  ok('330: before they answer, the new proposal shows with no agreement of its own yet: the old signed one no longer reads as its Sign, done', before.proposal?.id === NEW && before.proposal?.status === 'sent' && before.contract === null && before.deposit === null, JSON.stringify({ c: before.contract, dep: before.deposit }));
  const d = await res(await SALES.handleSalesProposalDecide(req('POST', `/sales/proposals/${NEW}/decide`, { token: t, decision: 'accepted', name: 'Sam Lee' }), NEW, cors));
  const after = (await view(t)).body?.data || {};
  ok('330: after the accept the page goes on to the new proposal’s own agreement, on its way: not the old signed one, and no Pay', d.status === 200 && after.proposal?.id === NEW && after.proposal?.status === 'accepted' && after.contract === null && after.contract_withdrawn === false && after.deposit === null, JSON.stringify({ c: after.contract, dep: after.deposit }));
  const plainV = (await view(await plain())).body?.data || {};
  ok('330: …and so does the deal’s link naming no proposal, which shows the newest accepted one', plainV.proposal?.id === NEW && plainV.contract === null && plainV.deposit === null, JSON.stringify({ p: plainV.proposal?.id, c: plainV.contract?.id }));
  T('presence_contracts').push({ id: CON2, site_id: SITE, deal_id: DEAL, title: 'Care agreement', body: 'Care terms.', content_hash: 'h2', status: 'draft', signed_at: null, created_at: ago(0), deleted_at: null });
  const drafted = (await view(t)).body?.data || {};
  ok('330: with its agreement drafted, the page says it is being prepared', drafted.contract === null && drafted.contract_pending === true);
  row('presence_contracts', CON2).status = 'sent';
  const out = (await view(t)).body?.data || {};
  ok('330: once sent, that new agreement is the one to sign, from either link', out.contract?.id === CON2 && out.contract?.status === 'sent' && !out.contract?.locked && (await view(await plain())).body?.data?.contract?.id === CON2, JSON.stringify(out.contract));
  const signIt = await res(await SALES.handleSalesContractSign(req('POST', `/sales/contracts/${CON2}/sign`, { token: t, signer_name: 'Sam Lee', signer_email: 'sam@example.org', presented_hash: 'h2' }), CON2, cors));
  ok('330: …and it signs from the new proposal’s link', signIt.status === 200 && row('presence_contracts', CON2).status === 'signed', JSON.stringify(signIt.body));
}
signedWorld({ presence_deals: [{ id: DEAL, site_id: SITE, title: 'Tester Co website', stage: 'lost', contact_id: CT, expected_value_cents: 240000, deleted_at: null }] });
row('presence_proposals', NEW).status = 'accepted';
row('presence_proposals', NEW).decided_at = ago(2);
row('presence_proposals', NEW).sent_at = ago(4);
{
  const v = (await view(await plain())).body?.data || {};
  ok('330: a deal closed as Not a fit still shows the agreement they signed (sales item 182)', v.contract?.id === CON && v.contract?.status === 'signed' && !v.closed, JSON.stringify({ closed: v.closed, c: v.contract?.id }));
}
signedWorld({ presence_proposals: [
  { id: OLD, site_id: SITE, deal_id: DEAL, title: 'A new website for Tester Co', line_items: LI, subtotal_cents: 240000, currency: 'usd', terms: '', status: 'accepted', version: 1, sent_at: ago(12), decided_at: ago(10), expires_at: ahead(18), first_viewed_at: ago(11), created_at: ago(12), deleted_at: null },
] });
{
  const v = (await view(await plain())).body?.data || {};
  ok('330: the one proposal its agreement was signed for still goes on to Pay, as before', v.proposal?.id === OLD && v.contract?.id === CON && v.contract?.status === 'signed' && v.deposit?.url === 'https://pay.example.test/old', JSON.stringify({ c: v.contract?.id, dep: v.deposit }));
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
