// ── Six small places where a question that got no answer was taken for one (sales item 475) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/small_unheard_475_test.mjs
//
//   1  Remind now: "a reminder already went to them today" only when one did
//   2  a domain that runs out: the client is told although their record couldn't be read the first time, and the studio's copy is true
//   4  the day a bill went out, when it couldn't be saved then: reminders count from the day in the deal's history
//   5  taking an agreement back, and closing a deal: the open deposit is asked about, or nothing has changed
//   6  the hand-over pack: "Emailed" only once the email has gone
//   7  the studio's own emails (support that waits, a plan that renews, an agreement that ends): its address couldn't be read, so
//      the line was written and the email never went
// Each runs with nothing wrong first, and then again and again with one other request going wrong in turn, and with one question
// that nobody answers at all. The database, the email service, Stripe and the domain register are stand-ins; every name is made up.
import { at, calm, deal, everyWay, events, fault, inv, invoice, iso, lines, mail, mailAnswers, me, person, press, quiet, req, rows, sentOn, settings, siteOf, studio, tally } from './lost_answers_world.mjs';
const { ok, done } = tally();
const P = '../../supabase/functions/presence';
const LC = await import(`${P}/commerce/lifecycle.ts`), S = await import(`${P}/routes/sales.ts`);
const { handleInvoiceRemindNow } = await import(`${P}/routes/invoice_changes.ts`), { handleHandoverPack } = await import(`${P}/routes/handover_pack.ts`);
const MIN = 60_000, H = 60 * MIN, DAY = 24 * H, T = Date.parse('2027-01-20T18:05:00Z');   // Wednesday Jan 20, 10:05 in the morning in Burbank
const once = (x) => (x.bad.length ? x.bad : '');

// ═══ 1. Remind now ═══
{
  const seed = () => studio((x) => ({ presence_settings: [settings(x, { invoice_reminders: true })], presence_invoices: [invoice(x, { due_date: '2027-01-30', ...sentOn(iso(T - 5 * DAY)) })] }), T);
  const said = [], remind = async (x) => { const r = await press(() => handleInvoiceRemindNow(req({}), siteOf(x), me(x), x.INV, {})); said.push([r.status, r.body?.error || '', mail.length]); };
  const all = await everyWay({ seed: () => { said.length = 0; return seed(); }, steps: [[T, remind], [T + 4 * MIN, remind], [T + 8 * MIN, remind]], check: () => {
    const wrong = said.find(([, e, n]) => e === 'already_today' && !n);
    return wrong ? 'it says that one went today, and none did' : mail.length === 1 ? '' : `${mail.length} emails: ${JSON.stringify(said)}`;
  } });
  ok(`1 Remind now, pressed until it goes: one email, and never "already today" without one (${all.tried} tries)`, !once(all), all.bad);
}

