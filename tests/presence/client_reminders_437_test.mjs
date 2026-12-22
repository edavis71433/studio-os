// ── Client reminders count from the day a to-do was put to the client (builder item 437,
//    the full review of Nov 29 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/client_reminders_437_test.mjs
//
// On Nov 23 the first run of the client reminders sent 12 "last reminder" emails about to-dos
// and questionnaires nobody had sent anyone a week before: the age was counted from the day the
// row was made. Here:
// PART A — the pure rule counts from asked_at: an old to-do put to the client today waits 3
//          days; a reminder from before the ask doesn't count; nothing 14 days on.
// PART B — the words: the day it was sent, on the studio's day; the last one says so; several
//          things are one email.
// PART C — the sweep through a fetch fake: reads by asked_at inside the window, one email per
//          project, ordinary mail an unsubscribe stops, each row taken before the send and
//          marked after it, "Reminder sent" on the project after it; the Nov 23 rows replayed
//          send nothing.
// PART D — the wiring: migration 0305's stamp, its pack, the ledger, the project page.
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example.com');

const R = await import('../../supabase/functions/presence/lib/client_reminders.ts');
const NOW = '2026-11-29T17:00:00.000Z';   // 9 am in the studio's default zone (Pacific)
const at = (daysAgo, h = 0) => new Date(Date.parse(NOW) - daysAgo * 86400000 - h * 3600000).toISOString();

// ═══ PART A — the rule counts from the day it was put to the client ═══
{
  const open = { open: true, client_visible: true, last_reminded_at: null };
  ok('A1: a to-do made 20 days ago and put to the client today: nothing today', R.clientReminderDue({ ...open, asked_at: at(0) }, NOW) === null);
  ok('A2: …its first reminder 3 days after the ask, its second after 7', R.clientReminderDue({ ...open, asked_at: at(3) }, NOW) === 'day3' && R.clientReminderDue({ ...open, asked_at: at(7), last_reminded_at: at(4) }, NOW) === 'day7');
  ok('A3: a reminder from before this ask (an earlier time it was put to them) does not count', R.clientReminderDue({ ...open, asked_at: at(4), last_reminded_at: at(30) }, NOW) === 'day3');
  ok('A4: nothing 14 days on: a missed reminder is skipped, never caught up', R.clientReminderDue({ ...open, asked_at: at(14) }, NOW) === null && R.clientReminderDue({ ...open, asked_at: at(13) }, NOW) === 'day7' && R.REMIND_UNTIL_DAYS === 14);
  ok('A5: the Nov 23 rows replayed: a 104-day-old to-do reminded on Nov 23 is never reminded again', R.clientReminderDue({ ...open, asked_at: at(110), last_reminded_at: at(6) }, NOW) === null);
  ok('A6: …nor a questionnaire asked 16 days ago and reminded at day 10', R.clientReminderDue({ ...open, asked_at: at(16), last_reminded_at: at(6) }, NOW) === null);
  ok('A7: an ask with no stamp, or a stamp in the future, is never reminded', R.clientReminderDue({ ...open, asked_at: null }, NOW) === null && R.clientReminderDue({ ...open, asked_at: at(-2) }, NOW) === null);
  ok('A8: answered, hidden or dated still never', R.clientReminderDue({ ...open, asked_at: at(5), open: false }, NOW) === null && R.clientReminderDue({ ...open, asked_at: at(5), client_visible: false }, NOW) === null && R.clientReminderDue({ ...open, asked_at: at(5), due_date: '2026-12-10' }, NOW) === null);
}

