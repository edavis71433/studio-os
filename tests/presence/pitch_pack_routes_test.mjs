// ── Pitch packs (Semrush review, sales item 113): the real routes ─────────────
// One scan per request; fresh tool_reports are reused rather than re-bought; a
// piece that can't be built is skipped WITH ITS REASON; the finished pack is a
// public read by its own token and nothing else. Real handlers against the
// shared in-memory PostgREST; the one real scan runs on faked fetchers.
//   deno run --allow-read --allow-env --allow-net tests/presence/pitch_pack_routes_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3'), P_DINER = uuid('4'), P_FADES = uuid('5'), P_DENTAL = uuid('6'), P_BAKERY = uuid('7');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });

// nothing outside the fake database may be reached unless a test allows it
const pg = globalThis.fetch;
let outside = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname.endsWith('/rpc/tool_spend_today')) return new Response('0', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.hostname !== 'db.test') { outside.push(`${(init.method || 'GET').toUpperCase()} ${u.hostname}`); return new Response('{}', { status: 500 }); }
  return pg(url, init);
};
const PP = await import('../../supabase/functions/presence/routes/pitch_pack.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (body) => new Request('https://fn.test/functions/v1/presence/x', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-owner' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const packs = () => db.tables.presence_pitch_packs || [];
const reports = () => db.tables.tool_reports || [];
const NOW = Date.parse('2026-11-10T12:00:00Z');
PP.packDeps.now = () => NOW;
const freshAt = new Date(NOW - 5 * 86400000).toISOString();
const staleAt = new Date(NOW - 45 * 86400000).toISOString();
const report = (url, overall, tool = 'site_review', at = freshAt) => ({ id: crypto.randomUUID(), tool, input: { url }, scores: { overall, label: overall >= 70 ? 'Strong' : 'Needs work' }, findings: { items: [{ title: 'No phone number above the fold' }, { title: 'Images slow the first view' }, { title: 'Missing page titles' }, { title: 'A fourth thing' }] }, created_at: at });
const prospect = (id, over = {}) => ({ id, site_id: SITE, business_name: 'Old Diner', phone: null, website: 'https://old-diner.example', address: '2 Main St, Burbank, CA 91501', industry: 'Diner', site_health: 'dated', score: 65, status: 'New', search_query: 'diners in Burbank', deleted_at: null, ...over });
const world = (extra = {}) => {
  db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }],
    presence_prospects: [
      prospect(P_DINER),
      prospect(P_FADES, { business_name: 'Fresh Fades Barbershop', website: null, site_health: 'no_website', score: 95 }),
      prospect(P_DENTAL, { business_name: 'Shiny Dental', website: 'https://shiny-dental.example', site_health: 'decent', score: 30 }),
      prospect(P_BAKERY, { business_name: 'Brand New Bakery', website: 'https://bakery.example', site_health: 'decent', score: 35 }),
    ],
    tool_reports: [report('https://old-diner.example/', 41), report('https://shiny-dental.example/', 82), report('https://bakery.example/', 74)],
    ...extra,
  });
  outside = [];
};
PP.packDeps.ai = { engines: [] };   // the AI check is "not switched on" unless a test says otherwise

