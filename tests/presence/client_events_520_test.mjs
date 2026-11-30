// ── A client's upload and a client's ticked to-do reach the studio's Inbox (builder item 520) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/client_events_520_test.mjs
//
// Found Nov 29 2026: the client door (routes/client_delivery.ts clientEvent) writes a project
// event when a client uploads a file ('client_upload') or ticks their to-do ('task_done'), and that
// row is the studio's Inbox feed for it. The database's kind list never had either kind, so both
// were refused (production: 8 uploads and 12 ticks, 0 feed rows). Migration 0307 adds them, and
// 'checklist_steps_added', keeping every kind already there.
//
// Drives the real handlers on the repo's pretend database, holding the event kind list the way the
// database does: first production's list before 0307, then the list migration 0307 itself writes.
//   PART A — before 0307: the client's actions save, but the studio's Inbox never hears of them.
//   PART B — with 0307's list: the upload is a conversation row waiting on the studio; the tick is
//            news on the same row, not a question; both are stamped as the client's.
//   PART C — the studio's own "standard steps added" line saves too.
import { installFakePostgrest } from './fake_pgrst.mjs';
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// production's kind list on Nov 29 (pg_constraint, read that day), and 0307's
const PROD_KINDS = ['project_created', 'status_change', 'task_created', 'task_status_change', 'milestone_created', 'milestone_completed', 'note', 'client_action',
  'deliverable_added', 'approval_requested', 'approval_decided', 'message', 'survey_requested', 'survey_submitted', 'support_opened', 'support_message', 'support_resolved'];
const sql = Deno.readTextFileSync(new URL('../../supabase/migrations/0307_client_event_kinds.sql', import.meta.url));
const listed = [...(sql.slice(sql.indexOf('want text[] := array['), sql.indexOf('];', sql.indexOf('want text[] := array[')))).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const AFTER_0307 = [...new Set([...PROD_KINDS, ...listed])];   // the pack keeps what is there and adds its own

const kinds = { kind: PROD_KINDS };
const db = installFakePostgrest({ strict: { presence_project_events: { check: kinds } } });
Deno.env.set('SERVICE_ROLE_KEY', 'svc-key');
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('RESEND_KEY', 'test-resend-key');
Deno.env.set('SITE_URL', 'https://app.example.com');
const fake = globalThis.fetch;
const mail = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/emails')) { mail.push(JSON.parse(String(init.body))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (u.includes('/storage/v1/')) return new Response(null, { status: 404 });   // no stored-file details: the upload check passes it (fails open)
  return fake(url, init);
};
const warn = console.warn; const lost = [];
console.warn = (...a) => { const s = a.join(' '); if (/LOST an Inbox feed row/.test(s)) lost.push(s); else warn(...a); };

const CD = await import('../../supabase/functions/presence/routes/client_delivery.ts');
const WS = await import('../../supabase/functions/presence/routes/workspace.ts');
const PJ = await import('../../supabase/functions/presence/routes/projects.ts');

const STUDIO = '11111111-1111-4111-8111-111111111111', CSITE = '22222222-2222-4222-8222-222222222222', CUST = '33333333-3333-4333-8333-333333333333';
const PROJ = '44444444-4444-4444-8444-444444444444', TASK = '55555555-5555-4555-8555-555555555555', MEDIA = '66666666-6666-4666-8666-666666666666', STUDIO_OWNER = '77777777-7777-4777-8777-777777777777';
const clientSite = { id: CSITE, client_id: CUST, status: 'live', edition: 'presence' };
const studioSite = { id: STUDIO, client_id: STUDIO_OWNER, status: 'live', edition: 'presence' };
const client = { kind: 'client', userId: '88888888-8888-4888-8888-888888888888', email: 'owner@client.test', jwt: 'j', requestId: 't' };
const OPERATOR = { kind: 'operator', userId: 'op-1', email: 'ops@example.com' };
const world = () => ({
  presence_sites: [{ ...clientSite }, { ...studioSite }],
  presence_identity: [{ site_id: STUDIO, business_name: 'Marlow Studio', email: 'studio@studio.test' }],
  clients: [{ id: CUST, name: 'Harbor Bakery', email: 'owner@client.test' }, { id: STUDIO_OWNER, name: 'Marlow Studio', email: 'studio@studio.test' }],
  presence_service_links: [{ project_id: PROJ, agency_site_id: STUDIO, customer_site_id: CSITE, customer_client_id: CUST, status: 'active', created_at: '2026-11-01T00:00:00Z' }],
  presence_projects: [{ id: PROJ, site_id: STUDIO, name: 'Website build', client_visible: true, status: 'active', deleted_at: null }],
  presence_tasks: [{ id: TASK, site_id: STUDIO, project_id: PROJ, title: 'Send your logo', status: 'todo', client_visible: true, client_action_required: true, source: 'manual', deleted_at: null }],
  presence_media: [{ id: MEDIA, site_id: STUDIO, alt_text: 'Our logo', mime: 'image/png', storage_path: 'site-media/logo.png', deleted_at: null, metadata: { client_upload: true, upload_customer: CUST, upload_project: PROJ } }],
  presence_deliverables: [], presence_project_events: [], presence_plan_notices: [],
});
const req = (body) => new Request('https://x/', { method: 'POST', body: JSON.stringify(body || {}) });
const events = () => db.tables.presence_project_events || [];
const studioThread = async () => {
  const d = (await (await WS.handlePortalFeed('', studioSite, OPERATOR, {})).json()).data;
  return (d?.client_messages || []).find((r) => r.type === 'message' && r.project_id === PROJ) || null;
};
const act = async () => {
  const tick = await CD.handleClientTaskDone(req(), clientSite, client, PROJ, TASK, {});
  const up = await CD.handleClientUploadCreate(req({ media_id: MEDIA, title: 'Our logo' }), clientSite, client, PROJ, {});
  return { tick: tick.status, up: up.status };
};

