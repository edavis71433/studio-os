// ── Builder item 733: publishing can't get stuck ──
//   deno run --allow-read --allow-env --allow-net tests/presence/publish_stuck_733_test.mjs
// Review of Dec 13 (L05 #9, L11 #18b, L14 #15h): a deploy the host never finished held the site's one-at-a-time
// gate for good; 25 scheduled publishes held by a lock starved every later one; Publish again took any id, a
// failed publish's too.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const restore = pinClock('2026-12-13T20:00:00Z');
const run = async (p) => { const res = await p; return { status: res.status, body: await res.json() }; };
const SITE = 'a7330000-0000-4000-8000-000000000733', LOCKED = 'a7330000-0000-4000-8000-000000000999';
const U = (p, n) => `${p}${String(n).padStart(7, '0')}-0000-4000-8000-000000000733`;
const site = { id: SITE, client_id: 'c7330000-0000-4000-8000-000000000733', status: 'live', edition: 'presence', template_slug: 'business-classic', template_version: '1.0.0' };
const staff = { kind: 'staff', userId: 'b7330000-0000-4000-8000-000000000733', email: 'studio@example.com' };

// ═══ 1. A deploy the host never finishes (L05 #9) ═══
{
  const R = await import('../../supabase/functions/presence/lib/deploy_reconcile.ts');
  db.tables.presence_publishes = [
    { id: U('1', 1), site_id: SITE, status: 'deploying', netlify_deploy_id: 'dep-old', created_at: '2026-12-13T18:30:00Z' },
    { id: U('1', 2), site_id: SITE, status: 'deploying', netlify_deploy_id: 'dep-new', created_at: '2026-12-13T19:40:00Z' },
  ];
  // the host can't be asked here (no key): it answers nothing, as a host that never finishes does
  const old = await R.reconcileOnePublish(db.tables.presence_publishes[0], Date.parse('2026-12-13T20:00:00Z'));
  const recent = await R.reconcileOnePublish(db.tables.presence_publishes[1], Date.parse('2026-12-13T20:00:00Z'));
  ok('1a: a publish still on its way after an hour and a half is failed, so the site can publish again', old === 'abandoned' && db.tables.presence_publishes[0].status === 'failed', `${old} ${db.tables.presence_publishes[0].status}`);
  ok('1b: one twenty minutes old is left to finish', recent === 'pending' && db.tables.presence_publishes[1].status === 'deploying');
}

// ═══ 2. Held scheduled publishes don't starve the rest (L11 #18b) ═══
{
  const S = await import('../../supabase/functions/presence/ops/scheduler.ts');
  const lock = { on: true, at: '2026-12-12T15:40:00Z', by_kind: 'operator', words: 'Launch freeze.' };
  db.tables.presence_sales_templates = [{ id: crypto.randomUUID(), site_id: LOCKED, kind: 'proposal', name: '__publish_lock__', title: '', body: JSON.stringify(lock), deleted_at: null, updated_at: '2026-12-12T15:40:00Z' }];
  db.tables.presence_scheduled_publishes = [];
  for (let i = 0; i < 30; i++) db.tables.presence_scheduled_publishes.push({ id: U('2', i + 1), site_id: LOCKED, snapshot_id: U('f', 1), kind: 'publish', summary: 'Held', scheduled_for: `2026-12-13T0${Math.floor(i / 10)}:${String(i % 10).padStart(2, '0')}:00Z`, status: 'pending', fired_at: null, created_by: 'owner', created_at: '2026-12-12T10:00:00Z' });
  db.tables.presence_scheduled_publishes.push({ id: U('3', 1), site_id: SITE, snapshot_id: U('f', 2), kind: 'publish', summary: 'New prices', scheduled_for: '2026-12-13T19:00:00Z', status: 'pending', fired_at: null, created_by: 'owner', created_at: '2026-12-12T11:00:00Z' });
  db.tables.presence_sites = [{ ...site }, { ...site, id: LOCKED }];
  db.tables.presence_publishes = [];
  db.tables.presence_snapshots = [];
  const r = await S.runDuePublishes(25);
  const mine = db.tables.presence_scheduled_publishes.find((x) => x.id === U('3', 1));
  ok('2a: the publish behind thirty held ones is tried this tick', !!mine.fired_at && mine.status !== 'pending', JSON.stringify({ fired_at: mine.fired_at, status: mine.status, ran: r.ran, considered: r.considered }));
  ok('2b: the held ones still wait, unclaimed', db.tables.presence_scheduled_publishes.filter((x) => x.site_id === LOCKED).every((x) => x.status === 'pending' && !x.fired_at));
}

// ═══ 3. Publish again takes only a version that went live (L14 #15h) ═══
{
  const P = await import('../../supabase/functions/presence/routes/publish.ts');
  db.tables.presence_sales_templates = [];
  db.tables.presence_publishes = [
    { id: U('4', 1), site_id: SITE, status: 'failed', snapshot_id: U('f', 3), created_at: '2026-12-10T10:00:00Z' },
    { id: U('4', 2), site_id: SITE, status: 'live', snapshot_id: U('f', 4), created_at: '2026-12-11T10:00:00Z' },
  ];
  // the failed publish's copy is still kept, so only its status can refuse it
  db.tables.presence_snapshots = [{ id: U('f', 3), site_id: SITE, content: { identity: { business_name: 'Corner Cuts' }, settings: {} }, media_manifest: [], content_contract_version: 1, template_slug: 'business-classic', template_version: '1.0.0', created_at: '2026-12-10T10:00:00Z', dev_customization: null }];
  const req = (id) => new Request('https://fn.example/functions/v1/presence/restore', { method: 'POST', body: JSON.stringify({ publish_id: id }), headers: { 'Content-Type': 'application/json' } });
  const failed = await run(P.handleRestore(req(U('4', 1)), site, staff, {}));
  ok('3a: a publish that failed can\'t be published again', failed.status === 409 && failed.body.error === 'not_restorable' && /never went live/.test(failed.body.message || ''), JSON.stringify(failed.body));
  const junk = await run(P.handleRestore(req('x,id.neq.0'), site, staff, {}));
  ok('3b: an id that isn\'t one never reaches the database', junk.status === 404, JSON.stringify(junk.body));
}

restore();
const failed = results.filter((x) => !x).length;
console.log(`\n════ PUBLISHING CAN'T GET STUCK (builder 733): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