// ═══ the build: one piece per request, reusing fresh reports, honest skips ═══
{
  world();
  const states = [];
  for (let i = 0; i < 6; i++) {
    const r = await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors));
    ok(`build call ${i + 1} answers 200 with progress`, r.status === 200 && r.body.data && typeof r.body.data.done === 'number', JSON.stringify(r.body));
    states.push(r.body.data);
    if (r.body.data.state === 'ready') break;
  }
  const last = states[states.length - 1];
  ok('the pack finishes and hands back its share link', last.state === 'ready' && /^\/pitch\.html\?t=[0-9a-f]{24,64}$/.test(last.share_url));
  const pk = packs()[0];
  ok('one pack row, ready, with its pieces', packs().length === 1 && pk.status === 'ready' && !!pk.built_at);
  ok('their score came from the fresh report — nothing left the building', pk.pieces.you.summary.overall === 41 && outside.length === 0 && reports().length === 3);
  ok('their top three issues ride along, no more', pk.pieces.you.summary.top_issues.length === 3);
  ok('the two rivals are the best nearby sites, best first', pk.pieces.rivals.map((r) => r.name).join('·') === 'Shiny Dental·Brand New Bakery'
    && pk.pieces.rivals[0].summary.overall === 82 && pk.pieces.rivals[1].summary.overall === 74, JSON.stringify(pk.pieces.rivals));
  ok('a rival is named, never linked', pk.pieces.rivals.every((r) => !('website' in r)));
  ok('the AI piece keeps its reason: not switched on', pk.pieces.ai.summary === null && pk.pieces.ai.why === 'ai_unavailable');
  ok('item 119: the finished build tells the STUDIO what the pack left out', Array.isArray(last.notes) && last.notes.some((n) => /AI check isn’t switched on/.test(n)), JSON.stringify(last.notes));
  ok('item 119: no studio note is written into the pieces the public read serves', !JSON.stringify(pk.pieces).includes('"note"'));
}

