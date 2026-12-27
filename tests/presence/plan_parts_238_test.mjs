// ── Sales item 238: a payment plan's later parts send themselves, never twice and never skipped ──
//   deno run --allow-read --allow-env --allow-net tests/presence/plan_parts_238_test.mjs
//
// A plan's later parts are made unsent (signing a proposal paid in parts, or a plan set up on the
// deal). With the plan's switch on, each dated part goes by itself 3 days before its date, in the
// studio's morning, once. Proved here with the clock moved ahead across a plan's dates: each part
// goes on its day and only once; a run that comes days late sends every part that is due, oldest
// first, and skips none; two runs at once, or the studio's own Send, never make a second email; a
// part that can't go waits and says why; nothing goes on a closed deal; the studio is never told
// to send a part that goes by itself. Before APPLY-0452 nothing goes by itself.
// Stripe, the sending service and the database are stand-ins. Every name and number is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

// The invoices table refuses a many-row insert whose rows don't all have the same keys, as PostgREST
// does (PGRST102): live on Dec 7 a deal's plan with only its later parts carrying send_on_due was
// refused that way, and the retry without the column dropped the switch from every part.
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']], email_outbox: [['id']] }, strict: { presence_invoices: { sameKeys: true } } });
Deno.env.set('STRIPE_SECRET', 'sk_test_fake_plan');
Deno.env.set('RESEND_KEY', 're_test_key');
Deno.env.set('RESEND_API_URL', 'https://resend.test/emails');
Deno.env.set('SITE_URL', 'https://app.example');
Deno.env.set('APPROVAL_SECRET', 'approval-secret-plan');
Deno.env.delete('AGENCY_SITE_ID');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const jres = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const world = { mail: [], links: [], refuseColumn: false, slowLink: 0, refuseInsert: 0, invoicePosts: [] };
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'resend.test') { const b = JSON.parse(String(init.body)); world.mail.push({ to: String(b.to), subject: String(b.subject), html: String(b.html) }); return jres(200, { id: `em_${world.mail.length}` }); }
  if (u.hostname === 'api.stripe.com') {
    const path = u.pathname.replace('/v1/', '');
    if (method === 'POST' && path === 'prices') return jres(200, { id: 'price_x' });
    if (method === 'POST' && path === 'payment_links') {
      // Stripe answers a repeat of the same idempotency key with the same link
      const key = new Headers(init.headers).get('Idempotency-Key') || `k${world.links.length}`;
      if (world.slowLink) await new Promise((r) => setTimeout(r, world.slowLink));
      let l = world.links.find((x) => x.key === key);
      if (!l) { l = { key, id: `plink_${world.links.length + 1}`, url: `https://pay.example/l${world.links.length + 1}` }; world.links.push(l); }
      return jres(200, { id: l.id, url: l.url });
    }
    return jres(200, { object: 'list', data: [] });
  }
  if (u.pathname === '/rest/v1/rpc/rate_hit') return jres(200, true);
  if (method === 'POST' && u.pathname.endsWith('/presence_invoices')) {
    world.invoicePosts.push(JSON.parse(String(init.body)));
    // a refusal that isn't a missing column (a check the rows break, say)
    if (world.refuseInsert > 0) { world.refuseInsert--; return jres(400, { code: '23514', message: 'new row for relation "presence_invoices" violates check constraint "presence_invoices_amount_check"' }); }
  }
  // a database before APPLY-0452: no send_on_due column
  if (world.refuseColumn && u.pathname.endsWith('/presence_invoices') && (decodeURIComponent(u.search).includes('send_on_due') || String(init.body || '').includes('send_on_due'))) return jres(400, { code: '42703', message: 'column presence_invoices.send_on_due does not exist' });
  return pg(url, init);
};

let restore = pinClock('2026-11-20T18:00:00Z');
const moveTo = (iso) => { restore(); restore = pinClock(iso); };
const P = '../../supabase/functions/presence';
const LC = await import(`${P}/commerce/lifecycle.ts`);
const S = await import(`${P}/routes/sales.ts`);
const C = await import(`${P}/routes/invoice_changes.ts`);
const IL = await import(`${P}/routes/invoices_list.ts`);
const PS = await import(`${P}/lib/proposal_schedule.ts`);
const IC = await import(`${P}/lib/invoice_changes.ts`);