// ═══ PART B — the words ═══
{
  ok('B1: the day it was sent, in words, on the studio\'s own day (03:00 UTC on Nov 23 is Nov 22 in Burbank)', R.askedOnWords('2026-11-23T03:00:00Z', 'America/Los_Angeles', NOW) === 'November 22' && R.askedOnWords('2026-11-23T03:00:00Z', 'Europe/London', NOW) === 'November 23');
  ok('B2: no zone is the default (Pacific); another year names the year; no date is nothing', R.askedOnWords('2026-11-23T03:00:00Z', '', NOW) === 'November 22' && R.askedOnWords('2025-12-28T18:00:00Z', 'America/Los_Angeles', '2026-01-04T18:00:00Z') === 'December 28, 2025' && R.askedOnWords('soon', '', NOW) === '');
  const r3 = R.clientReminderCopy('todo', 'Send your logo', 'day3', 'Marlow & Co', 'November 26');
  const r7 = R.clientReminderCopy('questionnaire', 'About your business', 'day7', 'Marlow & Co', 'November 22');
  ok('B3: the first reminder says the date, never "a few days ago"', /<strong>Send your logo<\/strong> is still waiting on you\. Marlow &amp; Co sent it on November 26\./.test(r3.html) && !/a few days ago|about a week ago/.test(r3.html + r7.html));
  ok('B4: the second says the date and that it is the last', /Marlow &amp; Co sent it on November 22\./.test(r7.html) && /This is the last reminder we’ll send about it\./.test(r7.html) && /waiting for your answers/.test(r7.html));
  ok('B5: the subject is plain words, no dash', r3.subject === 'A reminder: Send your logo is waiting for you' && !/[—–]/.test(r3.subject + r7.subject));
  const many = R.clientRemindersCopy([
    { kind: 'todo', title: 'Send your logo', which: 'day3', on: 'November 26' },
    { kind: 'questionnaire', title: 'About your business', which: 'day7', on: 'November 22' },
    { kind: 'approval', title: '<b>Homepage</b>', which: 'day3', on: 'November 25' },
  ], 'Marlow & Co');
  ok('B6: several things are one email: a count in the subject and a list, each with its day', many.subject === 'A reminder: 3 things are waiting for you' && /Marlow &amp; Co is waiting on you for 3 things:/.test(many.html) && (many.html.match(/<li>/g) || []).length === 3 && /<strong>Send your logo<\/strong>, sent on November 26\.<\/li>/.test(many.html));
  ok('B7: …the one on its second reminder says it is the last; a title with markup is escaped', /<strong>About your business<\/strong>, sent on November 22\. This is the last reminder about it\.<\/li>/.test(many.html) && /&lt;b&gt;Homepage&lt;\/b&gt;/.test(many.html) && /tell Marlow &amp; Co\./.test(many.html));
  ok('B8: one thing in the list reads as the single reminder', R.clientRemindersCopy([{ kind: 'todo', title: 'Send your logo', which: 'day3', on: 'November 26' }], 'Marlow & Co').subject === r3.subject);
}

