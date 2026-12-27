// ── Builder 677 (review Dec 13, F466): sharing switches that couldn't be read are never "nothing saved" ──
//   deno run --allow-read --allow-env --allow-net tests/presence/sharing_read_failed_677_test.mjs
// GET /portal/shares answered 200 with no switches when the read failed, so Sharing drew every switch at its
// default as if that were what is saved. The same reader decides what a reviewer sees in their feed.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', OWNER = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', REVIEWER = 'cccccccc-1111-4111-8111-cccccccccccc';
const db = installFakePostgrest({ ownSite: { 'jwt-owner': SITE } });
const W = await import('../../supabase/functions/presence/routes/workspace.ts');
const site = { id: SITE, client_id: 'dddddddd-1111-4111-8111-dddddddddddd', status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: OWNER, email: 'owner@bakery.test', jwt: 'jwt-owner' };
const reviewer = { kind: 'client', userId: REVIEWER, email: 'rae@bakery.test', jwt: 'jwt-reviewer', member: { site_id: SITE, role: 'client_reviewer', can_publish: false } };   // the seat that let them in
const NOTE = { id: 'eeeeeeee-1111-4111-8111-eeeeeeeeeeee', site_id: SITE, moment_key: 'busy-week', headline: 'A busy week', summary: '40 visits', moment_type: 'traffic', status: 'active', created_at: '2026-12-20T00:00:00Z' };
const world = (shares) => db.reset({
  presence_sites: [site], presence_item_shares: shares, presence_moments: [NOTE],
  presence_site_members: [{ id: 'ffffffff-1111-4111-8111-ffffffffffff', site_id: SITE, email: 'rae@bakery.test', user_id: REVIEWER, role: 'client_reviewer', status: 'active', created_at: '2026-12-01T00:00:00Z' }],
});
const switches = async () => { const r = await W.handleSharesList('jwt-owner', site, { ...owner }, {}); return { status: r.status, body: await r.json() }; };
const notes = async (who) => ((await (await W.handlePortalFeed(who.jwt, site, { ...who }, {})).json()).data.moments || []).map((m) => m.headline);
const HIDDEN = [{ id: '99999999-1111-4111-8111-999999999999', site_id: SITE, surface: 'business_moments', item_id: '*', shared: false, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' }];

world(HIDDEN);
let r = await switches();
ok('1: what is saved is what is answered', r.status === 200 && JSON.stringify(r.body.data.shares) === JSON.stringify([{ surface: 'business_moments', item_id: null, shared: false }]), JSON.stringify(r));
ok('2: the owner switched Overview off, so a reviewer has no notes', (await notes(reviewer)).length === 0);

db.fail.add('presence_item_shares');
r = await switches();
ok('3: a read that failed is a failure, not "nothing saved"', r.status === 502 && !r.body.data, JSON.stringify(r));
ok('4: …and says so, with what to do', r.body.message === 'Your sharing choices couldn’t be read just now. Try again in a moment.', JSON.stringify(r.body));
ok('5: what the owner may have switched off isn’t shown to a reviewer meanwhile', (await notes(reviewer)).length === 0, JSON.stringify(await notes(reviewer)));
ok('6: the owner’s own notes don’t wait for the switches', (await notes(owner)).join() === 'A busy week', JSON.stringify(await notes(owner)));

world([]);
r = await switches();
ok('7: nothing saved is still an answer, with no switches in it', r.status === 200 && Array.isArray(r.body.data.shares) && r.body.data.shares.length === 0, JSON.stringify(r));
ok('8: …and a reviewer sees Overview, which is on until it’s switched off', (await notes(reviewer)).join() === 'A busy week');

const passed = results.filter(Boolean).length;
console.log(`\n════ SHARING, A READ THAT FAILED (builder 677): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
