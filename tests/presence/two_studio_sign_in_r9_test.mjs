// ── Round nine (Dec 13): which studio a sign-in opens, made certain ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/two_studio_sign_in_r9_test.mjs
// presence_agency_members is unique on (agency_id, email), so a person who runs their own studio
// and is on a second studio's team has two active memberships, and agency/auth.ts read one with
// limit=1 and no order: they landed in either studio at random on each sign-in. Now: the studio
// where they are the owner first, then the oldest membership; a paused studio is passed over. The
// team invite says so plainly when the email already runs or works in another studio.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SAM = '5a5a5a5a-0000-4000-8000-000000000001';
const OWN = 'a0a0a0a0-0000-4000-8000-000000000001', OTHER = 'b0b0b0b0-0000-4000-8000-000000000002', THIRD = 'c0c0c0c0-0000-4000-8000-000000000003';
const db = installFakePostgrest({ users: { 'jwt-sam': { id: SAM, email: 'sam@pine.example', aud: 'authenticated' }, 'jwt-sam-2': { id: SAM, email: 'sam@pine.example', aud: 'authenticated' }, 'jwt-sam-3': { id: SAM, email: 'sam@pine.example', aud: 'authenticated' } } });
const A = await import('../../supabase/functions/presence/agency/auth.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');

const agencies = [
  { id: OWN, name: 'Pine Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'studio', branding: {} },
  { id: OTHER, name: 'Harbor Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'studio', branding: {} },
  { id: THIRD, name: 'Cedar Studio', status: 'active', seat_limit: 5, client_limit: 25, plan: 'studio', branding: {} },
];
// Sam was on Harbor's team first (Oct), and started their own studio later (Nov)
const harbor = { id: 'm-harbor', agency_id: OTHER, email: 'sam@pine.example', role: 'designer', status: 'active', user_id: SAM, created_at: '2026-10-01T00:00:00Z' };
const own = { id: 'm-own', agency_id: OWN, email: 'sam@pine.example', role: 'owner', status: 'active', user_id: SAM, created_at: '2026-11-01T00:00:00Z' };

// ═══ the rule, pure ═══
{
  const pick = (rows) => (typeof A.pickMembership === 'function' ? A.pickMembership(rows)?.id : 'missing');
  ok('1: their own studio, where they are the owner, comes first, whatever the order', typeof A.pickMembership === 'function' && pick([harbor, own]) === 'm-own' && pick([own, harbor]) === 'm-own');
  ok('2: with no studio of their own, the oldest membership', pick([{ ...harbor, id: 'late', created_at: '2026-12-01T00:00:00Z' }, harbor]) === 'm-harbor');
  ok('3: a paused studio is passed over (its link says not active)', pick([{ ...own, agency: { status: 'paused' } }, { ...harbor, agency: { status: 'active' } }]) === 'm-harbor');
  ok('4: none open: none', pick([{ ...own, agency: null }]) === undefined && pick([]) === undefined);
}

// ═══ a real sign-in, many times, rows in either order ═══
{
  const seen = new Set();
  for (const [i, order] of [[harbor, own], [own, harbor], [harbor, own]].entries()) {
    db.reset({ presence_agency_members: structuredClone(order), presence_agencies: structuredClone(agencies) });
    A.forgetAgencyMembers();
    const m = await A.resolveAgencyMember(['jwt-sam', 'jwt-sam-2', 'jwt-sam-3'][i]);
    seen.add(m?.agency_id);
  }
  ok('5: every sign-in opens the same studio, their own', seen.size === 1 && seen.has(OWN), JSON.stringify([...seen]));
  db.reset({ presence_agency_members: [harbor, own], presence_agencies: agencies.map((a) => (a.id === OWN ? { ...a, status: 'paused' } : a)) });
  A.forgetAgencyMembers();
  const m = await A.resolveAgencyMember('jwt-sam');
  ok('6: their own studio paused: the studio they work in opens', m?.agency_id === OTHER, JSON.stringify(m));
}

// ═══ the invite says so plainly ═══
{
  db.reset({ presence_agency_members: [own, { id: 'm-cedar', agency_id: THIRD, email: 'kim@cedar.example', role: 'owner', status: 'active', user_id: null, created_at: '2026-09-01T00:00:00Z' }], presence_agencies: structuredClone(agencies) });
  const member = { agency_id: THIRD, member_id: 'm-cedar', email: 'kim@cedar.example', role: 'owner', agency_name: 'Cedar Studio', seat_limit: 5, client_limit: 25, plan: 'studio', branding: {} };
  const principal = { kind: 'staff', userId: null, tenantId: null, role: 'staff', email: 'kim@cedar.example', jwt: 'x', requestId: 't' };
  const before = db.tables.presence_agency_members.length;
  const res = await handleAgency(new Request('http://stub.local/agency/members', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'Sam@Pine.example', role: 'designer' }) }), '/agency/members', 'POST', member, principal, {});
  const b = await res.json();
  ok('7: inviting someone who runs another studio: said plainly, and no seat is written', res.status === 409 && b.error === 'other_studio' && b.message === 'They already work in another studio here. For now one sign-in opens one studio, so they’ll sign in to theirs. Invite another email of theirs to give them a seat here.' && db.tables.presence_agency_members.length === before, JSON.stringify([res.status, b]));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ TWO STUDIOS, ONE SIGN-IN (round nine): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
