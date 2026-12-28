// ── The project of a customer who is gone for good can still be brought back (sales item 501) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/closed_customer_project_501_test.mjs
//
// Delete customer puts their projects aside with them, and Restore brings all of it back. When the customer's
// account closes inside those 30 days there is nobody to restore any more, and the project is still the studio's
// own. It stands in Recently deleted by itself, and comes back by itself: hidden from them, their link still
// ended, no name of theirs on it, and nothing emailed to them.
//   1  the whole story, with the studio's own presses and the round that closes the account
//   2  their record as each way of closing leaves it
//   3  a customer still in Recently deleted keeps theirs, and what can't be read is never guessed
// The database, the email service and the file store are stand-ins. Every name is made up.
import { client, clock, db, front, member, out, owner, quiet, req, settled, site, STUDIO, tally, world } from './elsewhere_world.mjs';
const { ok, done } = tally();
const mod = (p) => import(new URL(`../../supabase/functions/presence/${p}`, import.meta.url).href);
const CU = await mod('routes/customers.ts'), D = await mod('routes/project_delete.ts'), S = await mod('routes/sales.ts'), PR = await mod('routes/projects.ts');
const C = await mod('routes/project_comms.ts'), AS = await mod('routes/project_asks.ts'), CD = await mod('routes/client_delivery.ts');
const L = await mod('commerce/lifecycle.ts'), CR = await mod('lib/client_reminders.ts');
const { runDeletionSweep } = await mod('commerce/deletion.ts');

const T = () => db.tables, uid = () => crypto.randomUUID();
const add = (table, r) => { (T()[table] ||= []).push(r); return r; };
const J = (x) => JSON.stringify(x);
const deleted = async () => (await front(() => S.handleSalesDeleted(site, {}, owner))).body?.data || {};
const restore = (id) => front(() => D.handleProjectRestore('jwt-owner', site, owner, id, {}));
const press = (cid, choice) => front(() => CU.handleCustomerDelete(req('POST', `/sales/customers/${cid}/delete`, { site: choice }), site, owner, cid, {}));
const link = (pid) => T().presence_service_links.find((l) => l.project_id === pid);
const row = (pid) => T().presence_projects.find((p) => p.id === pid);
const EMPTY = ['presence_deleted_customers', 'presence_account_deletions', 'presence_deals', 'presence_deal_tasks', 'presence_form_submissions', 'presence_deleted_rows', 'presence_person_events', 'presence_deal_events', 'presence_customer_endings', 'presence_project_events',
  'presence_tasks', 'presence_milestones', 'presence_approvals', 'presence_surveys', 'presence_deliverables', 'presence_project_messages', 'presence_support_requests', 'presence_invoices', 'survey_responses', 'presence_stripe_accounts', 'presence_media', 'contacts', 'presence_contact_imports'];

/** One customer in use and one who will go, alike in everything: a finished project (the review ask is due three days
 *  on) with a to-do of theirs, an OK with a date and one without, all still open. */