// ═══ 2. a domain that runs out ═══
const real = globalThis.fetch; let ends = '';
globalThis.fetch = (url, init) => { const u = new URL(typeof url === 'string' ? url : url.url);
  if (u.hostname === 'rdap.org') return Promise.resolve(new Response(JSON.stringify({ ldhName: 'bakery.example', events: [{ eventAction: 'expiration', eventDate: ends }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Name Shop']]] }] }), { status: 200, headers: { 'content-type': 'application/json' } }));
  return real(url, init); };
{
  const WS = '5a5a5a5a-0000-4000-8000-000000000001', CID = '5b5b5b5b-0000-4000-8000-000000000001', TO = 'nora@bakery.example';
  const seed = (email = TO) => () => { ends = iso(T + 6 * DAY); return studio((x) => ({
    presence_sites: [{ id: x.SITE, client_id: x.CLIENT, status: 'live', edition: 'presence', custom_domain: null, domain_checked_at: iso(T) }, { id: WS, client_id: CID, status: 'live', edition: 'monitor', custom_domain: 'bakery.example', netlify_site_id: null, cert_pending_since: null, forward_checks: null, domain_checked_at: iso(T - 2 * DAY) }],
    clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, contact_id: null, deleted_at: null }, { id: CID, name: 'Nora Vale', email: null, contact_email: null, contact_id: null, deleted_at: null }],
    presence_contacts: [{ ...person(x), name: 'Nora Vale', email: email || '', client_id: CID }],
    presence_identity: [{ site_id: x.SITE, business_name: 'Pine Studio', email: 'hello@studio.example' }, { site_id: WS, business_name: 'Harbor Bakery', email: '' }],
    presence_service_links: [{ id: x.DOC, agency_site_id: x.SITE, customer_client_id: CID, customer_site_id: WS, project_id: null, status: 'active', created_at: '2026-06-01T00:00:00+00:00' }],
    presence_monitor_connections: [], presence_plan_notices: [],
  }), T); };
  const round = () => quiet(() => LC.runDomainWatch(10));
  const theirs = () => mail.filter((m) => m.to === TO), ours = () => mail.filter((m) => m.to === 'hello@studio.example');
  seed()(); await round();
  ok('2 nothing wrong: they get the warning, and the studio reads that they did', theirs().length === 1 && ours().length === 1 && /sent the same reminder/.test(ours()[0].html), mail.map((m) => [m.to, m.subject]));
  await round(); at(T + 15 * MIN); await round();
  ok('2 …and it isn’t said again', mail.length === 2, mail.length);
  for (const [what, has] of [['their record', '/clients?id='], ['their person', 'presence_contacts?client_id'], ['whose studio it is', 'presence_service_links?customer_site_id']]) {
    seed()(); fault({ has, times: 99 }); if (what === 'whose studio it is') fault({ has: 'presence_agency_clients?site_id', times: 99 });
    await round(); const then = [mail.length, lines(/^exp:/).length]; calm(); at(T + 15 * MIN); await round(); await round();
    ok(`2 ${what} can’t be read: nothing is marked as said, and the next round warns them and tells the studio the truth`, !then[0] && !then[1] && theirs().length === 1 && ours().length === 1 && /sent the same reminder/.test(ours()[0].html), [then, mail.map((m) => [m.to, m.html.slice(-200)])]);
  }
  seed('')(); await round();
  ok('2 somebody with no email anywhere: the studio reads that, as before', mail.length === 1 && /no email on their record/.test(ours()[0].html), mail.map((m) => m.to));
}

// ═══ 4. the day it went out ═══
{
  const run = () => quiet(() => LC.runInvoiceReminders(20));
  // made 40 days ago and sent today, with no due date: its first reminder goes a week after it went, not today
  const seed = () => studio((x) => ({ presence_settings: [settings(x, { invoice_reminders: true })], presence_invoices: [invoice(x)] }), T);
  const send = (x) => press(() => S.handleSalesInvoiceSend(req({}), siteOf(x), me(x), x.INV, {}));
  let x = seed(); fault({ method: 'PATCH', has: 'first_sent_at=is.null', times: 9 }); const sent = await send(x); calm();
  const day = inv(x).first_sent_at; at(T + H); await run();
  ok('4 its day couldn’t be saved: it went, the next round has the day from the deal’s history, and asks nothing yet', sent.status === 200 && !day && mail.length === 1 && inv(x).first_sent_at === iso(T), [sent.status, day, mail.map((m) => m.subject), inv(x).first_sent_at]);
  at(T + 7 * DAY + H); await run(); await run();
  ok('4 …and the first reminder goes a week after that day, once', mail.length === 2, mail.map((m) => [iso(m.at), m.subject]));
  const all = await everyWay({ seed, steps: [[T, send], [T + H, run], [T + 2 * H, run], [T + 26 * H, run]], only: /PATCH .*presence_invoices|POST .*presence_deal_events/, check: () => (mail.length <= 1 ? '' : `a reminder went the day after: ${mail.map((m) => m.subject)}`) });
  ok(`4 whichever save goes wrong as it is sent, no reminder follows on its heels (${all.tried} tries)`, !once(all), all.bad);
  // nobody can say: it waits, and the job says so
  const undated = () => studio((y) => ({ presence_settings: [settings(y, { invoice_reminders: true })], presence_invoices: [invoice(y, { stripe_url: 'https://pay.example/five', stripe_payment_link_id: 'plink_five' })], presence_deal_events: [{ id: y.DOC, site_id: y.SITE, deal_id: y.DEAL, kind: 'invoice_sent', detail: { invoice_id: y.INV }, created_at: iso(T - 2 * DAY) }] }), T);
  x = undated(); fault({ has: 'kind=eq.invoice_sent', times: 99 }); const held = await run(); calm(); const then = mail.length; await run();
  ok('4 the history can’t be read: nothing goes, the job says that it waits, and once it can be the day is right', held.failures === 1 && !then && !mail.length && inv(x).first_sent_at === iso(T - 2 * DAY), [held, then, inv(x).first_sent_at]);
  // one whose link the studio made and sent some other way isn't in the history: it counts from the day it was made, as before
  x = undated(); rows('presence_deal_events').length = 0; await run();
  ok('4 one that isn’t in the history is reminded about as before', mail.length === 1 && !inv(x).first_sent_at, [mail.length, inv(x).first_sent_at]);
}

// ═══ 5. the open deposit ═══
{
  const doc = (x) => ({ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Agreement', body: 'x', status: 'sent', version: 1, sent_at: iso(T - 2 * DAY), signed_at: null, deleted_at: null, created_at: iso(T - 2 * DAY), updated_at: iso(T - 2 * DAY) });
  const seed = () => studio((x) => ({ presence_deals: [deal(x, { stage: 'contract' })], presence_contracts: [doc(x)], presence_invoices: [invoice(x, { purpose: 'deposit', title: 'Deposit', ...sentOn(iso(T - 2 * DAY)) })] }), T);
  const said = [];
  for (const [what, go, isDone, asks] of [
    ['taking the agreement back', (x) => S.handleSalesContractWithdraw(siteOf(x), me(x), x.DOC, {}), () => rows('presence_contracts')[0].status === 'voided', (b, x) => b?.open_deposit?.id === x.INV],
    ['closing the deal as Not a fit', (x) => S.handleSalesDealStage(req({ to: 'lost', reason: 'Too small' }), siteOf(x), me(x), x.DEAL, {}), () => rows('presence_deals')[0].stage === 'lost', (b, x) => b?.open_deposit?.id === x.INV && b?.open_money?.invoices?.[0]?.id === x.INV],
  ]) {
    const act = async (x) => { const r = await press(() => go(x)); said.push([r, isDone(), asks(r.body, x)]); };
    const all = await everyWay({ seed: () => { said.length = 0; return seed(); }, steps: [[T, act]], ways: ['refused', 'never'], check: () => { const [r, is, asked] = said[0]; return is && r.status === 200 && !asked ? 'it is done, and the open deposit isn’t asked about' : ''; } });
    ok(`5 ${what}: it asks about the open deposit whenever it is done (${all.tried} tries)`, !once(all), all.bad);
    const x = seed(); said.length = 0; fault({ has: 'presence_invoices?deal_id', times: 9 }); await act(x); calm(); const [no] = said; await act(x); const [, yes] = said;
    ok(`5 ${what}, and what is open can’t be read: nothing changed, it says so, and the next press does it all`, no[0].status === 502 && /nothing changed/.test(no[0].body.message) && !no[1] && yes[0].status === 200 && yes[1] && yes[2], [no[0], yes[0]]);
  }
  // a closed deal's papers come back although the first try got no answer
  for (const how of ['refused', 'never', 'lost', 'late']) {
    const x = seed(); fault({ method: 'PATCH', has: 'presence_contracts', how }); const r = await press(() => S.handleSalesDealStage(req({ to: 'lost' }), siteOf(x), me(x), x.DEAL, {}));
    ok(`5 closing the deal while taking the agreement back is ${how}: it is taken back, and counted once`, rows('presence_contracts')[0].status === 'voided' && r.body?.withdrawn?.agreements === 1, [r.body?.withdrawn, rows('presence_contracts')[0].status]);
  }
}

// ═══ 6. the hand-over pack ═══
{
  const NAME = '__handover_pack__', WS = '5a5a5a5a-0000-4000-8000-000000000002', CID = '5b5b5b5b-0000-4000-8000-000000000002', TO = 'nora@bakery.example';
  const seed = (own = null) => () => studio((x) => ({
    presence_sites: [{ id: x.SITE, client_id: x.CLIENT, status: 'live', edition: 'presence', custom_domain: null }, { id: WS, client_id: CID, status: 'live', edition: 'presence', custom_domain: 'bakery.example' }],
    clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, contact_id: null, deleted_at: null }, { id: CID, name: 'Nora Vale', email: TO, contact_email: null, contact_id: null, deleted_at: null }],
    presence_service_links: [{ id: x.DOC, agency_site_id: x.SITE, customer_client_id: CID, customer_site_id: WS, project_id: null, status: 'active', created_at: '2026-06-01T00:00:00+00:00' }],
    presence_identity: [{ site_id: x.SITE, business_name: 'Pine Studio', email: 'hello@studio.example' }], presence_monitor_connections: [],
    presence_sales_templates: own ? [{ id: x.REC, site_id: WS, kind: 'proposal', name: NAME, title: '', body: JSON.stringify(own), deleted_at: null, created_by: 'studio', created_at: iso(T - 30 * DAY), updated_at: iso(T - 30 * DAY) }] : [],
  }), T);
  const kept = () => { const r = rows('presence_sales_templates').find((q) => q.name === NAME); return r ? JSON.parse(r.body) : null; };
  const theirs = () => mail.filter((m) => m.to === TO).length;
  const said = [], send = async (x) => { const r = await press(() => handleHandoverPack(req({}, 'POST', 'https://fn.test/functions/v1/presence/handover/notify'), { ...rows('presence_sites').find((q) => q.id === WS) }, { ...me(x), scope: { agency_id: x.DOC } }, {})); said.push([r.status, r.body?.error || '', theirs()]); return r; };
  seed()(); await send(rows('presence_sites')[0] && { WHERE: CID, CLIENT: CID, DOC: CID });
  ok('6 nothing wrong: it goes, and is written down as sent', theirs() === 1 && kept().sent_at === iso(T) && kept().sent_to === TO, [said, kept()]);
  const again = await send({ WHERE: CID, CLIENT: CID, DOC: CID });
  ok('6 …and a second press at once sends nothing', again.status === 409 && theirs() === 1, again);
  // whatever goes wrong: "sent" only when an email went; pressed again after three minutes it is out
  const all = await everyWay({ seed: () => { said.length = 0; return seed()(); }, steps: [[T, send], [T + 3 * MIN, async (x) => { if (!kept()?.sent_at) await send(x); }]], check: () => {
    if (kept()?.sent_at && !theirs()) return 'it reads as sent, and nothing went';
    if (said[0][0] === 422) return 'it says there is no email on file';
    if (mail.some((m) => !/Pine Studio/.test(m.html))) return 'it went, and not in the studio’s name';
    return theirs() >= 1 && kept()?.sent_at ? '' : `it never went: ${JSON.stringify([said, kept()])}`;
  } });
  ok(`6 one question or save goes wrong: it reads as sent only when it went, and the next press gets it out (${all.tried} tries)`, !once(all), all.bad);
  // the studio's page about itself can't be read: the email isn't held back for it (builder item 972), and takes the name on its account
  { seed()(); fault({ has: 'presence_identity', how: 'refused', times: 9 }); const nameless = await send({ WHERE: CID, CLIENT: CID, DOC: CID }); calm(); ok('6 the studio’s page about itself can’t be read: it goes all the same, with the name on its account', nameless.status === 200 && theirs() === 1 && /Sent by Pine Studio/.test(mail.at(-1).html), nameless); }
  { seed()(); fault({ has: 'presence_service_links', how: 'refused', times: 9 }); const lost = await send({ WHERE: CID, CLIENT: CID, DOC: CID }); calm(); ok('6 whose client this is can’t be read: it doesn’t go, and says so', lost.status === 502 && theirs() === 0 && !kept()?.sent_at, [lost, kept()]); }
  // the email service is down, and so is the note that takes the mark back
  seed()(); mailAnswers({ status: 500 }); fault({ method: 'PATCH', has: 'presence_sales_templates', times: 9 }); const x = { WHERE: CID, CLIENT: CID, DOC: CID }; const down = await send(x); const mark = kept(); mailAnswers(null); calm(); at(T + 3 * MIN); const up = await send(x);
  ok('6 the email service is down, and the mark can’t be taken back: it never reads as sent, and the next press sends it', down.status === 502 && !mark?.sent_at && up.status === 200 && theirs() === 1, [down, mark, up]);
  seed({ sent_at: iso(T - 30 * DAY), sent_to: TO, by: 'owner@studio.example' })(); mailAnswers({ status: 500 }); await send(x); mailAnswers(null);
  ok('6 one that went a month ago still reads so, when sending it again fails', kept().sent_at === iso(T - 30 * DAY), kept());
}

// ═══ 7. the studio's own emails ═══
{
  const END = '2027-02-10', TO = 'hello@studio.example';
  for (const [what, tables, job] of [
    ['a support request that waits', (x) => ({ presence_support_requests: [{ id: x.DOC, site_id: x.SITE, subject: 'The form is broken', status: 'open', priority: 'normal', assigned_to: null, deleted_at: null, created_at: iso(T - 5 * DAY), updated_at: iso(T - 5 * DAY) }] }), () => LC.runSupportAging(20)],
    ['a plan that renews', (x) => ({ presence_publishes: [], presence_entitlements: [{ client_id: x.CLIENT, product: 'presence', plan: 'presence', status: 'active', term: 'annual', cancel_at_period_end: false, canceled_at: null, grace_until: null, trial_ends_at: null, deletion_requested_at: null, current_period_end: `${END}T18:00:00+00:00` }] }), () => LC.runRenewalReminders(50)],
    ['an agreement that ends', (x) => ({ presence_contracts: [{ id: x.DOC, site_id: x.SITE, deal_id: x.DEAL, title: 'Care plan', body: 'x', status: 'signed', version: 1, deleted_at: null, terms_snapshot: { term_end: END }, created_at: iso(T - 300 * DAY), signed_at: iso(T - 300 * DAY) }] }), () => LC.runAgreementRenewalReminders(50)],
  ]) {
    const seed = () => studio(tables, T), run = () => quiet(job), ours = () => mail.filter((m) => m.to === TO).length;
    seed(); const r = await run(); await run(); at(T + H); await run();
    ok(`7 ${what}, nothing wrong: one email to the studio`, ours() === 1 && lines(/./).length === 1 && !r.failures, [r, mail.map((m) => m.subject)]);
    seed(); fault({ has: 'presence_identity?', times: 99 }); const held = await run(), then = [ours(), lines(/./).length]; calm(); at(T + 15 * MIN); await run(); await run();
    ok(`7 ${what}, and the studio’s address can’t be read: the job says that it waits, and the email goes a quarter of an hour later, once`, held.failures === 1 && !then[0] && !then[1] && ours() === 1, [held, then, ours()]);
    const all = await everyWay({ seed, steps: [[T, run], [T + 15 * MIN, run], [T + 30 * MIN, run]], ways: ['refused', 'never'], only: /^GET|^POST \S*presence_plan_notices/, check: () => (ours() === 1 && lines(/./).length === 1 ? '' : `${ours()} emails and ${lines(/./).length} lines`) });
    ok(`7 ${what}, one question or its line goes wrong: one email and one line by the next round (${all.tried} tries)`, !once(all), all.bad);
  }
  // closed, opened again and gone quiet within the same week: it is another wait, so it is told again. The weeks here begin on Thursdays
  const THU = T + DAY, aging = () => quiet(() => LC.runSupportAging(20));
  studio((x) => ({ presence_support_requests: [{ id: x.DOC, site_id: x.SITE, subject: 'The form is broken', status: 'open', priority: 'normal', assigned_to: null, deleted_at: null, created_at: iso(T - 5 * DAY), updated_at: iso(T - 5 * DAY) }] }), THU);
  await aging(); const first = mail.length;
  for (const l of rows('presence_plan_notices')) l.status = 'dismissed';   // what closing one does (clearNoticePrefix)
  Object.assign(rows('presence_support_requests')[0], { updated_at: iso(THU + H) });
  at(THU + 3 * DAY); await aging(); at(THU + 3 * DAY + H); await aging();
  ok('7 a support request closed and opened again in the same week: the studio is emailed again, once', first === 1 && mail.length === 2, [first, mail.length]);
  at(THU + 7 * DAY); await aging(); const { renderableNotices } = await import(`${P}/lib/inbox_feed.ts`), shown = renderableNotices(lines(/^support:/, 'active'), null).keep;
  ok('7 …and when it still waits the week after, that is one more email and one line in the bell', mail.length === 3 && shown.length === 1, [mail.length, shown]);
}
done();
