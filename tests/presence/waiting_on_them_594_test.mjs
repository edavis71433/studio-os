// ── "Waiting on them" is one rule on Home and on Projects (builder item 594) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/waiting_on_them_594_test.mjs
// Home's "Waiting on them" listed proposals, agreements and invoices. A project whose file waited for the client's OK,
// with two to-dos of theirs, wasn't there at all, while Projects said "1 waiting on them". GET /sales/waiting gives Home
// the studio's projects that wait on their client, by the rule Projects' board already uses (lib/service_delivery.ts).
// Here the same rows go through both: the real progress read with the page's own isWaiting, and Home's read.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ columns: true });
const P = await import('../../supabase/functions/presence/routes/projects.ts');
const { projectWaits } = await import('../../supabase/functions/presence/lib/service_delivery.ts');
const W = await import('../../supabase/functions/presence/routes/waiting.ts').catch(() => null);

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HOME = id('a', 1), OTHER = id('a', 2), CSITE = id('a', 3), BAKERY = id('b', 1), PAT = id('b', 2);
const site = { id: HOME, client_id: id('b', 9), status: 'live', edition: 'presence' };
const staff = { kind: 'staff', userId: 'u1', email: 'owner@studio.test', requestId: 't' };
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const proj = (n, over = {}) => ({ id: id('c', n), site_id: HOME, name: `Project ${n}`, status: 'active', client_id: null, client_visible: true, deal_id: null, deleted_at: null, created_at: `2026-11-0${n}T00:00:00Z`, ...over });
const task = (n, p, over = {}) => ({ id: id('d', n), site_id: HOME, project_id: id('c', p), title: `Step ${n}`, status: 'todo', client_action_required: false, client_visible: true, source: 'manual', milestone_id: null, sort_order: n, due_date: null, created_at: `2026-12-0${Math.min(9, n)}T00:00:00Z`, deleted_at: null, ...over });
const okd = (n, p, over = {}) => ({ id: id('e', n), site_id: HOME, project_id: id('c', p), title: `File ${n}`, status: 'pending', client_visible: true, created_at: `2026-12-1${n}T00:00:00Z`, deleted_at: null, ...over });
const theirs = { client_action_required: true };
const world = () => ({
  presence_projects: [
    proj(1, { name: 'Website redesign', client_id: BAKERY }),          // a file waits for their OK, and two to-dos are theirs further on
    proj(2, { name: 'Menu page', client_id: PAT }),                    // the next step is theirs
    proj(3, { name: 'Booking' }),                                      // theirs only after the studio's next step
    proj(4, { name: 'Paused', status: 'on_hold' }), proj(5, { name: 'Finished', status: 'complete' }),
    proj(6, { name: 'Removed', deleted_at: '2026-12-01T00:00:00Z' }), proj(7, { name: 'Another studio’s', site_id: OTHER }),
    proj(8, { name: 'Taken back' }),                                   // its only request was taken back
  ],
  presence_tasks: [
    task(1, 1), task(2, 1, { ...theirs, title: 'Send your photos' }), task(3, 1, { ...theirs, title: 'Confirm the pages' }), task(4, 1, { ...theirs, title: 'Sent already', status: 'done' }),
    task(5, 2, { ...theirs, title: 'Share your logo' }), task(6, 2),
    task(7, 3), task(8, 3, theirs),
    task(9, 4, theirs), { ...task(9, 7, theirs), id: id('d', 77), site_id: OTHER },
  ],
  presence_approvals: [okd(1, 1, { title: 'Logo options' }), okd(2, 4), okd(3, 5), okd(4, 6), okd(5, 8, { deleted_at: '2026-12-15T00:00:00Z' }), okd(6, 8, { status: 'approved' })],
  presence_milestones: [],
  presence_service_links: [{ id: id('f', 1), agency_site_id: HOME, project_id: id('c', 1), customer_client_id: BAKERY, customer_site_id: CSITE, status: 'active' }],
  presence_identity: [{ site_id: CSITE, business_name: 'Maple Street Bakery' }],
  clients: [{ id: BAKERY, name: 'Jo Rivers', email: 'jo@bakery.example' }, { id: PAT, name: 'Pat Lee', email: 'pat@example.com' }],
  presence_deals: [], presence_contacts: [],
});