const DAY = 86_400_000;
function start() {
  world('2026-12-10T18:00:00Z');
  for (const t of EMPTY) T()[t] ||= [];
  add('presence_settings', { site_id: STUDIO, review_requests: true, review_request_after_days: 3 });
  const used = client({ name: 'In Use Bakery' }), gone = client({ name: 'Harbor Bakery' });
  for (const c of [used, gone]) {
    c.pid = T().presence_service_links.find((l) => l.customer_client_id === c.cid).project_id;
    const p = row(c.pid); delete p.title; delete p.contact_id;
    Object.assign(p, { name: c === gone ? 'New menu and photos' : 'Autumn website', client_id: c.cid, deal_id: null, description: '', client_visible: true, start_date: null, target_date: null, owner_user_id: null, created_at: '2026-11-01T18:00:00Z', updated_at: '2026-12-01T18:00:00Z', deleted_at: null });
    add('presence_contacts', { id: uid(), site_id: STUDIO, client_id: c.cid, name: c === gone ? 'Dana Harbor' : 'Uma Used', email: c.email, phone: '', company: c.name, deleted_at: null, created_at: '2026-11-01T18:00:00Z', updated_at: '2026-11-01T18:00:00Z' });
  }
  return { used, gone };
}
/** Their own wish to close, asked for before the studio's Delete, and the round that carries it out. */
async function close(c, at) {
  add('presence_account_deletions', { id: uid(), client_id: c.cid, status: 'pending', scheduled_for: new Date(Date.parse(at) - 3_600_000).toISOString(), attempts: 0, error: '', created_at: '2026-11-20T18:00:00Z', updated_at: '2026-11-20T18:00:00Z' });
  clock(at);
  // the closing also asks the file store and the sign-in service, which have nothing of theirs
  const rest = globalThis.fetch, nothing = (b) => new Response(J(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (u, init) => (/\/storage\/v1\/object\//.test(String(u)) ? nothing([]) : /\/auth\/v1\/admin\/users/.test(String(u)) ? nothing({ users: [] }) : rest(u, init));
  try { await quiet(() => runDeletionSweep()); } finally { globalThis.fetch = rest; }
  await settled();
  return T().clients.find((x) => x.id === c.cid)?.status === 'deleted';
}
/** What is open on a project for its client, asked long enough ago to be reminded of at `now`. */
function waiting(c, now) {
  const at = (d) => new Date(Date.parse(now) - d * DAY).toISOString();
  add('presence_project_events', { id: uid(), site_id: STUDIO, project_id: c.pid, kind: 'status_change', actor: 'x', actor_kind: 'staff', client_visible: true, detail: { to: 'complete' }, created_at: at(4) });
  add('presence_tasks', { id: uid(), site_id: STUDIO, project_id: c.pid, milestone_id: null, title: 'Send your photos', detail: '', status: 'todo', priority: 'normal', client_visible: true, client_action_required: true, due_date: null, sort_order: 0, asked_at: at(4), last_reminded_at: null, created_at: at(4), updated_at: at(4), deleted_at: null });
  const okay = (x) => add('presence_approvals', { id: uid(), site_id: STUDIO, project_id: c.pid, subject_type: 'custom', subject_id: null, title: 'The home page', summary: '', status: 'pending', client_visible: true, due_date: null, last_reminded_at: null, requested_at: at(4), created_at: at(4), decided_at: null, deleted_at: null, ...x });
  okay({}); okay({ due_date: at(1).slice(0, 10) });
}
/** Every round that writes to a project's client, on a finished project and on one under way. */
async function rounds(...them) {
  out.mails.length = 0;
  for (const status of ['complete', 'active']) {
    for (const c of them) row(c.pid).status = status;
    await quiet(() => L.runReviewRequests()); await quiet(() => CR.runClientReminders()); await quiet(() => L.runApprovalReminders()); await settled();
  }
  return out.mails.map((m) => m.to);
}

// ═══ 1. the whole story, with each answer to "what happens to their website" ═══
for (const choice of ['trash', 'keep']) {
  const { used, gone } = start(), tag = choice === 'trash' ? 'their website in the Trash' : 'their website kept on Sites';
  const d = await press(gone.cid, choice);
  const before = await deleted();
  ok(`${tag}: deleted, they are one row, with the project`, d.status === 200 && (before.customers || []).length === 1 && !(before.projects || []).length, J([d.body, before.customers, before.projects]));
  const shut = await close(gone, '2026-12-20T18:00:00Z');
  const list = await deleted(), mine = (list.projects || [])[0];
  ok(`${tag}: their account closed, the project stands in Recently deleted by itself`, shut && !(list.customers || []).length && (list.projects || []).length === 1 && mine?.id === gone.pid && mine?.name === 'New menu and photos' && !(list.partial || []).length, J([shut, list.customers, list.projects, list.partial]));
  ok('…with no name for whoever it was for', mine?.customer === '', J(mine));

  out.mails.length = 0;
  const back = await restore(gone.pid);
  ok('Restore brings it back by itself', back.status === 200 && back.body?.data?.restored === true && row(gone.pid).deleted_at === null, J(back));
  ok('…and says only the studio sees it', back.body?.data?.note === 'Its customer is gone for good, so only your studio sees it.', J(back.body));
  ok('…hidden from them, and still theirs on file', row(gone.pid).client_visible === false && row(gone.pid).client_id === gone.cid, J(row(gone.pid)));
  ok('…their link stays ended, their people stay deleted, and their deletion stays closed', link(gone.pid).status === 'ended' && T().presence_contacts.find((p) => p.client_id === gone.cid)?.deleted_at && !T().presence_deleted_customers.some((r) => r.restored_at || !r.closed_at), J([link(gone.pid), T().presence_deleted_customers]));
  const roster = await front(() => CD.handleStudioCustomers(req('GET', '/studio/customers'), 'jwt-owner', site, owner, {}));
  ok('…they aren’t on Customers', roster.status === 200 && J((roster.body?.data || []).map((c) => c.client_id)) === J([used.cid]), J(roster.body?.data));
  const after = await deleted();
  ok('…and it has left Recently deleted', !(after.projects || []).length && !(after.customers || []).length, J([after.projects, after.customers]));

  // the project itself works: it is on Projects, it opens, and nothing on it is sent to them
  const listed = await front(() => PR.handleProjects(req('GET', '/projects'), 'jwt-owner', site, owner, {})), opened = await front(() => PR.handleProject(req('GET', `/projects/${gone.pid}`), 'jwt-owner', site, owner, gone.pid, {}));
  const theirs = await front(() => PR.handleProject(req('GET', `/projects/${used.pid}`), 'jwt-owner', site, owner, used.pid, {}));
  ok('its page knows there is nobody to show it to, and the page of the customer in use doesn’t say so', opened.body?.data?.customer_gone === true && theirs.body?.data?.customer_gone === false, J([opened.body?.data?.customer_gone, theirs.body?.data?.customer_gone]));
  ok('it is on Projects, and it opens', (listed.body?.data || []).some((p) => p.id === gone.pid) && opened.status === 200 && opened.body?.data?.project?.id === gone.pid, J([listed.body, opened.status]));
  ok('…with no name or address of theirs in either answer', ![listed, opened].some((r) => /Harbor|Dana|person2@|deleted\.invalid|Deleted account/.test(J(r.body))), J([listed.body, opened.body]).slice(0, 600));
  const said = await front(() => C.handleMessages(req('POST', `/projects/${gone.pid}/messages`, { body: 'Hello', audience: 'client' }), 'jwt-owner', site, owner, gone.pid, {}));
  const asked = await front(() => AS.handleProjectAsks(req('POST', `/projects/${gone.pid}/asks`, { kind: 'ok', title: 'The menu' }), 'jwt-owner', site, owner, gone.pid, {}));
  await settled();
  ok('a message or an ask for them is refused in words, and nothing is emailed', [said, asked].every((r) => r.status === 409 && r.body?.error === 'hidden') && !out.mails.length, J([said, asked, out.mails.map((m) => [m.to, m.subject])]));

  // every round, at a time when each has something to say about both
  const NOW = '2026-12-22T18:00:00Z';
  clock(NOW); for (const c of [used, gone]) waiting(c, NOW);
  const to = await rounds(used, gone);
  ok('no round writes to them, and the customer in use gets theirs', to.length >= 3 && to.every((x) => x.includes(used.email)), J(out.mails.map((m) => [m.to, m.subject])));
  // shown again by hand: there is still nobody to write to
  row(gone.pid).client_visible = true;
  for (const t of ['presence_plan_notices']) T()[t] = [];
  const again = await rounds(gone);
  ok('…not even when the studio turns "hidden" off again', !again.length, J(out.mails.map((m) => [m.to, m.subject])));

  // deleted once more, and brought back once more
  const del = await front(() => D.handleProjectDelete('jwt-owner', site, owner, gone.pid, {}));
  const twice = await deleted(), back2 = await restore(gone.pid);
  ok('deleted again it is listed again, and comes back again', del.status === 200 && J((twice.projects || []).map((p) => [p.id, p.customer])) === J([[gone.pid, '']]) && back2.status === 200 && row(gone.pid).deleted_at === null && link(gone.pid).status === 'ended', J([del.body, twice.projects, back2]));
}

// ═══ 2. their record, as each way of closing leaves it ═══
// The round that closes an account takes the record of their deletion away, or empties and closes it; the one that
// ends the 30 days closes it. Whichever it was, nobody is there to restore.
const wentWith = (gone, x) => { T().presence_deleted_customers = x ? [{ id: uid(), studio_site_id: STUDIO, client_id: gone.cid, name: '', email: '', site_id: gone.ws, site_to_trash: true, ended_links: [link(gone.pid).id], deleted_projects: [gone.pid], deleted_contacts: [], deleted_by: '', deleted_at: '2026-12-10T18:00:00Z', restored_at: null, closed_at: null, ...x }] : []; };
function shut(x) {
  const { used, gone } = start();
  link(gone.pid).status = 'ended'; row(gone.pid).deleted_at = '2026-12-10T18:00:00Z';
  Object.assign(T().clients.find((c) => c.id === gone.cid), { name: 'Deleted account', email: `deleted-${gone.cid}@deleted.invalid`, status: 'deleted' });
  wentWith(gone, x); clock('2026-12-20T18:00:00Z');
  return { used, gone };
}
for (const [how, x] of [['the record is gone', null], ['the record is closed and names nobody', { closed_at: '2026-12-20T17:00:00Z' }]]) {
  const { gone } = shut(x), list = await deleted(), back = await restore(gone.pid);
  ok(`${how}: listed by itself with nobody’s name, and it comes back by itself`, J((list.projects || []).map((p) => [p.id, p.customer])) === J([[gone.pid, '']]) && back.status === 200 && row(gone.pid).deleted_at === null && row(gone.pid).client_visible === false && link(gone.pid).status === 'ended', J([list.projects, back]));
}
{
  // two projects went with them: each comes back by itself, and the second doesn't wake the link of the first
  const { gone } = shut({ closed_at: '2026-12-20T17:00:00Z' }), second = uid();
  add('presence_projects', { ...row(gone.pid), id: second, name: 'Loyalty cards' }); add('presence_service_links', { ...link(gone.pid), id: uid(), project_id: second });
  T().presence_deleted_customers[0].deleted_projects.push(second);
  const list = await deleted(), a = await restore(gone.pid), b = await restore(second);
  ok('two projects: both are listed, both come back, and neither link runs again', (list.projects || []).length === 2 && a.status === 200 && b.status === 200 && [gone.pid, second].every((p) => link(p).status === 'ended' && row(p).client_visible === false && !row(p).deleted_at), J([list.projects, a, b, T().presence_service_links]));
}

// ═══ 3. a customer still in Recently deleted keeps theirs, and what can't be read is never guessed ═══
{
  const { gone } = start();
  await press(gone.cid, 'trash');
  const early = await restore(gone.pid);
  ok('still in Recently deleted: their project waits for them, and it says so', early.status === 409 && early.body?.error === 'customer_deleted' && /^Harbor Bakery is in Recently deleted too\./.test(early.body?.message || '') && row(gone.pid).deleted_at && row(gone.pid).client_visible === true, J(early));
  await front(() => CU.handleCustomerRestore(site, owner, gone.cid, {}));
  ok('…and with them back it is back too, shown to them as it was', !row(gone.pid).deleted_at && row(gone.pid).client_visible === true && link(gone.pid).status === 'active', J([row(gone.pid), link(gone.pid)]));
}
{
  const { gone } = shut({ closed_at: '2026-12-20T17:00:00Z' });
  out.refuse.push({ method: 'GET', has: 'presence_deleted_customers' });
  const blind = await restore(gone.pid), list = await deleted();
  out.refuse.length = 0;
  ok('whether they are still there can’t be read: nothing is brought back, and it says to try again', blind.status === 502 && /Try again/.test(blind.body?.message || '') && row(gone.pid).deleted_at && row(gone.pid).client_visible === true && link(gone.pid).status === 'ended', J(blind));
  ok('…and Recently deleted says its projects couldn’t be read', (list.partial || []).includes('projects') && !(list.projects || []).length, J([list.partial, list.projects]));
  out.refuse.push({ method: 'PATCH', has: 'presence_projects', times: 1 });
  const lost = await restore(gone.pid);
  ok('a step that didn’t save says so, and their link was never touched', lost.status === 502 && row(gone.pid).deleted_at && link(gone.pid).status === 'ended', J(lost));
}

// ═══ 4. an account that closes while they are still on Customers (sales item 532) ═══
// Nobody pressed Delete customer, so nothing of theirs was put aside: the project is shown to them and their link runs. The
// name and address on file are now stand-ins, and every email about the project went to that address.
{
  const { used, gone } = start();
  const shutNow = await close(gone, '2026-12-20T18:00:00Z'), NOW = '2026-12-22T18:00:00Z';
  ok('closed while on Customers: the project is still shown and its link still runs', shutNow && row(gone.pid).client_visible === true && !row(gone.pid).deleted_at && link(gone.pid).status === 'active', J([shutNow, row(gone.pid), link(gone.pid)]));
  clock(NOW); for (const c of [used, gone]) waiting(c, NOW);
  const to = await rounds(used, gone);
  ok('…no round writes to the stand-in address, and the customer in use gets theirs', to.length >= 3 && to.every((x) => x.includes(used.email)), J(out.mails.map((m) => [m.to, m.subject])));
  out.mails.length = 0;
  const said = await front(() => C.handleMessages(req('POST', `/projects/${gone.pid}/messages`, { body: 'Hello', audience: 'client' }), 'jwt-owner', site, owner, gone.pid, {}));
  const asked = await front(() => AS.handleProjectAsks(req('POST', `/projects/${gone.pid}/asks`, { kind: 'ok', title: 'The menu' }), 'jwt-owner', site, owner, gone.pid, {}));
  await settled();
  ok('…nor does the studio’s own message or ask, and neither says an email went', !out.mails.length && said.body?.reached !== 'email' && asked.body?.emailed !== true, J([out.mails.map((m) => [m.to, m.subject]), said, asked]));
  ok('…the page says the message reaches nobody', said.body?.reached === 'nobody', J(said.body));
  // the one door every email goes through says no by itself, whoever asks it
  const { sendEmail } = await import('../../supabase/functions/presence/commerce/account.ts'), result = {}, went = await quiet(() => sendEmail(`deleted-${gone.pid}@deleted.invalid`, 'Hello', '<p>Hello</p>', undefined, { critical: true, result }));
  ok('…and nothing else can send to such an address', went === false && result.why === 'suppressed' && !out.mails.length, J([went, result, out.mails.length]));
}
void member;
done();