// ═══ PART C — the sweep ═══
{
  const STUDIO = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', PROJ = '11111111-1111-4111-8111-111111111111', PROJ2 = '22222222-2222-4222-8222-222222222222';
  const CLIENT = '33333333-3333-4333-8333-333333333333', CSITE = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
  const T_OLD = '44444444-4444-4444-8444-444444444444', T_NEW = '55555555-5555-4555-8555-555555555555', S1 = '66666666-6666-4666-8666-666666666666', A1 = '77777777-7777-4777-8777-777777777777';
  const calls = [];
  const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), m = (init.method || 'GET').toUpperCase();
    calls.push([m, u, init.body ? String(init.body) : '']);
    if (/\/rest\/v1\/presence_tasks\?/.test(u) && m === 'GET') return jsonRes([
      // made 30 days ago, put to the client 4 days ago: its first reminder now
      { id: T_OLD, site_id: STUDIO, project_id: PROJ, title: 'Send your logo', created_at: at(30), asked_at: at(4), last_reminded_at: null, status: 'todo', client_visible: true },
      // made and put to the client 8 days ago, reminded on day 3: its last reminder now
      { id: T_NEW, site_id: STUDIO, project_id: PROJ, title: 'Pick a colour', created_at: at(8), asked_at: at(8), last_reminded_at: at(5), status: 'todo', client_visible: true },
    ]);
    if (/\/rest\/v1\/presence_(tasks|surveys|approvals)\?id=eq\./.test(u) && m === 'PATCH') return jsonRes([{ id: 'x' }]);
    if (/\/rest\/v1\/presence_surveys\?/.test(u) && m === 'GET') return jsonRes([]);
    if (/\/rest\/v1\/presence_approvals\?/.test(u) && m === 'GET') return jsonRes([
      { id: A1, site_id: STUDIO, project_id: PROJ2, title: 'Homepage draft', created_at: at(3), last_reminded_at: null, status: 'pending', client_visible: true, due_date: null },
    ]);
    if (/\/rest\/v1\/presence_service_links\?project_id=eq\./.test(u)) return jsonRes([{ customer_client_id: CLIENT, customer_site_id: CSITE }]);
    if (/__portal_settings__/.test(u)) return jsonRes([{ body: JSON.stringify({ reminders_off: [] }) }]);
    if (/\/rest\/v1\/presence_settings\?/.test(u)) return jsonRes([{ brand_kit: { primary: '#8c3b2e' }, logo_media_id: null }]);
    if (/\/rest\/v1\/presence_identity\?/.test(u)) return jsonRes([{ business_name: 'Marlow & Co' }]);
    if (/\/rest\/v1\/presence_locations\?/.test(u)) return jsonRes([{ timezone: 'America/Los_Angeles', site_id: STUDIO }]);
    if (/\/rest\/v1\/clients\?/.test(u)) return jsonRes([{ email: 'owner@example.com' }]);
    // builder 709: the sweep reads each due project; only the ones listed in LIVE are active and shown
    if (/\/rest\/v1\/presence_projects\?/.test(u) && m === 'GET') { if (PROJECTS_DOWN) return jsonRes({ message: 'boom' }, 500); const ids = (/id=in\.\(([^)]*)\)/.exec(decodeURIComponent(u)) || [, ''])[1].split(',').filter(Boolean); return jsonRes(ids.filter((id) => LIVE.includes(id)).map((id) => ({ id }))); }
    if (/api\.resend\.com/.test(u)) return jsonRes({ id: 'email_1' });
    if (/\/rest\/v1\//.test(u)) return jsonRes([]);
    return jsonRes({}, 404);
  };
  let LIVE = [PROJ, PROJ2], PROJECTS_DOWN = false;
  const out = await R.runClientReminders(50, NOW);
  const sends = calls.filter((c) => /api\.resend\.com/.test(c[1])).map((c) => JSON.parse(c[2]));
  const gets = calls.filter((c) => c[0] === 'GET');
  const taskRead = gets.find((c) => /presence_tasks\?/.test(c[1]))?.[1] || '';
  const apprRead = gets.find((c) => /presence_approvals\?/.test(c[1]))?.[1] || '';
  ok('C1: to-dos and questionnaires are read by asked_at, inside the window (3 to 14 days), oldest ask first', /asked_at=lte\./.test(taskRead) && /asked_at=gt\./.test(taskRead) && /order=asked_at\.asc/.test(taskRead) && /select=[^&]*asked_at/.test(taskRead) && /asked_at=lte\./.test(gets.find((c) => /presence_surveys\?/.test(c[1]))?.[1] || ''));
  ok('C2: an approval counts from when it was made, inside the same window', /created_at=lte\./.test(apprRead) && /created_at=gt\./.test(apprRead));
  ok('C3: one email per project: the two to-dos on one project are one email, the approval on another is its own', out.reminded === 3 && out.emails === 2 && sends.length === 2, JSON.stringify(out));
  const both = sends.find((s) => /2 things are waiting/.test(s.subject));
  ok('C4: the project\'s email lists both, with the day each was sent on the studio\'s day, and says which is the last', !!both && /Send your logo<\/strong>, sent on November 25\.<\/li>/.test(both.html) && /Pick a colour<\/strong>, sent on November 21\. This is the last reminder about it\./.test(both.html), both && both.html);
  ok('C5: reminders are ordinary mail an unsubscribe stops (the one-click header and the footer link)', sends.every((s) => !!(s.headers && s.headers['List-Unsubscribe'])) && sends.every((s) => /unsubscribe/i.test(s.html)));
  const appr = sends.find((s) => /Homepage draft/.test(s.subject));
  ok('C6: a lone approval\'s button opens that approval', !!appr && new RegExp(`approval=${A1}`).test(appr.html));
  const firstPatch = calls.findIndex((c) => c[0] === 'PATCH'), firstSend = calls.findIndex((c) => /api\.resend\.com/.test(c[1]));
  // Item 697 (finding F261): this check held the order that lost reminders. The row was written as reminded
  // before the send, so a send that failed counted as one that went. The first half stays, since it is what
  // keeps two rounds from both sending; what is written then is a hold, and the reminder's own mark comes
  // after the email (tests/presence/reminder_mark_697_test.mjs drives the failures).
  const stampAt = calls.map((c, i) => (c[0] === 'PATCH' ? { i, was: c[1], to: JSON.parse(c[2]).last_reminded_at } : null)).filter(Boolean);
  const sendsAt = calls.map((c, i) => (/api\.resend\.com/.test(c[1]) ? i : -1)).filter((i) => i >= 0);
  const holds = stampAt.filter((s) => Date.parse(s.to) < Date.UTC(2000, 0, 1)), marks = stampAt.filter((s) => s.to === NOW);
  ok('C7: each row is taken before the send, with its previous stamp in the WHERE, by a hold nothing reads as a reminder', firstPatch >= 0 && firstPatch < firstSend && holds.length === 3 && holds.filter((s) => s.i < firstSend).length === 2 && holds.some((s) => /last_reminded_at=is\.null/.test(s.was)) && holds.some((s) => /last_reminded_at=eq\.20/.test(s.was)), JSON.stringify(stampAt));
  ok('C7b: …and marked as reminded only once its email went, in place of the hold', marks.length === 3 && marks.filter((s) => s.i > sendsAt[0] && s.i < sendsAt[1]).length === 2 && marks.filter((s) => s.i > sendsAt[1]).length === 1 && marks.every((s) => /last_reminded_at=eq\.19/.test(s.was)), JSON.stringify(stampAt));
  const notes = calls.filter((c) => c[0] === 'POST' && /presence_project_events/.test(c[1])).map((c) => JSON.parse(c[2]));
  ok('C8: "Reminder sent" goes on each project, for the studio only, naming what was reminded', notes.length === 2 && notes.every((n) => n.kind === 'client_reminded' && n.client_visible === false) && notes.some((n) => n.project_id === PROJ && n.detail.items.length === 2 && n.detail.items.some((i) => i.title === 'Pick a colour' && i.which === 'day7')));
  const lastNote = calls.findLastIndex((c) => c[0] === 'POST' && /presence_project_events/.test(c[1]));
  ok('C9: …written after the email went', lastNote > firstSend);
  // builder 709 (review 05 #9): a project on hold, complete, archived or hidden from the client gets no nag
  const sentBefore = calls.filter((c) => /api\.resend\.com/.test(c[1])).length;
  LIVE = [PROJ2];
  const held = await R.runClientReminders(50, NOW);
  const sentHeld = calls.filter((c) => /api\.resend\.com/.test(c[1])).length - sentBefore;
  ok('C13: a project that isn’t active or shown gets no reminder; the other still does', held.emails === 1 && sentHeld === 1, JSON.stringify(held));
  PROJECTS_DOWN = true;
  const down = await R.runClientReminders(50, NOW);
  PROJECTS_DOWN = false;
  ok('C14: a failed read of the projects sends nothing this run', down.emails === 0, JSON.stringify(down));

  // the Nov 23 rows replayed: stamped with the day they were made, reminded on Nov 23
  calls.length = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), m = (init.method || 'GET').toUpperCase();
    calls.push([m, u, init.body ? String(init.body) : '']);
    if (/api\.resend\.com/.test(u)) return jsonRes({ id: 'email_2' });
    if (/\/rest\/v1\/presence_tasks\?/.test(u) && m === 'GET') return jsonRes([{ id: T_OLD, site_id: STUDIO, project_id: PROJ, title: 'Share your logo', created_at: at(110), asked_at: at(110), last_reminded_at: at(6), status: 'todo', client_visible: true }]);
    if (/\/rest\/v1\/presence_surveys\?/.test(u) && m === 'GET') return jsonRes([{ id: S1, site_id: STUDIO, project_id: PROJ, title: 'About your business', created_at: at(16), asked_at: at(16), last_reminded_at: at(6), status: 'active', client_visible: true }]);
    if (/\/rest\/v1\//.test(u)) return jsonRes([]);
    return jsonRes({}, 404);
  };
  const replay = await R.runClientReminders(50, NOW);
  ok('C10: the Nov 23 rows replayed send nothing and claim nothing', replay.reminded === 0 && replay.emails === 0 && !calls.some((c) => /api\.resend\.com/.test(c[1])) && !calls.some((c) => c[0] === 'PATCH'));

  // before migration 0305: the reads that name asked_at are refused, a clean no-op
  calls.length = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), m = (init.method || 'GET').toUpperCase();
    calls.push([m, u]);
    if (/\/rest\/v1\/presence_(tasks|surveys)\?/.test(u) && m === 'GET') return jsonRes({ message: 'column presence_tasks.asked_at does not exist' }, 400);
    if (/\/rest\/v1\//.test(u)) return jsonRes([]);
    return jsonRes({}, 404);
  };
  const before = await R.runClientReminders(50, NOW);
  ok('C11: before 0305 the sweep is a clean no-op for to-dos and questionnaires', before.reminded === 0 && !calls.some((c) => c[0] === 'PATCH'));
}

