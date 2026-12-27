// ── Builder 677 (review Dec 13, F221): Discard on a made image is done, or nothing is ──
//   deno run --allow-read --allow-env --allow-net tests/presence/discard_677_test.mjs
// The page said "Discarded." without looking. The server deleted the pictures first and marked the options
// discarded after, so a save that failed left options with no pictures and the words "nothing changed"; and a
// read that failed was answered "This one's already decided."
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', PLAN = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const db = installFakePostgrest();
const base = globalThis.fetch, did = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase();
  if (u.includes('/storage/v1/object/')) { did.push(`${method} picture`); return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  const r = await base(url, init);
  if (method === 'PATCH') did.push(r.ok ? 'marked' : 'mark refused');
  return r;
};
const { handleVisualDecide } = await import('../../supabase/functions/presence/routes/visual.ts');
const { isReadFailed } = await import('../../supabase/functions/presence/lib/db.ts');
const site = { id: SITE, client_id: 'cccccccc-1111-4111-8111-cccccccccccc', status: 'live', edition: 'presence' };
const discard = async () => {
  did.length = 0;
  try { const r = await handleVisualDecide(new Request('https://fn.test/', { method: 'POST', body: JSON.stringify({ decision: 'abandon' }) }), site, PLAN, { kind: 'client', userId: null }, {}); return { status: r.status, body: await r.json() }; }
  catch (e) { return { failed: isReadFailed(e), body: {} }; }
};
const world = () => db.reset({ presence_visual_plans: [{ id: PLAN, site_id: SITE, kind: 'hero', title: 'Patio', status: 'proposed', variations: [{ id: 'v1', storage_path: 'site-media/a/visual/b/v1.png' }, { id: 'v2', storage_path: 'site-media/a/visual/b/v2.png' }] }] });
const plan = () => db.tables.presence_visual_plans[0];

world();
let r = await discard();
ok('1: discarded: marked so, and then its pictures go', r.status === 200 && r.body.data.status === 'abandoned' && plan().status === 'abandoned' && did.join() === 'marked,DELETE picture,DELETE picture', JSON.stringify([r, did]));

world(); db.failMethod.set('presence_visual_plans', 'PATCH');
r = await discard();
ok('2: when it couldn’t be marked, it says nothing changed', r.status === 502 && /nothing changed/.test(r.body.message), JSON.stringify(r));
ok('3: …and nothing did: no picture was deleted', !did.some((x) => x.startsWith('DELETE')) && plan().status === 'proposed', JSON.stringify(did));

world(); db.failMethod.set('presence_visual_plans', 'GET');
r = await discard();
ok('4: options that couldn’t be read aren’t "already decided"', r.failed === true && did.length === 0, JSON.stringify(r));

world(); db.tables.presence_visual_plans[0].status = 'stored';
r = await discard();
ok('5: one that was decided still says so', r.status === 409 && r.body.error === 'not_open' && did.length === 0, JSON.stringify(r));

const passed = results.filter(Boolean).length;
console.log(`\n════ DISCARD A MADE IMAGE (builder 677): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
