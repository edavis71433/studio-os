// ── Sales 390: Settings, Automations says what the app does ──
//   deno run --allow-read --allow-env --allow-net tests/presence/automations_truth_390_test.mjs
//
// Each failed before the fix. (a) A deal quiet for more than 30 days was never nudged, and a box set to 30 or more
// never said anything. (b) The nudge said "with no reply" about a client who had said yes. (d) The reminder three days
// after a document goes out had no switch. The database and the mail service are fakes, every name is made up, the
// clock is pinned.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-22T18:00:00Z', { ticking: true });
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-390');
Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const mail = [];
const prev = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const url = String(input?.url || input);
  if (url.startsWith('https://api.resend.com')) { const b = JSON.parse(String(init.body)); mail.push({ to: String([].concat(b.to)[0]), subject: b.subject, html: b.html }); return Promise.resolve(new Response('{"id":"m"}', { status: 200, headers: { 'content-type': 'application/json' } })); }
  return prev(input, init);
};
const P = '../../supabase/functions/presence';
const LC = await import(`${P}/commerce/lifecycle.ts`);
const R = await import(`${P}/routes/auto_reminders.ts`);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c || !note ? '' : ' — ' + String(note).slice(0, 400)}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const ago = (d) => new Date(Date.now() - d * 86400_000).toISOString();
const id = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SITE = id('11111111', 1), SITE_B = id('11111111', 2), CL = id('22222222', 1), CL_B = id('22222222', 2);
const deal = (n, days, x = {}) => ({ id: id('33333333', n), site_id: SITE, title: `Deal ${n}`, stage: 'proposal', contact_id: id('44444444', 1), converted_client_id: null, assigned_to: null, expected_value_cents: 100000, deleted_at: null, updated_at: ago(days), next_step_at: null, retainer: null, created_at: ago(days + 5), ...x });
const doc = (n, d, x = {}) => ({ id: id('55555555', n), site_id: SITE, deal_id: d, title: 'Website', status: 'sent', line_items: [{ label: 'Work', qty: 1, unit_cents: 100000 }], sent_at: ago(5), created_at: ago(6), deleted_at: null, remind_count: 0, reminded_at: null, ...x });
const seed = (tables, days = 3) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CL }, { id: SITE_B, client_id: CL_B }],
    presence_identity: [{ site_id: SITE, business_name: 'North Studio', email: 'owner@north.example' }, { site_id: SITE_B, business_name: 'South Studio', email: 'owner@south.example' }],
    presence_settings: [{ site_id: SITE, deal_nudges: true, deal_nudge_days: days }],
    presence_contacts: [{ id: id('44444444', 1), site_id: SITE, name: 'Pat', email: 'pat@client.example', deleted_at: null }],
    presence_deals: [], presence_deal_tasks: [], presence_proposals: [], presence_contracts: [], presence_estimates: [], presence_invoices: [], presence_plan_notices: [], presence_sales_templates: [], presence_site_members: [], clients: [{ id: CL, email: 'owner@north.example' }, { id: CL_B, email: 'owner@south.example' }],
    ...tables,
  });
  mail.length = 0;
};
const nudges = (state = 'active') => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'deal_followup' && n.period.startsWith('deal:') && n.status === state);
const run = () => quiet(() => LC.runDealFollowups(20));

// (a) however long it has been quiet
seed({ presence_deals: [deal(1, 200), deal(2, 45), deal(3, 1.5)] });
await run();
ok('a deal quiet for 200 days and one for 45 are nudged, one quiet for a day and a half isn’t', nudges().map((n) => n.headline).sort().join() === 'Follow up on Deal 1,Follow up on Deal 2', JSON.stringify(nudges().map((n) => n.headline)));
ok('…in one email that lists both, never one a deal', mail.length === 1 && mail[0].to === 'owner@north.example' && mail[0].subject === '2 deals have gone quiet' && mail[0].html.includes('Deal 1') && mail[0].html.includes(`deal=${id('33333333', 2)}`), JSON.stringify(mail.map((m) => m.subject)));
await run();
ok('…and not again the same week', nudges().length === 2 && mail.length === 1);
seed({ presence_deals: [deal(1, 61), deal(2, 45)] }, 60);
await run();
ok('a box set to 60 days nudges at 61 and not at 45', nudges().length === 1 && nudges()[0].headline === 'Follow up on Deal 1' && mail[0]?.subject === 'Follow up on Deal 1', JSON.stringify(nudges()));
// one line a deal, however many weeks
seed({ presence_deals: [deal(1, 100)], presence_plan_notices: [{ id: id('66666666', 1), client_id: CL, site_id: SITE, kind: 'deal_followup', period: `deal:${id('33333333', 1)}:w1`, status: 'active', headline: 'Follow up on Deal 1' }, { id: id('66666666', 2), client_id: CL, site_id: SITE, kind: 'deal_followup', period: `deal:${id('33333333', 9)}:w1`, status: 'active', headline: 'Follow up on Deal 9' }] });
await run();
ok('this week’s nudge takes the place of last week’s, and only that deal’s', nudges().length === 2 && nudges('dismissed').length === 1 && nudges('dismissed')[0].period.endsWith(':w1') && nudges().some((n) => n.headline === 'Follow up on Deal 9'));

