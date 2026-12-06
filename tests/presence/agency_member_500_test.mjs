// ── Builder item 500: the studio member, read in one trip and remembered for a minute ──
//   deno run --allow-read --allow-env --allow-net tests/presence/agency_member_500_test.mjs
// Every /agency call read the member, then the studio, two trips in a row, never remembered:
// Home's seven calls spent 14 trips before any work (the Nov 29 review, file 15, finding 7).
// This drives the real resolveAgencyMember on a stand-in PostgREST that embeds the way the real
// one does (a select naming presence_agencies through the member row's link brings the studio):
//   1  one trip brings the member and the studio; a paused studio is still refused
//   2  the answer is kept a minute per worker: Home's seven calls share one lookup, the next visit
//      makes none, and after the minute it is read again
//   3  a refusal is never kept; a write in this worker to the member or studio tables forgets
//      every kept answer at once; each caller gets its own copy
//   4  a server that doesn't embed is asked for the studio on its own, as before
import { pinClock } from './clock.mjs';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'svc', SUPABASE_ANON_KEY: 'anon' })) Deno.env.set(k, v);
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const AG = 'a5000000-0000-4000-8000-000000000001', UID = 'b5000000-0000-4000-8000-000000000001', NEW_UID = 'b5000000-0000-4000-8000-000000000002';
const USERS = { 'jwt-owner': { id: UID, email: 'owner@studio.example' }, 'jwt-new': { id: NEW_UID, email: 'new@studio.example' } };
let DB, trips, embeds = true;
const reset = () => {
  DB = {
    presence_agency_members: [{ id: 'm1', agency_id: AG, email: 'owner@studio.example', role: 'owner', user_id: UID, status: 'active' }],
    presence_agencies: [{ id: AG, name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'studio', branding: { accent: '#5b3fa0' }, status: 'active' }],
  };
  trips = [];
};
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  const token = (new Headers(init.headers).get('Authorization') || '').replace(/^Bearer /, '');
  if (u.pathname === '/auth/v1/user') return USERS[token] ? json({ ...USERS[token], email_confirmed_at: '2026-01-01T00:00:00Z' }) : json({}, 401);
  const table = u.pathname.replace('/rest/v1/', '');
  trips.push(`${method} ${table}`);
  if (method === 'PATCH') { const id = (u.searchParams.get('id') || '').replace(/^eq\./, ''); const row = DB[table].find((r) => r.id === id); if (row) Object.assign(row, JSON.parse(String(init.body))); return json([]); }
  if (table === 'presence_agency_members') {
    const or = u.searchParams.get('or') || '', byUid = (u.searchParams.get('user_id') || '').replace(/^eq\./, '');
    const rows = DB.presence_agency_members.filter((m) => m.status === 'active' && (byUid ? m.user_id === byUid : or.includes(`user_id.eq.${m.user_id}`) || or.includes(`email.eq.${m.email}`)));
    const embed = embeds && /agency:presence_agencies\(/.test(u.searchParams.get('select') || '');
    return json(rows.slice(0, 1).map((m) => (embed ? { ...m, agency: DB.presence_agencies.find((a) => a.id === m.agency_id) || null } : m)));
  }
  if (table === 'presence_agencies') {
    const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
    return json(DB.presence_agencies.filter((a) => a.id === id && a.status === 'active'));
  }
  return json([]);
};
const A = await import('../../supabase/functions/presence/agency/auth.ts');
const { svc } = await import('../../supabase/functions/presence/lib/db.ts');
let at = Date.parse('2026-12-06T18:00:00Z');
let restore = pinClock(at);
const later = (ms) => { at += ms; restore(); restore = pinClock(at); };   // the clock moves on, through clock.mjs
try {
  // ═══ 1. one trip ═══
  reset(); A.forgetAgencyMembers();
  const m = await A.resolveAgencyMember('jwt-owner');
  ok('one trip brings the member and the studio', JSON.stringify(trips) === JSON.stringify(['GET presence_agency_members']), trips.join(', '));
  ok('…the answer is the same as two reads gave', m?.agency_id === AG && m.member_id === 'm1' && m.role === 'owner' && m.agency_name === 'Bright Studio' && m.client_limit === 25 && m.seat_limit === 5 && m.plan === 'studio' && m.branding.accent === '#5b3fa0', JSON.stringify(m));
  reset(); A.forgetAgencyMembers();
  DB.presence_agencies[0].status = 'paused';
  ok('a paused studio: every member refused, still in one trip', (await A.resolveAgencyMember('jwt-owner')) === null && trips.length === 1);

  // ═══ 2. kept a minute ═══
  reset(); A.forgetAgencyMembers();
  const seven = await Promise.all(Array.from({ length: 7 }, () => A.resolveAgencyMember('jwt-owner')));
  ok('Home\'s seven calls at once share one lookup: one trip, not fourteen', trips.length === 1 && seven.every((x) => x?.agency_id === AG), trips.join(', '));
  later(30_000);
  await Promise.all(Array.from({ length: 7 }, () => A.resolveAgencyMember('jwt-owner')));
  ok('the next visit inside the minute makes no trip', trips.length === 1);
  DB.presence_agency_members[0].role = 'readonly';   // changed by another worker
  ok('…so a change made by another worker waits for the minute', (await A.resolveAgencyMember('jwt-owner'))?.role === 'owner');
  later(31_000);
  ok('after the minute it is read again, and the change shows', (await A.resolveAgencyMember('jwt-owner'))?.role === 'readonly' && trips.length === 2);

  // ═══ 3. what is never kept, and what forgets ═══
  reset(); A.forgetAgencyMembers();
  ok('someone on no studio: refused', (await A.resolveAgencyMember('jwt-new')) === null);
  DB.presence_agency_members.push({ id: 'm2', agency_id: AG, email: 'new@studio.example', role: 'support', user_id: NEW_UID, status: 'active' });
  ok('…and a refusal is never kept: added to the team, they are let in on the next call', (await A.resolveAgencyMember('jwt-new'))?.role === 'support' && trips.filter((t) => t === 'GET presence_agency_members').length === 2);
  const before = trips.length;
  await A.resolveAgencyMember('jwt-owner');
  await svc(`presence_agency_members?id=eq.m1`, { method: 'PATCH', body: JSON.stringify({ status: 'revoked' }) });   // this worker revokes them
  ok('a write in this worker to the members forgets every kept answer at once: the revoked member is refused on the next call', (await A.resolveAgencyMember('jwt-owner')) === null && trips.length === before + 3, trips.slice(before).join(', '));
  reset(); A.forgetAgencyMembers();
  const one = await A.resolveAgencyMember('jwt-owner');
  one.role = 'changed by a caller'; one.agency_name = 'x';
  const two = await A.resolveAgencyMember('jwt-owner');
  ok('each caller gets its own copy: one caller\'s change never reaches the next', two.role === 'owner' && two.agency_name === 'Bright Studio' && trips.length === 1);
  ok('no token: refused, nothing read', (await A.resolveAgencyMember('')) === null && trips.length === 1);

  // ═══ 4. a server that doesn't embed ═══
  reset(); A.forgetAgencyMembers();
  embeds = false;
  const plain = await A.resolveAgencyMember('jwt-owner');
  ok('a server that doesn\'t embed: the studio is asked for on its own, and the answer is the same', plain?.agency_name === 'Bright Studio' && JSON.stringify(trips) === JSON.stringify(['GET presence_agency_members', 'GET presence_agencies']), trips.join(', '));
  reset(); A.forgetAgencyMembers();
  DB.presence_agencies[0].status = 'paused';
  ok('…and a paused studio is refused that way too', (await A.resolveAgencyMember('jwt-owner')) === null);
  embeds = true;
} finally {
  restore();
}

const passed = results.filter(Boolean).length;
console.log(`\n════ STUDIO MEMBER, ITEM 500: ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
