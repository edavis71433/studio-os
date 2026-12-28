// ── Sales item 476: a project started from a deal takes the client's own name for the work ───
//   deno run --allow-read --allow-env --allow-net tests/presence/project_names_476_test.mjs
// A deal's title is the studio's own label ("Pine Street, cheap"). Start building gave it to the project, and the
// client read it in their portal, on their bell and in every email about the project. It takes the name their
// proposal carries now, as their invoices do (sales items 273 and 446). Projects there already keep their names, and
// the studio is shown once which of them still carry their deal's title. The real routes against the in-memory
// PostgREST (harbor_world.mjs); made-up names only.
//   1  Start building, and + New project from a deal: the client's name for the work
//   2  with no proposal of its own name: their own name, never the deal's title
//   3  the projects there already: which are on the list, what the client calls each, and which are not
//   4  the list is shown once; a rename takes a project off it
//   5  a read that fails is never "none", and the walls
import { fresh, H, A, as, theirs, row, db, net, rid, call, req, cors, mod, missing, ok, done, RO, P, SITE_A, SITE_B, SITE_C, CUST, SOLO, CLIENT_A, RUN, BAD, ONE, DEAL_BAD, DEAL_ONE, DEAL_NEW, PERSON, T0, T1, project, deal, quiet } from './harbor_world.mjs';

const N = await mod('routes/project_names.ts').catch(() => ({}));
const names = {
  read: (w = A()) => call(N.handleProjectNames ? N.handleProjectNames(req('GET', '/projects/names'), w.jwt, w.site, w.principal, cors) : missing()),
  looked: (w = A()) => call(N.handleProjectNames ? N.handleProjectNames(req('POST', '/projects/names', {}), w.jwt, w.site, w.principal, cors) : missing()),
};
const proposal = (n, deal_id, title, extra = {}) => ({ id: rid('4', n), site_id: SITE_A, deal_id, title, status: 'accepted', page: null, line_items: [], created_at: T1, updated_at: T1, deleted_at: null, ...extra });
const PRIVATE = 'Pine Street, cheap';
const begin = (setUp) => { fresh(); row('presence_deals', DEAL_NEW).title = PRIVATE; if (setUp) setUp(); };
const made = () => db.tables.presence_projects.find((p) => p.deal_id === DEAL_NEW);
const everywhere = () => JSON.stringify({ p: db.tables.presence_projects, e: db.tables.presence_project_events, t: db.tables.presence_tasks, n: db.tables.presence_plan_notices, m: net.emails });

// ═══ 1. the client's name for the work ═══
{
  begin(() => { db.tables.presence_proposals = [proposal(1, DEAL_NEW, 'Proposal', { page: { cover: { title: 'A new website for Pine Street Books' } } })]; });
  const r = await H.convert(DEAL_NEW, {});
  ok('Start building: the project is called what the client’s proposal calls the work', r.status === 200 && made()?.name === 'A new website for Pine Street Books', JSON.stringify([r.body, made()?.name]));
  ok('…and the deal’s own title is nowhere the client reads: the project, its history, its steps, an email', !everywhere().includes(PRIVATE), everywhere().slice(everywhere().indexOf(PRIVATE) - 120));
  ok('…while the deal keeps its title for the studio', row('presence_deals', DEAL_NEW).title === PRIVATE);

  begin(() => { db.tables.presence_proposals = [proposal(1, DEAL_NEW, 'Bookshop website and booking page', { status: 'sent' })]; });
  await H.convert(DEAL_NEW, {});
  ok('a proposal still out with them names it too', made()?.name === 'Bookshop website and booking page', made()?.name);

  begin(() => {
    db.tables.presence_proposals = [proposal(1, DEAL_NEW, 'Bookshop website')];
    Object.assign(row('presence_deals', DEAL_NEW), { stage: 'won', converted_client_id: CUST, converted_site_id: SITE_C, converted_at: T1 });
  });
  const from = await call(P.handleProjects(req('POST', '/projects', { deal_id: DEAL_NEW }), 'jwt-a', A().site, A().principal, cors));
  ok('a project made from a deal on the Projects page: the same', from.status === 201 && made()?.name === 'Bookshop website', JSON.stringify([from.body, made()?.name]));
  const again = await H.convert(DEAL_NEW, {});
  ok('…and Start building pressed again keeps that project and its name', again.status === 200 && db.tables.presence_projects.filter((p) => p.deal_id === DEAL_NEW && !p.deleted_at).length === 1 && made().name === 'Bookshop website', JSON.stringify(again.body));
}

