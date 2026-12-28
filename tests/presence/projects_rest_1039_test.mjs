// ── What follows a project that is hidden or deleted (builder item 1039, Dec 27 2026) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/projects_rest_1039_test.mjs
// (3) a link in an older email to a deleted project opened an empty record; (5) Delete and Hide never said that what the
// client sent still waits for an answer, and it goes from Needs reply with the project; (6) a project named "v2.0" read
// "Your new website" in the portal; (7) a read that failed on our side told the client their project isn't there.
// Real handlers against the in-memory PostgREST, and the portal's own lines. Made-up names only.
import { mod, CD, R, ok, done, quiet, fresh, A, as, H, theirs, row, db, net, rid, req, call, cors, project, event, feedOf, BAD, RUN, ONE, CUST, SOLO, SITE_A, SITE_C, SITE_D, SITE_B } from './harbor_world.mjs';
import { liftFrom } from './page_fns.mjs';

const D = await mod('routes/project_delete.ts');

const record = (q, w = A()) => quiet(() => call(R.handleCrmRecord(req('GET', `/crm/record?${q}`), w.jwt, w.site, w.principal, cors)));
const talk = (q) => quiet(() => call(R.handleCrmMessages(req('GET', `/crm/messages?${q}`), A().jwt, A().site, A().principal, cors)));
const on = async (id = BAD) => (await quiet(() => call(D.handleProjectContents(A().jwt, A().site, A().principal, id, cors)))).body?.data;
const waits = async () => ((await feedOf(A()))?.client_messages || []).some((m) => m.project_id === BAD && m.needs_reply);
const wrote = (n, at, detail = {}, extra = {}) => event(n, BAD, 'message', { from: 'client', ...detail }, { created_at: at, ...extra });

// ═══ (3) an older email's link ═══
{
  fresh();
  const said = 'The croissant photo is too dark';
  db.tables.presence_project_messages.push({ id: rid('1', 77), site_id: SITE_A, project_id: BAD, audience: 'client', body: said, author: 'ivy@harbor.example', author_kind: 'client', created_at: '2026-12-20T18:00:00Z', deleted_at: null });
  await call(D.handleProjectDelete(A().jwt, A().site, A().principal, BAD, cors));
  ok('(its link was ended with it, as they have another)', row('presence_service_links', rid('6', 2)).status === 'ended');
  const r = await record(`project=${BAD}&tab=messages`), id = r.body?.data?.identity || {};
  ok('a link to a deleted project opens the customer it was for', r.status === 200 && id.client_id === CUST && r.body.data.header?.name === 'Harbor Bakery', JSON.stringify([id, r.body?.data?.header]));
  ok('…with the project that is running, never the deleted one', id.project_id === RUN && !r.text.includes(BAD), JSON.stringify(id));
  const can = r.body?.data?.canonical || {};
  ok('…and at their own address, where Messages holds what was said on it', [SITE_C, CUST].includes(can.value) && ((await talk(`client_id=${CUST}`)).body?.data?.items || []).some((i) => i.body === said), JSON.stringify(can));
  db.tables.presence_agencies.push({ ...db.tables.presence_agencies[0], id: rid('7', 2), name: 'Studio B', home_site_id: SITE_B });
  db.tables.presence_agency_members.push({ ...db.tables.presence_agency_members[0], id: rid('8', 2), agency_id: rid('7', 2), email: as('jwt-b').principal.email, user_id: as('jwt-b').principal.userId });
  const next = await record(`project=${BAD}`, as('jwt-b'));
  ok('another studio still reads nothing by it', next.status === 200 && Object.values(next.body?.data?.identity || {}).every((v) => !v) && !next.text.includes('Harbor'), next.text.slice(0, 300));
  const never = await record(`project=${rid('a', 77)}`);
  ok('one that never was names nobody, so the page can say so', never.status === 200 && Object.values(never.body?.data?.identity || {}).every((v) => !v) && never.body?.data?.sections?.overview === false, JSON.stringify(never.body?.data));
  // the customer deleted as well: their links are ended and no deal of theirs is left
  for (const l of db.tables.presence_service_links) if (l.customer_client_id === CUST) l.status = 'ended';
  db.tables.presence_deals = db.tables.presence_deals.filter((d) => d.converted_client_id !== CUST);
  const both = await record(`project=${BAD}`);
  ok('nor whose customer is no longer this studio’s', both.status === 200 && !both.body?.data?.identity?.client_id, JSON.stringify(both.body?.data?.identity));
}

