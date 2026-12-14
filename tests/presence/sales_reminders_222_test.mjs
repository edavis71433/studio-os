// ── To-do and next-step reminders you can trust (sales item 222, the full review of Nov 29 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sales_reminders_222_test.mjs
//
// The review ran the sweep (commerce/lifecycle.ts runDealTaskReminders) and found five faults:
// once 20 old reminders waited nothing new was reminded; a ticked, moved or deleted to-do kept
// its "Overdue" line; the reminders ran on London's day; a to-do on a deal that became a customer
// was never reminded; and the same thing showed twice in Needs you. Here, on the repo's pretend
// database with the clock pinned:
// PART A — the pure rules: due today from 9 in the morning on the studio's day, overdue once,
//          never 14 days on; what counts as already reminded; the one summary email's words.
// PART B — the sweep: the newest due to-do is reminded with 25 older ones already reminded; one
//          email per studio; a customer's deal is reminded and a Not a fit one isn't; Burbank's
//          day, not London's; a next step once per date.
// PART C — the clears: ticked, moved, deleted, a deal closed or deleted, a next step moved.
// PART D — Needs you and the bell's link: these reminders are not rows of their own.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example.com');

const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const fake = globalThis.fetch;
const mail = [];
let mailDown = false, tries = 0;   // the mail service refusing (true), or refusing one address
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };   // sales item 359: the mail service refusing
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/emails') && mailDown && (mailDown === true || String(init.body || '').includes(mailDown))) { tries++; return new Response('{"message":"down"}', { status: 500, headers: { 'Content-Type': 'application/json' } }); }
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return fake(url, init);
};
const LC = await import('../../supabase/functions/presence/commerce/lifecycle.ts');
const Sales = await import('../../supabase/functions/presence/routes/sales.ts');
const NY = await import('../../supabase/functions/presence/agency/needs_you.ts');
const WS = await import('../../supabase/functions/presence/routes/workspace.ts');