const uuid = (c, n = 0) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, c)}`;
const SITE = uuid('a'), CLIENT = uuid('b'), DEAL = uuid('c'), CONTACT = uuid('d');
const PART = (n) => uuid('e', n);
const site = { id: SITE, client_id: CLIENT, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: uuid('f'), email: 'owner@studio.example', tenantId: null, role: 'owner', jwt: 'jwt', requestId: 't' };
// Burbank's morning: 10 am Pacific is 18:00 UTC in winter
const morning = (ymd) => `${ymd}T18:00:00Z`;
const nowMs = () => Date.now();
const part = (n, due, over = {}) => ({ id: PART(n), site_id: SITE, deal_id: DEAL, customer_client_id: null, number: 30 + n, title: `Part ${n} of 4`, description: `Part ${n} of 4 — Website build`, amount_cents: 50000, currency: 'usd', purpose: 'service', status: 'open', due_date: due, stripe_url: null, stripe_payment_link_id: null, first_sent_at: null, link_gen: 0, processing_since: null, payment_for: null, send_on_due: true, lines: null, paid_at: null, paid_method: '', deleted_at: null, created_at: '2026-11-02T18:00:00Z', updated_at: '2026-11-02T18:00:00Z', ...over });
function seed(o = {}) {
  db.reset({
    presence_sites: [{ id: SITE, client_id: CLIENT }],
    presence_deals: [{ id: DEAL, site_id: SITE, title: 'Website build', stage: o.stage || 'won', contact_id: CONTACT, expected_value_cents: 200000, converted_client_id: null, deleted_at: null, created_at: '2026-10-01T00:00:00Z' }],
    presence_contacts: [{ id: CONTACT, site_id: SITE, name: 'Jordan Ellis', email: o.noEmail ? '' : 'jordan@client.example', phone: '', company: 'Maple & Rye', deleted_at: null }],
    presence_identity: [{ site_id: SITE, business_name: 'Test Studio', email: 'owner@studio.example' }],
    presence_locations: [{ site_id: SITE, timezone: 'America/Los_Angeles' }],
    presence_settings: [], presence_invoices: o.invoices || [], presence_deal_events: [], presence_plan_notices: [],
    presence_proposals: o.proposals || [], presence_contracts: [], email_outbox: [], suppressed_emails: [], presence_media: [], clients: [],
  });
  Object.assign(world, { mail: [], links: [], refuseColumn: false, slowLink: 0, refuseInsert: 0, invoicePosts: [] });
}
const inv = (n) => db.tables.presence_invoices.find((x) => x.id === PART(n));
const mailsFor = (n) => world.mail.filter((m) => m.subject.startsWith(`Part ${n} of 4`));
const sentEvents = () => db.tables.presence_deal_events.filter((e) => e.kind === 'invoice_sent');
const run = async () => await quiet(() => LC.runInvoiceReminders(20, nowMs()));
const plan = () => [part(2, '2026-12-01'), part(3, '2026-12-15'), part(4, '2027-01-05')];

// ═══ the rules ═══
{
  const n = PS.normalizeSchedule([{ pct: 25, when: 'sign', auto: true }, { pct: 25, when: 'date', date: '2026-12-01', auto: true }, { pct: 25, when: 'days', days: 30, auto: true }, { pct: 25, when: 'done', auto: true }]);
  ok('238: "by itself" stays only on a dated part (a date, or days after signing)', n.ok && n.parts[0].auto === undefined && n.parts[1].auto === true && n.parts[2].auto === true && n.parts[3].auto === undefined, JSON.stringify(n));
  const st = PS.stagesAfterSigning(n.parts, 200000, '2026-11-02');
  ok('238: signing makes those parts set to go by themselves, the undated one waiting for Send', st.length === 3 && st[0].send_on_due === true && st[0].due_date === '2026-12-01' && st[1].send_on_due === true && st[1].due_date === '2026-12-02' && st[2].send_on_due === undefined, JSON.stringify(st));
  ok('238: a part goes by itself from 3 days before its date, on the studio’s day', !LC.planPartDue(part(2, '2026-12-01'), '2026-11-27') && LC.planPartDue(part(2, '2026-12-01'), '2026-11-28') && LC.planPartDue(part(2, '2026-12-01'), '2026-12-09'));
  ok('238: never one that went out, one not set to, an undated one or a part payment', !LC.planPartDue(part(2, '2026-12-01', { stripe_url: 'https://pay.example/x' }), '2026-11-30') && !LC.planPartDue(part(2, '2026-12-01', { first_sent_at: '2026-11-20T00:00:00Z' }), '2026-11-30') && !LC.planPartDue(part(2, '2026-12-01', { send_on_due: false }), '2026-11-30') && !LC.planPartDue(part(2, null), '2026-11-30') && !LC.planPartDue(part(2, '2026-12-01', { payment_for: PART(1) }), '2026-11-30') && !LC.planPartDue(part(2, '2026-12-01', { link_gen: 1 }), '2026-11-30'));
}

// ═══ the clock moved ahead across a plan: each part on its day, once ═══
{
  seed({ invoices: plan() });
  moveTo(morning('2026-11-20')); await run();
  ok('238: weeks before, nothing goes', world.mail.length === 0 && !inv(2).stripe_url);
  moveTo('2026-11-28T13:00:00Z'); await run();   // 5 am in Burbank on Nov 28
  ok('238: on its day but before the studio’s morning, it waits', world.mail.length === 0 && !inv(2).stripe_url);
  moveTo(morning('2026-11-28')); await run();
  ok('238: 3 days before Dec 1, in the morning, part 2 goes by itself with its own pay link', mailsFor(2).length === 1 && mailsFor(2)[0].to === 'jordan@client.example' && !!inv(2).stripe_url && mailsFor(2)[0].html.includes(inv(2).stripe_url) && !!inv(2).first_sent_at, JSON.stringify(world.mail.map((m) => m.subject)));
  ok('238: …the deal’s history says it was sent, by itself', sentEvents().length === 1 && sentEvents()[0].detail.invoice_id === PART(2) && sentEvents()[0].detail.by_itself === true);
  ok('238: …and parts 3 and 4 wait for their days', mailsFor(3).length === 0 && mailsFor(4).length === 0 && !inv(3).stripe_url && !inv(4).stripe_url);
  moveTo('2026-11-28T22:00:00Z'); await run(); await run();
  ok('238: later that day, two more runs send nothing more (never twice)', world.mail.length === 1 && sentEvents().length === 1);
  moveTo(morning('2026-12-12')); await run();
  ok('238: Dec 12, part 3 goes, once', mailsFor(3).length === 1 && world.mail.length === 2);
  moveTo(morning('2027-01-02')); await run();
  ok('238: Jan 2, part 4 goes, once', mailsFor(4).length === 1 && world.mail.length === 3);
  moveTo(morning('2027-02-01')); await run();
  ok('238: a month on, every part went exactly once and none twice', [2, 3, 4].every((n) => mailsFor(n).length === 1) && world.mail.length === 3 && sentEvents().length === 3 && world.links.length === 3);
}

// ═══ a run that comes days late skips nothing ═══
{
  seed({ invoices: plan() });
  moveTo(morning('2027-01-10')); await run();   // the scheduled job missed weeks
  ok('238: a run weeks late sends every part that is due, none skipped', [2, 3, 4].every((n) => mailsFor(n).length === 1) && world.mail.length === 3, JSON.stringify(world.mail.map((m) => m.subject)));
  ok('238: …oldest date first', world.mail.map((m) => m.subject.slice(0, 11)).join(',') === 'Part 2 of 4,Part 3 of 4,Part 4 of 4');
  await run();
  ok('238: …and the next run sends none of them again', world.mail.length === 3);
  // a past date and a cap: 20 a run, the rest on the next one, still once each
  seed({ invoices: Array.from({ length: 5 }, (_, k) => part(k + 2, '2026-12-01')) });
  moveTo(morning('2026-12-20'));
  await quiet(() => LC.runPlanPartsByThemselves(nowMs(), 2));
  ok('238: with a cap of two a run, two go', world.mail.length === 2);
  await quiet(() => LC.runPlanPartsByThemselves(nowMs(), 2)); await quiet(() => LC.runPlanPartsByThemselves(nowMs(), 2)); await quiet(() => LC.runPlanPartsByThemselves(nowMs(), 2));
  ok('238: …and the rest on the next runs, each once', world.mail.length === 5 && new Set(world.mail.map((m) => m.subject)).size === 5);
}

// ═══ two runs at once, or the studio's own Send: one email ═══
{
  seed({ invoices: [part(2, '2026-12-01')] });
  moveTo(morning('2026-11-28'));
  world.slowLink = 20;   // both runs ask Stripe before either writes the link
  await quiet(() => Promise.all([LC.runPlanPartsByThemselves(nowMs()), LC.runPlanPartsByThemselves(nowMs())]));
  ok('238: two runs at once send it once (the pay link is the claim)', mailsFor(2).length === 1 && sentEvents().length === 1 && world.links.length === 1, JSON.stringify({ mail: world.mail.length, links: world.links.length }));
  seed({ invoices: [part(2, '2026-12-01')] });
  moveTo(morning('2026-11-26'));
  const r = await quiet(() => S.handleSalesInvoiceSend(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), site, owner, PART(2), {}));
  ok('238: the studio sends it by hand before its day', r.status === 200 && mailsFor(2).length === 1);
  moveTo(morning('2026-11-28')); await run();
  ok('238: …so on its day it does not go again', mailsFor(2).length === 1);
  // sales item 423: Send is pressed in the very second the job sends it, and a save whose answer never comes
  const press = () => S.handleSalesInvoiceSend(new Request('https://fn.test/x', { method: 'POST', body: '{}' }), site, owner, PART(2), {}).then(async (x) => ({ status: x.status, body: await x.json() }));
  for (const [who, pressFirst] of [['the job first', false], ['the press first', true]]) {
    seed({ invoices: [part(2, '2026-12-01')] }); moveTo(morning('2026-11-28')); world.slowLink = 5;
    const two = await quiet(() => Promise.all(pressFirst ? [press(), LC.runPlanPartsByThemselves(nowMs())] : [LC.runPlanPartsByThemselves(nowMs()), press()])), said = two[pressFirst ? 0 : 1];
    ok(`423: Send pressed in the second it goes by itself (${who}): one email, one line, and the press is answered`, mailsFor(2).length === 1 && sentEvents().length === 1 && !!inv(2).first_sent_at && said.status === 200 && (said.body.emailed === true || said.body.double_tap === true), JSON.stringify([world.mail.length, sentEvents().length, said]));
    await run(); await run();
    ok('423: …and nothing more after that', mailsFor(2).length === 1 && sentEvents().length === 1);
  }
  const savesLink = (u, i) => i?.method === 'PATCH' && String(u).includes('/presence_invoices') && !!JSON.parse(String(i.body || '{}')).stripe_url;
  for (const [what, says] of [['no answer comes', 0], ['the answer says it failed', 504]]) {
    seed({ invoices: [part(2, '2026-12-01')] }); moveTo(morning('2026-11-28'));
    const was = globalThis.fetch; let n = 0;
    globalThis.fetch = async (u, i = {}) => { const r = await was(u, i); if (savesLink(u, i) && !n++) { if (says) return jres(says, { message: 'upstream timed out' }); throw new TypeError('connection reset'); } return r; };
    await run(); globalThis.fetch = was;
    ok(`423: its link is saved and ${what}: it goes all the same, once`, mailsFor(2).length === 1 && sentEvents().length === 1 && !!inv(2).first_sent_at, JSON.stringify([world.mail.length, inv(2)]));
    await run();
    ok('423: …and the next run sends nothing more', mailsFor(2).length === 1);
  }
}

// ═══ what doesn't go ═══
{
  seed({ invoices: [part(2, '2026-12-01', { send_on_due: false })] });
  moveTo(morning('2026-11-28')); await run();
  const ask = db.tables.presence_plan_notices.find((n) => n.period === LC.draftNudgePeriod(PART(2), '2026-12-01'));
  ok('238: a part not set to go by itself waits, and the studio is told to send it, as before', world.mail.length === 0 && !!ask && /^Send your invoice: .+, written but not sent yet, due Dec 1$/.test(ask.headline), ask && ask.headline);
  seed({ invoices: [part(2, '2026-12-01')] });
  moveTo(morning('2026-11-28')); await run();
  ok('238: the studio is never told to send a part that goes by itself', !db.tables.presence_plan_notices.some((n) => /:draft:/.test(n.period)));
  seed({ invoices: [part(2, '2026-12-01')], stage: 'lost' });
  moveTo(morning('2026-11-28')); await run();
  ok('238: nothing goes on a deal closed as Not a fit', world.mail.length === 0 && !inv(2).stripe_url);
  seed({ invoices: [part(2, '2026-12-01')] });
  db.tables.presence_deals[0].deleted_at = '2026-11-25T00:00:00Z';
  await run();
  ok('238: nothing goes on a deleted deal', world.mail.length === 0 && !inv(2).stripe_url);
  seed({ invoices: [part(2, '2026-12-01', { status: 'void' })] });
  await run();
  ok('238: nor a voided part', world.mail.length === 0);
  // no email on the contact: it waits, says why once, and goes once the email is there
  seed({ invoices: [part(2, '2026-12-01')], noEmail: true });
  moveTo(morning('2026-11-28')); await run(); await run();
  const stuck = db.tables.presence_plan_notices.filter((n) => n.period === LC.planPartStuckPeriod(PART(2)));
  ok('238: no email on the contact: nothing goes, no link is made, and the studio is told once why', world.mail.length === 0 && !inv(2).stripe_url && stuck.length === 1 && /couldn’t go by itself/.test(stuck[0].headline) && /no email on the deal’s contact/.test(stuck[0].body), JSON.stringify(stuck));
  db.tables.presence_contacts[0].email = 'jordan@client.example';
  moveTo(morning('2026-11-29')); await run();
  ok('238: once the email is there it goes, and the line comes down', mailsFor(2).length === 1 && db.tables.presence_plan_notices.find((n) => n.period === LC.planPartStuckPeriod(PART(2))).status !== 'active');
  // before APPLY-0452: nothing goes by itself, and the studio is told to send it as before (the rows have no such column)
  const { send_on_due: _none, ...old } = part(2, '2026-12-01');
  seed({ invoices: [old] });
  world.refuseColumn = true;
  moveTo(morning('2026-11-28')); await run();
  ok('238: before APPLY-0452 nothing goes by itself, and the studio is asked as before', world.mail.length === 0 && db.tables.presence_plan_notices.some((n) => n.period === LC.draftNudgePeriod(PART(2), '2026-12-01')));
}

// ═══ the plans make their parts set to go by themselves ═══
{
  // signing a proposal paid in parts, with the switch on
  const schedule = [{ pct: 50, when: 'sign' }, { pct: 25, when: 'days', days: 30, auto: true }, { pct: 25, when: 'done' }];
  seed({ proposals: [{ id: uuid('9'), site_id: SITE, deal_id: DEAL, status: 'accepted', line_items: [{ label: 'Website', qty: 1, unit_cents: 200000 }, { __meta__: { schedule } }], subtotal_cents: 200000, decided_at: '2026-11-01T00:00:00Z', deleted_at: null }],
    invoices: [{ id: PART(1), site_id: SITE, deal_id: DEAL, title: 'Part 1 of 3', purpose: 'deposit', amount_cents: 100000, status: 'paid', deleted_at: null }] });
  const made = await quiet(() => S.mintLaterParts(SITE, DEAL, '2026-11-02'));
  const p2 = db.tables.presence_invoices.find((x) => x.title === 'Part 2 of 3'), p3 = db.tables.presence_invoices.find((x) => /^Part 3 of 3/.test(x.title));
  ok('238: signing makes the dated part set to go by itself, the "when it’s done" part waiting for Send', made === 2 && p2?.send_on_due === true && p2.due_date === '2026-12-02' && p3 && p3.send_on_due === false, JSON.stringify({ made, p2, p3 }));
  ok('238: …in one insert whose rows all have the same keys, so the database takes it whole', world.invoicePosts.length === 1 && new Set(world.invoicePosts[0].map((r) => Object.keys(r).sort().join())).size === 1, JSON.stringify(world.invoicePosts.map((b) => b.map((r) => r.send_on_due))));
  // the same before APPLY-0452: the parts are still made, waiting for Send
  seed({ proposals: db.tables.presence_proposals, invoices: [{ id: PART(1), site_id: SITE, deal_id: DEAL, title: 'Part 1 of 3', purpose: 'deposit', amount_cents: 100000, status: 'paid', deleted_at: null }] });
  world.refuseColumn = true;
  const made2 = await quiet(() => S.mintLaterParts(SITE, DEAL, '2026-11-02'));
  ok('238: before APPLY-0452 signing still makes the parts, as before', made2 === 2 && db.tables.presence_invoices.filter((x) => /^Part [23] of 3/.test(x.title)).every((x) => !('send_on_due' in x)));
  // the deal's own payment plan, "send each later payment by itself"
  seed();
  const r = await quiet(() => S.handleSalesSchedule(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ total_cents: 150000, stages: [{ label: 'Payment 1 of 3', amount_cents: 50000, due_date: null }, { label: 'Payment 2 of 3', amount_cents: 50000, due_date: '2026-12-20' }, { label: 'Payment 3 of 3', amount_cents: 50000, due_date: '2027-01-20' }], send_on_date: true }) }), site, owner, DEAL, {}));
  const rows = db.tables.presence_invoices;
  ok('238: a deal’s payment plan with the switch on: the later dated payments go by themselves, the first goes now', r.status === 201 && rows.length === 3 && rows.find((x) => x.title === 'Payment 1 of 3').send_on_due === false && rows.find((x) => x.title === 'Payment 2 of 3').send_on_due === true && rows.find((x) => x.title === 'Payment 3 of 3').send_on_due === true, JSON.stringify({ status: r.status, rows: rows.map((x) => [x.title, x.send_on_due]), posts: world.invoicePosts.length }));
  ok('238: …written once, every row with the same keys, nothing retried without the switch', world.invoicePosts.length === 1 && world.invoicePosts[0].every((x) => typeof x.send_on_due === 'boolean'), JSON.stringify(world.invoicePosts.map((b) => b.map((x) => x.send_on_due))));
  const view = (await r.json()).data.stages;
  ok('238: …and the plan it answers says so, part by part', view.map((x) => x.send_on_due).join() === 'false,true,true', JSON.stringify(view));
}

// ═══ Dec 7 live check: the plan's rows share their keys, and only a missing column drops the switch ═══
{
  const stages = [{ label: 'Payment 1 of 2', amount_cents: 60000, due_date: null }, { label: 'Payment 2 of 2', amount_cents: 60000, due_date: '2026-12-28' }];
  const plan = (body) => quiet(() => S.handleSalesSchedule(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ total_cents: 120000, stages, send_first: false, ...body }) }), site, owner, DEAL, {}));
  // the stand-in database answers a plan whose rows differ in their keys as PostgREST does
  seed();
  const mixed = await pg('https://db.test/rest/v1/presence_invoices', { method: 'POST', headers: { apikey: 'svc-key', Authorization: 'Bearer svc-key', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify([{ site_id: SITE, title: 'A', amount_cents: 1 }, { site_id: SITE, title: 'B', amount_cents: 1, send_on_due: true }]) });
  const said = await mixed.json();
  ok('238: the database refuses a many-row insert whose rows don’t share their keys (PGRST102), writing none', mixed.status === 400 && said.code === 'PGRST102' && said.message === 'All object keys must match' && db.tables.presence_invoices.length === 0, JSON.stringify(said));
  // …but one that names its columns is taken, as PostgREST takes it (Contacts' import sends its rows that way)
  const named = await pg('https://db.test/rest/v1/presence_invoices?columns=site_id,title,amount_cents,send_on_due', { method: 'POST', headers: { apikey: 'svc-key', Authorization: 'Bearer svc-key', 'Content-Type': 'application/json', Prefer: 'return=representation,missing=default' }, body: JSON.stringify([{ site_id: SITE, title: 'A', amount_cents: 1 }, { site_id: SITE, title: 'B', amount_cents: 1, send_on_due: true }]) });
  ok('238: …while one that names its columns (?columns=) is taken, as PostgREST takes it', named.status === 201 && db.tables.presence_invoices.length === 2, String(named.status));
  // the switch off: every part waits for Send, and the rows still share their keys
  seed();
  let r = await plan({});
  ok('238: a plan with the switch off is written whole, every part waiting for Send', r.status === 201 && db.tables.presence_invoices.length === 2 && db.tables.presence_invoices.every((x) => x.send_on_due === false) && world.invoicePosts.length === 1, JSON.stringify(db.tables.presence_invoices.map((x) => x.send_on_due)));
  // before APPLY-0452 the column is missing: only that refusal writes the plan without it, as before
  seed();
  world.refuseColumn = true;
  r = await plan({ send_on_date: true });
  ok('238: before APPLY-0452 the plan is still written, waiting for Send (the one refusal that drops the switch)', r.status === 201 && db.tables.presence_invoices.length === 2 && db.tables.presence_invoices.every((x) => !('send_on_due' in x)) && world.invoicePosts.length === 2 && world.invoicePosts[1].every((x) => !('send_on_due' in x)), JSON.stringify({ status: r.status, posts: world.invoicePosts.length }));
  // any other refusal: nothing is written without the switch; the plan isn't saved and the studio is told
  seed();
  world.refuseInsert = 1;
  r = await plan({ send_on_date: true });
  ok('238: any other refusal never retries without the switch: nothing saved, and the studio is told to try again', r.status === 502 && db.tables.presence_invoices.length === 0 && world.invoicePosts.length === 1 && world.invoicePosts[0][1].send_on_due === true, JSON.stringify({ status: r.status, posts: world.invoicePosts.map((b) => b.map((x) => x.send_on_due)) }));
  // and then the same plan, tried again, keeps it
  r = await plan({ send_on_date: true });
  ok('238: …tried again, the plan keeps its switch: the later payment goes by itself', r.status === 201 && db.tables.presence_invoices.find((x) => x.title === 'Payment 2 of 2')?.send_on_due === true && db.tables.presence_invoices.find((x) => x.title === 'Payment 1 of 2')?.send_on_due === false);
}

// ═══ Change turns it on or off; the Invoices list shows it ═══
{
  seed({ invoices: [part(2, '2026-12-01', { send_on_due: false }), part(3, null, { send_on_due: false }), part(4, '2027-01-05', { send_on_due: false, stripe_url: 'https://pay.example/sent', first_sent_at: '2026-11-03T00:00:00Z' })] });
  const edit = async (n, b) => { const r = await quiet(() => C.handleInvoiceEdit(new Request(`https://fn.test/sales/invoices/${PART(n)}?today=2026-11-20`, { method: 'PATCH', body: JSON.stringify(b) }), site, owner, PART(n), {})); return { status: r.status, body: await r.json() }; };
  let r = await edit(2, { send_on_due: true });
  ok('238: Change sets an unsent dated part to go by itself, and the history says so', r.status === 200 && inv(2).send_on_due === true && db.tables.presence_deal_events.some((e) => e.kind === 'invoice_changed' && (e.detail.words || []).includes('set to go by itself a few days before its date')), JSON.stringify(r.body));
  r = await edit(3, { send_on_due: true });
  ok('238: …not one with no date', r.status === 422 && /due date first/.test(r.body.message));
  r = await edit(4, { send_on_due: true });
  ok('238: …nor one that already went out', r.status === 409);
  r = await edit(2, { send_on_due: false });
  ok('238: …and turns it off again', r.status === 200 && inv(2).send_on_due === false);
  ok('238: a price each alone is no change to it (the check)', IC.validateInvoiceEdit({ send_on_due: false }, part(2, '2026-12-01', { send_on_due: false }), 0, '2026-11-20').changes.length === 0);
  inv(2).send_on_due = true;
  const list = await (await IL.handleSalesInvoicesList(new Request('https://fn.test/sales/invoices?today=2026-11-20'), site, {})).json();
  ok('238: the Invoices list says which parts go by themselves', list.data.items.find((x) => x.id === PART(2)).send_on_due === true && list.data.items.find((x) => x.id === PART(3)).send_on_due === false);
}

