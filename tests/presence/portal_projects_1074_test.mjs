// ── Builder items 1074, 1053 and 1057: which project the portal's Home goes by, and what it counts ──
//   deno run --allow-read --allow-env --allow-net tests/presence/portal_projects_1074_test.mjs
// 1074: a finished project stood first in "Your projects", and "Send a file" opened on it. The server gives a client
//       their projects running first now, and a file is offered to the ones still open.
// 1053: with no project running, a closed one's date read as the launch day.
// 1057: Home's first line gave a smaller number of things that need them than the list right under it.
// The real route against the in-memory PostgREST (harbor_world.mjs), and client.html's own functions. Made-up names.
import { fresh, theirs, row, db, rid, ok, done, SITE_A, CUST, RUN, BAD, project, T1 } from './harbor_world.mjs';
import { liftFrom } from './page_fns.mjs';

// ═══ the server's order ═══
fresh();
{
  const DONE = rid('a', 31), OFF = rid('a', 32), HOLD = rid('a', 33);
  db.tables.presence_projects.push(
    project(DONE, SITE_A, 'Harbor logo', { client_id: CUST, status: 'complete', updated_at: '2026-12-22T09:00:00Z' }),
    project(OFF, SITE_A, 'Harbor flyers', { client_id: CUST, status: 'archived', updated_at: '2026-12-22T10:00:00Z' }),
    project(HOLD, SITE_A, 'Harbor shop', { client_id: CUST, status: 'on_hold', updated_at: '2026-12-22T08:00:00Z' }));
  [DONE, OFF, HOLD].forEach((id, i) => db.tables.presence_service_links.push({ id: rid('6', 40 + i), project_id: id, agency_site_id: SITE_A, customer_client_id: CUST, customer_site_id: null, deal_id: null, status: 'active', created_at: T1 }));
  const r = await theirs().projects();
  const got = (r.body?.data || []).map((p) => p.id);
  ok('a client’s projects come running first (the newest of them first), then on hold, done and closed', JSON.stringify(got) === JSON.stringify([BAD, RUN, HOLD, DONE, OFF]), JSON.stringify(r.body?.data?.map((p) => [p.name, p.status])));
  row('presence_projects', RUN).status = 'complete'; row('presence_projects', BAD).status = 'archived';
  const none = await theirs().projects();
  ok('…with none running, the one on hold is first, never a finished one', (none.body?.data || [])[0]?.id === HOLD, JSON.stringify(none.body?.data?.map((p) => [p.name, p.status])));
}

// ═══ the page ═══
/** One of the page's own functions with these projects in hand. A name the page doesn't have yet answers null. */
const lift = (names, scope) => { try { return liftFrom('client.html', names, { scope }); } catch { return null; } };
const P = (id, status, target_date = null) => ({ id, name: id, status, target_date });
const hero = (projects) => lift(['heroProject'], { PORTAL: { projects } }).heroProject();
ok('the launch day is taken from a running project', hero([P('a', 'complete', '2027-01-15'), P('b', 'active', '2027-02-02')])?.id === 'b');
ok('…and from none when none is running: a finished, closed or paused one’s date is no launch day', hero([P('a', 'complete', '2027-01-15'), P('b', 'archived', '2027-01-20'), P('c', 'on_hold', '2027-01-30')]) === null);
const sendTo = (projects) => (lift(['projOpen', 'shareProjects'], { SHARE_PROJECTS: null, PORTAL: { projects } })?.shareProjects() || []).map((p) => p.id);
ok('a file is offered to the projects still open, in the list’s order', JSON.stringify(sendTo([P('a', 'complete'), P('b', 'active'), P('c', 'on_hold'), P('d', 'archived')])) === '["b","c"]');
ok('…and to the finished ones only when nothing else is there to take it', JSON.stringify(sendTo([P('a', 'complete'), P('d', 'archived')])) === '["a","d"]');

done('THE PORTAL GOES BY THE PROJECT THAT IS RUNNING (1074, 1053)');
