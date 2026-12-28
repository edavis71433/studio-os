// ── Builder item 1091: a picture AI couldn't make says why ──────────────────────────────────
// Whatever the picture service's reason for a no was, the page said "Please try again".
// The reason the service gave was read and thrown away: nothing in the error log, nothing on Health, nothing to the
// studio. The real routes run here against a stand-in for the database, the storage and the picture service, once for
// each way that service says no: what the page is told, what the error log keeps (never the key, never the client's
// words), and that the studio is told once when it fails twice in a row. "Make more like these", "Change something" and
// the background remover ask the same service, so each is held to the same.
// Made-up names only.
//
//   deno run --allow-read --allow-env --allow-net tests/presence/pictures_refused_1091_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

pinClock('2026-12-21T19:00:00.000Z', { ticking: true });
const KEY = 'sk' + '-proj-MADEUPKEY1234567890abcdef';  // in two halves: Netlify's scan takes a whole one for a real key and stops the build
Deno.env.set('VISUAL_MODEL_KEY', KEY);
const db = installFakePostgrest({ unique: { presence_plan_notices: [['client_id', 'kind', 'period']] } });
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + String(note).slice(0, 500)}`); };

const rid = (h, n) => `${h.repeat(8)}-${h.repeat(4)}-4${h.repeat(3)}-8${h.repeat(3)}-${String(n).padStart(12, '0')}`;
const STUDIO = rid('a', 1), CLIENT = rid('b', 1), ALONE = rid('d', 1), C_STUDIO = rid('a', 2), C_CLIENT = rid('b', 2), C_ALONE = rid('d', 2), PHOTO = rid('e', 1), WAITS = rid('f', 1);
const PNG = new Uint8Array(33); PNG.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(PNG.buffer).setUint32(16, 1536); new DataView(PNG.buffer).setUint32(20, 1024);
const B64 = btoa(String.fromCharCode(...PNG));

// the picture service: what it answers is set by each part
let service = null, cutService = null, asked = [];
const inner = globalThis.fetch;
const says = (status, error, headers = {}) => () => new Response(typeof error === 'string' ? error : JSON.stringify({ error }), { status, headers: { 'content-type': typeof error === 'string' ? 'text/html' : 'application/json', ...headers } });
const works = () => new Response(JSON.stringify({ data: [{ b64_json: B64 }, { b64_json: B64 }] }), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = Object.assign(async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('https://api.openai.com/')) { asked.push({ url: u, body: init.body }); return await service(u, init); }
  if (u.startsWith('https://api.replicate.com/')) return cutService();
  if (u.endsWith('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'content-type': 'application/json' } });
  if (u.includes('/storage/v1/object/sign/')) return new Response(JSON.stringify({ signedURL: '/object/sign/presence-media/x?token=t' }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (u.includes('/storage/v1/object/')) return new Response((init.method || 'GET') === 'GET' ? PNG : '{}', { status: 200 });
  return inner(url, init);
}, { strict: true });

const P = '../../supabase/functions/presence';
const V = await import(`${P}/routes/visual.ts`), A = await import(`${P}/routes/assets.ts`), W = await import(`${P}/routes/workspace.ts`);
const me = { userId: rid('9', 1), email: 'sam@pinestudio.example', jwt: 'jwt' };
const site = (id, c) => ({ id, client_id: c, template_slug: 'classic' });
const S = site(STUDIO, C_STUDIO), K = site(CLIENT, C_CLIENT), O = site(ALONE, C_ALONE);
const fresh = () => {
  db.tables = {
    presence_sites: [{ id: STUDIO, client_id: C_STUDIO }, { id: CLIENT, client_id: C_CLIENT }, { id: ALONE, client_id: C_ALONE }],
    presence_service_links: [{ id: rid('c', 1), agency_site_id: STUDIO, customer_site_id: CLIENT, customer_client_id: C_CLIENT, status: 'active', created_at: '2026-10-01T00:00:00Z' }],
    presence_agency_clients: [], presence_plan_notices: [], ops_errors: [], presence_entitlements: [], presence_ai_usage: [], presence_settings: [], presence_brand_profile: [],
    presence_media: [{ id: PHOTO, site_id: STUDIO, storage_path: 'presence-media/x/photo.jpg', mime: 'image/jpeg', width: 1600, height: 1200, alt_text: 'The oven', metadata: {} }],
    presence_visual_plans: [{ id: WAITS, site_id: STUDIO, kind: 'hero', title: 'Page banner: the bakery', summary: '', brief: 'the bakery on a bright morning', prompt: '', brand_snapshot: {}, status: 'proposed', created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z',
      variations: [{ id: rid('f', 9), storage_path: 'presence-media/x/1.png', width: 1536, height: 1024, model: 'gpt-image-1', created_at: '2026-12-20T00:00:00Z' }] }],
  };
  db.log.length = 0; asked = [];
};
const req = (b) => new Request('https://app.test/x', { method: 'POST', body: JSON.stringify(b) });
const quiet = async (fn) => { const k = [console.error, console.warn, console.log]; console.error = console.warn = () => {}; try { return await fn(); } finally { [console.error, console.warn, console.log] = k; } };
const call = (fn) => quiet(async () => { const r = await fn(); return { status: r.status, body: JSON.parse(await r.text()) }; });
const WORDS = 'Olga Petrov and her sister at the counter of Oak Bakery';
const make = (s = S, subject = WORDS) => call(() => V.handleVisualGenerate(req({ kind: 'hero', subject, count: 3 }), s, me, {}));
const vary = () => call(() => V.handleVisualVary(req({ count: 2 }), S, WAITS, {}));
const change = () => call(() => V.handleVisualEdit(req({ instruction: 'warmer light on the two sisters' }), S, WAITS, {}));
const cut = () => call(() => A.handleAssetRemoveBackground(S, me, PHOTO, {}));
const kept = () => db.tables.ops_errors.map((x) => `${x.kind} | ${x.detail}`);
const told = (c = C_STUDIO) => db.tables.presence_plan_notices.filter((n) => n.client_id === c && n.status === 'active');
const clean = (s) => !s.includes(KEY) && !/sk-[\w*-]*\w{3}/.test(s) && !/Olga|Petrov|sister|Oak Bakery/i.test(s);

// ═══ 1. each way the service says no ═══
const OFF = /isn’t working right now.*trying again won’t help/i, AGAIN = /try again/i;
const REFUSALS = [
  ['the key is refused (401)', says(401, { message: `Incorrect API key provided: ${KEY}. You can find your API key at https://platform.openai.com/account/api-keys.`, type: 'invalid_request_error', param: null, code: 'invalid_api_key' }), 'off', /401.*invalid_api_key.*Incorrect API key provided/],
  ['…or shown back with stars in it', says(401, { message: 'Incorrect API key provided: sk-proj-****cdef.', type: 'invalid_request_error', code: 'invalid_api_key' }), 'off', /401.*invalid_api_key/],
  ['the account may not use the model (403)', says(403, { message: 'Your organization must be verified to use the model `gpt-image-1`.', type: 'invalid_request_error', code: null }), 'off', /403.*must be verified to use the model/],
  ['the model isn’t there (404)', says(404, { message: 'The model `gpt-image-1` does not exist or you do not have access to it.', type: 'invalid_request_error', code: 'model_not_found' }), 'off', /404.*model_not_found/],
  ['no credit is left (429)', says(429, { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', code: 'insufficient_quota' }), 'off', /429.*insufficient_quota.*exceeded your current quota/],
  ['the month’s limit is reached (400)', says(400, { message: 'Billing hard limit has been reached', type: 'image_generation_user_error', code: 'billing_hard_limit_reached' }), 'off', /400.*billing_hard_limit_reached/],
  ['our own request is wrong (400)', says(400, { message: 'Unknown parameter: \'style\'.', type: 'invalid_request_error', param: 'style', code: 'unknown_parameter' }), 'off', /400.*unknown_parameter/],
  ['it is having trouble (500)', says(500, { message: 'The server had an error while processing your request.', type: 'server_error', code: null }), 'again', /500.*server had an error/],
  ['it answers with a page, not an answer (503)', says(503, '<html>Service Unavailable</html>'), 'again', /503/],
  ['too many at once (429)', says(429, { message: 'Rate limit reached for gpt-image-1.', type: 'requests', code: 'rate_limit_exceeded' }), 'again', /429.*rate_limit_exceeded/],
  ['it never answers', () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }, 'again', /timed out/i],
  ['it can’t be reached', () => { throw new TypeError('error sending request for url (https://api.openai.com/v1/images)'); }, 'again', /error sending request/],
  ['it answers with no picture', () => new Response('{"data":[]}', { status: 200 }), 'again', /no picture/i],
];
for (const [name, answer, kind, reason] of REFUSALS) {
  for (const [what, ask, untouched] of [['Make 3 options', make, /[Nn]othing was saved/], ['Make more like these', vary, /earlier options are untouched/], ['Change something', change, /earlier options are untouched/], ['Remove the background', cut, /photo is untouched/]]) {
    fresh(); service = answer;
    const was = JSON.stringify(db.tables.presence_visual_plans[0]), r = await ask(), m = String(r.body?.message || ''), log = kept();
    const words = kind === 'off' ? OFF.test(m) && !/please try again/i.test(m) : AGAIN.test(m) && !OFF.test(m);
    ok(`${name}, ${what}: ${kind === 'off' ? 'it isn’t working and trying again won’t help' : 'try again'}, and what is untouched`, r.status === 502 && words && untouched.test(m) && !m.includes('—') && (kind === 'off') === (r.body?.error === 'pictures_off'), JSON.stringify(r.body));
    ok('…the whole answer holds neither the key nor the client’s words', clean(JSON.stringify(r.body)), JSON.stringify(r.body));
    ok('…the service’s own reason is in the error log, without the key or the client’s words', log.length === 1 && reason.test(log[0]) && clean(log[0]), JSON.stringify(log));
    ok('…nothing is saved or counted, and once is no news to the studio', JSON.stringify(db.tables.presence_visual_plans[0]) === was && !db.tables.presence_visual_plans.slice(1).some((x) => x.status !== 'failed' || (x.variations || []).length) && !db.log.some((x) => x.url.includes('rpc/presence_ai_meter')) && !told().length, JSON.stringify([db.tables.presence_visual_plans.slice(1), told()]));
  }
}

// ═══ 2. a no to these words, or to this photo, is not a fault ═══
{
  service = says(400, { message: 'Your request was rejected as a result of our safety system.', type: 'image_generation_user_error', code: 'moderation_blocked' });
  fresh(); const a = await make(), b = await make();
  ok('words the service won’t draw: change them and try again', a.status === 502 && /won’t make that one/.test(a.body.message) && /[Cc]hange the words/.test(a.body.message) && !OFF.test(a.body.message) && /nothing was saved/i.test(a.body.message), JSON.stringify(a.body));
  ok('…it is no crash, and twice is no news: another ask would do', !kept().length && !told().length && b.status === 502, JSON.stringify([kept(), told()]));
  fresh(); const v = await vary();
  ok('…asked for more like one it made, there are no words to change', /won’t make more like that one/.test(v.body.message) && /earlier options are untouched/.test(v.body.message), JSON.stringify(v.body));
  service = says(400, { message: 'Invalid image file or mode for image 1, please check your image file.', type: 'image_generation_user_error', param: 'image', code: 'invalid_image_file' });
  fresh(); const c = await cut();
  ok('a photo it can’t read is about that photo', /can’t use this photo/.test(c.body.message) && /photo is untouched/.test(c.body.message) && !OFF.test(c.body.message), JSON.stringify(c.body));
}

// ═══ 3. what the log may hold ═══
{
  fresh(); service = says(400, { message: `Invalid value: '${WORDS.toLowerCase()} on a bright morning'. Supported values are…`, type: 'invalid_request_error', param: 'size', code: 'invalid_value' });
  await make();
  ok('a reason that repeats what was asked for is kept without its words', kept().length === 1 && /400.*invalid_value/.test(kept()[0]) && clean(kept()[0]) && !/bright morning/.test(kept()[0]), JSON.stringify(kept()));
  fresh(); service = says(400, { message: 'Invalid value: olga petrov', type: 'invalid_request_error', param: 'size', code: 'invalid_value' });
  await make(S, 'Olga Petrov');
  ok('…two words that are all of it count too', kept().length === 1 && clean(kept()[0]), JSON.stringify(kept()));
}

// ═══ 4. the studio is told once when it fails twice in a row ═══
const NO = REFUSALS[0][1], TROUBLE = REFUSALS[7][1];
{
  fresh(); service = NO;
  await make(); await vary();
  const n = told()[0];
  ok('twice in a row, one line to the studio, in plain words', told().length === 1 && /pictures/i.test(n.headline) && /twice in a row/.test(n.body) && /won’t help/.test(n.body) && !/[—→]/.test(n.headline + n.body) && !/401|api|key/i.test(n.headline + n.body), JSON.stringify(told()));
  ok('…it opens the page the pictures are made on', !!n && W.noticeHrefFor(n) === '/visual-studio.html', n && W.noticeHrefFor(n));
  await change(); await cut(); await make();
  ok('…and no second line, however often it is tried', told().length === 1 && kept().length === 5, JSON.stringify(told()));
  if (n) n.status = 'dismissed';
  await make();
  ok('…put away by hand, it stays away', !told().length);
  service = works; const r = await make();
  ok('a picture that works answers as before', r.status === 200 && r.body.data?.variations?.length === 2, JSON.stringify(r.body).slice(0, 300));
  service = NO; await make();
  ok('…and starts the count again: once after it is no news', !told().length, JSON.stringify(told()));
  await make();
  ok('…twice after it is told again', told().length === 1, JSON.stringify(db.tables.presence_plan_notices));
  service = works; await cut();
  ok('a picture that works takes the line away', !told().length, JSON.stringify(told()));
}
{
  fresh(); service = TROUBLE; await make(); await make();
  ok('two hiccups are told too, without saying that trying again won’t help', told().length === 1 && /twice in a row/.test(told()[0].body) && !/won’t help/.test(told()[0].body), JSON.stringify(told()));
}
{
  fresh(); service = NO; await make(K); await make(K);
  ok('on a client’s site it is the studio that is told, never the client', told().length === 1 && told()[0].site_id === STUDIO && !db.tables.presence_plan_notices.some((n) => n.client_id === C_CLIENT), JSON.stringify(db.tables.presence_plan_notices));
  fresh(); service = NO; await make(O); await make(O);
  ok('a business with no studio is told itself', told(C_ALONE).length === 1 && !told().length, JSON.stringify(db.tables.presence_plan_notices));
}
{
  fresh(); service = NO; db.fail.add('presence_service_links'); db.fail.add('presence_agency_clients');
  const other = site(rid('b', 7), C_CLIENT); await make(other); const r = await make(other); db.fail.clear();
  ok('whose site it is can’t be read: nobody is told by mistake, and the page and the log have it', !db.tables.presence_plan_notices.length && kept().length === 2 && OFF.test(r.body.message), JSON.stringify(db.tables.presence_plan_notices));
  fresh(); db.fail.add('ops_errors'); db.fail.add('presence_plan_notices'); const q = await make(); db.fail.clear();
  ok('a log that can’t be written costs the page nothing', q.status === 502 && OFF.test(q.body.message), JSON.stringify(q.body));
}

// ═══ 5. the photo editor's cut-out, another service: its words were right, its reason was in no list ═══
{
  Deno.env.set('REPLICATE_API_TOKEN', 'r8_madeup');
  fresh(); cutService = () => new Response(JSON.stringify({ detail: 'You did not pass a valid authentication token' }), { status: 401 });
  const r = await call(() => A.handleAssetCutout(S, me, PHOTO, {}));
  ok('the cut-out’s refusal is in the error log too, and says what it said', r.status === 502 && /won’t help/.test(r.body.message) && kept().length === 1 && /cutting out a photo.*401.*valid authentication token/.test(kept()[0]) && !kept()[0].includes('r8_madeup'), JSON.stringify([r.body, kept()]));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ PICTURES THE SERVICE REFUSED (builder item 1091): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