// ═══ Sales item 322 (Dec 7 live check, #0011): a Change to a draft nobody sent is no send ═══
// Changing a never-sent draft's amount raised its link count; the 15-minute cycle's link net then made it
// a live pay link, it read as due, and its next Change offered to email the corrected copy.
{
  const edit = async (n, b) => { const r = await quiet(() => C.handleInvoiceEdit(new Request(`https://fn.test/sales/invoices/${PART(n)}?today=2026-11-20`, { method: 'PATCH', body: JSON.stringify(b) }), site, owner, PART(n), {})); return { status: r.status, body: await r.json() }; };
  moveTo(morning('2026-11-20'));
  seed({ invoices: [part(2, '2026-12-10', { send_on_due: false })] });
  let r = await edit(2, { amount_cents: 70000 });
  ok('322: a Change to a draft nobody sent changes the amount and nothing else: no link, its count unraised', r.status === 200 && inv(2).amount_cents === 70000 && !inv(2).stripe_url && Number(inv(2).link_gen || 0) === 0 && !inv(2).first_sent_at, JSON.stringify(inv(2)));
  await run();
  ok('322: …so the reminder sweep makes it no pay link and emails nobody', world.links.length === 0 && !inv(2).stripe_url && world.mail.length === 0, JSON.stringify({ links: world.links.length, mail: world.mail.length }));
  const listed = (await (await IL.handleSalesInvoicesList(new Request('https://fn.test/sales/invoices?today=2026-11-20'), site, {})).json()).data.items.find((x) => x.id === PART(2));
  ok('322: …and the Invoices list still says it was never sent', listed?.not_sent === true && listed.went_out === false && listed.has_link === false, JSON.stringify(listed));
  // a draft an earlier Change had already counted up (link_gen 1, never sent): the net leaves it alone too
  seed({ invoices: [part(2, '2026-12-10', { send_on_due: false, link_gen: 1 })] });
  await run();
  ok('322: the sweep makes no link for a draft an earlier Change counted up, either', world.links.length === 0 && !inv(2).stripe_url, JSON.stringify(inv(2)));
  // one that went out: a fresh link under a new count, and the corrected copy goes to them
  seed({ invoices: [part(2, '2026-12-10', { send_on_due: false, stripe_url: 'https://pay.example/old', first_sent_at: '2026-11-10T18:00:00Z' })] });
  r = await edit(2, { amount_cents: 70000 });
  ok('322: one that went out still gets a fresh link under a new count, and the corrected copy', r.status === 200 && Number(inv(2).link_gen) === 1 && !!inv(2).stripe_url && inv(2).stripe_url !== 'https://pay.example/old' && r.body.resent === true, JSON.stringify({ gen: inv(2).link_gen, url: inv(2).stripe_url, resent: r.body.resent }));
  // with 238: a part set to go by itself, its amount changed before its day, still goes by itself, once
  seed({ invoices: [part(2, '2026-12-03')] });
  await edit(2, { amount_cents: 70000 });
  moveTo(morning('2026-11-30'));
  await quiet(() => LC.runPlanPartsByThemselves(nowMs(), 2));
  await quiet(() => LC.runPlanPartsByThemselves(nowMs(), 2));
  ok('322 with 238: a part changed before its day still goes by itself on it, once, for the new amount', mailsFor(2).length === 1 && inv(2).amount_cents === 70000 && !!inv(2).stripe_url && world.links.length === 1, JSON.stringify({ mail: mailsFor(2).length, links: world.links.length }));
  // the plan's own choice: "Email the first payment now" off keeps part one to send later
  moveTo(morning('2026-11-20'));
  seed();
  const made = await quiet(() => S.handleSalesSchedule(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ total_cents: 120000, stages: [{ label: 'Payment 1 of 2', amount_cents: 60000, due_date: null }, { label: 'Payment 2 of 2', amount_cents: 60000, due_date: '2026-12-28' }], send_first: false }) }), site, owner, DEAL, {}));
  const said = (await made.json()).data;
  ok('322: a plan set up with its first payment kept back sends nothing and makes no link', made.status === 201 && said.emailed === false && said.linked === false && world.mail.length === 0 && world.links.length === 0 && db.tables.presence_invoices.every((x) => !x.stripe_url && !x.first_sent_at), JSON.stringify(said));
}

restore();
const passed = results.filter((r) => r.p).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.log('FAILED:'); for (const r of results.filter((x) => !x.p)) console.log('  ' + r.n); Deno.exit(1); }
