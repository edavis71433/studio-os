// ── "Is this a client's website?" has one answer, and a failed read is never a yes (builder item 770) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/client_site_770_test.mjs
// Two helpers of the same name answered it. Mail's (lib/sender.ts) said no when it couldn't read; the notices'
// (lib/service_bridge.ts) said yes, and looked in one of the two places. There is one now. It says yes, no, or that it
// can't tell, and each caller keeps its own safe side: mail goes out as the studio's, and no notice goes to a phone.
for (const [k, v] of Object.entries({ SUPABASE_URL: 'http://stub.local', SERVICE_ROLE_KEY: 'k', SUPABASE_ANON_KEY: 'a', SITE_URL: 'https://app.example' })) Deno.env.set(k, v);
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const S = await import('../../supabase/functions/presence/lib/sender.ts');
const B = await import('../../supabase/functions/presence/lib/service_bridge.ts');
const ID = '77000000-0000-4000-8000-000000000001';
const answers = { link: [], list: [] };   // rows, 'refused' (a 500) or 'down' (no answer at all)
globalThis.fetch = async (u) => {
  const a = String(u).includes('presence_service_links') ? answers.link : String(u).includes('presence_agency_clients') ? answers.list : [];
  if (a === 'down') throw new TypeError('network');
  return a === 'refused' ? new Response('{"message":"boom"}', { status: 500 }) : new Response(JSON.stringify(a), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const ask = async (link, list) => { S.forgetClientSites(); Object.assign(answers, { link, list }); return await S.isClientSite(ID); };
const side = async (link, list) => { S.forgetClientSites(); Object.assign(answers, { link, list }); return await S.senderKind(ID, true); };

ok('one helper answers it, not two', typeof S.isClientSite === 'function' && B.isClientSite === undefined);
ok('an active link, or a place on a studio’s list, is a yes', await ask([{ id: 'l1' }], []) === true && await ask([], [{ site_id: ID }]) === true);
ok('neither is a no, and so is something that isn’t a website’s id', await ask([], []) === false && await S.isClientSite('') === false && await S.isClientSite('not-an-id') === false);
const cannot = [['refused', 'refused'], ['refused', []], [[], 'refused'], ['down', 'down'], ['down', []], [[], 'down']];
const told = []; for (const [l, a] of cannot) told.push(await ask(l, a));
ok('a read that fails is "can’t tell", never a yes and never a no', told.every((x) => x === null), JSON.stringify(told));
ok('…unless the other read already says yes', await ask([{ id: 'l1' }], 'refused') === true && await ask('down', [{ site_id: ID }]) === true);
S.forgetClientSites(); Object.assign(answers, { link: 'refused', list: [] }); await S.isClientSite(ID); answers.link = [{ id: 'l1' }];
ok('"can’t tell" isn’t remembered: the next look asks again', await S.isClientSite(ID) === true);
const sides = []; for (const [l, a] of cannot) sides.push(await side(l, a));
ok('mail that can’t tell keeps the studio’s own address, as before', sides.every((x) => x === 'studio') && await side([{ id: 'l1' }], []) === 'client', JSON.stringify(sides));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
