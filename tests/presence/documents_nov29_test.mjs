// ── Sales item 218 (Nov 29 2026 review): Replaced agreements, and Remind in its own words ──
//   deno run --allow-read --allow-env --allow-net tests/presence/documents_nov29_test.mjs
// An agreement replaced by a newer or a signed one read "Out" on the Documents page with a Remind
// button: one press would have emailed a client a link to sign what they had already signed.
// Remind also re-sent the first email word for word, then was gone for good. Now a sent
// proposal or agreement that is no longer what the deal's one link shows reads Replaced and is
// never reminded (by hand or by the automatic "Still there for you"), and Remind sends its own
// words, with the days left, once and then once more a week later. The page half is in
// tests/e2e/documents-nov29.spec.ts. Every name is made up; the clock is pinned throughout.
Deno.env.set('APPROVAL_SECRET', 'sign-secret-for-tests-0123456789abcdef');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('EMAIL_FROM', 'Example Studio <hello@example.com>');
Deno.env.set('SITE_URL', 'https://app.example.com');
Deno.env.delete('STRIPE_SECRET');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW, daysFrom } from './clock.mjs';
let restoreClock = pinClock();
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), CT = uuid('4'), DEAL = uuid('5'), DEAL2 = uuid('6');
const CON_OLD = uuid('7'), CON_SIGNED = uuid('8'), CON_A = uuid('9'), CON_B = uuid('a'), PROP = uuid('b'), PROP_OLD = uuid('c'), EST = uuid('d');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });
const pg = globalThis.fetch;
const mail = [];
let resendDown = false;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.resend.com') {
    if (resendDown) return new Response(JSON.stringify({ message: 'down' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    mail.push(JSON.parse(String(init.body || '{}')));
    return new Response(JSON.stringify({ id: 'em_' + mail.length }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return pg(url, init);
};
const DL = await import('../../supabase/functions/presence/routes/documents_list.ts');
const DA = await import('../../supabase/functions/presence/crm/deal_activity.ts');
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const SALES = await import('../../supabase/functions/presence/routes/sales.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const ago = (d) => daysFrom(PINNED_NOW, -d), ahead = (d) => daysFrom(PINNED_NOW, d);
const T = (name) => db.tables[name] || [];
const row = (name, id) => T(name).find((x) => x.id === id);
const settle = () => new Promise((s) => setTimeout(s, 20));
const LA = 'America/Los_Angeles';

// ═══ Replaced: what the deal's one link no longer shows ═══
const con = (id, status, made, over = {}) => ({ id, deal_id: DEAL, status, created_at: ago(made), deleted_at: null, ...over });
const prop = (id, status, made, over = {}) => ({ id, deal_id: DEAL, status, created_at: ago(made), deleted_at: null, line_items: [{ label: 'Website', qty: 1, unit_cents: 240000 }], ...over });
eq('218: an agreement out beside a signed one on its deal is replaced, by the signed one', DL.replacedBy('contract', con(CON_OLD, 'sent', 26), [con(CON_OLD, 'sent', 26), con(CON_SIGNED, 'signed', 25)]), 'signed');
eq('218: …and so is one with a newer one out; the newer one is the one their link shows', [
  DL.replacedBy('contract', con(CON_A, 'sent', 6), [con(CON_A, 'sent', 6), con(CON_B, 'sent', 4)]),
  DL.replacedBy('contract', con(CON_B, 'sent', 4), [con(CON_A, 'sent', 6), con(CON_B, 'sent', 4)]),
], ['newer', null]);
eq('218: a newer draft, a newer one taken back, a deleted one or one on another deal replaces nothing', [
  DL.replacedBy('contract', con(CON_A, 'sent', 6), [con(CON_B, 'draft', 1)]),
  DL.replacedBy('contract', con(CON_A, 'sent', 6), [con(CON_B, 'voided', 1)]),
  DL.replacedBy('contract', con(CON_A, 'sent', 6), [con(CON_B, 'signed', 1, { deleted_at: ago(1) })]),
  DL.replacedBy('contract', con(CON_A, 'sent', 6), [con(CON_B, 'signed', 1, { deal_id: DEAL2 })]),
], [null, null, null, null]);
eq('218: a signed agreement, a draft and a taken-back one are never "replaced"', [DL.replacedBy('contract', con(CON_SIGNED, 'signed', 25), [con(CON_OLD, 'sent', 26)]), DL.replacedBy('contract', con(CON_A, 'draft', 6), [con(CON_SIGNED, 'signed', 1)]), DL.replacedBy('contract', con(CON_A, 'voided', 6), [con(CON_SIGNED, 'signed', 1)])], [null, null, null]);
eq('218: a proposal: its own newer version, another one accepted, or a newer one sent or declined', [
  DL.replacedBy('proposal', prop(PROP_OLD, 'sent', 9, { line_items: [{ label: 'Website', qty: 1, unit_cents: 1 }, { __meta__: { superseded_by: PROP } }] }), []),
  DL.replacedBy('proposal', prop(PROP_OLD, 'sent', 9), [prop(PROP, 'accepted', 3)]),
  DL.replacedBy('proposal', prop(PROP_OLD, 'sent', 9), [prop(PROP, 'declined', 3)]),
  DL.replacedBy('proposal', prop(PROP, 'sent', 3), [prop(PROP_OLD, 'sent', 9)]),
  DL.replacedBy('proposal', prop(PROP_OLD, 'sent', 9), [prop(PROP, 'accepted', 3, { line_items: [{ label: 'x', qty: 1, unit_cents: 1 }, { __meta__: { superseded_by: uuid('e') } }] })]),
], ['version', 'accepted', 'newer', null, null]);
eq('218: an estimate has its own link, so only its own newer version replaces it', [DL.replacedBy('estimate', { id: EST, deal_id: DEAL, status: 'sent', created_at: ago(9) }, [{ id: uuid('e'), deal_id: DEAL, status: 'approved', created_at: ago(2) }])], [null]);
eq('218: Replaced is its word on the page', [DL.docState('contract', con(CON_OLD, 'sent', 26), PINNED_NOW, 'signed'), DL.docState('contract', con(CON_OLD, 'sent', 26), PINNED_NOW, null), DL.docState('contract', con(CON_SIGNED, 'signed', 25), PINNED_NOW, 'signed')], ['replaced', 'out', 'signed']);

// ═══ Remind: one, then one more a week later ═══
eq('218: how many reminders went; one from before the count was kept counts as one', [DL.remindCount({}), DL.remindCount({ reminded_at: ago(1) }), DL.remindCount({ reminded_at: ago(1), remind_count: 2 })], [0, 1, 2]);
eq('218: the second may go a week after the first, then none', [
  DL.canRemind('contract', { status: 'sent' }, PINNED_NOW),
  DL.canRemind('contract', { status: 'sent', reminded_at: ago(1), remind_count: 1 }, PINNED_NOW),
  DL.canRemind('contract', { status: 'sent', reminded_at: ago(7), remind_count: 1 }, PINNED_NOW),
  DL.canRemind('contract', { status: 'sent', reminded_at: ago(8) }, PINNED_NOW),
  DL.canRemind('contract', { status: 'sent', reminded_at: ago(30), remind_count: 2 }, PINNED_NOW),
  DL.canRemind('contract', { status: 'sent' }, PINNED_NOW, 'contract', 'signed'),
  DL.canRemind('contract', { status: 'sent' }, PINNED_NOW, 'lost'),
], [true, false, true, true, false, false, false]);
eq('218: when the second may go', [DL.nextRemindAt({ reminded_at: ago(1), remind_count: 1 }), DL.nextRemindAt({}), DL.nextRemindAt({ reminded_at: ago(1), remind_count: 2 })], [ahead(6), null, null]);

// ═══ Remind's own words, on the studio's calendar ═══
{
  const now = Date.parse(PINNED_NOW);   // Sunday Nov 22, 10 am in Burbank
  const c1 = DL.remindCopy('proposal', { title: 'Website', studio: 'Blue Finch Studio', sentAt: ago(3), expiresAt: ahead(12), nth: 1, tz: LA, nowMs: now });
  eq('218: a proposal\'s first reminder says when it went out and how long it\'s good for', [c1.subject, c1.line, c1.label],
    ['A reminder: Website', 'A quick reminder: Blue Finch Studio sent you a proposal on November 19, and it’s still here for you. It’s good for 12 more days, until December 4. Nothing is final until you accept.', 'Review the proposal']);
  const c2 = DL.remindCopy('estimate', { title: 'Logo', studio: 'Blue Finch Studio', sentAt: ago(20), expiresAt: ahead(1), nth: 2, tz: LA, nowMs: now });
  eq('218: the second checks in, in its own words', [c2.subject, c2.line],
    ['Still waiting for you: Logo', 'Just checking in. Blue Finch Studio sent you an estimate on November 2, and it’s still waiting for you. It’s good until tomorrow, November 23. You can approve it, or say not now, on the page. Nothing is charged.']);
  const c3 = DL.remindCopy('contract', { title: '', studio: null, sentAt: ago(4), nth: 1, tz: LA, nowMs: now });
  eq('218: an agreement has no end date, so it names none; with no studio name it says "We"', [c3.subject, c3.line, c3.label],
    ['A reminder: your agreement', 'A quick reminder: We sent you an agreement to sign on November 18, and it’s still here for you. Nothing is final until you sign.', 'Review and sign']);
  // 9 pm in Burbank on Nov 22 is Nov 23 in London: the days are the studio's
  const late = '2026-11-23T05:00:00Z';
  eq('218: the days left are counted on the studio\'s own calendar', [DL.daysUntil(late, now, LA), DL.daysUntil(late, now, 'UTC'), / runs out today\./.test(DL.remindCopy('proposal', { expiresAt: late, nth: 1, tz: LA, nowMs: now }).line)], [0, 1, true]);
}

// ═══ The live case: an agreement replaced on its deal by a signed one ═══
const world = (extra = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }],
    presence_identity: [{ site_id: SITE, business_name: 'Blue Finch Studio' }],
    presence_locations: [{ site_id: SITE, timezone: LA }],
    presence_deals: [
      { id: DEAL, site_id: SITE, title: 'Blue Finch Café website', stage: 'won', contact_id: CT, expected_value_cents: 250000, deleted_at: null },
      { id: DEAL2, site_id: SITE, title: 'Juniper Floral shop', stage: 'contract', contact_id: CT, expected_value_cents: 180000, deleted_at: null },
    ],
    presence_contacts: [{ id: CT, site_id: SITE, name: 'Riley Park', email: 'riley@example.org', company: 'Blue Finch Café' }],
    presence_contracts: [
      { id: CON_OLD, site_id: SITE, deal_id: DEAL, title: 'Service agreement', status: 'sent', sent_at: ago(26), created_at: ago(26), remind_count: 0, deleted_at: null },
      { id: CON_SIGNED, site_id: SITE, deal_id: DEAL, title: 'Service agreement', status: 'signed', sent_at: ago(25), signed_at: ago(25), created_at: ago(25), remind_count: 0, deleted_at: null },
      { id: CON_A, site_id: SITE, deal_id: DEAL2, title: 'Shop agreement', status: 'sent', sent_at: ago(6), created_at: ago(6), remind_count: 0, deleted_at: null },
      { id: CON_B, site_id: SITE, deal_id: DEAL2, title: 'Shop agreement', status: 'sent', sent_at: ago(4), created_at: ago(4), first_viewed_at: ago(3), remind_count: 0, deleted_at: null },
    ],
    presence_proposals: [
      { id: PROP, site_id: SITE, deal_id: DEAL2, title: 'Shop website', line_items: [{ label: 'Shop website', qty: 1, unit_cents: 180000 }], status: 'sent', version: 1, sent_at: ago(5), expires_at: ahead(12), created_at: ago(5), remind_count: 0, deleted_at: null },
    ],
    presence_estimates: [],
    presence_deal_events: [], presence_plan_notices: [], presence_invoices: [],
    ...extra,
  });
  db.fail.add('rpc/rate_hit');
  mail.length = 0;
  resendDown = false;
};
const list = async () => (await res(await DL.handleDocumentsList(req('GET', `/sales/documents?today=${PINNED_NOW.slice(0, 10)}`), site, cors))).body?.data?.items || [];
const remind = async (kind, id) => res(await DL.handleDocumentRemind(req('POST', '/sales/documents/remind', { kind, id }), site, owner, cors));
const by = (items, id) => items.find((x) => x.id === id) || {};

world();
{
  const items = await list();
  // sales item 241: each document the client has opens as they see it (their copy's link); a draft has none
  ok('241: a sent document carries the link to the client’s copy; a draft never sent carries none', items.length > 0 && items.every((x) => x.state === 'draft' ? x.view_url === null : /\/doc\.html\?t=/.test(String(x.view_url || ''))), JSON.stringify(items.map((x) => [x.state, x.view_url])));
  eq('218: on the Documents page the replaced agreement reads Replaced, says why, and offers no Remind', [by(items, CON_OLD).state, by(items, CON_OLD).replaced_by, by(items, CON_OLD).can_remind], ['replaced', 'signed', false]);
  eq('218: …so "still out" counts only what the client can still answer', items.filter((x) => x.state === 'out' || x.state === 'opened').map((x) => x.id).sort(), [CON_B, PROP].sort());
  eq('218: an older agreement with a newer one out reads Replaced too; the newer one keeps its Remind', [by(items, CON_A).state, by(items, CON_A).replaced_by, by(items, CON_A).can_remind, by(items, CON_B).state, by(items, CON_B).can_remind, by(items, CON_B).remind_count, by(items, CON_B).next_remind_at], ['replaced', 'newer', false, 'opened', true, 0, null]);
  const r = await remind('contract', CON_OLD);
  ok('218: Remind on the replaced one is refused, and nothing is sent or marked', r.status === 409 && r.body?.error === 'replaced' && r.body?.replaced_by === 'signed' && /Another agreement on this deal is signed/.test(r.body?.message || '') && mail.length === 0 && !row('presence_contracts', CON_OLD).reminded_at, JSON.stringify(r.body));
  const r2 = await remind('contract', CON_A);
  ok('218: …and on one a newer one replaced', r2.status === 409 && r2.body?.error === 'replaced' && r2.body?.replaced_by === 'newer' && mail.length === 0);
}

world();
{
  let r = await remind('contract', CON_B);
  const m1 = mail[0] || {};
  ok('218: Remind sends a reminder, not the first email again', r.status === 200 && mail.length === 1 && m1.subject === 'A reminder: Shop agreement' && /A quick reminder: Blue Finch Studio sent you an agreement to sign on November 18/.test(m1.html || '') && !/prepared an agreement/.test(m1.html || '') && /Review and sign/.test(m1.html || ''), JSON.stringify([r.body, m1.subject]));
  const t = /sign\.html\?t=([^"&]+)/.exec(m1.html || '')?.[1];
  const tok = t && await SALES.verifySalesToken(decodeURIComponent(t), SALES.linkSecret(), Math.floor(Date.now() / 1000));
  ok('218: …with the deal\'s one link', !!tok && tok.t === 'flow' && tok.id === DEAL2);
  eq('218: it counts one and says when the next may go', [r.body?.data?.remind_count, r.body?.data?.next_remind_at, row('presence_contracts', CON_B).remind_count], [1, ahead(7), 1]);
  ok('218: the deal\'s history says so', T('presence_deal_events').some((e) => e.kind === 'note' && DA.dealChangeLine(e.detail) === 'Reminder sent for the agreement'));
  r = await remind('contract', CON_B);
  ok('218: not again inside the week: refused with the day the next may go, nothing sent', r.status === 409 && r.body?.error === 'too_soon' && r.body?.next_remind_at === ahead(7) && r.body?.message === 'You reminded them on November 22. One more can go from November 29, a week after the first.' && mail.length === 1, JSON.stringify(r.body));
  let items = await list();
  eq('218: the page hears the same', [by(items, CON_B).can_remind, by(items, CON_B).remind_count, by(items, CON_B).next_remind_at], [false, 1, ahead(7)]);

  restoreClock(); restoreClock = pinClock(ahead(7));
  items = await list();
  ok('218: a week on, Remind is back for one more', by(items, CON_B).can_remind === true);
  r = await remind('contract', CON_B);
  const m2 = mail[1] || {};
  ok('218: the second reminder checks in, in its own words', r.status === 200 && mail.length === 2 && m2.subject === 'Still waiting for you: Shop agreement' && /Just checking in\. Blue Finch Studio sent you an agreement to sign on November 18/.test(m2.html || ''), JSON.stringify([r.body, m2.subject]));
  eq('218: two are counted and no third is offered', [r.body?.data?.remind_count, r.body?.data?.next_remind_at, row('presence_contracts', CON_B).remind_count], [2, null, 2]);
  ok('218: the history names the second', T('presence_deal_events').some((e) => e.kind === 'note' && DA.dealChangeLine(e.detail) === 'Second reminder sent for the agreement'));

  restoreClock(); restoreClock = pinClock(ahead(30));
  items = await list();
  r = await remind('contract', CON_B);
  ok('218: never a third, however long it waits', by(items, CON_B).can_remind === false && r.status === 409 && r.body?.error === 'already_reminded' && /twice/.test(r.body?.message || '') && mail.length === 2, JSON.stringify(r.body));
  restoreClock(); restoreClock = pinClock();
}

world();
{
  const r = await remind('proposal', PROP);
  ok('218: a proposal\'s reminder says how long it is still good for', r.status === 200 && /It’s good for 12 more days, until December 4\./.test(mail[0]?.html || '') && mail[0]?.subject === 'A reminder: Shop website', mail[0]?.html?.slice(0, 400));
}

world();
{
  resendDown = true;
  const r = await remind('contract', CON_B);
  ok('218: when the email can\'t go, nothing is used up: the count and the day are put back', r.status === 409 && r.body?.error === 'not_sent' && /couldn’t be sent just now/.test(r.body?.message || '') && row('presence_contracts', CON_B).remind_count === 0 && !row('presence_contracts', CON_B).reminded_at, JSON.stringify([r.body, row('presence_contracts', CON_B)]));
  resendDown = false;
  const again = await remind('contract', CON_B);
  ok('218: …so pressing again sends it', again.status === 200 && mail.length === 1 && row('presence_contracts', CON_B).remind_count === 1);
}

world({ presence_contacts: [{ id: CT, site_id: SITE, name: 'Riley Park', email: '', company: 'Blue Finch Café' }] });
{
  const r = await remind('contract', CON_B);
  ok('218: with no email on the deal nothing is sent and nothing is used up', r.status === 409 && r.body?.error === 'not_sent' && /no email for them/.test(r.body?.message || '') && row('presence_contracts', CON_B).remind_count === 0 && mail.length === 0);
}

world();
{
  const both = await Promise.all([remind('contract', CON_B), remind('contract', CON_B)]);
  ok('218: two presses at once send one reminder', both.filter((x) => x.status === 200).length === 1 && mail.length === 1 && row('presence_contracts', CON_B).remind_count === 1, JSON.stringify(both.map((x) => [x.status, x.body?.error])));
}

// ═══ The automatic "Still there for you" asks first ═══
world({
  presence_contracts: [
    { id: CON_OLD, site_id: SITE, deal_id: DEAL, title: 'Service agreement', status: 'sent', sent_at: ago(5), created_at: ago(5), remind_count: 0, deleted_at: null },
    { id: CON_SIGNED, site_id: SITE, deal_id: DEAL, title: 'Service agreement', status: 'signed', sent_at: ago(4), signed_at: ago(4), created_at: ago(4), remind_count: 0, deleted_at: null },
    { id: CON_A, site_id: SITE, deal_id: DEAL2, title: 'Shop agreement', status: 'sent', sent_at: ago(5), created_at: ago(5), remind_count: 1, reminded_at: ago(2), deleted_at: null },
  ],
  presence_proposals: [
    { id: PROP_OLD, site_id: SITE, deal_id: DEAL2, title: 'Shop website', line_items: [{ label: 'Shop website', qty: 1, unit_cents: 180000 }, { __meta__: { superseded_by: PROP } }], status: 'sent', version: 1, sent_at: ago(5), expires_at: ahead(25), created_at: ago(6), remind_count: 0, deleted_at: null },
    { id: PROP, site_id: SITE, deal_id: DEAL2, title: 'Shop website', line_items: [{ label: 'Shop website', qty: 1, unit_cents: 170000 }], status: 'sent', version: 2, sent_at: ago(4), expires_at: ahead(26), created_at: ago(5), remind_count: 0, deleted_at: null },
  ],
});
{
  await LC.runSalesDocReminders(20);
  await settle();
  const about = mail.map((m) => m.subject);
  ok('218: the automatic reminder skips the agreement a signed one replaced', !T('presence_plan_notices').some((n) => n.period === `remind:${CON_OLD}`), JSON.stringify(T('presence_plan_notices').map((n) => n.period)));
  ok('218: …and the one the studio already reminded by hand', !T('presence_plan_notices').some((n) => n.period === `remind:${CON_A}`));
  ok('218: …and a proposal a newer version replaced', !T('presence_plan_notices').some((n) => n.period === `remind:${PROP_OLD}`));
  ok('218: the current proposal still gets its one reminder', T('presence_plan_notices').some((n) => n.period === `remind:${PROP}`) && about.length === 1 && /^Still there for you/.test(about[0] || ''), JSON.stringify(about));
}

restoreClock();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('Failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