// ═══ the public read: the token is the whole key ═══
{
  const pk = packs()[0];
  const r = await res(await PP.handlePackPublic(pk.token, cors));
  ok('the pack reads publicly by its token', r.status === 200 && r.body.data.business_name === 'Old Diner' && r.body.data.town === 'Burbank');
  ok('it carries you and two rivals; an AI check that didn’t run is simply left out', r.body.data.you.summary.overall === 41 && r.body.data.rivals.length === 2 && r.body.data.ai === null);
  const pub = JSON.stringify(r.body.data);
  ok('item 119: the public read carries no reason and no note meant for the studio', !/"why"|"note"|rivals_note|switched on|budget|[Rr]ebuild|your list/.test(pub), pub);
  ok('item 119: a rival is a name and a score, nothing more', r.body.data.rivals.every((x) => Object.keys(x).sort().join(',') === 'name,summary'));
  ok('and the studio brand rides along', !!r.body.data.brand && typeof r.body.data.brand.name === 'string');
  const bad = await res(await PP.handlePackPublic('f'.repeat(32), cors));
  ok('a made-up token is nothing', bad.status === 404);
  const weird = await res(await PP.handlePackPublic('DROP TABLE;--', cors));
  ok('a non-token is nothing', weird.status === 404);
  // builder list item 200 (review file 06, finding 62): a read that failed is not a dead link,
  // so pitch.html can say "try again" instead of "ask for a fresh link"
  const real = globalThis.fetch;
  for (const [what, answer] of [['answers 500', () => new Response(JSON.stringify({ message: 'boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } })], ['doesn’t answer', () => { throw new TypeError('network'); }]]) {
    globalThis.fetch = async (url, init = {}) => (new URL(String(url)).pathname.includes('presence_pitch_packs') ? answer() : real(url, init));
    const down = await res(await PP.handlePackPublic(pk.token, cors));
    ok(`a pack read that ${what} says try again (503), not that the link is dead`, down.status === 503 && down.body.error === 'unavailable', JSON.stringify(down));
  }
  globalThis.fetch = real;
}

// ═══ a building pack is not public yet ═══
{
  const pk = packs()[0];
  await pg(`https://db.test/rest/v1/presence_pitch_packs?id=eq.${pk.id}`, { method: 'PATCH', headers: { Authorization: 'Bearer svc-key', 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'building' }) });
  const r = await res(await PP.handlePackPublic(pk.token, cors));
  ok('a half-built pack answers 404, not half a page', r.status === 404);
  await pg(`https://db.test/rest/v1/presence_pitch_packs?id=eq.${pk.id}`, { method: 'PATCH', headers: { Authorization: 'Bearer svc-key', 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'ready' }) });
}

// ═══ rebuild: same token, fresh pieces ═══
{
  const before = packs()[0].token;
  const r = await res(await PP.handleProspectPack(req({ rebuild: true }), site, owner, P_DINER, cors));
  ok('rebuild starts the pack over without breaking the sent link', r.status === 200 && r.body.data.state === 'building' && packs()[0].token === before && packs().length === 1);
}

// ═══ no website: the pack still finishes, and says the quiet part ═══
{
  world();
  let last = null;
  for (let i = 0; i < 6; i++) { const r = await res(await PP.handleProspectPack(req({}), site, owner, P_FADES, cors)); last = r.body.data; if (last.state === 'ready') break; }
  const pk = packs()[0];
  ok('a prospect with no website gets a finished pack', last.state === 'ready' && pk.pieces.you.summary === null && pk.pieces.you.why === 'no_site');
  ok('item 119: the studio reads why, on its own side', last.notes.some((n) => /no working website/.test(n)));
  const r = await res(await PP.handlePackPublic(pk.token, cors));
  ok('item 119: the prospect’s page is told only that no website was found', r.body.data.you.no_site === true && !/"why"|"note"|whole story/.test(JSON.stringify(r.body.data)), JSON.stringify(r.body.data.you));
}

// ═══ review 2 of Prospects, 6: a pack that holds an address of theirs never says there is none, however old it is ═══
{
  world();
  const say = async (domain) => {
    db.tables.presence_pitch_packs = [{ id: '00000000-0000-4000-8000-0000000000aa', site_id: SITE, prospect_id: P_FADES, token: 'a'.repeat(32), status: 'ready', views: 0, last_viewed_at: null, pieces: { you: { name: 'Fresh Fades', domain, summary: null, why: 'no_site' }, rivals: [], ai: null } }];
    const pub = (await res(await PP.handlePackPublic('a'.repeat(32), cors))).body.data.you.no_site;
    return [pub, (await res(await PP.handleProspectPack(req({}), site, owner, P_FADES, cors))).body.data.notes[0]];
  };
  let [pub, note] = await say('fresh-fades.example');
  ok('review 2, 6: an old pack with their address in it says “not checked”, to them and to the studio', pub === false && /wasn’t checked/.test(note) && !/no working website/.test(note), JSON.stringify([pub, note]));
  for (const d of [null, '', 'facebook.com/freshfades']) { [pub, note] = await say(d); ok(`…one with ${d || 'none'} still says none was found`, pub === true && /no working website/.test(note), JSON.stringify([pub, note])); }
  // …and a new one: the row says "no website" from an old look, but there is an address now
  world({ presence_prospects: [{ ...prospect(P_DINER), site_health: 'no_website' }] });
  await PP.handleProspectPack(req({}), site, owner, P_DINER, cors);
  ok('…a new pack looks at the address there is, whatever the row’s old label', packs()[0].pieces.you.summary?.overall === 41, JSON.stringify(packs()[0].pieces.you));
  // the second read, E: the pack holds no address, and the list has one now
  { world(); const p = db.tables.presence_prospects.find((x) => x.id === P_FADES), was = p.website;
    p.website = 'https://fresh-fades.example'; [pub] = await say(null);
    ok('E: a website found after the pack was made: its page no longer says “No website found”', pub === false, String(pub));
    p.website = 'https://www.facebook.com/freshfades'; [pub] = await say(null);
    ok('…a Facebook page is still no website of theirs', pub === true, String(pub)); p.website = was; }
}

// ═══ review of this branch, 4: a website our look couldn't open is still a website: the pack tries it, and never tells them there is none ═══
{
  world({ presence_prospects: [{ ...prospect(P_DINER), site_health: 'unreachable' }] });
  db.tables.tool_reports = [];
  const wasScan = PP.packDeps.scan; PP.packDeps.scan = { fetchImpl: async () => { throw new Error('refused'); } };
  await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors));
  PP.packDeps.scan = wasScan;
  const you = packs()[0].pieces.you;
  packs()[0].status = 'ready'; packs()[0].pieces = { you, rivals: [], ai: null };
  const r = await res(await PP.handlePackPublic(packs()[0].token, cors));
  ok('review 4: a site that couldn’t be opened is “not checked” to them, never “no website”', you.why !== 'no_site' && r.body.data.you.no_site === false && r.body.data.you.summary === null, JSON.stringify(you));
}

// ═══ item 119: no rivals saved yet — the studio is told, the prospect never sees a note ═══
{
  world({ presence_prospects: [prospect(P_DINER)] });
  let last = null;
  for (let i = 0; i < 6; i++) { const r = await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors)); last = r.body.data; if (last.state === 'ready') break; }
  const pk = packs()[0];
  ok('item 119: the studio hears to save rivals and rebuild', last.state === 'ready' && last.notes.some((n) => /No nearby rivals on your list yet/.test(n)), JSON.stringify(last));
  const r = await res(await PP.handlePackPublic(pk.token, cors));
  ok('item 119: the public pack has no rivals and no rivals_note', Array.isArray(r.body.data.rivals) && r.body.data.rivals.length === 0 && !('rivals_note' in r.body.data));
}

