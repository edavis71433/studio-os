// ── Builder item 764 (finding F507): Settings says how much of the plan is in use ──
//   deno run --allow-read --allow-env --allow-net tests/presence/plan_limits_764_test.mjs
// Settings asks GET /agency/limits for the seats and sites the studio uses and what its plan allows
// ("1 of 3 seats", "4 of 10 sites"). The numbers are the ones the doors go by: an invite counts the
// active seats, and + New site counts every site out of the Trash, never a workspace made only for a
// customer's portal. The plan is its owner's to see, so everyone else on the team gets the seats in use
// and no limit. A count that failed is an error, never a number.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const AG = uuid('a'), OTHER = uuid('f'), UID = uuid('b');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } } });
const inner = globalThis.fetch;
let drop = '';   // a table whose reads never arrive
globalThis.fetch = (url, init = {}) => (drop && new URL(String(url)).pathname.endsWith('/' + drop) ? Promise.reject(new TypeError('connection reset')) : inner(url, init));
const seat = (n, more = {}) => ({ id: uuid(String(n)), agency_id: AG, email: `p${n}@studio.test`, role: 'support', status: 'active', ...more });
const listed = (n, status, more = {}) => ({ id: uuid(String(n)), agency_id: AG, site_id: crypto.randomUUID(), status, portal_only: false, ...more });
const world = () => db.reset({
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', plan: 'agency', seat_limit: 3, client_limit: 10 }],
  presence_agency_members: [seat(1, { role: 'owner' }), seat(2), seat(3, { status: 'revoked' }), seat(4, { agency_id: OTHER })],
  presence_agency_clients: [listed(1, 'active'), listed(2, 'active'), listed(3, 'active'), listed(4, 'archived'), listed(5, 'trashed'), listed(6, 'active', { portal_only: true }), listed(7, 'active', { agency_id: OTHER })],
});
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const limits = async (role) => {
  const member = { agency_id: AG, member_id: uuid('1'), email: 'p1@studio.test', role, agency_name: 'Bright Studio', seat_limit: 3, client_limit: 10, plan: 'agency', branding: {}, home_site_id: null };
  const e = console.error; console.error = () => {};
  const r = await handleAgency(new Request('https://fn.test/functions/v1/presence/agency/limits', { headers: { 'x-dds-user-jwt': 'jwt-owner' } }), '/agency/limits', 'GET', member, { kind: 'client', userId: UID, email: 'p1@studio.test' }, {}).finally(() => { console.error = e; });
  return { status: r?.status ?? 0, body: await r?.json().catch(() => null) };
};

world();
const own = await limits('owner');
ok('the owner reads the seats in use and what the plan allows: 2 of 3', own.status === 200 && own.body?.data?.seats?.used === 2 && own.body.data.seats.limit === 3, `${own.status} ${JSON.stringify(own.body)}`);
ok('…and the sites as + New site counts them: archived ones count, the Trash and a portal-only workspace don’t', own.body?.data?.sites?.used === 4 && own.body.data.sites.limit === 10, JSON.stringify(own.body));
for (const role of ['admin', 'account_manager', 'content_strategist', 'designer', 'developer', 'support', 'readonly']) {
  const r = await limits(role);
  ok(`${role}: the seats in use, and nothing about the plan`, r.status === 200 && JSON.stringify(r.body) === '{"data":{"seats":{"used":2}}}', `${r.status} ${JSON.stringify(r.body)}`);
}
ok('someone whose role reads nothing is refused', (await limits('none')).status === 403);

for (const [table, what] of [['presence_agency_members', 'seats'], ['presence_agency_clients', 'sites']]) {
  world(); db.fail.add(table);
  const r = await limits('owner');
  ok(`the ${what} couldn’t be counted: an error that says so, never a number`, r.status === 502 && r.body?.error === 'read_failed' && /couldn.t count/.test(r.body.message) && !r.body.data, `${r.status} ${JSON.stringify(r.body)}`);
  db.fail.clear(); drop = table;
  const d = await limits('owner'); drop = '';
  ok(`…the same when that read never arrives`, d.status === 502 && d.body?.error === 'read_failed', `${d.status} ${JSON.stringify(d.body)}`);
}
world(); db.fail.add('presence_agency_clients');
ok('a teammate’s answer doesn’t wait on the sites, which it never tells', (await limits('support')).status === 200);
db.fail.clear();

const passed = results.filter(Boolean).length;
console.log(`\n════ PLAN LIMITS (builder item 764, F507): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
Deno.exit(passed === results.length ? 0 : 1);