// ═══ PART A — before 0307 ═══
{
  kinds.kind = PROD_KINDS;
  db.reset(world()); lost.length = 0;
  const r = await act();
  ok('A1: the client\'s tick and upload still save for them', r.tick === 200 && r.up === 201 && db.tables.presence_tasks[0].status === 'done' && db.tables.presence_deliverables.length === 1, JSON.stringify(r));
  ok('A2: …but the database refuses both feed rows (tried twice, then logged as lost)', events().length === 0 && lost.length === 2 && lost.some((l) => /kind=task_done/.test(l)) && lost.some((l) => /kind=client_upload/.test(l)));
  ok('A3: …so the studio\'s Inbox never hears of either', (await studioThread()) === null);
}

// ═══ PART B — with 0307's list ═══
{
  kinds.kind = AFTER_0307;
  ok('B0: 0307 keeps every kind production had, and adds the client\'s two and the studio\'s checklist line', PROD_KINDS.every((k) => AFTER_0307.includes(k)) && ['client_upload', 'task_done', 'checklist_steps_added', 'client_reminded'].every((k) => AFTER_0307.includes(k)));
  db.reset(world()); lost.length = 0; mail.length = 0;
  const r = await act();
  ok('B1: both feed rows land, stamped as the client\'s and shown to them', r.tick === 200 && r.up === 201 && lost.length === 0 && events().some((e) => e.kind === 'task_done' && e.detail?.from === 'client' && e.client_visible === true) && events().some((e) => e.kind === 'client_upload' && e.detail?.from === 'client' && e.detail?.title === 'Our logo'));
  const t = await studioThread();
  ok('B2: the studio\'s Inbox has the client\'s conversation row, with both', !!t && t.count === 2 && t.client === 'Harbor Bakery', JSON.stringify(t));
  ok('B3: …waiting on the studio, because a file came in', t && t.needs_reply === true && t.tier === 'needs_you');
  ok('B4: the upload\'s email to the studio still goes, as before', mail.some((m) => m.to === 'studio@studio.test'));
  // a tick alone is progress, not a question
  db.reset(world());
  await CD.handleClientTaskDone(req(), clientSite, client, PROJ, TASK, {});
  const only = await studioThread();
  ok('B5: a ticked to-do alone reaches the Inbox as news on the client\'s row, not something to answer', !!only && only.count === 1 && only.needs_reply === false && only.tier === 'update', JSON.stringify(only));
}

// ═══ PART C — the studio's own checklist line ═══
{
  kinds.kind = AFTER_0307;
  db.reset(world());
  await PJ.projectEvent(STUDIO, PROJ, 'checklist_steps_added', OPERATOR, false, { keys: ['kickoff'], count: 1 });
  ok('C1: "standard steps added" is kept in the project\'s history now', events().some((e) => e.kind === 'checklist_steps_added' && e.client_visible === false));
  kinds.kind = PROD_KINDS;
  db.reset(world());
  await PJ.projectEvent(STUDIO, PROJ, 'checklist_steps_added', OPERATOR, false, { keys: ['kickoff'], count: 1 });
  ok('C2: …it was refused before 0307 too', events().length === 0);
}

console.warn = warn;
const failed = results.filter((p) => !p).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