// ═══ item 119: a Google address reads its real town, everywhere the pack uses it ═══
{
  world({ presence_prospects: [prospect(P_DINER, { address: '2 Main St, Burbank, CA 91501, USA' })] });
  let last = null;
  for (let i = 0; i < 6; i++) { const r = await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors)); last = r.body.data; if (last.state === 'ready') break; }
  const r = await res(await PP.handlePackPublic(packs()[0].token, cors));
  ok('item 119: the town is Burbank, not CA', r.body.data.town === 'Burbank', r.body.data.town);
}

// ═══ a stale report is not reused: the real engine runs on faked fetchers ═══
{
  world({ tool_reports: [report('https://old-diner.example/', 41, 'site_review', staleAt)] });
  const HOME = '<!doctype html><html><head><title>Old Diner — Burbank</title><meta name="viewport" content="width=device-width"><meta name="description" content="Diner"></head><body><h1>Old Diner</h1><p>Call us: (818) 555-0101. 2 Main St, Burbank.</p></body></html>';
  PP.packDeps.scan = {
    guard: async () => {},
    siteFetch: async (u) => (String(u).endsWith('/') || !/\.[a-z]+$/.test(new URL(String(u)).pathname)
      ? new Response(HOME, { status: 200, headers: { 'content-type': 'text/html' } })
      : new Response('', { status: 404 })),
    psiFetch: async () => new Response('{}', { status: 500 }),
    claudeFetch: async () => new Response('{}', { status: 500 }),
  };
  const r = await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors));
  const pk = packs()[0];
  ok('a 45-day-old report is re-run, and the new one is saved for every tool', r.status === 200 && pk.pieces.you.summary && Number.isFinite(pk.pieces.you.summary.overall) && reports().length === 2, JSON.stringify(pk.pieces.you) + ' reports:' + reports().length);
  ok('the new report is marked unlocked (the studio bought it)', reports()[1].unlocked === true);
  PP.packDeps.scan = undefined;
}

// ═══ before APPLY-0150 the page says so, plainly ═══
{
  world();
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.includes('presence_pitch_packs')) return new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find the table' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    return real(url, init);
  };
  const r = await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors));
  ok('before the database update, the build answers 503 with a plain sentence', r.status === 503 && /one-time database update/.test(r.body.message));
  globalThis.fetch = real;
}

// ═══ tripwire: nothing on this surface can send email ═══
{
  const src = Deno.readTextFileSync(new URL('../../supabase/functions/presence/routes/pitch_pack.ts', import.meta.url));
  ok('the pack routes import no email sender at all', !/sendEmail|resend|broadcast/i.test(src.replace(/\/\/[^\n]*/g, '')));
}