// Projects' answer, by the page's own rule: isRunning and isWaiting as projects.html has them
const page = Deno.readTextFileSync(new URL('../../projects.html', import.meta.url));
const line = (name) => page.split('\n').find((l) => l.startsWith(`const ${name}=`));
const isWaitingOf = new Function('REPORTS', `${line('isRunning')}\n${line('isWaiting')}\nreturn isWaiting;`);
const projectsSay = async () => {
  const all = db.tables.presence_projects.filter((p) => p.site_id === HOME && !p.deleted_at);
  const r = await res(await P.handleProjectsProgress(new Request(`https://fn.test/projects/progress?ids=${all.map((p) => p.id).join(',')}`), '', site, staff, {}));
  return all.filter(isWaitingOf(r.body.data)).map((p) => p.id).sort();
};
const home = async () => (W ? await res(await W.handleSalesWaiting(site, {})) : { status: 0, body: null });

db.reset(world());
const onProjects = await projectsSay();
ok('Projects says two wait on them: the one with a file to approve, and the one whose next step is theirs', JSON.stringify(onProjects) === JSON.stringify([id('c', 1), id('c', 2)]), JSON.stringify(onProjects));
const h = await home(), list = h.body?.data?.projects || [];
ok('Home lists the same projects as Projects, no more and no fewer', h.status === 200 && JSON.stringify(list.map((p) => p.id).sort()) === JSON.stringify(onProjects), JSON.stringify([h.status, list.map((p) => p.name)]));
const redesign = list.find((p) => p.id === id('c', 1)), menu = list.find((p) => p.id === id('c', 2));
ok('…each with how much is theirs: a file to approve and two to-dos', redesign?.approvals === 1 && redesign?.todos === 2 && redesign?.kind === 'approval' && redesign?.title === 'Logo options', JSON.stringify(redesign));
ok('…a step of theirs, by its name', menu?.kind === 'task' && menu?.title === 'Share your logo' && menu?.approvals === 0 && menu?.todos === 1, JSON.stringify(menu));
ok('…the customer by the business’s name, or their own when there is none', redesign?.customer === 'Maple Street Bakery' && menu?.customer === 'Pat Lee', JSON.stringify([redesign?.customer, menu?.customer]));
ok('…and since when, so what has waited longest comes first', String(redesign?.since).startsWith('2026-12-02') && h.body.data.projects[0].id === id('c', 1), JSON.stringify(list.map((p) => [p.name, p.since])));
ok('no made-up column in the read', !(db.madeUp || []).length, JSON.stringify(db.madeUp));

// the two never drift: every mix of an OK, a step of theirs and a step of ours, first or later, in each status
let same = 0, all = 0;
for (const status of ['active', 'on_hold', 'complete']) for (const a of ['none', 'pending', 'approved']) for (const steps of ['', 't', 'o', 'to', 'ot', 'T', 'To', 'Tt', 'Oo']) {
  db.reset({ ...world(), presence_projects: [proj(1, { status })], presence_approvals: a === 'none' ? [] : [okd(1, 1, { status: a })],
    presence_tasks: [...steps].map((s, i) => task(i + 1, 1, { client_action_required: /t/i.test(s), status: /[TO]/.test(s) ? 'done' : 'todo' })) });
  const p = await projectsSay(), q = ((await home()).body?.data?.projects || []).map((x) => x.id);
  all++; if (JSON.stringify(p) === JSON.stringify(q)) same++; else console.log('     differs:', status, a, steps, p.length, q.length);
}
ok(`Home and Projects agree in all ${all} mixes`, same === all && all === 81, `${same} of ${all}`);

// a read that fails is said, never an empty list
db.reset(world());
for (const table of ['presence_projects', 'presence_tasks', 'presence_approvals']) {
  const real = globalThis.fetch;
  globalThis.fetch = async (u, i) => (String(u).includes(`/rest/v1/${table}`) ? new Response('{"message":"boom"}', { status: 500 }) : real(u, i));
  const r = await home().catch((e) => ({ status: 'threw', body: String(e) })); globalThis.fetch = real;
  ok(`${table} can’t be read: Home is told so`, r.status === 502 && !r.body?.data, JSON.stringify(r).slice(0, 160));
}
ok('the rule on its own: a project that isn’t running waits on nobody', projectWaits && projectWaits('on_hold', { tasks: [task(1, 1, theirs)], approvals: [] }) === null && projectWaits('active', { tasks: [task(1, 1, theirs)], approvals: [] })?.todos === 1);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