// …and on the job that stands for them now, when each project has a job of its own: the project, the deal and the person of one job
{
  fresh();
  const bads = rid('d', 71), runs = rid('d', 72), like = db.tables.presence_deals.find((d) => d.converted_client_id === CUST);
  db.tables.presence_deals = [
    { ...like, id: bads, title: 'The newer job', created_project_id: BAD, updated_at: '2026-12-22T18:00:00Z' }, { ...like, id: runs, title: 'The job under way', created_project_id: RUN, updated_at: '2026-12-02T18:00:00Z' },
    ...db.tables.presence_deals.filter((d) => d.converted_client_id !== CUST)];
  for (const [p, d] of [[BAD, bads], [RUN, runs]]) { row('presence_projects', p).deal_id = d; db.tables.presence_service_links.find((l) => l.project_id === p).deal_id = d; }
  await call(D.handleProjectDelete(A().jwt, A().site, A().principal, BAD, cors));
  row('presence_deals', bads).updated_at = '2026-12-23T18:00:00Z';   // Delete writes on its deal, which makes it the newest one
  const [old, own] = [await record(`project=${BAD}`), await record(`client_id=${CUST}`)].map((r) => r.body?.data?.identity || {});
  ok('an old link opens the same job as their own address does', old.project_id === RUN && ['project_id', 'deal_id', 'contact_id', 'client_id'].every((k) => old[k] === own[k]), JSON.stringify([old, own]));
}

// ═══ (5) what waits for an answer ═══
{
  fresh();
  db.tables.presence_project_events = [];
  ok('nothing said, nothing waits', (await on())?.waiting === null, JSON.stringify(await on()));
  db.tables.presence_project_events = [wrote(1, '2026-12-18T18:00:00Z'), wrote(2, '2026-12-20T18:00:00Z')];
  ok('(the Inbox has them under Needs reply)', await waits());
  const two = (await on())?.waiting;
  ok('two messages nobody answered are said, and when the newest came', two?.messages === 2 && two.newest === '2026-12-20T18:00:00Z', JSON.stringify(two));
  row('presence_projects', BAD).client_visible = false;
  ok('…and hidden, it leaves Needs reply: that is what the page says first', !(await waits()) && (await on())?.waiting?.messages === 2);
  row('presence_projects', BAD).client_visible = true;
  db.tables.presence_project_events.push(event(3, BAD, 'message', { from: 'studio' }, { created_at: '2026-12-21T18:00:00Z', actor_kind: 'staff' }));
  ok('answered, nothing waits', (await on())?.waiting === null && !(await waits()));
  db.tables.presence_project_events.push(event(4, BAD, 'message', { from: 'studio', internal: true }, { created_at: '2026-12-23T18:00:00Z', client_visible: false }), wrote(5, '2026-12-22T18:00:00Z'));
  ok('a note they never see answers nobody', (await on())?.waiting?.messages === 1, JSON.stringify(await on()));
  db.tables.presence_project_events = [event(6, BAD, 'approval_decided', { from: 'client', decision: 'changes_requested' }), ];
  ok('a change they asked for waits too', JSON.stringify((await on())?.waiting) === JSON.stringify({ messages: 0, newest: '2026-12-21T18:00:00Z' }), JSON.stringify(await on()));
  net.failWhen = (m, u) => m === 'GET' && u.includes('/presence_project_events?');
  const no = await quiet(() => call(D.handleProjectContents(A().jwt, A().site, A().principal, BAD, cors))); net.failWhen = null;
  ok('and when it can’t be read, that is said, never "nothing waits"', no.status === 502, no.text);
}

// ═══ (6) a name is a name ═══
{
  const { projectTitle } = liftFrom('client.html', ['projectTitle'], { scope: {} });
  const reads = (name, all) => projectTitle({ name }, all);
  ok('a name with a dot in it is read as it is', ['v2.0', 'Booking.com', 'Shop v3.1', 'No.5', 'Dr.Kaplan', 'Version 2.0', '2.0', 'Etsy.com listing'].every((n) => reads(n) === n), JSON.stringify(['v2.0', 'Booking.com', 'Shop v3.1', 'No.5', 'Dr.Kaplan', 'Version 2.0', '2.0', 'Etsy.com listing'].map((n) => reads(n))));
  ok('a web address is still "Your new website"', ['juniperfloral.example', 'www.juniperfloral.example', 'https://JuniperFloral.example/', 'shop.juniper-floral.co.uk', 'https://juniperfloral.example/home', ''].every((n) => reads(n) === 'Your new website'));
  const two = [{ name: 'juniperfloral.example' }, { name: 'https://www.juniperyoga.example/' }];
  ok('…and two of them still say which', projectTitle(two[1], two) === 'Your new website (juniperyoga.example)', projectTitle(two[1], two));
}

// ═══ (7) a read that fails ═══
{
  fresh();
  const w = as('jwt-cust', SITE_C), open = () => call(CD.handleClientProject(req('GET', `/client/projects/${BAD}`), w.site, w.principal, BAD, cors)).catch((e) => ({ status: e?.name === 'ReadFailed' || /read/i.test(String(e?.name)) ? 502 : 500, text: String(e) }));
  let n = 0; net.failWhen = (m, u) => m === 'GET' && u.includes('/presence_projects?') && u.includes('target_date') && ++n > 0;
  const r = await quiet(open); net.failWhen = null;
  ok('their project that couldn’t be read is a failed read, never "isn’t here"', n > 0 && r.status === 502, JSON.stringify([n, r.status, r.text]));
  row('presence_projects', BAD).client_visible = false;
  ok('one hidden from them still is', (await open()).status === 404);
}
done('THE REST OF 1039');