const S = '11111111-1111-4111-8111-111111111111', OWNER = '22222222-2222-4222-8222-222222222222', U = '33333333-3333-4333-8333-333333333333';
const S2 = '44444444-4444-4444-8444-444444444444', OWNER2 = '55555555-5555-4555-8555-555555555555';
const tid = (n) => 'aaaaaaaa-0000-4000-8000-' + String(n).padStart(12, '0');
const did = (n) => 'dddddddd-0000-4000-8000-' + String(n).padStart(12, '0');
// Tuesday Dec 1 2026, 6 pm in Burbank = Wednesday Dec 2, 02:00 in London
const NOW = '2026-12-02T02:00:00Z';
const restoreClock = pinClock(NOW);
const ymd = (d) => new Date(Date.parse('2026-12-01T12:00:00Z') + d * 86400000).toISOString().slice(0, 10);   // Burbank's days around Dec 1
const site = { id: S, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@studio.test', jwt: 'j', requestId: 't' };
const task = (n, over = {}) => ({ id: tid(n), site_id: S, deal_id: null, contact_id: null, client_id: null, title: `to-do ${n}`, due_date: ymd(-1), status: 'open', deleted_at: null, created_at: '2026-11-20T00:00:00Z', ...over });
const world = (extra = {}) => ({
  presence_sites: [{ id: S, client_id: OWNER, status: 'live', edition: 'presence' }, { id: S2, client_id: OWNER2, status: 'live', edition: 'presence' }],
  presence_identity: [{ site_id: S, business_name: 'Marlow Studio', email: 'owner@studio.test' }, { site_id: S2, business_name: 'Other Studio', email: 'other@studio.test' }],
  presence_locations: [{ site_id: S, timezone: 'America/Los_Angeles' }, { site_id: S2, timezone: 'America/Los_Angeles' }],
  clients: [{ id: OWNER, name: 'Marlow Studio', email: 'owner@studio.test' }, { id: OWNER2, name: 'Other Studio', email: 'other@studio.test' }],
  presence_deal_tasks: [], presence_deals: [], presence_contacts: [], presence_plan_notices: [],
  ...extra,
});
const posted = () => db.writes('presence_plan_notices').filter((w) => w.method === 'POST').map((w) => w.body);

// ═══ PART A — the pure rules ═══
{
  const am = { ymd: '2026-12-01', hour: 8 }, nine = { ymd: '2026-12-01', hour: 9 };
  ok('A1: due today waits for 9 in the morning, the studio\'s time, then says "today"', LC.dealTaskReminderDue({ status: 'open', due_date: '2026-12-01' }, am, false) === null && LC.dealTaskReminderDue({ status: 'open', due_date: '2026-12-01' }, nine, false) === 'today');
  ok('A2: a day that has passed is "overdue" at any hour, and only once (already reminded: nothing)', LC.dealTaskReminderDue({ status: 'open', due_date: '2026-11-30' }, am, false) === 'overdue' && LC.dealTaskReminderDue({ status: 'open', due_date: '2026-11-30' }, am, true) === null);
  ok('A3: never 15 days late, never tomorrow, never done', LC.dealTaskReminderDue({ status: 'open', due_date: '2026-11-16' }, am, false) === null && LC.dealTaskReminderDue({ status: 'open', due_date: '2026-11-17' }, am, false) === 'overdue' && LC.dealTaskReminderDue({ status: 'open', due_date: '2026-12-02' }, nine, false) === null && LC.dealTaskReminderDue({ status: 'done', due_date: '2026-11-30' }, nine, false) === null && LC.TASK_REMIND_WINDOW_DAYS === 14);
  const P = LC.dealTaskPeriodPrefix(tid(1));
  ok('A4: the key is the due date', LC.dealTaskPeriod(tid(1), '2026-11-30') === `dealtask:${tid(1)}:2026-11-30` && LC.nextStepPeriod(did(1), '2026-11-28T00:00:00Z') === `nextstep:${did(1)}:2026-11-28`);
  ok('A5: reminded = its own key, or a week-bucketed key from before the release raised on or after the due day', LC.remindedFor(P, '2026-11-30', [{ period: `${P}2026-11-30` }]) && LC.remindedFor(P, '2026-11-30', [{ period: `${P}w2970`, created_at: '2026-11-30T17:00:00Z' }]) && !LC.remindedFor(P, '2026-11-30', [{ period: `${P}w2969`, created_at: '2026-11-27T17:00:00Z' }]) && !LC.remindedFor(P, '2026-11-30', [{ period: `${P}2026-11-27` }]));
  const one = LC.dueSummaryCopy([{ kind: 'overdue', title: 'Call Maria back', on: 'Harbor Dental site', date: '2026-11-30' }]);
  ok('A6: one thing: its own subject, the date in words', one.subject === 'A to-do is overdue: Call Maria back' && /Overdue since Nov 30: “Call Maria back” for <b>Harbor Dental site<\/b>\./.test(one.html));
  const many = LC.dueSummaryCopy([
    { kind: 'today', title: 'Send the quote', on: 'Harbor Dental site', date: '2026-12-01' },
    { kind: 'overdue', title: 'Call Maria back', on: 'Maria Lopez', date: '2026-11-29' },
    { kind: 'step', title: 'Call Jordan', on: 'Larkspur website', date: '2026-11-28' },
  ]);
  ok('A7: several: one subject that counts them, one list', many.subject === '2 to-dos and 1 next step are due' && (many.html.match(/<li>/g) || []).length === 3 && /The next step “Call Jordan” on <b>Larkspur website<\/b> was planned for Nov 28\./.test(many.html) && /Due today: “Send the quote”/.test(many.html));
  ok('A8: the words carry no dash and escape a title with markup', !/[—–]/.test(one.subject + many.subject + many.html) && /&lt;b&gt;/.test(LC.dueSummaryCopy([{ kind: 'today', title: '<b>x</b>', on: 'y', date: '2026-12-01' }]).html));
}

// ═══ PART B — the sweep ═══
{
  // 25 older overdue to-dos, each already reminded for its date; one new one due yesterday
  const old = Array.from({ length: 25 }, (_, i) => task(i + 1, { due_date: ymd(-(2 + (i % 10))), title: `old ${i + 1}` }));
  const ledger = old.map((t) => ({ id: 'n' + t.id, site_id: S, client_id: OWNER, kind: 'deal_task_due', period: LC.dealTaskPeriod(t.id, t.due_date), status: 'active', headline: 'x', body: 'x', created_at: '2026-11-30T17:00:00Z' }));
  db.reset(world({ presence_deal_tasks: [...old, task(99, { title: 'Call Maria back', due_date: ymd(-1) })], presence_plan_notices: ledger }));
  mail.length = 0;
  const r = await LC.runDealTaskReminders(20);
  ok('B1: with 25 older reminders already sent, the new one is reminded and none of them again', posted().some((n) => /Call Maria back/.test(n.headline) && n.period === LC.dealTaskPeriod(tid(99), ymd(-1))) && !posted().some((n) => /old \d+/.test(n.headline)) && r.nudged === 1, JSON.stringify(r));
  ok('B2: one email, naming it', mail.length === 1 && /Call Maria back/.test(mail[0].subject + mail[0].html) && r.emails === 1);
  mail.length = 0;
  const again = await LC.runDealTaskReminders(20);
  ok('B3: the next tick sends nothing more', again.nudged === 0 && mail.length === 0);
  // sales item 359 (review Dec 13, 03 #13): a reminder whose email didn't go is tried again by the next run
  db.reset(world({ presence_deal_tasks: [task(98, { title: 'Send Ana the quote', due_date: ymd(-1) })], presence_plan_notices: [] }));
  mail.length = 0; mailDown = true;
  await quiet(() => LC.runDealTaskReminders(20));
  mailDown = false;
  const key = LC.dealTaskPeriod(tid(98), ymd(-1));
  const rows98 = () => (db.tables.presence_plan_notices || []).filter((n) => String(n.period || '').endsWith(key));
  ok('359: the email failed: what the run marked reminded is set aside as a hidden try (it stood, so nothing ever retried)', !rows98().some((n) => n.period === key) && rows98().some((n) => n.period === `retry:1:${key}` && n.status === 'dismissed'), JSON.stringify(rows98()));
  const retry = await LC.runDealTaskReminders(20);
  ok('359: …and the next run sends it', retry.emails === 1 && mail.length === 1 && /Send Ana the quote/.test(mail[0].subject + mail[0].html), JSON.stringify(retry));
  // PR 707 review M2: an email that never gets better (no address, a bounced one) is tried three times, then
  // Needs you says so, and the reminders stay in Needs you; nothing loops for ever
  db.reset(world({ presence_deal_tasks: [task(98, { title: 'Send Ana the quote', due_date: ymd(-1) })], presence_plan_notices: [] }));
  mail.length = 0; mailDown = true; tries = 0;
  for (let i = 0; i < 5; i++) await quiet(() => LC.runDealTaskReminders(20));
  mailDown = false;
  const gaveUp = (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'reminder_email_failed');
  ok('M2: three tries, then it stops trying (five runs, three emails tried)', tries === 3, String(tries));
  ok('M2: …the reminder stays in Needs you, and one line says the emails couldn’t go', rows98().some((n) => n.period === key && n.status !== 'dismissed') && gaveUp.length === 1, JSON.stringify({ rows: rows98().map((n) => n.period), gaveUp: gaveUp.length }));
  // one studio whose email fails never holds up the others' reminders (the run's limit counts what went)
  db.reset(world({ presence_deal_tasks: [task(97, { title: 'Call Bo back', due_date: ymd(-1) }), task(96, { site_id: S2, title: 'Send the plan', due_date: ymd(-1) })], presence_plan_notices: [] }));
  mail.length = 0; mailDown = 'owner@studio.test';
  await quiet(() => LC.runDealTaskReminders(1));
  mailDown = false;
  ok('M2: with room for one, a studio whose email failed doesn’t use it up: the other studio’s reminder goes in the same run', mail.some((m) => /Send the plan/.test(m.subject + m.html)), JSON.stringify(mail.map((m) => m.subject)));

  // a customer's deal is reminded, a Not a fit or deleted one isn't; three to-dos are one email
  db.reset(world({
    presence_deals: [
      { id: did(1), site_id: S, title: 'Harbor Dental site', stage: 'won', converted_client_id: OWNER2, deleted_at: null },
      { id: did(2), site_id: S, title: 'Lost deal', stage: 'lost', converted_client_id: null, deleted_at: null },
      { id: did(3), site_id: S, title: 'Gone deal', stage: 'proposal', converted_client_id: null, deleted_at: '2026-11-30T00:00:00Z' },
    ],
    presence_deal_tasks: [
      task(1, { deal_id: did(1), title: 'Send the kickoff questionnaire' }),
      task(2, { deal_id: did(2), title: 'Chase the lost one' }),
      task(3, { deal_id: did(3), title: 'Chase the deleted one' }),
      task(4, { title: 'Renew my insurance', due_date: ymd(-3) }),
      task(5, { title: 'Order business cards', due_date: ymd(-2) }),
    ],
  }));
  mail.length = 0;
  const r2 = await LC.runDealTaskReminders(20);
  ok('B4: a to-do on a deal that became a customer is reminded', posted().some((n) => /Send the kickoff questionnaire \(Harbor Dental site\)/.test(n.headline)));
  ok('B5: a Not a fit or deleted deal takes its to-dos quiet', !posted().some((n) => /Chase the/.test(n.headline)));
  ok('B6: three due to-dos are ONE email that lists them, with a button to the To-dos page', r2.nudged === 3 && mail.length === 1 && mail[0].subject === '3 to-dos are due' && (mail[0].html.match(/<li>/g) || []).length === 3 && /todos\.html/.test(mail[0].html), JSON.stringify(mail.map((m) => m.subject)));
  ok('B7: the notices themselves stay quiet on the phone (one tap for the email instead)', posted().every((n) => n.status === 'active'));

  // Burbank's day: 6 pm Dec 1 there is Dec 2 in London
  db.reset(world({ presence_deal_tasks: [task(1, { title: 'Due tomorrow in Burbank', due_date: '2026-12-02' }), task(2, { title: 'Due today in Burbank', due_date: '2026-12-01' })] }));
  mail.length = 0;
  await LC.runDealTaskReminders(20);
  ok('B8: on the studio\'s day: a to-do due tomorrow in Burbank is not "due today" at 6 pm there; today\'s is', !posted().some((n) => /Due tomorrow in Burbank/.test(n.headline)) && posted().some((n) => /^Due today — Due today in Burbank/.test(n.headline)));
  // the next morning in Burbank, before 9: nothing new; at 9: "due today"
  {
    const back = pinClock('2026-12-02T15:00:00Z');   // 7 am Dec 2 in Burbank
    db.reset(world({ presence_deal_tasks: [task(1, { title: 'Due today in Burbank', due_date: '2026-12-02' })] }));
    await LC.runDealTaskReminders(20);
    const early = posted().length;
    pinClock('2026-12-02T17:05:00Z');   // 9:05 am
    await LC.runDealTaskReminders(20);
    ok('B9: "due today" goes from 9 in the morning on the day, the studio\'s time', early === 0 && posted().some((n) => /^Due today — Due today in Burbank/.test(n.headline)));
    back(); pinClock(NOW);
  }

  // next steps: once per date, the other studio's in its own email
  db.reset(world({ presence_deals: [
    { id: did(1), site_id: S, title: 'Larkspur website', stage: 'proposal', next_step: 'Call Jordan', next_step_at: ymd(-3), converted_client_id: null, deleted_at: null },
    { id: did(2), site_id: S2, title: 'Other deal', stage: 'qualified', next_step: 'Send the deck', next_step_at: ymd(-2), converted_client_id: null, deleted_at: null },
  ] }));
  mail.length = 0;
  await LC.runDealTaskReminders(20);
  await LC.runDealTaskReminders(20);
  const steps = db.tables.presence_plan_notices.filter((n) => String(n.period).startsWith('nextstep:'));
  ok('B10: a passed next step is reminded once for its date, keyed by it (two runs, one row each)', steps.length === 2 && steps.some((n) => n.period === LC.nextStepPeriod(did(1), ymd(-3))), JSON.stringify(steps.map((n) => n.period)));
  ok('B11: each studio gets its own one email, and a lone step\'s button opens its deal', mail.length === 2 && mail.some((m) => m.to === 'owner@studio.test' && new RegExp(`pipeline\\.html\\?deal=${did(1)}`).test(m.html)) && mail.some((m) => m.to === 'other@studio.test'));
}

// ═══ PART C — the clears ═══
{
  const res = async (p) => { const r = await p; return { status: r.status, body: await r.json().catch(() => null) }; };
  const req = (body) => new Request('https://x/', { method: 'PATCH', body: JSON.stringify(body) });
  const due = (n, d) => ({ id: 'r' + n, site_id: S, client_id: OWNER, kind: 'deal_task_due', period: LC.dealTaskPeriod(tid(n), d), status: 'active', headline: `Overdue — to-do ${n}`, body: 'x', created_at: '2026-12-01T17:00:00Z' });
  const legacy = (n) => ({ id: 'w' + n, site_id: S, client_id: OWNER, kind: 'deal_task_due', period: `${LC.dealTaskPeriodPrefix(tid(n))}w2970`, status: 'active', headline: `Overdue — to-do ${n}`, body: 'x', created_at: '2026-11-27T17:00:00Z' });
  db.reset(world({
    presence_deal_tasks: [task(1), task(2), task(3), task(4)],
    presence_plan_notices: [due(1, ymd(-1)), legacy(1), due(2, ymd(-1)), due(3, ymd(-1)), due(4, ymd(-1))],
  }));
  const active = (n) => db.tables.presence_plan_notices.filter((x) => String(x.period).startsWith(LC.dealTaskPeriodPrefix(tid(n))) && x.status === 'active').length;
  const r1 = await res(Sales.handleDealTaskUpdate(req({ status: 'done' }), site, owner, tid(1), {}));
  ok('C1: ticked: every reminder it had goes, the older week-keyed one too', r1.status === 200 && active(1) === 0);
  const r2 = await res(Sales.handleDealTaskUpdate(req({ due_date: ymd(3) }), site, owner, tid(2), {}));
  ok('C2: moved to another day: its reminder goes', r2.status === 200 && active(2) === 0);
  const r3 = await res(Sales.handleDealTaskUpdate(req({ delete: true }), site, owner, tid(3), {}));
  ok('C3: deleted: its reminder goes', r3.status === 200 && active(3) === 0);
  const r4 = await res(Sales.handleDealTaskUpdate(req({ title: 'to-do 4, renamed' }), site, owner, tid(4), {}));
  ok('C4: only renamed: it is still overdue, so it stays', r4.status === 200 && active(4) === 1);
  // moved to Thursday, it speaks on Thursday
  db.reset(world({ presence_deal_tasks: [task(2, { title: 'Moved to Thursday', due_date: '2026-12-03' })], presence_plan_notices: [{ ...due(2, ymd(-1)), status: 'dismissed' }] }));
  {
    const back = pinClock('2026-12-03T17:30:00Z');   // Thursday, 9:30 am in Burbank
    await LC.runDealTaskReminders(20);
    ok('C5: a to-do moved to Thursday is reminded on Thursday', posted().some((n) => n.period === LC.dealTaskPeriod(tid(2), '2026-12-03')));
    back(); pinClock(NOW);
  }
  // a deal's next step moved, a deal marked Not a fit, a deal deleted
  const stepNotice = (d) => ({ id: 's' + d, site_id: S, client_id: OWNER, kind: 'deal_task_due', period: LC.nextStepPeriod(did(d), ymd(-2)), status: 'active', headline: 'The next step date passed — deal', body: 'x', created_at: '2026-12-01T17:00:00Z' });
  db.reset(world({
    presence_deals: [1, 2, 3].map((d) => ({ id: did(d), site_id: S, title: `Deal ${d}`, stage: 'proposal', next_step: 'Call', next_step_at: ymd(-2), converted_client_id: null, deleted_at: null, contact_id: null, retainer: null })),
    presence_deal_tasks: [task(7, { deal_id: did(2) }), task(8, { deal_id: did(3) })],
    presence_plan_notices: [stepNotice(1), stepNotice(2), stepNotice(3), due(7, ymd(-1)), due(8, ymd(-1))],
  }));
  const stepActive = (d) => db.tables.presence_plan_notices.filter((x) => String(x.period).startsWith(LC.nextStepPeriodPrefix(did(d))) && x.status === 'active').length;
  await Sales.clearDealReminders(OWNER, { dealId: did(1) });
  ok('C6: a deal\'s next step reminder can be taken down by its prefix', stepActive(1) === 0 && stepActive(2) === 1);
  await Sales.clearDealReminders(OWNER, { dealId: did(2), withTasks: true, siteId: S });
  ok('C7: a deal leaving the pipeline takes its to-dos\' reminders with it', stepActive(2) === 0 && active(7) === 0 && active(8) === 1);
}

// ═══ PART D — Needs you, and where a reminder opens ═══
{
  ok('D1: these reminders are a nudge kind, never a row of their own', NY.NEEDS_NUDGE_KINDS.has('deal_task_due'));
  const rows = NY.buildNeedsYou({ nowIso: NOW, today: '2026-12-01', links: [], clientNames: {}, own: { site_id: S, notices: [
    { id: 'n1', kind: 'deal_task_due', period: LC.dealTaskPeriod(tid(1), '2026-11-30'), headline: 'Overdue — Call Maria back (Maria Lopez)', body: 'x', tier: 'needs_you' },
    { id: 'n2', kind: 'deal_task_due', period: LC.nextStepPeriod(did(1), '2026-11-28'), headline: 'The next step date passed — Larkspur website', body: 'x', tier: 'needs_you' },
  ] }, deals: [{ id: did(1), title: 'Larkspur website', stage: 'proposal', next_step: 'Call Jordan', next_step_at: '2026-11-28' }] });
  ok('D2: the late next step is ONE row (its own), the to-do none: My to-dos lists it', rows.length === 1 && rows[0].key === `deal:${did(1)}`, JSON.stringify(rows.map((r) => r.key)));
  ok('D3: a to-do\'s reminder opens the To-dos page, a next step\'s its deal (the retired Today page is gone from both)', WS.noticeHrefFor({ kind: 'deal_task_due', period: LC.dealTaskPeriod(tid(1), '2026-11-30') }) === '/todos.html' && WS.noticeHrefFor({ kind: 'deal_task_due', period: LC.nextStepPeriod(did(1), '2026-11-28') }) === `/pipeline.html?deal=${did(1)}`);
}

restoreClock();
const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