// ═══ sales item 354: a rival is the same trade in the same town, or none ═══
{
  world({ presence_prospects: [
    prospect(P_DINER),
    prospect(P_DENTAL, { business_name: 'Shiny Dental', website: 'https://shiny-dental.example', industry: 'Dentist', search_query: 'dentists in Burbank', site_health: 'decent', score: 30 }),
    prospect(P_BAKERY, { business_name: 'Brand New Bakery', website: 'https://bakery.example', address: '9 Elm St, Fresno, CA 93701', site_health: 'decent', score: 35 }),
  ] });
  for (let i = 0; i < 6; i++) {
    const r = await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors));
    if (r.body?.data?.state === 'ready' || r.status !== 200) break;
  }
  const pk = packs()[0];
  const names = JSON.stringify(pk?.pieces?.rivals || null);
  ok('354: a dentist in town and a diner in another town are never a diner’s rivals (any saved prospect filled the gap)', pk && Array.isArray(pk.pieces?.rivals) && !/Shiny Dental|Brand New Bakery/.test(names), names.slice(0, 300));
}

// ═══ sales item 385: "the same town" is the town in the address, never a street that carries its name ═══
{
  const uid = (n) => `00000000-0000-4000-8000-0000000003${n}`;
  const near = async (...others) => {
    world({ presence_prospects: [prospect(P_DINER), ...others.map(([name, address, over], n) => prospect(uid(10 + n), { business_name: name, website: `https://${name.toLowerCase().replace(/ /g, '-')}.example`, address, score: 30 + n, ...over }))] });
    db.tables.tool_reports = [report('https://old-diner.example/', 41), ...others.map(([name]) => report(`https://${name.toLowerCase().replace(/ /g, '-')}.example/`, 80))];
    for (let i = 0; i < 6; i++) { const r = await res(await PP.handleProspectPack(req({}), site, owner, P_DINER, cors)); if (r.body?.data?.state === 'ready' || r.status !== 200) break; }
    return (packs()[0]?.pieces?.rivals || []).map((r) => r.name).join();
  };
  const street = await near(['Valley Diner', '5500 Burbank Blvd, Van Nuys, CA 91401'], ['Town Diner', '7 Oak St, Burbank, CA 91505, USA']);
  ok('385: a diner on Burbank Blvd in Van Nuys isn’t one in Burbank; the one in town is', street === 'Town Diner', street);
  const state = await near(['Prairie Diner', '3 Elm St, Burbank, IL 60459']);
  ok('385: …nor is one in the Burbank of another state', state === '', state);
  const said = await near(['Plain Diner', null, { search_query: 'diners in burbank, CA' }]);
  ok('385: …and one with no address counts by the town it was found in', said === 'Plain Diner', said);
}

