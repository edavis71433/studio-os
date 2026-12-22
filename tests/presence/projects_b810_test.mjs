// ── Builder item 810: working with a client, on the server ──────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/projects_b810_test.mjs
// The Dec 15 whole-app trace found five ways to ask a client for something, three progress
// lists (the ten standard steps, tasks, milestones) and nothing to help close a project. Real
// handlers against the in-memory PostgREST (fake_pgrst.mjs); Resend and the rate limiter are
// stood in for at the network, so every email that would go is counted. Fake names only.
//   1  one progress list: standard steps, tasks and milestones in one list, each with its
//      owner and its state; a milestone with steps of its own is their phase, one without is
//      a step itself, and nothing is lost
//   2  a phase follows its steps: the last step done completes it, a step reopened reopens it
//   3  one door to ask the client: a question, a file to look at, an OK, the website draft, the
//      questionnaire; each is the request the client already sees on their Home
//   4  the asks come back as one list, answers in it
//   5  marking a project complete sends nothing by itself; Wrap up's "Ask for a review" sends
//      the one review ask on its press, and the record says when
//   6  the walls: another studio's project is a 404 at every new door; a client seat changes nothing
//   7  migration 0637 maps a milestone with no steps into the one list, once
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// the fixtures stand on Dec 19 2026, and the routes read the studio's day against the clock (callerToday):
// the clock stands still there, so the checks mean the same on every day they run, moved ahead or not
pinClock('2026-12-19T20:00:00Z');

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const rid = (k, n) => `${k}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE_A = uuid('a'), SITE_B = uuid('b'), SITE_C = uuid('c');
const CLIENT_A = uuid('1'), CLIENT_B = uuid('2'), CUST = uuid('3');
const U = { a: uuid('7'), b: uuid('8'), rev: uuid('9') };
const USERS = {
  'jwt-a': { id: U.a, email: 'owner@studio-a.example' },
  'jwt-b': { id: U.b, email: 'owner@studio-b.example' },
  'jwt-rev': { id: U.rev, email: 'reviewer@client.example' },
};
Deno.env.set('RESEND_KEY', 'test-key');
Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest({
  users: USERS,
  ownSite: { 'jwt-a': SITE_A, 'jwt-b': SITE_B },
  unique: { presence_service_links: [['project_id']] },
});
// the network: Resend counts what would be sent; the limiter counts for real
const pg = globalThis.fetch;
let emails = [], rate = {}, failWhen = null;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (failWhen && failWhen(String(init.method || 'GET').toUpperCase(), decodeURIComponent(String(url)))) return new Response(JSON.stringify({ message: 'boom' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname === 'api.resend.com') { emails.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ id: 'e' + emails.length }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.pathname === '/rest/v1/rpc/rate_hit') {
    const b = JSON.parse(String(init.body)); const k = `${b.p_bucket}|${b.p_window}`; rate[k] = (rate[k] || 0) + 1;
    return new Response(JSON.stringify(rate[k] <= b.p_max), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return pg(url, init);
};

const P = await import('../../supabase/functions/presence/routes/projects.ts');
const D = await import('../../supabase/functions/presence/routes/project_asks.ts');   // the one door, loaded when first used
const W = await import('../../supabase/functions/presence/routes/project_wrap.ts');   // Wrap up's reads and review ask
const C = await import('../../supabase/functions/presence/lib/project_steps.ts');     // the one progress list

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

// ── the world: studio A looks after Harbor Bakery (CUST, whose workspace is SITE_C); studio B is next door ──
const PA = rid('a', 1), PB = rid('b', 1), PI = rid('a', 2);
const M1 = rid('c', 1), M2 = rid('c', 2), M3 = rid('c', 3), MB = rid('c', 9);
const T1 = rid('d', 1), T2 = rid('d', 2), T3 = rid('d', 3), T4 = rid('d', 4), T5 = rid('d', 5), T6 = rid('d', 6), TB = rid('d', 9);
const DL1 = rid('e', 1), DLB = rid('e', 9);
const AP1 = rid('f', 1), AP2 = rid('f', 2), AP3 = rid('f', 3);
const SV1 = rid('1', 1), SV2 = rid('1', 2);
const T0 = '2026-12-01T00:00:00Z';
const project = (id, site_id, name, extra = {}) => ({ id, site_id, client_id: null, deal_id: null, name, description: '', status: 'active', owner_user_id: null, client_visible: true, start_date: null, target_date: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
const task = (id, project_id, title, extra = {}) => ({ id, site_id: SITE_A, project_id, milestone_id: null, title, detail: '', status: 'todo', priority: 'normal', client_visible: false, client_action_required: false, assigned_to: null, due_date: null, sort_order: 0, source: 'manual', completed_at: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
const milestone = (id, project_id, title, extra = {}) => ({ id, site_id: SITE_A, project_id, title, status: 'open', due_date: null, sort_order: 0, client_visible: true, completed_at: null, created_at: T0, updated_at: T0, deleted_at: null, ...extra });
const world = () => ({
  presence_sites: [
    { id: SITE_A, client_id: CLIENT_A, status: 'live', edition: 'presence' },
    { id: SITE_B, client_id: CLIENT_B, status: 'live', edition: 'presence' },
    { id: SITE_C, client_id: CUST, status: 'draft', edition: 'presence' },
  ],
  clients: [
    { id: CLIENT_A, name: 'Studio A', email: 'owner@studio-a.example', contact_email: null, deleted_at: null },
    { id: CLIENT_B, name: 'Studio B', email: 'owner@studio-b.example', contact_email: null, deleted_at: null },
    { id: CUST, name: 'Harbor Bakery', email: 'ivy@harbor.example', contact_email: null, deleted_at: null },
  ],
  presence_identity: [{ site_id: SITE_A, business_name: 'Studio A', email: 'hello@studio-a.example' }],
  memberships: [], contacts: [],
  presence_site_members: [
    { id: rid('5', 1), site_id: SITE_A, user_id: U.rev, email: 'reviewer@client.example', role: 'client_reviewer', status: 'active', created_at: T0 },
  ],
  presence_projects: [
    project(PA, SITE_A, 'Harbor Bakery website', { client_id: CUST }),
    project(PI, SITE_A, 'Internal tidy-up', { client_visible: false }),
    project(PB, SITE_B, 'Willow Spa site'),
  ],
  presence_milestones: [
    // a phase with steps of its own, made by the Website build template
    milestone(M1, PA, 'Kickoff & brief', { sort_order: 0 }),
    // a milestone added by hand on the old Milestones card: no steps of its own
    milestone(M2, PA, 'Logo approved', { sort_order: 10, due_date: '2026-12-20' }),
    milestone(M3, PA, 'Internal QA', { sort_order: 20, client_visible: false, status: 'complete', completed_at: T0 }),
    milestone(MB, PB, 'B milestone'),
  ],
  presence_tasks: [
    task(T1, PA, 'Agreement signed', { source: 'checklist:agreement_signed', status: 'done', completed_at: T0, sort_order: 0 }),
    task(T2, PA, 'Send your content and photos', { source: 'checklist:content_received', client_visible: true, client_action_required: true, sort_order: 30 }),
    task(T3, PA, 'Share your logo', { milestone_id: M1, source: 'template', client_visible: true, client_action_required: true, sort_order: 100 }),
    task(T4, PA, 'Set up the workspace', { milestone_id: M1, source: 'template', status: 'in_progress', sort_order: 110 }),
    task(T5, PA, 'Order the printer paper', { status: 'blocked', sort_order: 200 }),
    task(T6, PA, 'Write the about page', { status: 'done', completed_at: T0, client_visible: true, sort_order: 210 }),
    task(TB, PB, 'B task', { site_id: SITE_B }),
  ],
  presence_project_events: [],
  presence_deliverables: [
    { id: DL1, site_id: SITE_A, project_id: PA, title: 'Logo files', note: '', status: 'shared', client_visible: true, media_id: null, created_at: T0, updated_at: T0, deleted_at: null },
    { id: DLB, site_id: SITE_B, project_id: PB, title: 'B file', note: '', status: 'shared', client_visible: true, media_id: null, created_at: T0, updated_at: T0, deleted_at: null },
  ],
  presence_media: [],
  presence_approvals: [],
  presence_surveys: [], presence_survey_responses: [],
  presence_service_links: [
    { id: rid('6', 1), project_id: PA, agency_site_id: SITE_A, customer_client_id: CUST, customer_site_id: SITE_C, deal_id: null, status: 'active', created_at: T0 },
  ],
  presence_customer_agency: [{ customer_client_id: CUST, agency_site_id: SITE_A }],
  presence_contacts: [], suppressed_emails: [], presence_settings: [],
});

const cors = {};
const person = (jwt) => ({ kind: 'client', userId: USERS[jwt].id, email: USERS[jwt].email, jwt, role: 'client', tenantId: 'tenant-1', requestId: 't' });
const OWNSITE = { 'jwt-a': SITE_A, 'jwt-rev': SITE_A, 'jwt-b': SITE_B };
const as = (jwt) => ({ jwt, principal: person(jwt), site: { ...db.tables.presence_sites.find((s) => s.id === OWNSITE[jwt]) } });
const req = (method, path, b) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' }, body: b === undefined ? undefined : JSON.stringify(b) });
const res = async (r) => { const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch { /* */ } return { status: r.status, body, text }; };
const call = async (p) => res(await p);
// on main the new doors don't exist: they answer 501, so every check below fails by itself
// rather than stopping the run (the proof of each fault, before the fix)
const missing = () => new Response(JSON.stringify({ error: 'not_built' }), { status: 501 });
const progressSteps = C.progressSteps || (() => ({ steps: [{}], total: -1, done: -1, pct: -1 }));
const H = {
  get: (who, id, q = '') => P.handleProject(req('GET', `/projects/${id}${q}`), who.jwt, who.site, who.principal, id, cors),
  task: (who, id, tid, b) => P.handleTask(req('PATCH', `/projects/${id}/tasks/${tid}`, b), who.jwt, who.site, who.principal, id, tid, cors),
  addTask: (who, id, b) => P.handleTasksCreate(req('POST', `/projects/${id}/tasks`, b), who.jwt, who.site, who.principal, id, cors),
  status: (who, id, b) => P.handleProjectStatus(req('POST', `/projects/${id}/status`, b), who.jwt, who.site, who.principal, id, cors),
  asks: (who, id) => !D.handleProjectAsks ? missing() : D.handleProjectAsks(req('GET', `/projects/${id}/asks?today=2026-12-19`), who.jwt, who.site, who.principal, id, cors),
  ask: (who, id, b) => !D.handleProjectAsks ? missing() : D.handleProjectAsks(req('POST', `/projects/${id}/asks`, b), who.jwt, who.site, who.principal, id, cors),
  review: (who, id) => !W.handleProjectWrapReview ? missing() : W.handleProjectWrapReview(req('POST', `/projects/${id}/wrap/review`, {}), who.jwt, who.site, who.principal, id, cors),
};
const row = (table, id) => (db.tables[table] || []).find((r) => r.id === id);
const writesTo = (...tables) => db.log.filter((c) => c.method !== 'GET' && c.method !== 'HEAD' && tables.some((t) => c.url.startsWith(`/rest/v1/${t}`)));
const eventsOf = (pid) => (db.tables.presence_project_events || []).filter((e) => e.project_id === pid).map((e) => e.kind);
const fresh = () => { db.reset(world()); emails = []; rate = {}; };

// ═══ 1. one progress list ═══
{
  fresh();
  const r = await call(H.get(as('jwt-a'), PA, '?today=2026-12-19'));
  const steps = r.body?.data?.steps || [];
  const titles = steps.map((s) => s.title);
  ok('the record answers one progress list: the phase with its steps, the hand-made milestone, then the standard steps and tasks', r.status === 200 && JSON.stringify(titles) === JSON.stringify(['Share your logo', 'Set up the workspace', 'Logo approved', 'Internal QA', 'Agreement signed', 'Send your content and photos', 'Order the printer paper', 'Write the about page']), JSON.stringify(titles));
  const by = (t) => steps.find((s) => s.title === t) || {};
  ok('each step says who does it: the client for their asks, the studio for the rest (a milestone is the studio\'s)', by('Share your logo').owner === 'client' && by('Send your content and photos').owner === 'client' && by('Set up the workspace').owner === 'studio' && by('Logo approved').owner === 'studio', JSON.stringify(steps.map((s) => [s.title, s.owner])));
  ok('…and where it stands, in the page\'s words: waiting on them, doing, blocked, to do, done', by('Share your logo').state === 'waiting' && by('Set up the workspace').state === 'doing' && by('Order the printer paper').state === 'blocked' && by('Logo approved').state === 'todo' && by('Agreement signed').state === 'done' && by('Internal QA').state === 'done', JSON.stringify(steps.map((s) => [s.title, s.state])));
  ok('a step in a phase names its phase; the hand-made milestone is a step of its own, ticked as a milestone', by('Share your logo').phase?.id === M1 && by('Share your logo').phase?.title === 'Kickoff & brief' && by('Logo approved').kind === 'milestone' && by('Logo approved').id === M2 && by('Logo approved').phase === null, JSON.stringify([by('Share your logo').phase, by('Logo approved')]));
  ok('a standard step says which, and whether it ticks itself; only a client\'s own manual step is theirs to tick', by('Agreement signed').standard === 'agreement_signed' && by('Agreement signed').ticks_itself === true && by('Send your content and photos').client_may_tick === false && by('Share your logo').client_may_tick === true && by('Order the printer paper').client_may_tick === false, JSON.stringify(steps.map((s) => [s.title, s.standard, s.ticks_itself, s.client_may_tick])));
  const sum = r.body?.data?.step_count;
  ok('the list counts itself: 3 of 8 done (the milestone with no steps counts as one)', sum && sum.done === 3 && sum.total === 8 && sum.pct === 38, JSON.stringify(sum));
  // two days on, the studio's own day (?today=) is past the milestone's date
  const later = pinClock('2026-12-21T20:00:00Z');
  let lateNow = null;
  try { lateNow = (await call(H.get(as('jwt-a'), PA, '?today=2026-12-21'))).body?.data?.steps?.find((x) => x.id === M2)?.overdue; } finally { later(); }
  ok('a step past its date is said overdue on the studio\'s day', by('Logo approved').overdue === false && lateNow === true, String(lateNow));
  const cv = await call(H.get(as('jwt-rev'), PA));
  const ct = (cv.body?.data?.steps || []).map((s) => s.title);
  ok('the client side gets only what it may see: client-visible steps and milestones', cv.status === 200 && JSON.stringify(ct) === JSON.stringify(['Share your logo', 'Logo approved', 'Send your content and photos', 'Write the about page']), JSON.stringify(ct));
  // pure: a milestone mapped into a step (migration 0637) is one row, never two
  const mapped = progressSteps({ milestones: [milestone(M2, PA, 'Logo approved')], tasks: [task(T5, PA, 'Logo approved', { milestone_id: M2, source: 'milestone' })] }, '2026-12-19T00:00:00Z');
  ok('a milestone already mapped into a step is one row, the step', mapped.steps.length === 1 && mapped.steps[0].kind === 'task' && mapped.steps[0].id === T5, JSON.stringify(mapped.steps));
  const none = progressSteps({ milestones: [], tasks: [] }, '2026-12-19T00:00:00Z');
  ok('an empty project has an empty list, 0 of 0 (never "100% done")', none.steps.length === 0 && none.total === 0 && none.done === 0 && none.pct === 0, JSON.stringify(none));
  const deleted = progressSteps({ milestones: [milestone(M2, PA, 'Gone', { deleted_at: T0 })], tasks: [task(T5, PA, 'Gone too', { deleted_at: T0 })] }, '2026-12-19T00:00:00Z');
  ok('a removed step or milestone is not in the list', deleted.steps.length === 0, JSON.stringify(deleted.steps));
}

// ═══ 1b. review of PR 716 (M1): a failed read never reads as "every step is done" ═══
{
  fresh();
  for (const m of db.tables.presence_milestones) if (m.project_id === PA) { m.status = 'complete'; m.completed_at = T0; }
  failWhen = (m, url) => m === 'GET' && url.includes('/rest/v1/presence_tasks?project_id=eq.' + PA);
  const r = await call(H.get(as('jwt-a'), PA, '?today=2026-12-19'));
  failWhen = null;
  ok('the steps read fails on a project whose milestones are all complete: a 502 that says so, no list, no Wrap up facts', r.status === 502 && r.body?.error === 'read_failed' && !('steps' in (r.body?.data || {})) && !('care' in (r.body?.data || {})) && /couldn.t be read/.test(r.body?.message || ''), JSON.stringify(r.body));
  failWhen = (m, url) => m === 'GET' && url.includes('/rest/v1/presence_milestones?project_id=eq.' + PA);
  const r2 = await call(H.get(as('jwt-a'), PA, '?today=2026-12-19'));
  failWhen = null;
  ok('…and so does a failed milestones read', r2.status === 502 && r2.body?.error === 'read_failed', JSON.stringify(r2.body));
}

// ═══ 2. a phase follows its steps ═══
{
  fresh();
  const A = as('jwt-a');
  const one = await call(H.task(A, PA, T3, { status: 'done' }));
  ok('one step of two done: the phase stays open', one.status === 200 && row('presence_milestones', M1).status === 'open');
  const two = await call(H.task(A, PA, T4, { status: 'done' }));
  ok('the last step of a phase done: the phase is complete by itself', two.status === 200 && row('presence_milestones', M1).status === 'complete' && !!row('presence_milestones', M1).completed_at, JSON.stringify(row('presence_milestones', M1)));
  ok('…and the client hears it, as when a milestone was marked by hand', eventsOf(PA).filter((k) => k === 'milestone_completed').length === 1, JSON.stringify(eventsOf(PA)));
  // review of PR 716 (S2): a tick completes an open phase; it never takes a completed one back
  const back = await call(H.task(A, PA, T3, { status: 'todo' }));
  ok('a step reopened leaves its completed phase complete (the client\'s path never takes back a done step)', back.status === 200 && row('presence_milestones', M1).status === 'complete' && !!row('presence_milestones', M1).completed_at, JSON.stringify(row('presence_milestones', M1)));
  const add = await call(H.addTask(A, PA, { title: 'Pick the fonts', milestone_id: M1 }));
  ok('…and so does a step added to it', add.status === 201 && row('presence_milestones', M1).status === 'complete', JSON.stringify(row('presence_milestones', M1)));
  ok('…with one "completed" for the client, never a second', eventsOf(PA).filter((k) => k === 'milestone_completed').length === 1, JSON.stringify(eventsOf(PA)));
  // an open phase with a new step stays open until that step is done too
  fresh();
  await call(H.task(A, PA, T3, { status: 'done' }));
  const add2 = await call(H.addTask(A, PA, { title: 'Pick the fonts', milestone_id: M1 }));
  await call(H.task(A, PA, T4, { status: 'done' }));
  ok('an open phase with a step still to do stays open', add2.status === 201 && row('presence_milestones', M1).status === 'open', JSON.stringify(row('presence_milestones', M1)));
  // a phase the studio marked complete by hand, with a step still open, stays complete when another step is ticked
  fresh();
  Object.assign(row('presence_milestones', M1), { status: 'complete', completed_at: T0 });
  await call(H.task(A, PA, T3, { status: 'done' }));
  ok('a phase completed by hand stays complete, whatever its steps say', row('presence_milestones', M1).status === 'complete' && row('presence_milestones', M1).completed_at === T0, JSON.stringify(row('presence_milestones', M1)));
  // a failed read never moves a phase
  fresh();
  failWhen = (m, url) => m === 'GET' && url.includes('/rest/v1/presence_tasks?') && url.includes('milestone_id=eq.');
  await call(H.task(A, PA, T3, { status: 'done' }));
  await call(H.task(A, PA, T4, { status: 'done' }));
  failWhen = null;
  ok('a phase whose steps couldn\'t be read is left as it was', row('presence_milestones', M1).status === 'open');
  // studio B's tick never reaches studio A's phase
  fresh();
  const wrong = await call(H.task(as('jwt-b'), PA, T3, { status: 'done' }));
  ok('another studio can\'t tick a step here, and the phase is untouched', wrong.status === 404 && row('presence_milestones', M1).status === 'open' && row('presence_tasks', T3).status === 'todo', `${wrong.status}`);
}

// ═══ 2b. the client's own tick completes a phase too (routes/client_delivery.ts) ═══
{
  fresh();
  const CD = await import('../../supabase/functions/presence/routes/client_delivery.ts');
  db.tables.presence_tasks.find((t) => t.id === T4).status = 'done';   // the studio's step in the phase is done
  db.tables.presence_sites.find((s) => s.id === SITE_C).client_id = CUST;
  const client = { kind: 'client', userId: uuid('6'), email: 'ivy@harbor.example', jwt: 'jwt-cust', role: 'client', tenantId: 'tenant-1', requestId: 't' };
  const r = await call(CD.handleClientTaskDone(req('POST', `/client/projects/${PA}/tasks/${T3}/done`, {}), { ...db.tables.presence_sites.find((s) => s.id === SITE_C) }, client, PA, T3, cors));
  ok('the client ticks their last step in a phase: the phase is complete, as when the studio ticks it', r.status === 200 && row('presence_tasks', T3).status === 'done' && row('presence_milestones', M1).status === 'complete', JSON.stringify([r.body, row('presence_milestones', M1).status]));
}

// ═══ 3. one door to ask the client ═══
{
  fresh();
  const A = as('jwt-a');
  const q = await call(H.ask(A, PA, { kind: 'question', question: 'Which photos should lead the home page?' }));
  const sv = (db.tables.presence_surveys || [])[0] || {};
  ok('a question: one request on their portal, the question as asked, answered in their own words', q.status === 201 && q.body?.data?.kind === 'question' && sv.title === 'Which photos should lead the home page?' && sv.client_visible === true && sv.status === 'active' && JSON.stringify(sv.questions) === JSON.stringify([{ key: 'question', label: 'Which photos should lead the home page?', type: 'text' }]), JSON.stringify([q.body, sv]));
  ok('…the client is told by email, once', emails.length === 1 && q.body?.emailed === true, JSON.stringify(emails.map((e) => e.subject)));
  const blank = await call(H.ask(A, PA, { kind: 'question', question: '   ' }));
  ok('an empty question is refused in plain words, and nothing is made', blank.status === 422 && /question/i.test(blank.body?.message || '') && (db.tables.presence_surveys || []).length === 1, JSON.stringify(blank.body));
  const qn = await call(H.ask(A, PA, { kind: 'questionnaire' }));
  const again = await call(H.ask(A, PA, { kind: 'questionnaire' }));
  ok('the questionnaire: the ready New website questionnaire, once (a second press sends nothing twice)', qn.status === 201 && qn.body?.data?.kind === 'questionnaire' && again.status === 409 && (db.tables.presence_surveys || []).filter((s) => /questionnaire/i.test(s.title)).length === 1, JSON.stringify([qn.body, again.body]));
  const okAsk = await call(H.ask(A, PA, { kind: 'ok', title: 'The sitemap', summary: 'Five pages, the menu as drawn.', due_date: '2026-12-30' }));
  const a1 = (db.tables.presence_approvals || []).find((a) => a.title === 'The sitemap') || {};
  ok('an OK on something: an approval of its own they answer with Approve or Ask for a change, dated', okAsk.status === 201 && okAsk.body?.data?.kind === 'ok' && a1.subject_type === 'custom' && !a1.subject_id && a1.status === 'pending' && a1.due_date === '2026-12-30' && a1.summary === 'Five pages, the menu as drawn.', JSON.stringify(a1));
  // review of PR 716 (S7): a second OK while the first waits never quietly sets it aside
  const okAsk2 = await call(H.ask(A, PA, { kind: 'ok', title: 'The colours' }));
  const oks = (db.tables.presence_approvals || []).filter((a) => a.subject_type === 'custom');
  ok('…and a second OK while the first waits leaves both waiting', okAsk2.status === 201 && oks.length === 2 && oks.every((a) => a.status === 'pending'), JSON.stringify(oks.map((a) => [a.title, a.status])));
  const file = await call(H.ask(A, PA, { kind: 'file', deliverable_id: DL1 }));
  const a2 = (db.tables.presence_approvals || []).find((a) => a.subject_type === 'deliverable') || {};
  ok('a file to look at: an OK bound to that file, named after it', file.status === 201 && file.body?.data?.kind === 'file' && a2.subject_id === DL1 && a2.title === 'Logo files', JSON.stringify(a2));
  const otherFile = await call(H.ask(A, PA, { kind: 'file', deliverable_id: DLB }));
  ok('a file from another studio\'s project can\'t be asked about', otherFile.status === 422 && (db.tables.presence_approvals || []).filter((a) => a.subject_id === DLB).length === 0, JSON.stringify(otherFile.body));
  const web = await call(H.ask(A, PI, { kind: 'website' }));
  ok('the website draft: a project with no client website says why, plainly, and asks nothing', web.status === 422 && web.body?.error === 'no_website' && /website/i.test(web.body?.message || ''), JSON.stringify(web.body));
  const odd = await call(H.ask(A, PA, { kind: 'a-poem' }));
  ok('anything else is refused, naming the five kinds', odd.status === 422 && /question/i.test(odd.body?.message || ''), JSON.stringify(odd.body));
  const sentTo = emails.map((e) => [].concat(e.to)[0]);
  ok('every email went to the client, none anywhere else', sentTo.length >= 3 && sentTo.every((t) => t === 'ivy@harbor.example'), JSON.stringify(sentTo));
}

// ═══ 4. the asks come back as one list ═══
{
  fresh();
  db.tables.presence_approvals = [
    { id: AP1, site_id: SITE_A, project_id: PA, subject_type: 'deliverable', subject_id: DL1, title: 'Logo files', summary: '', content_hash: 'h1', status: 'approved', client_visible: true, requested_at: '2026-12-02T00:00:00Z', decided_at: '2026-12-03T00:00:00Z', decision_note: 'Love the blue one.', due_date: null, created_at: '2026-12-02T00:00:00Z', deleted_at: null },
    { id: AP2, site_id: SITE_A, project_id: PA, subject_type: 'project', subject_id: PA, title: 'The sitemap', summary: '', content_hash: 'h2', status: 'pending', client_visible: true, requested_at: '2026-12-05T00:00:00Z', decided_at: null, decision_note: '', due_date: '2026-12-10', created_at: '2026-12-05T00:00:00Z', deleted_at: null },
    { id: AP3, site_id: SITE_A, project_id: PA, subject_type: 'project', subject_id: PA, title: 'An older sitemap', summary: '', content_hash: 'h3', status: 'superseded', client_visible: true, requested_at: '2026-12-01T00:00:00Z', decided_at: null, decision_note: '', due_date: null, created_at: '2026-12-01T00:00:00Z', deleted_at: null },
  ];
  db.tables.presence_surveys = [
    { id: SV1, site_id: SITE_A, project_id: PA, title: 'Which photos should lead?', questions: [{ key: 'question', label: 'Which photos should lead?', type: 'text' }], status: 'active', client_visible: true, created_at: '2026-12-06T00:00:00Z', deleted_at: null },
    { id: SV2, site_id: SITE_A, project_id: PA, title: 'New website questionnaire', questions: [{ key: 'offer', label: 'What do you offer?', type: 'text' }], status: 'active', client_visible: true, created_at: '2026-12-04T00:00:00Z', deleted_at: null },
  ];
  db.tables.presence_survey_responses = [
    { id: rid('2', 1), site_id: SITE_A, survey_id: SV1, project_id: PA, respondent: 'ivy', answers: { question: 'The bread wall, then the team.' }, status: 'submitted', submitted_at: '2026-12-07T00:00:00Z', deleted_at: null },
  ];
  const r = await call(H.asks(as('jwt-a'), PA));
  const list = r.body?.data || [];
  ok('one list: every ask, the replaced one left out', r.status === 200 && list.length === 4 && !list.some((x) => x.id === AP3), JSON.stringify(list.map((x) => x.title)));
  const by = (id) => list.find((x) => x.id === id) || {};
  ok('each says what kind it is in the page\'s words', by(AP1).kind === 'file' && by(AP2).kind === 'ok' && by(SV1).kind === 'question' && by(SV2).kind === 'questionnaire', JSON.stringify(list.map((x) => [x.title, x.kind])));
  ok('…where it stands: approved, waiting (overdue on the studio\'s day), answered', by(AP1).state === 'approved' && by(AP2).state === 'waiting' && by(AP2).overdue === true && by(SV1).state === 'answered' && by(SV2).state === 'waiting', JSON.stringify(list.map((x) => [x.title, x.state, x.overdue])));
  ok('…and the answer comes back in the list: their words to a question, their note with an OK', by(SV1).answer === 'The bread wall, then the team.' && by(AP1).answer === 'Love the blue one.', JSON.stringify([by(SV1), by(AP1)]));
  ok('what still waits on them comes first', list[0] && list[0].state === 'waiting' && list[1].state === 'waiting', JSON.stringify(list.map((x) => x.state)));
}

// ═══ 4b. builder item 437's rule in both lists: a reminder counts only since it was last put to them ═══
{
  const AQ = await import('../../supabase/functions/presence/lib/project_asks.ts');
  const st = progressSteps({ milestones: [], tasks: [
    task(T1, PA, 'Send your logo', { client_action_required: true, client_visible: true, asked_at: '2026-12-10T00:00:00Z', last_reminded_at: '2026-12-15T00:00:00Z' }),
    task(T2, PA, 'Pick a colour', { client_action_required: true, client_visible: true, asked_at: '2026-12-17T00:00:00Z', last_reminded_at: '2026-11-20T00:00:00Z' }),
  ] }, '2026-12-19T00:00:00Z').steps;
  ok('a step says when the client was reminded, only since it was last put to them', st[0]?.last_reminded_at === '2026-12-15T00:00:00Z' && !('last_reminded_at' in (st[1] || {})), JSON.stringify(st.map((x) => [x.title, x.last_reminded_at])));
  const asks = AQ.asksOf({ approvals: [], responses: [], surveys: [
    { id: SV1, title: 'About your business', questions: [{ key: 'q1', label: 'x' }, { key: 'q2', label: 'y' }], status: 'active', created_at: '2026-12-01T00:00:00Z', asked_at: '2026-12-01T00:00:00Z', last_reminded_at: '2026-12-10T00:00:00Z' },
    { id: SV2, title: 'Check-in', questions: [{ key: 'q1', label: 'x' }], status: 'active', created_at: '2026-12-12T00:00:00Z', asked_at: '2026-12-12T00:00:00Z', last_reminded_at: '2026-12-05T00:00:00Z' },
  ] }, '2026-12-19');
  const by = (id) => asks.find((x) => x.id === id) || {};
  ok('…and so does an ask', by(SV1).reminded_at === '2026-12-10T00:00:00Z' && !('reminded_at' in by(SV2)), JSON.stringify(asks.map((x) => [x.title, x.reminded_at])));
}

// ═══ 5. nothing sent by itself; the review ask on its press ═══
{
  fresh();
  const A = as('jwt-a');
  const done = await call(H.status(A, PA, { to: 'complete' }));
  ok('marking a project complete sends nothing and puts nothing in front of the client by itself', done.status === 200 && emails.length === 0 && (db.tables.presence_surveys || []).length === 0, JSON.stringify([emails.map((e) => e.subject), db.tables.presence_surveys]));
  const r = await call(H.review(A, PA));
  ok('Wrap up\'s "Ask for a review": one email, to the client, on the press', r.status === 200 && r.body?.data?.sent === true && emails.length === 1 && [].concat(emails[0].to)[0] === 'ivy@harbor.example', JSON.stringify([r.body, emails.map((e) => e.to)]));
  // builder 835: the card says "One email asking how it went": that email carries the signed survey link (lib/survey_link.ts), and nothing more is sent
  ok('…and that one email asks how it went, with the signed survey link (builder 835)', emails.length === 1 && /project-survey\.html\?c=[0-9a-f-]{36}\.[0-9a-f]{32}/.test(String(emails[0].html || '')), String(emails[0]?.html || '').slice(0, 300));
  ok('…and the record keeps when it was asked (for the card to say), never shown to the client', (db.tables.presence_project_events || []).some((e) => e.project_id === PA && e.kind === 'review_asked' && e.client_visible === false));
  const twice = await call(H.review(A, PA));
  ok('a second press within the month sends nothing, and says why', twice.status === 429 && emails.length === 1 && /month/i.test(twice.body?.message || ''), JSON.stringify(twice.body));
  // the record says when, read by its kind: fifty later events never hide it
  for (const t of db.tables.presence_tasks) if (t.project_id === PA) t.status = 'done';
  for (const m of db.tables.presence_milestones) if (m.project_id === PA) m.status = 'complete';
  for (let i = 0; i < 60; i++) db.tables.presence_project_events.push({ id: rid('9', i + 1), site_id: SITE_A, project_id: PA, kind: 'message', detail: {}, actor: 'x', actor_kind: 'client', client_visible: true, created_at: `2026-12-19T2${Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}:00Z` });
  const rec = await call(H.get(A, PA, '?today=2026-12-19'));
  ok('the record says when the review was asked, past fifty later events', rec.status === 200 && typeof rec.body?.data?.review_asked_at === 'string' && !(rec.body?.data?.events || []).some((e) => e.kind === 'review_asked'), JSON.stringify([rec.body?.data?.review_asked_at, (rec.body?.data?.events || []).length]));
  // the client is reached through this studio's own link to the project, as every email to them is
  db.tables.presence_service_links = db.tables.presence_service_links.filter((l) => l.project_id !== PA);
  rate = {};
  const unlinked = await call(H.review(A, PA));
  ok('a project not linked to their portal sends nothing, and says why', unlinked.status === 422 && unlinked.body?.error === 'no_client' && emails.length === 1, JSON.stringify(unlinked.body));
  const internal = await call(H.review(A, PI));
  ok('a project with no client says there\'s nobody to ask, and sends nothing', internal.status === 422 && emails.length === 1 && /client|customer/i.test(internal.body?.message || ''), JSON.stringify(internal.body));
}

// ═══ 5a. review of PR 716 (S5): resolving a support request asks "How did we do?" only when ticked ═══
{
  fresh();
  const SI = await import('../../supabase/functions/presence/routes/service_intake.ts');
  const SR1 = rid('4', 1), SR2 = rid('4', 2);
  const request = (id) => ({ id, site_id: SITE_A, project_id: PA, subject: 'New photos for the menu page', body: 'Here they are.', status: 'open', priority: 'normal', requester: 'ivy@harbor.example', requester_kind: 'client', assigned_to: null, resolved_at: null, created_at: T0, updated_at: T0, deleted_at: null });
  db.tables.presence_support_requests = [request(SR1), request(SR2)];
  db.tables.presence_support_messages = [];
  const A = as('jwt-a');
  const resolve = (id, b) => call(SI.handleSupportOne(req('PATCH', `/support/${id}`, b), A.jwt, A.site, A.principal, id, cors));
  const plain = await resolve(SR1, { status: 'resolved' });
  ok('Resolve alone resolves, and sends nothing and asks nothing', plain.status === 200 && row('presence_support_requests', SR1).status === 'resolved' && emails.length === 0 && (db.tables.presence_surveys || []).length === 0, JSON.stringify([plain.body, emails.map((e) => e.subject)]));
  const asked = await resolve(SR2, { status: 'resolved', ask_how_we_did: true });
  ok('with "Ask them how we did" ticked: the one-question survey in their portal, and one email', asked.status === 200 && (db.tables.presence_surveys || []).length === 1 && emails.length === 1 && /How did we do/.test(emails[0]?.subject || ''), JSON.stringify([emails.map((e) => e.subject), db.tables.presence_surveys?.map((x) => x.title)]));
}

// ═══ 5b. "Add a step" for the client (last: its email holds the project's ten-minute ask window) ═══
{
  fresh();
  const added = await call(H.addTask(as('jwt-a'), PA, { title: 'Check the menu', client_action_required: true }));
  ok('"Add a step" for the client: shared with them and theirs to do, and they are told', added.status === 201 && added.body?.data?.client_action_required === true && added.body?.data?.client_visible === true, JSON.stringify(added.body));
}

// ═══ 5c. Wrap up offers monthly care only to a client with no monthly plan (lib/next_step.ts's rule) ═══
{
  fresh();
  const A = as('jwt-a');
  const open = await call(H.get(A, PA));
  ok('while a step is open the record reads no monthly plan at all (care is for Wrap up)', open.status === 200 && open.body?.data?.care === null, JSON.stringify(open.body?.data?.care));
  for (const t of db.tables.presence_tasks) if (t.project_id === PA) { t.status = 'done'; }
  for (const m of db.tables.presence_milestones) if (m.project_id === PA) { m.status = 'complete'; }
  db.tables.presence_deals = [{ id: rid('7', 1), site_id: SITE_A, title: 'Harbor Bakery website', converted_client_id: CUST, retainer: null, deleted_at: null }];
  db.tables.presence_recurring_invoices = [];
  const none = await call(H.get(A, PA));
  ok('every step done, no retainer and no recurring invoice: no monthly plan, so Wrap up can offer one', none.body?.data?.care?.has_plan === false, JSON.stringify(none.body?.data?.care));
  db.tables.presence_deals[0].retainer = { status: 'active', amount_cents: 15000, interval: 'month' };
  const ret = await call(H.get(A, PA));
  ok('a running retainer is a monthly plan', ret.body?.data?.care?.has_plan === true, JSON.stringify(ret.body?.data?.care));
  db.tables.presence_deals[0].retainer = { status: 'canceled' };
  db.tables.presence_recurring_invoices = [{ id: rid('8', 1), site_id: SITE_A, deal_id: rid('7', 1), status: 'active', deleted_at: null }];
  const rec = await call(H.get(A, PA));
  ok('…so is an active recurring invoice', rec.body?.data?.care?.has_plan === true, JSON.stringify(rec.body?.data?.care));
  db.failMethod.set('presence_recurring_invoices', 'GET');
  db.tables.presence_deals[0].retainer = null;
  const failed = await call(H.get(A, PA));
  ok('a read that fails offers nothing (care null), never "no plan"', failed.status === 200 && failed.body?.data?.care === null, JSON.stringify(failed.body?.data?.care));
  db.failMethod.delete('presence_recurring_invoices');
}

// ═══ 6. the walls ═══
{
  fresh();
  const B = as('jwt-b'), REV = as('jwt-rev');
  const before = JSON.stringify([db.tables.presence_surveys, db.tables.presence_approvals]);
  const doors = [
    ['read its asks', () => H.asks(B, PA), 404],
    ['ask its client a question', () => H.ask(B, PA, { kind: 'question', question: 'Hi?' }), 404],
    ['ask its client for an OK', () => H.ask(B, PA, { kind: 'ok', title: 'Sneaky' }), 404],
    ['ask its client for a review', () => H.review(B, PA), 404],
  ];
  const wrong = [];
  for (const [what, fn, status] of doors) { const r = await call(fn()); if (r.status !== status) wrong.push(`${what}: ${r.status}`); }
  ok('another studio\'s project, by its id: its asks, every kind of ask and the review ask are all a 404', wrong.length === 0, wrong.join('; '));
  const seat = await call(H.ask(REV, PA, { kind: 'question', question: 'Hi?' }));
  const seatList = await call(H.asks(REV, PA));
  const seatReview = await call(H.review(REV, PA));
  ok('a client seat can\'t ask, read the studio\'s list of asks, or send the review ask', seat.status === 403 && seatList.status === 403 && seatReview.status === 403, `${seat.status} ${seatList.status} ${seatReview.status}`);
  ok('…and nothing was written by any of them, and nothing sent', JSON.stringify([db.tables.presence_surveys, db.tables.presence_approvals]) === before && emails.length === 0 && writesTo('presence_surveys', 'presence_approvals', 'presence_project_events').length === 0);
}

// ═══ 7. migration 0637: a milestone with no steps becomes one, once ═══
{
  const readOr = (p) => { try { return read(p); } catch { return ''; } };
  const sql = readOr('supabase/migrations/0637_one_progress_list.sql');
  ok('0637 inserts a step only for a live milestone with no live step of its own (so running it twice adds nothing)', /insert into public\.presence_tasks/i.test(sql) && /not exists\s*\(\s*select 1 from public\.presence_tasks/i.test(sql) && /deleted_at is null/i.test(sql));
  ok('…carrying the milestone\'s title, state and date, hidden from the client, marking where it came from, and never putting back a step removed since', /'milestone'/.test(sql) && /m\.title/.test(sql) && /m\.due_date/.test(sql) && /'normal', false, false, m\.due_date/.test(sql) && /t\.deleted_at is null or t\.source = 'milestone'/.test(sql) && /case when m\.status\s*=\s*'complete' then 'done' else 'todo' end/i.test(sql));
  ok('…and it ends with the ledger note', /select public\.presence_ledger_note\(637, 'one_progress_list'\);/.test(sql));
  const pack = readOr('docs/presence/APPLY-0637-prod.sql');
  ok('the APPLY pack carries the same change and the ledger note', pack.includes('presence_ledger_note(637') && /insert into public\.presence_tasks/i.test(pack));
  const ledger = read('supabase/functions/presence/lib/schema_ledger.ts');
  ok('the code expects 637 at least', Number((ledger.match(/CODE_NEWEST_CHANGE = (\d+)/) || [])[1]) >= 637, (ledger.match(/CODE_NEWEST_CHANGE = (\d+)/) || [])[0]);
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) Deno.exit(1);
