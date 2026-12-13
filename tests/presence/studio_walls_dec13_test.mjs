// ── Round eight: what one studio, one seat or a studio inside a client may change ─────
//   deno run --allow-read --allow-env --allow-net tests/presence/studio_walls_dec13_test.mjs
// The sixth full review (Dec 13 2026):
//   L02 #6  one studio could approve or drop another studio's rollout by its id
// Drives the real agency router (agency/routes.ts handleAgency) on the in-memory PostgREST.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const uuid = (c, n = 1) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(n).padStart(12, '0')}`;
const AGENCY = uuid('a'), SITE_A = uuid('1'), SITE_B = uuid('2'), ORG_A = uuid('3'), ORG_B = uuid('4'), OP_A = uuid('5'), OP_B = uuid('6');
const db = installFakePostgrest();
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const member = (role) => ({ agency_id: AGENCY, member_id: uuid('8'), email: `${role}@studio.example`, role, agency_name: 'Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} });
const P = { kind: 'client', userId: uuid('9'), email: 'owner@studio.example', tenantId: null, role: 'client', jwt: 'jwt', requestId: 't' };
const agency = async (m, method, route, body) => {
  const req = new Request(`http://stub.local/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const res = await handleAgency(req, route, method, m, P, {});
  return { status: res.status, json: await res.json().catch(() => null) };
};

// ═══ 1. L02 #6: a rollout is decided only inside the organization the route checked ═══
{
  db.reset({
    presence_agency_clients: [{ site_id: SITE_A, agency_id: AGENCY, status: 'active' }],
    presence_sites: [{ id: SITE_A, org_id: ORG_A, client_id: uuid('c', 1) }, { id: SITE_B, org_id: ORG_B, client_id: uuid('c', 2) }],
    presence_org_operations: [{ id: OP_A, org_id: ORG_A, status: 'proposed', title: 'Ours' }, { id: OP_B, org_id: ORG_B, status: 'proposed', title: 'Another studio’s' }],
  });
  const theirs = await agency(member('owner'), 'POST', `/agency/organizations/${ORG_A}/rollout/${OP_B}/decide`, { decision: 'approve' });
  const opB = db.tables.presence_org_operations.find((o) => o.id === OP_B);
  ok('another organization\'s rollout, named under our own organization: not found, and it stays as it was', theirs.status === 404 && opB.status === 'proposed', `${theirs.status} ${opB.status}`);
  const abandon = await agency(member('owner'), 'POST', `/agency/organizations/${ORG_A}/rollout/${OP_B}/decide`, { decision: 'abandon' });
  ok('…nor can it be dropped that way', abandon.status === 404 && db.tables.presence_org_operations.find((o) => o.id === OP_B).status === 'proposed');
  const ours = await agency(member('owner'), 'POST', `/agency/organizations/${ORG_A}/rollout/${OP_A}/decide`, { decision: 'approve' });
  ok('our own organization\'s rollout is still decided', ours.status === 200 && db.tables.presence_org_operations.find((o) => o.id === OP_A).status === 'approved', JSON.stringify(ours.json));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ STUDIO WALLS (round eight): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