// ═══ PART D — the wiring ═══
{
  const mig = read('supabase/migrations/0305_client_asked_at.sql');
  const pack = read('docs/presence/APPLY-0305-prod.sql');
  const code = (sql) => sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  for (const [name, sql] of [['0305', code(mig)], ['APPLY-0305', code(pack)]]) {
    ok(`D1 ${name}: asked_at on to-dos and questionnaires`, /alter table public\.presence_tasks add column if not exists asked_at timestamptz;/.test(sql) && /alter table public\.presence_surveys add column if not exists asked_at timestamptz;/.test(sql));
    ok(`D2 ${name}: the database stamps it when a to-do becomes the client's (made so, flagged, reopened), on insert and on the columns that decide it`, /create trigger presence_tasks_asked before insert or update of client_action_required, client_visible, status, deleted_at\s+on public\.presence_tasks/.test(sql) && /new\.client_action_required is true and new\.client_visible is true and new\.deleted_at is null/.test(sql) && /new\.asked_at := now\(\);/.test(sql));
    ok(`D3 ${name}: …and when a questionnaire becomes open and shared`, /create trigger presence_surveys_asked before insert or update of client_visible, status, deleted_at\s+on public\.presence_surveys/.test(sql) && /new\.client_visible is true and new\.status = 'active'/.test(sql));
    ok(`D4 ${name}: nobody can call the trigger functions`, /revoke all on function public\.presence_tasks_stamp_asked\(\) from public, anon, authenticated;/.test(sql) && /revoke all on function public\.presence_surveys_stamp_asked\(\) from public, anon, authenticated;/.test(sql));
    ok(`D5 ${name}: what is out now is stamped once (the latest flag, else the day it was made), only where no stamp is`, /set asked_at = greatest\(t\.created_at/.test(sql) && /e\.kind = 'client_action'/.test(sql) && /where t\.asked_at is null/.test(sql) && /where s\.asked_at is null/.test(sql));
    ok(`D6 ${name}: the project's history may say client_reminded, keeping every kind it had`, /'client_reminded'/.test(sql) && ['project_created', 'client_action', 'deliverable_added', 'approval_requested', 'approval_decided', 'message', 'survey_requested', 'survey_submitted', 'support_opened', 'support_message', 'support_resolved'].every((k) => sql.includes(`'${k}'`)));
    ok(`D7 ${name}: writes 305 in the ledger`, /select public\.presence_ledger_note\(305, 'client_asked_at'\);/.test(sql));
  }
}

// ═══ PART E — the bridged email: a reminder is ordinary mail, everything else is as before ═══
{
  const SB = await import('../../supabase/functions/presence/lib/service_bridge.ts');
  const STUDIO = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', PROJ = '11111111-1111-4111-8111-111111111111';
  const sent = [];
  const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (/api\.resend\.com/.test(u)) { sent.push(JSON.parse(String(init.body))); return jsonRes({ id: 'e' }); }
    if (/\/rest\/v1\/presence_service_links\?/.test(u)) return jsonRes([{ customer_client_id: '33333333-3333-4333-8333-333333333333', customer_site_id: null }]);
    if (/\/rest\/v1\/presence_projects\?/.test(u)) return jsonRes([{ id: PROJ }]);   // builder 954: a link is always to a real project, shown to its client
    if (/\/rest\/v1\/clients\?/.test(u)) return jsonRes([{ email: 'owner@example.com' }]);
    if (/\/rest\/v1\/presence_identity\?/.test(u)) return jsonRes([{ business_name: 'Marlow & Co' }]);
    if (/\/rest\/v1\//.test(u)) return jsonRes([]);
    return jsonRes({}, 404);
  };
  await SB.emailBridgedCustomer(STUDIO, PROJ, 'Needs your OK', '<p>x</p>');
  await SB.emailBridgedCustomer(STUDIO, PROJ, 'A reminder: x is waiting for you', '<p>x</p>', { optional: true });
  ok('E1: the ask itself still always arrives: no unsubscribe on it', sent.length === 2 && !(sent[0].headers && sent[0].headers['List-Unsubscribe']));
  ok('E2: a reminder carries the one-click unsubscribe', !!(sent[1].headers && sent[1].headers['List-Unsubscribe']));
}

const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