// (b) in the words of the deal's own next step
const D1 = id('33333333', 1);
seed({ presence_deals: [deal(1, 5)], presence_proposals: [doc(1, D1, { status: 'accepted', decided_at: ago(5) })] });
await run();
ok('they said yes: the nudge says to write the agreement, never "no reply"', /They said yes\. Write the agreement\./.test(nudges()[0]?.body) && !/no reply/.test(nudges()[0]?.body) && mail[0].html.includes('They said yes. Write the agreement.'), nudges()[0]?.body);
seed({ presence_deals: [deal(1, 5)], presence_proposals: [doc(1, D1, { status: 'declined', decided_at: ago(5) })] });
await run();
ok('they said Not now: it says so', /They declined the proposal\./.test(nudges()[0]?.body) && !/no reply/.test(nudges()[0]?.body), nudges()[0]?.body);
seed({ presence_deals: [deal(1, 5)], presence_proposals: [doc(1, D1)] });
await run();
ok('still with them: it says so, and that a note can help', /The proposal is with them\./.test(nudges()[0]?.body) && /A short note from you can help\.$/.test(nudges()[0]?.body), nudges()[0]?.body);
seed({ presence_deals: [deal(1, 5)] }); db.fail.add('presence_proposals');
await run(); db.fail.delete('presence_proposals');
ok('its papers can’t be read: the plain sentence, never a guess', nudges()[0]?.body === 'This deal has had no next step for 3 days — a quick follow-up keeps it moving.', nudges()[0]?.body);

// sales item 400: a payment plan's later payment. Two days before its date the studio is told to send it, unless it goes by itself
const day = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10), made = ago(9);
const pay = (n, x = {}) => ({ id: id('99999999', n), site_id: SITE, deal_id: D1, title: `Payment ${n} of 3`, amount_cents: 50000, status: 'open', purpose: 'service', due_date: day(2), created_at: made, created_by: 'owner@north.example', stripe_url: null, first_sent_at: null, link_gen: 0, processing_since: null, payment_for: null, recurring_id: null, send_on_due: false, deleted_at: null, ...x });
const plan = (x) => ({ presence_deals: [deal(1, 5)], presence_invoices: [pay(1, { due_date: day(1), stripe_url: 'https://pay.example.test/1', first_sent_at: ago(9) }), pay(2, x)] });
seed(plan({ send_on_due: true })); await run();
ok('its next payment goes by itself: the nudge never says to send it', nudges().length === 1 && /An invoice is with them\./.test(nudges()[0].body) && !/not sent yet/.test(nudges()[0].body), nudges()[0]?.body);
seed(plan({})); await run();
ok('…and when it waits for the studio’s Send, the nudge does', /is written and not sent yet\./.test(nudges()[0]?.body), nudges()[0]?.body);

// (d) the reminder about a document, and its switch
const site = { id: SITE, client_id: CL }, owner = { kind: 'client', userId: id('77777777', 1), email: 'owner@north.example' };
const call = async (method, body) => { const r = await R.handleAutoReminders(new Request('https://fn.test/functions/v1/presence/sales/auto-reminders', method === 'GET' ? {} : { method, body: JSON.stringify(body) }), site, owner, {}); return { status: r.status, body: await r.json() }; };
const remind = () => quiet(() => LC.runSalesDocReminders(20));
const out = () => ({ presence_deals: [deal(1, 5)], presence_proposals: [doc(1, D1)] });
seed(out());
ok('nobody has touched the switch: it reads on', (await call('GET')).body.data?.documents === true);
await remind();
ok('…and the client gets the one reminder', mail.filter((m) => m.to === 'pat@client.example').length === 1, JSON.stringify(mail));
seed(out());
const off = await call('PUT', { documents: false });
ok('turned off: it saves and reads back off', off.status === 200 && off.body.data.documents === false && (await call('GET')).body.data.documents === false);
await remind();
ok('…and nothing goes to the client', mail.length === 0, JSON.stringify(mail));
await call('PUT', { documents: true }); await remind();
ok('…on again: it goes', mail.length === 1);
seed(out()); db.fail.add('presence_sales_templates');
const down = await call('GET'); await remind();
ok('the switch can’t be read: the page is told, and nothing goes', down.status === 502 && mail.length === 0, JSON.stringify({ s: down.status, mail }));
const noSave = await quiet(() => call('PUT', { documents: false })); db.fail.delete('presence_sales_templates');
ok('…a save that fails says so', noSave.status === 502);
ok('anything but yes or no is refused', (await call('PUT', { documents: 'off' })).status === 422);
// a studio with it off never takes the places of one with it on
const many = Array.from({ length: 30 }, (_, i) => i + 10);
seed({
  presence_deals: [...many.map((n) => deal(n, 5, { site_id: SITE_B })), deal(1, 5)],
  presence_proposals: [...many.map((n) => doc(n, id('33333333', n), { site_id: SITE_B, sent_at: ago(10) })), doc(1, D1)],
  presence_sales_templates: [{ id: id('88888888', 1), site_id: SITE_B, kind: 'proposal', name: '__doc_reminders__', title: '', body: '{"on":false}', deleted_at: null, updated_at: ago(1) }],
});
await remind();
ok('30 older documents of a studio with it off don’t hold back one of a studio with it on', mail.length === 1 && mail[0].to === 'pat@client.example', JSON.stringify(mail.map((m) => m.to)));

restoreClock();
console.log(`\n════ SALES 390 (automations): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