// ═══ 2. nothing names the work ═══
{
  begin();
  await H.convert(DEAL_NEW, {});
  ok('no proposal: it takes the customer’s own name, never the deal’s title', made()?.name === 'Pine Street Books', made()?.name);
  begin(() => { db.tables.presence_proposals = [proposal(1, DEAL_NEW, 'Proposal')]; });
  await H.convert(DEAL_NEW, {});
  ok('a proposal called only "Proposal" names nothing: the same', made()?.name === 'Pine Street Books', made()?.name);
  begin(() => { row('presence_deals', DEAL_NEW).title = 'Pine Street Books'; });
  await H.convert(DEAL_NEW, {});
  ok('a deal titled with the customer’s own name: that name is theirs, so it is used', made()?.name === 'Pine Street Books', made()?.name);
  // a customer saved before sales item 495, from a deal with nobody on it, carries that deal's title
  begin(() => {
    db.tables.clients.push({ id: rid('1', 7), name: PRIVATE, email: null, contact_email: null, contact_id: null });
    Object.assign(row('presence_deals', DEAL_NEW), { contact_id: null, stage: 'won', converted_client_id: rid('1', 7), converted_at: T1 });
  });
  await H.convert(DEAL_NEW, {});
  ok('a customer who took a deal’s title once, before 495: the project is a New project, not that title', made()?.name === 'New project', made()?.name);
  begin(() => { db.tables.presence_proposals = [proposal(1, DEAL_NEW, 'Bookshop website')]; net.failWhen = (m, u) => m === 'GET' && u.includes('/presence_proposals?'); });
  await H.convert(DEAL_NEW, {});
  net.failWhen = null;
  ok('the proposals can’t be read: the project is still made, and never with the deal’s title', !!made() && made().name === 'Pine Street Books', made()?.name);
}

// ═══ 3. the projects there already ═══
const HIDDEN = rid('a', 21), CLOSED = rid('a', 22), GONE = rid('a', 23), NAMED = rid('a', 24), PLAIN = rid('a', 25), BARE = rid('a', 26);
const D2 = (n) => rid('d', 20 + n);
const before = () => {
  fresh();
  const of = (id, n, name, extra = {}) => project(id, SITE_A, name, { client_id: CUST, deal_id: D2(n), ...extra });
  db.tables.presence_projects.push(
    of(HIDDEN, 1, 'Harbor, rush job', { client_visible: false }), of(CLOSED, 2, 'Harbor, do not lose', { status: 'complete' }), of(GONE, 3, 'Harbor, no deposit', { deleted_at: T1 }),
    of(NAMED, 4, 'New menu pages'), of(PLAIN, 5, 'Harbor Bakery'), of(BARE, 6, 'Ivy again'));
  const d = (n, title, extra = {}) => deal(D2(n), title, { converted_client_id: CUST, converted_site_id: SITE_C, ...extra });
  db.tables.presence_deals.push(d(1, 'Harbor, rush job'), d(2, '  harbor,  DO NOT lose '), d(3, 'Harbor, no deposit'), d(4, 'New menu pages'), d(5, 'Harbor Bakery'), d(6, 'Ivy again'));
  // BAD was made from "Second website" and still says so; ONE was renamed by the studio
  row('presence_projects', BAD).name = 'Second website'; row('presence_projects', ONE).name = 'Willow Spa website, spring';
  db.tables.presence_proposals = [proposal(1, DEAL_BAD, 'Online ordering for Harbor Bakery'), proposal(2, D2(4), 'New menu pages'), proposal(3, D2(2), 'Proposal', { page: { cover: { title: 'Harbor’s spring menu' } } }), proposal(4, D2(1), 'A quick fix')];
};
{
  before();
  const r = await names.read();
  const list = r.body?.data?.projects || [];
  const of = (id) => list.find((p) => p.id === id);
  ok('the list: a project that still carries its deal’s title, with what the client’s proposal calls it', r.status === 200 && of(BAD)?.name === 'Second website' && of(BAD)?.theirs === 'Online ordering for Harbor Bakery' && of(BAD)?.customer === 'Harbor Bakery', r.text);
  ok('…a finished one too, for they can still open it, whatever the capitals and spaces', of(CLOSED)?.theirs === 'Harbor’s spring menu', r.text);
  ok('…one with no name of its own for the client is offered the customer’s name', of(BARE)?.theirs === 'Harbor Bakery' && of(BARE)?.from === 'customer' && of(BAD)?.from === 'proposal', r.text);
  ok('not on it: one hidden from the client, one deleted, one renamed since, one never from a deal', !of(HIDDEN) && !of(GONE) && !of(ONE) && !of(RUN), r.text);
  ok('…nor one whose deal’s title is the client’s own name for the work, or their own name', !of(NAMED) && !of(PLAIN), r.text);
  ok('the count is the list’s own', r.body?.data?.count === 3 && list.length === 3, r.text);
}