// ═══ sales item 253: each pack counts its looks: a count and the last time, nothing about who ═══
{
  const PX = await import('../../supabase/functions/presence/routes/prospects.ts');
  const { noticeHrefFor } = await import('../../supabase/functions/presence/routes/workspace.ts');
  const { noticeTier } = await import('../../supabase/functions/presence/lib/inbox_feed.ts');
  const T = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const look = async (ua = SAFARI, t = T) => { const r = await PP.handlePackSeen(new Request(`https://fn.test/functions/v1/presence/sales/pack/${t}/seen`, { method: 'POST', headers: ua ? { 'User-Agent': ua, 'X-Forwarded-For': '203.0.113.9' } : {} }), t, cors); return r.status; };
  const notices = () => (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'pack_looked' && n.status === 'active');
  const pack = (over = {}) => ({ id: 'p1111111-1111-4111-8111-111111111111', site_id: SITE, prospect_id: P_DINER, token: T, status: 'ready', pieces: {}, views: 0, last_viewed_at: null, ...over });
  const list = async () => (await res(await PX.handleProspects(new Request('https://fn.test/functions/v1/presence/sales/prospects'), site, owner, cors))).body.data.find((p) => p.id === P_DINER);
  let clock = NOW; PP.packDeps.now = () => clock;

  world({ presence_pitch_packs: [pack()], presence_plan_notices: [], presence_deal_tasks: [] });
  await look();
  ok('253: the first look is counted, with the time', packs()[0].views === 1 && Date.parse(packs()[0].last_viewed_at) === NOW, JSON.stringify(packs()[0]));
  ok('253: and adds one Needs you row, naming the business', notices().length === 1 && notices()[0].headline === 'Someone opened Old Diner’s preview' && !/they|prospect/i.test(notices()[0].headline) && notices()[0].client_id === OWNER && noticeTier('pack_looked') === 'needs_you', JSON.stringify(notices()));
  ok('253: that row opens the prospect', noticeHrefFor(notices()[0]) === `/prospects.html?prospect=${P_DINER}`, noticeHrefFor(notices()[0] || { kind: 'pack_looked' }));
  await look();
  ok('253: a reload a moment later is the same look', packs()[0].views === 1);
  clock += 3 * 3600_000; await look();
  ok('253: a look later in the day is the second, and adds no second row', packs()[0].views === 2 && notices().length === 1);
  const row = await list();
  ok('253: the list carries the count and the last time', row.pack_views === 2 && Date.parse(row.pack_last_viewed_at) === clock, JSON.stringify(row));
  ok('253: nothing about the visitor is kept anywhere', !/203\.0\.113|iPhone|Safari/.test(JSON.stringify(db.tables)));
  notices()[0].status = 'dismissed'; clock += 86400_000; await look();
  ok('253: once set aside, another look counts but doesn’t bring the row back', packs()[0].views === 3 && notices().length === 0);

  for (const bot of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Slackbot-LinkExpanding 1.0', 'Mozilla/5.0 HeadlessChrome/131.0', '']) { clock += 86400_000; await look(bot); }
  ok('253: robots, and anything that won’t say what it is, are left out', packs()[0].views === 3);
  world({ presence_pitch_packs: [pack({ status: 'building' })], presence_plan_notices: [] }); await look();
  ok('253: a pack still being built counts nothing', packs()[0].views === 0);
  ok('253: a link that isn’t one answers the same, and does nothing', (await look(SAFARI, 'f'.repeat(32))) === 200 && notices().length === 0);
  world({ presence_pitch_packs: [pack()], presence_plan_notices: [] }); db.tables.presence_prospects[0].deleted_at = '2026-11-01T00:00:00Z'; await look();
  ok('253: a prospect taken off the list raises nothing', notices().length === 0);

  // two phones at the same moment
  world({ presence_pitch_packs: [pack()], presence_plan_notices: [] }); await Promise.all([look(), look()]);
  ok('253: two at the same moment are one look and one row', packs()[0].views === 1 && notices().length === 1);
  await res(await PX.handleProspect(new Request('https://fn.test/x', { method: 'DELETE' }), site, owner, P_DINER, cors));
  ok('253: taking the prospect off the list takes its row away', notices().length === 0);

  // before APPLY-0655 there is nowhere to count
  world({ presence_pitch_packs: [pack()], presence_plan_notices: [], presence_deal_tasks: [] });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => /presence_pitch_packs/.test(String(url)) && /views|last_viewed_at/.test(decodeURIComponent(String(url)) + String(init.body || ''))
    ? new Response(JSON.stringify({ code: '42703', message: 'column presence_pitch_packs.views does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } }) : real(url, init);
  const s = await look(); const before = await list(); const pub = await PP.handlePackPublic(T, cors);
  globalThis.fetch = real; PP.packDeps.now = () => NOW;
  ok('253: before the database update the page and the list work, and nothing is counted', s === 200 && pub.status === 200 && !!before.pack_url && before.pack_views === 0 && notices().length === 0, JSON.stringify(before));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
