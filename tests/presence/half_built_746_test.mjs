// ── Builder item 746: half-built features no longer answer as if they work ───────────────
//   deno run --allow-read --allow-env tests/presence/half_built_746_test.mjs
//
// Dec 13 review (reports L03 #8, L16 #10, L02 #10; 00-all-findings.md F434, F78, F385):
//   · the Google listing's post and hours writes and the Search Console verify sent our own shape to
//     an address still holding {location}, so with the switch on each would fail, and their check said
//     "the change is live" after any read: hidden until built the way the review reply is;
//   · "More options" on an image answered success and charged the meter when no picture was stored,
//     and two presses at once lost one press's options: only options really kept are answered and
//     charged, appended in one guarded write;
//   · the coach ignored the kind of business (only a restaurant on the restaurant design got a real
//     pack): the kind the owner picked chooses the pack, then the design.
import { installFakePostgrest } from './fake_pgrst.mjs';

Deno.env.set('CONNECTED_GOOGLE_BUSINESS_PROFILE_WRITE', '1');   // the switch on: the writes must still stay hidden
Deno.env.set('CONNECTED_GOOGLE_SEARCH_CONSOLE_WRITE', '1');
const db = installFakePostgrest({});
const pg = globalThis.fetch;
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const P = '../../supabase/functions/presence';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;

// ═══ the listing writes ═══
{
  const W = await import(`${P}/connected/writes.ts`);
  const E = await import(`${P}/connected/execute.ts`);
  const offered = [...W.writeWorkflowsForProvider('google_business_profile'), ...W.writeWorkflowsForProvider('google_search_console')].map((w) => w.workflow);
  ok('the listing\'s post and hours and the Search Console verify are not offered', !offered.includes('gbp_post') && !offered.includes('gbp_hours') && !offered.includes('gsc_verify'), JSON.stringify(offered));
  ok('…and never run, even with the switch on', !E.writeConfigured('gbp_post') && !E.writeConfigured('gbp_hours') && !E.writeConfigured('gsc_verify'));
  ok('hand-offs (nothing sent for the client) are still offered', E.writeConfigured('calendar_hold') && E.writeConfigured('email_draft'));
}

// ═══ "More options" on an image ═══
{
  const V = await import(`${P}/visual/store.ts`);
  const SITE = uuid('a'), PLAN = uuid('b');
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 0, 0, 0, 3, 0]);
  let storageDown = false;
  globalThis.fetch = async (url, init = {}) => (String(url).includes('/storage/v1/object/') ? (storageDown ? new Response('{}', { status: 500 }) : new Response('{}', { status: 200 })) : pg(url, init));
  db.reset({ presence_visual_plans: [{ id: PLAN, site_id: SITE, status: 'proposed', variations: [{ id: 'v0', storage_path: 'x' }], updated_at: '2026-12-13T08:00:00.000Z' }] });
  storageDown = true;
  const none = await V.attachVariations(SITE, PLAN, [png, png], 'model-x', 1024, 768);
  ok('a picture that didn\'t store is no option: nothing is answered, and the plan keeps what it had', none.length === 0 && db.tables.presence_visual_plans[0].variations.length === 1);
  storageDown = false;
  const [a, b] = await Promise.all([V.attachVariations(SITE, PLAN, [png], 'model-x', 1024, 768), V.attachVariations(SITE, PLAN, [png, png], 'model-x', 1024, 768)]);
  const kept = db.tables.presence_visual_plans[0].variations;
  ok('two presses at once each keep their options (one guarded write each)', a.length === 1 && b.length === 2 && kept.length === 4 && new Set(kept.map((v) => v.id)).size === 4, JSON.stringify(kept.map((v) => v.id)));
  ok('…with the picture\'s own size, from its header', kept[1].width === 1024 && kept[1].height === 768);
  db.failMethod.set('presence_visual_plans', 'PATCH');
  const notSaved = await V.attachVariations(SITE, PLAN, [png], 'model-x', 1024, 768);
  db.failMethod.delete('presence_visual_plans');
  ok('a list that didn\'t save answers nothing kept, so the route says so and charges nothing', notSaved.length === 0);
  globalThis.fetch = pg;
}

// ═══ the coach's pack ═══
{
  const C = await import(`${P}/coach/packs.ts`);
  const name = (p) => Object.entries(C.GROWTH_PACKS).find(([, v]) => v === p)?.[0] || 'general';
  ok('a dentist on the general design gets the dental pack', name(C.growthPackFor('business-classic', 'dental')) === 'dental');
  ok('a florist gets the shop pack, a café the restaurant pack, landscaping its own', name(C.growthPackFor('business-classic', 'florist')) === 'retail' && name(C.growthPackFor('business-modern', 'coffee_shop')) === 'restaurant' && name(C.growthPackFor('business-classic', 'landscaping')) === 'landscaper');
  ok('no kind picked: the design still decides, as before', name(C.growthPackFor('restaurant-classic', null)) === 'restaurant' && name(C.growthPackFor('business-classic', 'accountant')) === 'general');
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ HALF-BUILT FEATURES (builder item 746): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