// ═══ 4. once ═══
{
  before();
  const to = await H.patch(A(), BAD, { name: 'Online ordering for Harbor Bakery' });
  const r = await names.read();
  ok('a project given its client’s name leaves the list', to.status === 200 && r.body?.data?.count === 2 && !(r.body?.data?.projects || []).some((p) => p.id === BAD), r.text);
  const t = theirs(); const seen = await t.projects();
  ok('…and the client reads that name', JSON.stringify(seen.body).includes('Online ordering for Harbor Bakery') && !JSON.stringify(seen.body).includes('Second website'), seen.text);
  const l = await names.looked();
  const after = await names.read();
  ok('looked at once, it is not shown again, and nobody’s project was changed by that', l.status === 200 && after.status === 200 && after.body?.data?.count === 0 && after.body?.data?.looked === true && row('presence_projects', CLOSED).name === 'Harbor, do not lose', after.text);
  begin(() => { db.tables.presence_proposals = [proposal(1, DEAL_NEW, 'Bookshop website')]; });
  await H.convert(DEAL_NEW, {});
  const none = await names.read();
  ok('a project made from now on is never on it', none.status === 200 && !(none.body?.data?.projects || []).some((p) => p.id === made()?.id), none.text);
}

// ═══ 5. reads that fail, and the walls ═══
{
  for (const table of ['presence_projects', 'presence_deals', 'presence_proposals', 'clients', 'presence_sales_templates']) {
    before();
    net.failWhen = (m, u) => m === 'GET' && u.includes(`/${table}?`);
    const r = await quiet(() => names.read());
    net.failWhen = null;
    ok(`a read of ${table} that fails is never "none"`, r.status === 502 && r.body?.data === undefined, r.text);
  }
  before();
  const rev = as('jwt-rev'), b = as('jwt-b');
  const no = await names.read(rev);
  ok('a client’s own seat isn’t shown the studio’s titles', no.status === 403 && !no.text.includes('Second website'), no.text);
  const next = await names.read(b);
  ok('another studio sees none of them', next.status === 200 && next.body?.data?.count === 0, next.text);
  await names.looked(b);
  ok('…and its "looked at" is its own', (await names.read()).body?.data?.count === 3);
  ok('saying it was looked at is an edit, for a seat that may edit', RO.memberWriteNeeds('/projects/names', 'POST') === 'edit', String(RO.memberWriteNeeds('/projects/names', 'POST')));
}
done('A PROJECT TAKES THE CLIENT’S NAME FOR THE WORK (sales 476)');
