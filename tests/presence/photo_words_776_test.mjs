// ── Builder item 776: photo descriptions drafted from the photo, checked by a person, then saved ──
//   deno run --allow-read --allow-env --allow-net tests/presence/photo_words_776_test.mjs
// Before this, a photo's description was whatever came with it: "IMG_2034", "Placeholder", a first
// guess from the file's name, or a stock photographer's caption about somewhere else, and nothing
// counted any of them as missing (Files' "needs a description" looked for words under 3 letters,
// which the database refuses, so it never showed). Each block below fails on that code.
// Drives the real routes against the pretend PostgREST. The AI and the photo store are stand-ins:
// no request leaves this machine. Every name here is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
import { askServer } from './fresh_server.mjs';
import { liftFrom } from './page_fns.mjs';

pinClock('2026-12-21T18:00:00Z');   // the photos below were added this month
const db = installFakePostgrest({ columns: true });
const pg = globalThis.fetch;
Deno.env.set('ANTHROPIC_KEY', 'test-key-no-network');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + String(note).slice(0, 400)}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;

// ═══ the stand-ins: a photo store that hands back bytes naming the photo, and an AI that reads them ═══
const JPEG = [0xff, 0xd8, 0xff, 0xe0], WEBP = [...'RIFF0000WEBP'].map((c) => c.charCodeAt(0));
const store = { broken: new Set(), kind: 'jpeg', signs: [], opened: [], accepts: [] };
const ai = { mode: 'ok', words: {}, seen: {}, calls: [], down: 0 };
const meter = [];
let hourly = true;
const bytesOf = (id) => new Uint8Array([...(store.kind === 'webp' ? WEBP : JPEG), ...new TextEncoder().encode(`|${id}|`)]);
const idIn = (b64) => /\|([0-9a-f-]{36})\|/.exec(atob(b64))?.[1] || '';
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname.startsWith('/storage/v1/object/sign/')) {
    const path = decodeURIComponent(u.pathname.split('/presence-media/')[1] || '');
    store.signs.push({ path, body: JSON.parse(String(init.body || '{}')) });
    return reply({ signedURL: `/small/${path}` });
  }
  if (u.pathname === '/storage/v1/object/copy') return reply({ Key: JSON.parse(String(init.body)).destinationKey });
  if (u.pathname.startsWith('/storage/v1/small/')) {
    const id = /([0-9a-f-]{36})\.\w+$/.exec(u.pathname)?.[1] || '';
    store.opened.push(id); store.accepts.push(new Headers(init.headers).get('Accept') || '');
    return store.broken.has(id) ? new Response('no', { status: 400 }) : new Response(bytesOf(id), { status: 200 });
  }
  if (u.hostname === 'api.anthropic.com') {
    const body = JSON.parse(String(init.body));
    ai.calls.push(body);
    const pics = body.messages[0].content.filter((c) => c.type === 'image').map((c) => ({ id: idIn(c.source.data), mime: c.source.media_type }));
    const mode = typeof ai.mode === 'function' ? ai.mode(pics, ai.calls.length) : ai.mode;
    const usage = { input_tokens: 300 * pics.length, output_tokens: 60 * pics.length };
    const said = (text, stop = 'end_turn') => reply({ id: 'm', model: body.model, stop_reason: stop, usage, content: text === null ? [] : [{ type: 'text', text }] });
    if (mode === 'down') throw new TypeError('connection reset');
    if (mode === 'busy') return reply({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 529);
    if (mode === 'limit') return reply({ type: 'error', error: { type: 'invalid_request_error', message: 'You have reached your specified API usage limits. You will regain access on 2027-01-01.' } }, 400);
    if (mode === 'bad') return reply({ type: 'error', error: { type: 'invalid_request_error', message: 'Could not process image' } }, 400);
    if (mode === 'refuse') return said(null, 'refusal');
    if (mode === 'cut') return said('{"photos":[{"photo":1,"words_in_picture":"","descr', 'max_tokens');
    if (mode === 'junk') return said('Sorry, here you go!');
    // the one-photo suggestion's own shape
    if (!body.output_config?.format) return said(JSON.stringify({ alt: ai.words[pics[0].id] ?? 'A barber pole outside a brick shop', tags: ['barber'], caption: 'The shop' }));
    if (mode === 'short') return said(JSON.stringify({ photos: pics.slice(0, Math.max(1, pics.length - 1)).map((p, i) => ({ photo: i + 1, words_in_picture: '', description: 'A barber pole outside a brick shop' })) }));
    return said(JSON.stringify({ photos: pics.map((p, i) => ({ photo: i + 1, words_in_picture: ai.seen[p.id] || '', description: ai.words[p.id] ?? 'A barber pole outside a brick shop' })) }));
  }
  if (u.pathname === '/rest/v1/rpc/presence_ai_meter') { meter.push(JSON.parse(String(init.body))); return reply(null); }
  if (u.pathname.startsWith('/rest/v1/rpc/rate_hit')) return reply(hourly);
  if (u.pathname === '/rest/v1/rpc/presence_media_usage') return reply([]);
  // the real database's own refusals come with a code; the stand-in's have none
  const r = await pg(url, init);
  return r.status === 500 ? reply({ code: 'XX000', details: null, hint: null, message: 'boom' }, 500) : r;
};

const P = '../../supabase/functions/presence';
const W = await import(`${P}/lib/photo_words.ts`);
const R = await import(`${P}/routes/photo_words.ts`);
const A = await import(`${P}/routes/assets.ts`);
const { isReadFailed } = await import(`${P}/lib/db.ts`);
const { postPageBody } = await import(`${P}/lib/post_render.ts`);
const { memberWriteNeeds, designerAllowed } = await import(`${P}/lib/site_roles.ts`);
const { movesDraft } = await import(`${P}/lib/optimistic_lock.ts`);

// ═══ one made-up website ═══
const SITE = hex(1, 1), OTHER_SITE = hex(1, 2), CLIENT = hex(9, 1);
const site = { id: SITE, client_id: CLIENT, status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: hex(8, 1), email: 'owner@example.test', jwt: 'jwt-owner', member: { site_id: SITE, role: 'business_owner' } };
const ph = (n) => hex(2, n);
const [COVER, NAMED, HOLDER, MINE, GUESS, BEHIND, DECO, LOGO, INPOST, HERO, FACE, UNUSED, STANDIN, PRIVATE, STOCKSAID, CROP, STOCKCROP, FORM, SHEET, OWNALT, PDF, KEPT, SHARE, SAVEDSEC] = Array.from({ length: 24 }, (_, i) => ph(i + 1));
const T = (d) => `2026-12-${String(d).padStart(2, '0')}T10:00:00.000000+00:00`;
const photo = (id, alt, over = {}) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: alt, mime: 'image/jpeg', bytes: 1000, width: 800, height: 600, tags: [], collection: '', metadata: {}, brand: false, asset_status: 'approved', client_private: false, focal_x: null, focal_y: null, content_hash: null, created_at: T(1), updated_at: T(1), deleted_at: null, ...over });
const stock = { collection: 'stock', metadata: { source: 'pexels', source_name: 'Pexels', stock_id: '123', license: 'Pexels License' } };
let ev = 0;
const event = (id, action, over = {}) => ({ id: hex(7, ++ev), site_id: SITE, entity_type: 'media', entity_id: id, action, actor_user_id: null, actor_kind: 'client', provenance: 'human', created_at: T(2), summary: action === 'create' ? 'Added a photo' : 'Updated a photo description', detail: { fields: action === 'create' ? ['storage_path', 'alt_text'] : ['alt_text'] }, ...over });
const POST = hex(3, 1), SECTION = hex(4, 1);
const line = (alt, id, cap = '') => `![${alt}](media:${id}${cap ? ` "${cap}"` : ''})`;
const world = () => ({
  presence_media: [
    photo(COVER, 'A serene garden in Lakeview, Farland', stock),
    photo(NAMED, 'IMG_2034'), photo(HOLDER, 'Placeholder'), photo(MINE, 'Two barber chairs by the front window'),
    photo(GUESS, 'Kitchen counter'), photo(BEHIND, 'IMG_9001'), photo(DECO, 'IMG_9002'), photo(LOGO, 'IMG_9003'),
    photo(INPOST, 'IMG_7001'), photo(HERO, 'Photo'), photo(FACE, 'DSC00417'), photo(UNUSED, 'IMG_1.jpg'),
    photo(STANDIN, 'A stand-in picture, to swap for a photo of the business', { collection: 'stand-in' }),
    photo(PRIVATE, 'IMG_9004', { client_private: true }),
    photo(STOCKSAID, 'A striped barber pole by the door', stock),
    photo(CROP, 'Two barber chairs by the front window', { metadata: { edited_from: MINE }, created_at: T(4) }),
    photo(STOCKCROP, 'A serene garden in Lakeview, Farland', { metadata: { edited_from: COVER }, created_at: T(4) }),
    photo(FORM, 'Beard trim at Maple & Main Barbers', { metadata: { copied_from: 'their questionnaire answers' } }),
    photo(SHEET, 'Photos of your shop — front', { metadata: { source: 'content_form', question: 'photos' } }),
    photo(OWNALT, 'IMG_9005'), photo(PDF, 'price-list', { mime: 'application/pdf' }),
    photo(KEPT, 'Team photo on the porch', { metadata: { title: 'Team photo on the porch', alt_ok: 'Team photo on the porch' } }),
    photo(SHARE, 'IMG_9006'), photo(SAVEDSEC, 'Front counter', { metadata: { title: 'Front counter' } }),
  ],
  presence_settings: [{
    site_id: SITE, cover_media_id: COVER, logo_media_id: LOGO, og_media_id: SHARE, icon_media_id: null, brand_kit: { logo_media_id: LOGO }, page_seo: { about: { share_image: SHARE } }, industry_key: 'barber',
    post_authors: [{ id: 'sam', name: 'Sam', photo_media_id: FACE }], post_categories: [], updated_at: T(1),
    blocks: [
      { type: 'gallery', title: 'Our work', image_ids: [NAMED, HOLDER, MINE], captions: ['', '', ''], look: { photo_id: BEHIND } },
      { type: 'image', image_id: DECO, decorative: true }, { type: 'image', image_id: OWNALT, alt: 'The door of the shop' },
      { type: 'linked', ref: SECTION }, { type: 'download', file_id: PDF, label: 'Prices' },
    ],
    pages: [{ slug: 'team', title: 'Team', blocks: [
      { type: 'stack', items: [{ kind: 'image', image_id: GUESS }, { kind: 'image', image_id: CROP }, { kind: 'image', image_id: KEPT }] },
      { type: 'before_after', items: [{ before_id: STOCKCROP, after_id: STOCKSAID }] },
      { type: 'team', members: [{ name: 'Sam', media_id: FORM }, { name: 'Ari', media_id: SHEET }, { name: 'Lee', media_id: STANDIN }, { name: 'Kit', media_id: PRIVATE }] },
    ] }],
  }],
  presence_content_library: [{ id: SECTION, site_id: SITE, name: 'Counter', payload: { type: 'image_text', image_id: SAVEDSEC, body: 'x' }, created_at: T(1), updated_at: T(1) }],
  presence_offerings: [], presence_deliverables: [], presence_publishes: [], presence_snapshots: [],
  presence_posts: [{ id: POST, site_id: SITE, title: 'A new chair', slug: 'a-new-chair', status: 'published', hero_media_id: HERO, body_md: `Hello.\n\n${line('IMG_7001', INPOST, 'The chair')}\n\nBye.`, excerpt: '', published_at: T(1), created_at: T(1), updated_at: T(1), deleted_at: null }],
  presence_change_events: [
    event(MINE, 'update'), event(GUESS, 'create'), event(STOCKSAID, 'update'), event(CROP, 'create', { created_at: T(4) }), event(STOCKCROP, 'create', { created_at: T(4) }), event(SAVEDSEC, 'create'),
  ],
  presence_identity: [{ site_id: SITE, business_name: 'Maple & Main Barbers', updated_at: T(1) }],
  presence_locations: [{ id: hex(5, 1), site_id: SITE, city: 'Fairview', region: 'CA', created_at: T(1), updated_at: T(1) }],
  presence_entitlements: [{ client_id: CLIENT, product: 'presence', plan: 'presence', founder: false, status: 'active' }],
  presence_ai_usage: [], presence_project_messages: [], presence_support_messages: [], presence_customer_costs: [],
});
const fresh = (tweak) => { const w = world(); if (tweak) tweak(w); db.reset(w); Object.assign(ai, { mode: 'ok', words: {}, seen: {}, calls: [] }); store.broken.clear(); store.kind = 'jpeg'; store.signs = []; store.opened = []; store.accepts = []; meter.length = 0; hourly = true; };
const row = (id) => db.tables.presence_media.find((m) => m.id === id);
const post = () => db.tables.presence_posts[0];
// a read that failed is answered by index.ts as 502 "try again"; here the same
const call = (fn) => quiet(async () => { try { const r = await fn(); return { status: r.status, json: await r.json().catch(() => null) }; } catch (e) { if (isReadFailed(e)) return { status: 502, json: { error: 'read_failed' } }; throw e; } });
const req = (body) => new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify(body) });
const list = () => call(() => R.handlePhotoWordsList(site, {}));
const draft = (ids, over = {}) => call(() => R.handlePhotoWordsDraft(req({ ids, ...over }), site, owner, {}));
const save = (items) => call(() => R.handlePhotoWordsSave(req({ items }), site, owner, {}));
const of = (r, id) => (r.json?.data?.photos || []).find((p) => p.id === id);
const drafted = (r, id) => (r.json?.data?.drafts || []).find((d) => d.id === id)?.words;
const missed = (r, id) => (r.json?.data?.missed || []).find((d) => d.id === id);
const left = (r, id) => (r.json?.data?.left || []).find((d) => d.id === id);
const mediaWrites = () => db.writes('presence_media').length, eventsFor = (id) => db.tables.presence_change_events.filter((e) => e.entity_id === id);

// ═══ 1. what is not a description ═══
{
  const kinds = {
    empty: ['', '   ', null],
    placeholder: ['Placeholder', 'placeholder image', 'Photo', 'Photo 2', 'Image (3)', 'picture', 'Stock photo', 'A photo from the old website', 'Untitled', 'Hero image', 'photo.jpg'],
    file_name: ['IMG_2034.jpg', 'IMG_2034', 'img 2034', 'DSC00417', 'PXL_20240101_120000.PORTRAIT', 'Screenshot 2026-01-02 at 10.11.12 AM', 'WhatsApp Image 2026-01-02 at 10.11.12', '20230401_101112', 'photo-1587049352846-4a222e784d38', 'kitchen-counter-2', 'team_photo_final', 'annie-spratt-9x3Kd-unsplash', hex(6, 1), 'IMG_2034 (edited)', 'IMG_2034.jpg (copy)', 'shop front.HEIC', 'Photos of your shop — front.jpg'],
  };
  for (const [kind, list] of Object.entries(kinds)) for (const w of list) ok(`not a description, ${kind}: ${JSON.stringify(w)}`, W.notWords(w) === kind, W.notWords(w));
  const real = ['Two barber chairs by the front window', 'Barber pole', 'T-shirt', 'Wood-fired pizza', 'Photo 2 of the shop front', 'A 1955 Chevrolet in the driveway', 'COVID-19 test kit on a table', 'Mother-of-pearl', 'Room 12', 'Image of a barber', 'Sam at the counter'];
  for (const w of real) ok(`a description: ${JSON.stringify(w)}`, W.notWords(w) === null, W.notWords(w));
}

// ═══ 2. the list and the count ═══
{
  fresh();
  const r = await list();
  const kinds = Object.fromEntries((r.json?.data?.photos || []).map((p) => [p.id, p.kind]));
  const want = { [COVER]: 'stock', [NAMED]: 'file_name', [HOLDER]: 'placeholder', [MINE]: 'described', [GUESS]: 'guess', [INPOST]: 'file_name', [HERO]: 'placeholder', [FACE]: 'file_name', [STANDIN]: 'stand_in', [STOCKSAID]: 'described', [CROP]: 'described', [STOCKCROP]: 'stock', [FORM]: 'place', [SHEET]: 'place', [KEPT]: 'described', [SAVEDSEC]: 'file_name' };
  for (const [id, kind] of Object.entries(want)) ok(`the list: ${row(id).alt_text} is ${kind}`, kinds[id] === kind, kinds[id]);
  for (const [id, why] of [[BEHIND, 'drawn behind a section'], [DECO, 'marked as decoration'], [OWNALT, 'given words of its own in its section'], [LOGO, 'the logo'], [SHARE, 'the share picture'], [UNUSED, 'not on the site'], [PRIVATE, 'private to a client'], [PDF, 'a PDF']]) ok(`the list leaves out a file that is ${why}`, !(id in kinds));
  const c = r.json?.data?.counts;
  ok('the count: 16 pictures, 4 described, 11 to do, 1 stand-in, and they add up', same(c, { total: 16, described: 4, need: 11, stand_in: 1 }), JSON.stringify(c));
  ok('each says where it is, in Files’ own words', of(r, NAMED)?.uses?.[0] === 'the Photo gallery section “Our work” on your Home page' && of(r, HERO)?.uses?.[0] === 'the update “A new chair”' && /photo inside the update/.test(of(r, INPOST)?.uses?.[0] || '') && /Sam/.test(of(r, FACE)?.uses?.[0] || ''), JSON.stringify([of(r, NAMED)?.uses, of(r, INPOST)?.uses, of(r, FACE)?.uses]));
  ok('each says why, in plain words', /file’s name/.test(of(r, NAMED)?.why || '') && /photographer/.test(of(r, COVER)?.why || '') && /guess/.test(of(r, GUESS)?.why || '') && /stand-in/.test(of(r, STANDIN)?.why || ''));
  ok('the ones to do come first', (r.json?.data?.photos || []).findIndex((p) => p.kind === 'described') > (r.json?.data?.photos || []).findLastIndex((p) => p.needs));
  ok('the AI is on, and reading the list calls it for nothing', r.json?.data?.ai?.ready === true && ai.calls.length === 0 && mediaWrites() === 0);
}
{
  // photos the editor took in before Nov 22 had words a person typed first: never called a guess
  fresh((w) => { w.presence_media.find((m) => m.id === GUESS).created_at = '2026-11-10T10:00:00.000000+00:00'; });
  ok('a photo from before the editor guessed has a person’s words', of(await list(), GUESS)?.kind === 'described');
}
{
  // copies of copies, new versions, and sources already in the Trash
  const [AGAIN, NEWER, PICKED, OLD, LATE, SRC] = Array.from({ length: 6 }, (_, i) => ph(60 + i));
  const caption = 'A serene garden in Lakeview, Farland';
  fresh((w) => {
    w.presence_media.push(
      photo(AGAIN, caption, { metadata: { edited_from: STOCKCROP }, created_at: T(5) }),                      // a crop of a crop of a stock photo
      photo(OLD, 'Our front door in the snow', { deleted_at: T(6), created_at: T(1) }), photo(NEWER, 'Our front door in the snow', { metadata: { replaces: OLD }, created_at: T(5) }),   // a new version of a described photo
      photo(PICKED, 'Trees near Lakeview, Farland', { ...stock, metadata: { ...stock.metadata, replaces: OLD }, created_at: T(5) }),   // a stock photo picked to replace it: its own caption
      photo(SRC, 'The oven door, open', { created_at: T(1) }), photo(LATE, 'Oven', { metadata: { edited_from: SRC }, created_at: T(3) }),   // copied while its source still had a guess
    );
    w.presence_settings[0].blocks.push({ type: 'gallery', title: 'More', image_ids: [AGAIN, NEWER, PICKED, LATE] });
    w.presence_change_events.push(event(OLD, 'create'), event(OLD, 'update', { created_at: T(3) }), event(NEWER, 'create', { created_at: T(5) }), event(AGAIN, 'create', { created_at: T(5) }),
      event(SRC, 'create', { created_at: T(1) }), event(SRC, 'update', { created_at: T(4) }), event(LATE, 'create', { created_at: T(3) }));
  });
  const r = await list();
  ok('a crop of a crop of a stock photo still has the photographer’s caption', of(r, AGAIN)?.kind === 'stock', of(r, AGAIN)?.kind);
  ok('a new version of a photo someone described keeps their words, with the old one in the Trash', of(r, NEWER)?.kind === 'described', of(r, NEWER)?.kind);
  ok('a stock photo picked to replace it does not borrow that', of(r, PICKED)?.kind === 'stock', of(r, PICKED)?.kind);
  ok('a copy made while its source had only a guess is a guess, whatever the source says now', of(r, LATE)?.kind === 'guess', of(r, LATE)?.kind);
}
{
  for (const t of ['presence_settings', 'presence_offerings', 'presence_posts', 'presence_media', 'presence_change_events', 'presence_content_library']) {
    fresh(); db.fail.add(t);
    const r = await list();
    ok(`a read of ${t} that fails is said, never a count with a hole in it`, r.status === 502 && !r.json?.data, `${r.status} ${JSON.stringify(r.json)?.slice(0, 120)}`);
  }
}
{
  fresh((w) => { w.presence_settings[0].blocks = []; w.presence_settings[0].pages = []; w.presence_settings[0].cover_media_id = null; w.presence_settings[0].post_authors = []; w.presence_posts = []; });
  const r = await list();
  ok('a site with no photos: an empty list, and no more reads than it needs', same(r.json?.data?.counts, { total: 0, described: 0, need: 0, stand_in: 0 }) && !db.reads('presence_change_events').length);
}
{
  fresh(); Deno.env.delete('ANTHROPIC_KEY');
  const r = await list();
  ok('AI off: the list still comes, and says so plainly', r.status === 200 && r.json?.data?.ai?.ready === false && /type/i.test(r.json?.data?.ai?.message || ''), JSON.stringify(r.json?.data?.ai));
  Deno.env.set('ANTHROPIC_KEY', 'test-key-no-network');
}

// ═══ 3. Write descriptions: the request ═══
{
  fresh();
  ai.words = { [COVER]: 'A striped pole outside a brick shop.', [NAMED]: 'Image of a barber trimming a beard' };
  const r = await draft([COVER, NAMED, INPOST]);
  ok('drafts come back, one for each photo, tidied', r.status === 200 && drafted(r, COVER) === 'A striped pole outside a brick shop' && drafted(r, NAMED) === 'A barber trimming a beard' && !!drafted(r, INPOST), JSON.stringify(r.json));
  const b = ai.calls[0], content = b?.messages?.[0]?.content || [];
  ok('one request carries them all, on the small model at low effort', ai.calls.length === 1 && b.model === 'claude-haiku-5-5' && b.output_config?.effort === 'low' && content.filter((c) => c.type === 'image').length === 3);
  ok('…each picture is named before it, the task comes last, and the answer has a set shape', content[0]?.text === 'Photo 1:' && content[1]?.type === 'image' && content.at(-1)?.type === 'text' && b.output_config?.format?.type === 'json_schema');
  ok('…with the business and its town, and never the words the photo has now', /Maple & Main Barbers/.test(content.at(-1).text) && /Fairview/.test(content.at(-1).text) && !/Lakeview|IMG_2034/.test(JSON.stringify(b)));
  ok('…small copies, not the originals', store.signs.every((s) => s.body?.transform?.width === 512), JSON.stringify(store.signs[0]));
  ok('…sent as the kind they really are (was: a JPEG sent as WebP)', content.filter((c) => c.type === 'image').every((c) => c.source.media_type === 'image/jpeg') && store.accepts.every((a) => /webp/.test(a)));
  ok('nothing is saved by a draft', mediaWrites() === 0 && !db.writes('presence_change_events').length && !db.writes('presence_posts').length);
  ok('its cost goes in the usage record, once a request', meter.length === 1 && meter[0].p_client_id === CLIENT && meter[0].p_site_id === SITE && meter[0].p_input_tokens === 900 && meter[0].p_output_tokens === 180, JSON.stringify(meter));
  store.kind = 'webp'; ai.calls = [];
  await draft([NAMED]);
  ok('a WebP copy is sent as a WebP', ai.calls[0]?.messages[0].content[1].source.media_type === 'image/webp');
}
{
  fresh();
  const r = await draft([MINE, STANDIN, UNUSED, PRIVATE, PDF, BEHIND, hex(2, 99)]);
  ok('a person’s own words are left alone', missed(r, MINE)?.reason === 'has_words', JSON.stringify(r.json));
  ok('a stand-in, a file not on the site, a client’s private file, a PDF and an unknown one never reach the AI', ['stand_in', 'not_here', 'not_here', 'not_here', 'not_here', 'not_here'].every((x, i) => missed(r, [STANDIN, UNUSED, PRIVATE, PDF, BEHIND, hex(2, 99)][i])?.reason === x) && ai.calls.length === 0 && store.signs.length === 0 && meter.length === 0, JSON.stringify(r.json?.data?.missed));
  const again = await draft([MINE], { again: true });
  ok('…unless they ask for that photo again', !!drafted(again, MINE) && ai.calls.length === 1);
  const two = await draft([MINE, NAMED], { again: true });
  ok('…which is one photo at a time, never a way to redo them all', missed(two, MINE)?.reason === 'has_words' && !!drafted(two, NAMED));
}
{
  fresh();
  ok('no photos named: said', (await draft([])).status === 400 && (await draft(['nope'])).status === 400);
  const many = await draft(Array.from({ length: 9 }, (_, i) => ph(i + 1)));
  ok('more than one request holds: said, nothing sent', many.status === 400 && ai.calls.length === 0);
  await draft([NAMED, NAMED.toUpperCase(), NAMED]);
  ok('the same photo named twice is sent once', ai.calls[0]?.messages[0].content.filter((c) => c.type === 'image').length === 1);
}

// ═══ 4. when it can’t ═══
{
  fresh(); Deno.env.delete('ANTHROPIC_KEY');
  const r = await draft([NAMED]);
  ok('AI off: said plainly, and that they can type it', r.status === 503 && r.json?.error === 'suggest_unavailable' && /type/i.test(r.json?.message || '') && store.signs.length === 0, JSON.stringify(r.json));
  Deno.env.set('ANTHROPIC_KEY', 'test-key-no-network');
}
{
  const spent = (w) => { w.presence_ai_usage = [{ client_id: CLIENT, period: new Date().toISOString().slice(0, 7), input_tokens: 90_000_000, output_tokens: 90_000_000, images: 0, generative_ops: 0, assistive_ops: 0 }, { client_id: CLIENT, period: `${new Date().toISOString().slice(0, 7)}-01`, input_tokens: 90_000_000, output_tokens: 90_000_000, images: 0, generative_ops: 0, assistive_ops: 0 }]; };
  fresh(spent);
  const r = await draft([NAMED]);
  ok('the month’s AI is used up: refused before any photo is opened, and said', r.status === 429 && r.json?.error === 'ai_cost_ceiling' && ai.calls.length === 0 && store.signs.length === 0, `${r.status} ${JSON.stringify(r.json)}`);
  ok('…and the list says so before they press', (await list()).json?.data?.ai?.ready === false);
}
{
  fresh(); hourly = false;
  const r = await draft([NAMED]);
  ok('too many in an hour: refused, nothing sent, and how long to wait is true', r.status === 429 && r.json?.error === 'rate_limited' && ai.calls.length === 0 && /in an hour/.test(r.json?.message || '') && /type/i.test(r.json?.message || '') && !/minute/.test(r.json?.message || ''), JSON.stringify(r.json));
}
{
  fresh(); store.broken.add(NAMED);
  const r = await draft([NAMED, COVER]);
  ok('a photo that won’t open is named, and the others still get words', missed(r, NAMED)?.reason === 'unreadable' && !!missed(r, NAMED)?.message && !!drafted(r, COVER) && ai.calls[0].messages[0].content.filter((c) => c.type === 'image').length === 1, JSON.stringify(r.json));
  fresh(); store.broken.add(NAMED);
  const only = await draft([NAMED]);
  ok('…and with none open the AI is never asked, or paid', missed(only, NAMED)?.reason === 'unreadable' && ai.calls.length === 0 && meter.length === 0);
}
{
  fresh(); ai.mode = 'refuse';
  const one = await draft([NAMED]);
  ok('the AI turns a photo down: said, the box left empty, no words made up', one.status === 200 && missed(one, NAMED)?.reason === 'refused' && !drafted(one, NAMED) && /yourself/.test(missed(one, NAMED)?.message || ''), JSON.stringify(one.json));
  ok('…and the asking is still counted', meter.length === 1);
  fresh(); ai.mode = (pics) => (pics.some((p) => p.id === NAMED) ? 'refuse' : 'ok');
  const mixed = await draft([COVER, NAMED, HERO]);
  ok('one photo turned down never costs the others theirs: they are asked again, each alone', !!drafted(mixed, COVER) && !!drafted(mixed, HERO) && missed(mixed, NAMED)?.reason === 'refused' && ai.calls.length === 4, `${ai.calls.length} ${JSON.stringify(mixed.json)}`);
  ok('…every request is in the usage record', meter.length === 4);
}
for (const [mode, reason] of [['cut', 'no_answer'], ['junk', 'no_answer']]) {
  fresh(); ai.mode = mode;
  const r = await draft([NAMED]);
  ok(`an answer that is ${mode === 'cut' ? 'cut off' : 'not the shape asked for'} is never used`, r.status === 200 && missed(r, NAMED)?.reason === reason && !drafted(r, NAMED), JSON.stringify(r.json));
}
for (const mode of ['down', 'busy', 'limit']) {
  fresh(); ai.mode = mode;
  const r = await draft([NAMED, COVER]);
  ok(`the AI is ${{ down: 'not answering', busy: 'busy', limit: 'over a spending limit (a 400, like a bad photo)' }[mode]}: one plain answer, not one request a photo`, r.status === 502 && r.json?.error === 'suggest_failed' && /nothing was changed/i.test(r.json?.message || '') && ai.calls.length === 1 && mediaWrites() === 0, `${r.status} ${ai.calls.length} ${JSON.stringify(r.json)}`);
}
{
  fresh(); ai.mode = (pics) => (pics.some((p) => p.id === NAMED) ? 'bad' : 'ok');
  const r = await draft([COVER, NAMED]);
  ok('one photo the AI can’t open doesn’t sink the rest', !!drafted(r, COVER) && missed(r, NAMED)?.reason === 'unreadable', JSON.stringify(r.json));
}
{
  fresh(); ai.mode = 'short';
  const r = await draft([COVER, NAMED, HERO]);
  ok('an answer that leaves a photo out: only that one is asked about again', r.json?.data?.drafts?.length === 3 && ai.calls.length === 2 && ai.calls[1].messages[0].content.filter((c) => c.type === 'image').length === 1 && idIn(ai.calls[1].messages[0].content[1].source.data) === HERO, `${ai.calls.length} ${JSON.stringify(r.json)}`);
}
{
  fresh(); db.fail.add('presence_settings');
  ok('a read that fails before the AI is asked: said, nothing sent', (await draft([NAMED])).status === 502 && ai.calls.length === 0);
}

// ═══ 5. the rules for the words ═══
{
  const about = { name: 'Maple & Main Barbers', town: 'Fairview', health: false };
  const words = (raw, over = {}, seen = '') => { const r = W.checkDraft(raw, { ...about, ...over }, seen); return r.ok ? r.words : `(${r.reason})`; };
  const cases = [
    ['A photo of a barber sweeping hair', 'A barber sweeping hair'], ['This image shows a row of sinks.', 'A row of sinks'], ['A beautiful, professional photo of a cake', 'A cake'], ['A framed photo of a family on a wall', 'A framed photo of a family on a wall'], ['“A red chair by a mirror”', 'A red chair by a mirror'],
    ['A young woman getting a haircut', 'A woman getting a haircut'], ['An elderly man in a barber chair', 'A man in a barber chair'], ['A happy, smiling man at the counter', 'A smiling man at the counter'],
    ['A Black man having his beard trimmed', 'A man having his beard trimmed'], ['Two Asian women at a counter', 'Two women at a counter'], ['A diverse group of people around a table', 'A group of people around a table'],
    ['A black barber chair by a white wall', 'A black barber chair by a white wall'], ['An old wooden sign beside a door', 'An old wooden sign beside a door'], ['Asian pear tart on a plate', 'Asian pear tart on a plate'],
    ['A barber chair at Maple & Main Barbers', 'A barber chair'], ['A barber pole outside a shop in Fairview, CA', 'A barber pole outside a shop'], ['A barber pole outside a shop in Fairview, California', 'A barber pole outside a shop'],
    ['A barber looking relaxed at the counter', 'A barber at the counter'],
  ];
  for (const [raw, want] of cases) ok(`rule: ${raw}`, words(raw) === want, words(raw));
  ok('rule: the business name stays when it can be read in the picture', words('The front of Maple & Main Barbers', {}, 'MAPLE & MAIN BARBERS est. 1998') === 'The front of Maple & Main Barbers', words('The front of Maple & Main Barbers', {}, 'MAPLE & MAIN BARBERS'));
  ok('rule: the name as the subject, not in the picture: no draft, and why', words('Maple & Main Barbers staff at work') === '(name)');
  ok('rule: one sentence', words('A barber sweeps the floor of a small shop. The light is soft. Great for a website.') === 'A barber sweeps the floor of a small shop');
  const long = words('A barber in a striped apron trims the beard of a man in a red leather chair beside a tall mirror while another man waits on a bench by the window');
  ok('rule: at most 125 characters, never cut inside a word or left hanging', long.length <= 125 && /^A barber in a striped apron trims/.test(long) && !/\b(a|the|by|on|while|and|of|with)$/i.test(long) && 'A barber in a striped apron trims the beard of a man in a red leather chair beside a tall mirror while another man waits on a bench by the window'.startsWith(`${long} `), long);
  for (const raw of ['1. A red door by a wall.', 'Photo 1: A red door by a wall.', 'Description: A red door by a wall.', 'Alt text: a red door by a wall']) ok(`rule: a label isn’t part of it: ${raw}`, words(raw) === 'A red door by a wall', words(raw));
  for (const raw of ['3 red doors by a wall.', '24. Street sign on a pole.', 'A photo wall: 40 small frames.']) ok(`rule: but a number may be: ${raw}`, words(raw) === raw.slice(0, -1), words(raw));
  for (const raw of [{ words: 'A red door' }, ['A red door by a wall'], 7, true, null]) ok(`rule: an answer that isn’t text is no draft: ${JSON.stringify(raw)}`, words(raw) === '(no_answer)', words(raw));
  { const from = performance.now(); for (const bit of ['young, ', 'a man looking happy and ', 'at the ', 'Aa ', '-']) W.checkDraft(bit.repeat(60000), about, bit.repeat(60000)); ok('rule: an endless answer doesn’t hold up the server', performance.now() - from < 8000, Math.round(performance.now() - from)); }
  for (const raw of ['IMG_2034.jpg', 'Photo', '', 'x']) ok(`rule: ${JSON.stringify(raw)} is no draft`, words(raw) === '(no_answer)', words(raw));
  for (const raw of ['A patient in a dental chair', 'A dentist examining a woman’s teeth', 'A man receiving treatment on a table', 'Someone recovering in a bed', 'A client at an appointment']) ok(`rule, a health practice: ${raw} is never kept`, words(raw, { health: true }) === '(health)', words(raw, { health: true }));
  ok('rule, a health practice: the room and the tools are fine', words('A dental chair and a lamp in a bright room', { health: true }) === 'A dental chair and a lamp in a bright room');
  ok('rule: “patient” is a guess about someone for any business', words('A patient waiting in a chair') === '(health)');
  // a cut takes the word that joined it, so no sentence is left broken; what can't be cut cleanly is no draft
  const cuts = [
    ['A man smiling and looking happy.', 'A man smiling'], ['A man looking happy and holding a cup.', 'A man holding a cup'], ['A woman, looking relaxed, sits by a window.', 'A woman sits by a window'], ['A woman smiling and looking confident in a mirror.', 'A woman smiling in a mirror'],
    ['A man who appears to be in his 40s trims a beard.', 'A man trims a beard'], ['A woman, likely in her 30s, smiles at the camera.', 'A woman smiles at the camera'], ['A man aged around 50 at a counter.', 'A man at a counter'], ['A girl about five years old holds a toy.', 'A girl holds a toy'],
    ['A barber who looks focused trims a beard.', 'A barber trims a beard'], ['A barber appears focused while trimming a beard.', 'A barber trimming a beard'], ['A customer happy with his haircut.', 'A customer with his haircut'],
    ['A young mother holding a baby.', 'A mother holding a baby'], ['A father and young son sit side by side in barber chairs.', 'A father and son sit side by side in barber chairs'],
    ['A group of seniors exercising with bands.', 'A group of people exercising with bands'], ['An adolescent sits on a bench.', 'A person sits on a bench'], ['A youth soccer team on a grass field.', 'A youth soccer team on a grass field'],
    ['A barber of Asian descent trims a beard.', 'A barber trims a beard'], ['A woman with dark skin and curly hair.', 'A woman with curly hair'], ['A woman with dark skin at a counter.', 'A woman at a counter'], ['An Asian-American chef plates a dish.', 'A chef plates a dish'],
    ['A very old man sits by a window.', 'A man sits by a window'], ['A man looking happy and a dog on a porch.', 'A man and a dog on a porch'], ['A trainer aged around 40 smiles at the camera.', 'A trainer smiles at the camera'], ['A group of friends of Asian descent in a doorway.', 'A group of friends in a doorway'], ['A smiling young trainer spots a man.', 'A smiling trainer spots a man'],
    ['A Black trainer spots a man on a bench.', 'A trainer spots a man on a bench'], ['A young trainer spots a man on a bench.', 'A trainer spots a man on a bench'], ['A Black family on a couch.', 'A family on a couch'], ['Two young barbers share a joke.', 'Two barbers share a joke'], ['Black women’s shoes on a shelf.', 'Black women’s shoes on a shelf'], ['Black barber chairs in a row.', 'Black barber chairs in a row'],
    ['A shelf of young adult novels.', 'A shelf of young adult novels'], ['A mural of the U.S. flag on a wall.', 'A mural of the U.S. flag on a wall'], ['A large map of the U.S.', 'A large map of the U.S.'], ['A shop sign at 9 a.m. with the lights on. It is quiet.', 'A shop sign at 9 a.m. with the lights on'],
    ['"Open" sign hanging in a window.', '"Open" sign hanging in a window'], ['"A red chair by a mirror."', 'A red chair by a mirror'], ['A sign that says "Open" in a window', 'A sign that says "Open" in a window'],
  ];
  for (const [raw, want] of cuts) ok(`rule: ${raw}`, words(raw) === want, words(raw));
  // a guess before anyone, however they are called; said in other ways; and what only looks like one
  const guesses = [
    ['A middle-aged businessman in a gray suit sits at a desk.', 'A businessman in a gray suit sits at a desk'], ['A Black businesswoman smiles at the camera.', 'A businesswoman smiles at the camera'], ['An elderly farmer holds a basket of tomatoes.', 'A farmer holds a basket of tomatoes'],
    ['Elderly residents play cards at a table.', 'Residents play cards at a table'], ['A young cashier hands over a receipt.', 'A cashier hands over a receipt'], ['A young woman signs a form at a counter.', 'A woman signs a form at a counter'], ['A happy boy swings a bat.', 'A boy swings a bat'],
    ['A six-month-old baby sleeps on a blanket.', 'A baby sleeps on a blanket'], ['A man around 40 stands by a truck.', 'A man stands by a truck'], ['A man of about 60 holds a rake.', 'A man holds a rake'], ['A man in his late fifties to early sixties sits on a stool.', 'A man sits on a stool'], ['A man in middle age sits on a bench.', 'A man sits on a bench'],
    ['A man, happy and relaxed, sits on a porch.', 'A man sits on a porch'], ['A woman of color sits at a desk.', 'A woman sits at a desk'], ['A Thai woman folds napkins.', 'A woman folds napkins'], ['A man with a dark complexion holds a cup.', 'A man holds a cup'],
    ['A slightly older man stands at a counter.', 'A man stands at a counter'], ['An ethnically diverse group of people around a table.', 'A group of people around a table'], ['A visibly tired nurse sits on a bench.', 'A nurse sits on a bench'], ['An all-white team poses.', 'A team poses'],
    ['A smiling, happy woman holds a cup.', 'A smiling woman holds a cup'], ['A tall, older man stands at a counter.', 'A tall man stands at a counter'], ['A bearded, tattooed, middle-aged man leans on a car.', 'A bearded, tattooed man leans on a car'], ['A smiling, Black woman at a desk.', 'A smiling woman at a desk'], ['A dog and young children on a rug.', 'A dog and children on a rug'],
    ['A lawyer with a confident smile stands by a bookcase.', 'A lawyer with a smile stands by a bookcase'], ['A woman with a happy expression holds a cake.', 'A woman holds a cake'], ['A man who is tired smiles at the camera.', 'A man smiles at the camera'], ['A young, happy mother sits by a window.', 'A mother sits by a window'], ['A card reading Happy Mother’s Day beside a mom.', 'A card reading Happy Mother’s Day beside a mom'], ['A couple of Asian descent sits by a window.', 'A couple sits by a window'], ['A woman, 30s, holding a coffee.', 'A woman holding a coffee'], ['People of various races stand in a line.', 'People stand in a line'], ['A woman, possibly Asian, holds a flower.', 'A woman holds a flower'], ['A man, young and smiling, holds a cup.', '(no_answer)'],
    ['A boy with Down syndrome bowls with friends.', '(health)'], ['An expectant mother holds her belly.', '(health)'],
    // not a guess at all
    ['A chef in white cooks pasta at a stove.', 'A chef in white cooks pasta at a stove'], ['A man in black and white coaches a woman.', 'A man in black and white coaches a woman'], ['A senior living community with a wide lawn.', 'A senior living community with a wide lawn'], ['Youth swimming lessons in an indoor pool.', 'Youth swimming lessons in an indoor pool'], ['A teen reading a book on a couch.', 'A person reading a book on a couch'], ['High school seniors in caps and gowns.', 'Students in caps and gowns'],
    ['A host welcoming guests at a restaurant entrance.', 'A host welcoming guests at a restaurant entrance'], ['Happy hour guests at a long bar.', 'Happy hour guests at a long bar'], ['A cake with "Happy Birthday Dad" in blue icing.', 'A cake with "Happy Birthday Dad" in blue icing'], ['A bartender pours whiskey aged 12 years.', 'A bartender pours whiskey aged 12 years'], ['A German shepherd groomer holds a leash.', 'A German shepherd groomer holds a leash'], ['Runners in front of a cafe, over 40 bikes behind them.', 'Runners in front of a cafe, over 40 bikes behind them'],
  ];
  for (const [raw, want] of guesses) ok(`rule: ${raw}`, words(raw) === want, words(raw));
  // builder item 1013: nothing unkind about how somebody looks or what they are like; said of a dog or a shed, it stays
  for (const [raw, want] of [
    ['A scruffy man in a cap leans on a fence.', 'A man in a cap leans on a fence'], ['An unkempt man sits on a bench.', 'A man sits on a bench'], ['A man with crooked teeth smiles at the camera.', 'A man smiles at the camera'], ['A balding man reads a menu.', 'A man reads a menu'],
    ['A suspicious man in a hood stands by a door.', 'A man in a hood stands by a door'], ['An addict sits on a step.', 'A person sits on a step'], ['A lazy waiter leans on a counter.', 'A waiter leans on a counter'], ['An ugly woman and a strange man sit at a table.', 'A woman and a man sit at a table'],
    ['A scruffy, balding man with a red scarf and bad skin holds a cup.', 'A man with a red scarf holds a cup'], ['A woman with yellow teeth and a blue hat waves.', 'A woman with a blue hat waves'], ['A man with a beer belly, holding a rake, stands on a lawn.', 'A man, holding a rake, stands on a lawn'],
    ['Two thugs stand by a car.', 'Two people stand by a car'], ['A scruffy addict sleeps on a bench.', 'A person sleeps on a bench'], ['A drunk sits on a curb.', 'A person sits on a curb'], ['A man who looks shabby waits at a counter.', 'A man waits at a counter'], ['A dirty, ragged child holds a cup.', 'A child holds a cup'],
    ['A poorly dressed man holds a sign.', 'A man holds a sign'], ['A creepy-looking man waves.', 'A man waves'], ['A man looking suspicious stands by a van.', 'A man stands by a van'], ['A scruffy young teller counts bills.', 'A teller counts bills'], ['An old, wrinkled farmer holds a basket.', 'A farmer holds a basket'], ['A man with a scruffy beard waves.', 'A man with a beard waves'], ['A man with crooked teeth and curly hair waves.', 'A man with curly hair waves'], ['A thief runs past a shop.', 'A person runs past a shop'], ['The waiter is lazy.', '(no_answer)'], ['The man looks dirty.', '(no_answer)'],
    ...['A groomer trims a scruffy dog.', 'People in ugly sweaters hold mugs.', 'A lazy Susan with six spice jars beside a cook.', 'Two people sit at a shady patio table.', 'A mechanic wipes his dirty hands on a rag.', 'A man repairs a shabby wooden shed.', 'A criminal defense lawyer at a desk.', 'A bartender mixes an alcoholic drink.', 'A barber holds a comb with missing teeth.', 'A gangster movie poster behind a cashier.', 'A strange clock above a bartender.', 'A bald man gets a shave.', 'A shepherd holds a wooden crook.', 'A wrinkled shirt on a tailor’s table.'].map((raw) => [raw, raw.slice(0, -1)]),
  ]) ok(`rule, kind: ${raw}`, words(raw) === want, words(raw));
  // the second try, on sentences the rule wasn't written for
  for (const [raw, want] of [['Addicts gather in a circle.', 'People gather in a circle'], ['A recovering alcoholic speaks to a group.', 'A person speaks to a group'], ['A bum sleeps on a bench.', 'A person sleeps on a bench'], ['A burglar climbs through a window.', 'A person climbs through a window'], ['An immigrant picks fruit.', 'A person picks fruit'], ['A refugee family sits in a tent.', 'A family sits in a tent'],
    ['A grouchy man waits in line.', 'A man waits in line'], ['A hungover man lies on a couch.', 'A man lies on a couch'], ['An aggressive man points at a sign.', 'A man points at a sign'], ['A stocky man lifts a box.', 'A man lifts a box'], ['A man who looks like a criminal stands by a car.', 'A man stands by a car'], ['A man looking like a thug leans on a wall.', 'A man leans on a wall'], ['A man dressed like a hobo holds a cup.', 'A man holds a cup'], ['The man looks like a thug.', '(no_answer)'],
    ['A man with a creepy smile waves.', 'A man with a smile waves'], ['A woman with a mean face stands at a desk.', 'A woman stands at a desk'], ['A man with scruffy hair sits.', 'A man sits'], ['A man in shabby clothes sits on a step.', 'A man sits on a step'], ['A man wearing ragged clothes holds a cup.', 'A man holds a cup'], ['A man in a cheap suit shakes hands.', 'A man in a suit shakes hands'], ['A boy with a missing tooth smiles.', 'A boy smiles'], ['A man lies lazily on a couch.', 'A man lies on a couch'], ['A person dressed oddly dances.', 'A person dances'], ['The man is dressed badly.', '(no_answer)'], ['A man with a hat and scruffy hair sits.', 'A man with a hat sits'], ['A man in shabby clothes and a hat sits.', 'A man in a hat sits'], ['Two creeps stand at a door.', 'Two people stand at a door'], ['An old drunk sleeps on a bench.', 'A person sleeps on a bench'],
  ]) ok(`rule, kind, again: ${raw}`, words(raw) === want, words(raw));
  for (const raw of ['A thief sign on a bank window.', 'A gangster movie poster behind a man.', 'A boy dressed as a gangster holds a hat.', 'A hobo bag on a shelf.', 'Hobo bags on a shelf.', 'Hooker furniture in a showroom.', 'Two people at an alcoholic drinks counter.', 'A painter in dirty clothes holds a roller.', 'A mechanic with greasy hands holds a wrench.', 'Friends in ugly Christmas sweaters laugh.', 'A man washes dirty clothes at a sink.', 'An aggressive dog on a leash beside a man.', 'A cat sleeps lazily on a chair.', 'Jerk chicken on a grill.', 'A geek squad van in a lot.', 'Ivy creeps near a wall.', 'Vines creep on a fence beside a woman.', 'A man jerks at a rope.', 'A dog tramps by a fence.', 'A mask with crooked teeth beside a man.'])
    ok(`rule, kind, again: ${raw} stays`, words(raw) === raw.slice(0, -1), words(raw));
  // …and three small ones of the same reader: what "the elderly" do, and two things that are named like people
  for (const [raw, want] of [['The elderly exercise with a therapist.', 'People exercise with a therapist'], ['The elderly dance in a hall.', 'People dance in a hall'], ['The young swim in a pool.', 'People swim in a pool'], ['The elderly quilter holds a needle.', 'The quilter holds a needle'], ['The young dance teacher waves.', 'The dance teacher waves']]) ok(`rule: ${raw}`, words(raw) === want, words(raw));
  for (const raw of ['Designer frames on a lit wall.', 'Rows of designer glasses on white shelves.', 'A butcher block counter beside a sink.']) ok(`rule, a health practice: ${raw} is fine`, words(raw, { health: true }) === raw.slice(0, -1), words(raw, { health: true }));
  for (const raw of ['A designer frames a poster on a wall.', 'A butcher sits in a waiting room.']) ok(`rule, a health practice: ${raw} is never kept`, words(raw, { health: true }) === '(health)', words(raw, { health: true }));
  ok('rule, kind: the AI is told so, for one photo or eight', /unkind/i.test(W.photoWordsSystem({ health: false })) && /unkind/i.test(W.photoWordsSystem({ health: true })));
  // two people set side by side: the clause goes whole
  for (const [raw, want] of [
    ['Two men, one older and one younger, shake hands in an office.', 'Two men shake hands in an office'], ['A group of people, mostly young adults, sits in a circle.', 'A group of people sits in a circle'], ['Two men shake hands in an office, one older and one younger.', 'Two men shake hands in an office'],
    ['A man and a woman, both appearing to be in their 30s, sit on a couch.', 'A man and a woman sit on a couch'], ['People of all ages dancing at a party.', 'People dancing at a party'], ['An older man and a younger man shake hands.', 'A man and another man shake hands'], ['A younger man stands beside an older one.', '(no_answer)'], ['A pair of older hands holds a photograph.', 'A pair of hands holds a photograph'],
    ['A family of four, one holding a balloon, walks past a fountain.', 'A family of four, one holding a balloon, walks past a fountain'], ['A man sits in a new chair beside an old one.', 'A man sits in a new chair beside an old one'], ['Three chairs, one older and one newer, stand by a wall.', 'Three chairs, one older and one newer, stand by a wall'],
    // however many sides it has; and the second of two is "another", which stays true whatever follows
    ['Two men, one older, one younger, shake hands in an office.', 'Two men shake hands in an office'], ['Three men, one in his sixties, one in his twenties, and one in his forties, play cards.', 'Three men play cards'], ['Two women sit at a table, one older, one younger, sharing a pot of tea.', 'Two women sit at a table, sharing a pot of tea'],
    ['An older man and a younger man in a suit shake hands at a desk.', 'A man and another man in a suit shake hands at a desk'], ['A young girl and a girl in a wheelchair play catch on a lawn.', 'A girl and another girl in a wheelchair play catch on a lawn'], ['A Black and a white man shake hands across a table.', 'A man and another man shake hands across a table'],
    ['Black and Asian women sit at a round table.', 'Women sit at a round table'], ['A Black, Hispanic, and white group of friends laughs on a couch.', 'A group of friends laughs on a couch'], ['A Latina smiles at the camera.', 'A person smiles at the camera'], ['A group of Asians stands by a bus.', 'A group of people stands by a bus'],
    ['People of various races and ages stand in a line.', 'People stand in a line'], ['A girl, 5, blows out candles.', 'A girl blows out candles'], ['A girl around 8 or 9 holds a kite.', 'A girl holds a kite'], ['A boy who looks about ten rides a bike.', 'A boy rides a bike'], ['A same-sex couple holds hands on a beach.', 'A couple holds hands on a beach'], ['A man with Asian features smiles.', 'A man smiles'], ['A mature woman with short gray hair sits at a desk.', 'A woman with short gray hair sits at a desk'],
    // what a baker holds, or a road does, is no guess about anyone
    ...['A baker holds two loaves, one old and one fresh.', 'Two dogs and a woman sit on a rug, one old, one young.', 'A man stands by two trucks, one old and rusted, one new and red.', 'A woman with two dogs, one black and one white.', 'Three women, all smiling, hold flowers.', 'A man and a man-made pond in a garden.', 'A girl gives a girl a flower.', 'Mature trees line a street.', 'A curvy road runs past a farmhouse.', 'An Asian and Latin food truck with a red awning.', 'A woman sits on a new sofa beside an old one.', 'A person holds an old photo in both hands.', 'A cook hands a plate to a server.'].map((raw) => [raw, raw.slice(0, -1)]),
  ]) ok(`rule, two compared: ${raw}`, words(raw) === want, words(raw));
  // too long: it ends where one of its parts does, with nothing left hanging; where it can't, it is no draft
  for (const [raw, want] of [
    ['A mechanic wearing blue coveralls and black gloves leans over the open hood of a silver sedan parked inside a well-lit repair garage.', 'A mechanic wearing blue coveralls and black gloves leans over the open hood of a silver sedan'],
    ['A stylist with long red hair uses a round brush and a blow dryer to style a customer\'s shoulder-length brown hair in front of a lighted mirror.', 'A stylist with long red hair uses a round brush and a blow dryer to style a customer\'s shoulder-length brown hair'],
    ['A woman wearing a wide-brimmed straw hat and a blue linen dress waters rows of tomato plants growing in raised wooden garden beds behind a farmhouse.', 'A woman wearing a wide-brimmed straw hat and a blue linen dress waters rows of tomato plants'],
    ['A teacher kneels beside a small table to help a child glue pieces of colored paper onto a cardboard box painted to look like a train.', 'A teacher kneels beside a small table to help a child glue pieces of colored paper onto a cardboard box'],
    ['A barber in a black apron uses clippers to trim the back of a customer\'s hair while the customer sits in a red leather chair facing a large mirror.', 'A barber in a black apron uses clippers to trim the back of a customer\'s hair'],
    ['A bride in a lace gown and a groom in a navy suit walk hand in hand down a gravel path lined with white chairs and flower petals.', 'A bride in a lace gown and a groom in a navy suit walk hand in hand down a gravel path'],
    [`A ${'very tall '.repeat(14)}tower.`, '(no_answer)'],
    // it may not end on "a red", "small and tall", "arm" of "arm in arm", or a list that lost its "and"
    ['A barber in a black vest trims the beard of a man in a leather chair while a second barber sweeps hair beside a red and white striped pole.', 'A barber in a black vest trims the beard of a man in a leather chair while a second barber sweeps hair'],
    ['A bright hair salon with six black leather chairs facing round mirrors, potted plants on wooden shelves, and tall, narrow windows that look out on a street.', 'A bright hair salon with six black leather chairs facing round mirrors, potted plants on wooden shelves'],
    ['A gardener in a straw hat pushes a wheelbarrow full of mulch along a narrow brick path that runs between a white fence and a row of rose bushes.', 'A gardener in a straw hat pushes a wheelbarrow full of mulch along a narrow brick path'],
    ['A groom in a gray suit and a bride in a long lace gown walk arm in arm down a gravel path past rows of white chairs and tall flower stands.', 'A groom in a gray suit and a bride in a long lace gown walk arm in arm down a gravel path'],
    ['A stylist holds a round brush and a hair dryer behind a woman in a black cape whose long brown hair is reflected in a large mirror framed by lights.', 'A stylist holds a round brush and a hair dryer behind a woman in a black cape'],
    ['A stone patio with a round fire pit, four wooden chairs with striped cushions, and strings of small lights stretched between two tall oak trees.', 'A stone patio with a round fire pit, four wooden chairs with striped cushions, and strings of small lights'],
    ['A long dining table covered by a white tablecloth holds plates of roasted chicken, mashed potatoes, green beans, dinner rolls, and glasses of red wine.', 'A long dining table covered by a white tablecloth holds plates of roasted chicken, mashed potatoes and green beans'],
    ['A pair of hands shapes a wet clay bowl on a spinning pottery wheel while finished cups, plates, and vases dry on wooden shelves in the background.', 'A pair of hands shapes a wet clay bowl on a spinning pottery wheel'],
  ]) ok(`rule, too long: ${raw.slice(0, 60)}`, words(raw) === want, words(raw));
  ok('rule: a sign cut short keeps both its quotation marks', /and a slice of pie"$/.test(words('A chalkboard outside a cafe reads "Hot coffee, fresh bread, soup of the day, grilled cheese, and a slice of pie for five dollars" in white chalk letters.')), words('A chalkboard outside a cafe reads "Hot coffee, fresh bread, soup of the day, grilled cheese, and a slice of pie for five dollars" in white chalk letters.'));
  // names: cut where the rest still reads, else no draft; ordinary words in a business's name are ordinary words
  const at = (name, town = 'Burbank') => (raw, seen) => words(raw, { name, town }, seen);
  const names = [
    [at('Corner Shop', 'Liberty'), 'The Statue of Liberty at sunset.', '(name)'], [at('Corner Shop', 'Fairview'), 'A view of Fairview at dusk.', '(name)'], [at('Corner Shop', 'Paradise'), 'The streets of Paradise are lined with trees.', '(name)'],
    [at('Corner Shop', 'Fairview'), 'Shops along Main Street, Fairview.', 'Shops along Main Street'], [at('Corner Shop', 'Fairview'), 'Fairview storefront with a striped pole.', 'Storefront with a striped pole'], [at('Corner Shop', 'Fairview'), 'A Fairview street at night.', 'A street at night'], [at('Corner Shop', 'Fairview'), 'A street in the heart of Fairview.', '(name)'],
    [at('Bloom'), 'Bloom storefront with buckets of tulips outside.', '(name)'], [at('Bloom'), 'Tulips in bloom beside a door.', 'Tulips in bloom beside a door'], [at('Jane Smith Law'), 'Attorney Jane Smith smiles at her desk.', '(name)'], [at('Jane Smith Law'), 'A portrait of Jane Smith.', '(name)'], [at('Sam’s Barbershop'), 'Sam trims a beard with clippers.', '(name)'],
    [at('The Barber Shop'), 'A barber shop with leather chairs and round mirrors.', 'A barber shop with leather chairs and round mirrors'], [at('The Barber Shop'), 'The front of The Barber Shop at night.', '(name)'], [at('The Flower Shop'), 'A flower shop with buckets of tulips by the door.', 'A flower shop with buckets of tulips by the door'],
    [at('Fresh Bread'), 'Loaves of fresh bread on a wooden shelf.', 'Loaves of fresh bread on a wooden shelf'], [at('Wood & Stone'), 'A kitchen with wood and stone counters.', 'A kitchen with wood and stone counters'], [at('Maple & Main Barbers'), 'Shops along Main Street at night.', 'Shops along Main Street at night'],
    [at('Maple & Main Barbers'), 'Barbers trim beards in a bright shop.', 'Barbers trim beards in a bright shop'], [at('maple & main barbers'), 'A chair at Maple & Main Barbers.', 'A chair'],
    // a longer name goes whole, or the draft does
    [at('Corner Shop'), 'A bench in Burbank Park at sunset.', 'A bench at sunset'], [at('Corner Shop'), 'A mural at Burbank High School.', 'A mural'], [at('Corner Shop'), 'A barber shop in Burbank, CA 91502.', 'A barber shop'], [at('Corner Shop'), 'Shops in Burbank’s historic downtown.', '(name)'], [at('Corner Shop'), 'A row of shops in Burbank Boulevard traffic.', '(name)'],
    [at('Iron Works'), 'A man lifts weights at Iron Works gym.', 'A man lifts weights at a gym'], [at('Bloom'), 'Buckets of tulips outside Bloom flower shop.', 'Buckets of tulips outside a flower shop'], [at('Sam’s Barbershop'), 'A chair at Sam’s barbershop.', 'A chair'], [at('Bloom'), 'Tulips in Bloom packaging.', '(name)'],
    // a town called by an ordinary word
    [at('Corner Shop', 'Orange'), 'Orange juice in a tall glass.', 'Orange juice in a tall glass'], [at('Corner Shop', 'Orange'), 'Orange and white flowers in a vase.', 'Orange and white flowers in a vase'], [at('Corner Shop', 'Orange'), 'A street in Orange at night.', 'A street at night'], [at('Corner Shop', 'Orange'), 'Orange’s main street at night.', '(name)'], [at('Corner Shop', 'Orange'), 'Orange city hall with tall columns.', 'City hall with tall columns'], [at('Corner Shop', 'Buffalo'), 'A plate of Buffalo wings with celery.', 'A plate of Buffalo wings with celery'],
    // a person, however the name is said; a sign or a brand is nobody
    [at('Corner Shop'), 'A baker named Maria holds a tray of bread.', '(name)'], [at('Corner Shop'), 'Chef Maria plates a dish.', '(name)'], [at('Corner Shop'), 'A man with Coach Kim on a field.', '(name)'], [at('Jane Smith Law'), 'Jane sits at a desk with a laptop.', '(name)'], [at('Jane Smith Law'), 'Smith sits behind a wooden desk.', '(name)'], [at('Jane Smith Law'), 'A headshot of Jane in a blue blazer.', '(name)'],
    // the kind of place or thing a business is, at the start, where any first word has a capital
    [at('Tony’s Barber Shop'), 'Barber shop interior with three red chairs and large mirrors.', 'Barber shop interior with three red chairs and large mirrors'], [at('Joe’s Coffee Shop'), 'Coffee pours into a white cup.', 'Coffee pours into a white cup'], [at('Happy Paws Dog Grooming'), 'Dog standing in a tub while a groomer rinses its coat.', 'Dog standing in a tub while a groomer rinses its coat'], [at('Helping Hands Daycare'), 'Hands holding a small green plant.', 'Hands holding a small green plant'], [at('Golden Dragon Restaurant'), 'Golden dragon statue beside a door.', 'Golden dragon statue beside a door'], [at('The Bakery'), 'Bakery interior with loaves on wooden racks.', 'Bakery interior with loaves on wooden racks'],
    [at('Tony’s Barber Shop'), 'A neon "Barber Shop" sign glows in a window at night.', 'A neon "Barber Shop" sign glows in a window at night'],
    [at('Tony’s Barber Shop'), 'Tony’s Barber Shop interior with red chairs.', '(name)'], [at('Tony’s Barber Shop'), 'Tony’s barber shop interior with red chairs.', '(name)'], [at('Tony’s Barber Shop'), 'A barber at Tony’s trims a beard.', 'A barber trims a beard'], [at('Bella Nail Salon'), 'Bella nail salon with a row of pink chairs.', '(name)'], [at('Smith Plumbing'), 'Smith fixes a sink with a wrench.', '(name)'],
    [at('Corner Shop'), 'A door with a Staff Only sign.', 'A door with a Staff Only sign'], [at('Corner Shop'), 'A street sign that reads Baker Street.', 'A street sign that reads Baker Street'], [at('Corner Shop'), 'A sign that reads "Barber College" over a door.', 'A sign that reads "Barber College" over a door'], [at('Corner Shop'), 'Cans of Dr Pepper and Sprite in a cooler.', 'Cans of Dr Pepper and Sprite in a cooler'], [at('Corner Shop'), 'A dish called Pad Thai on a plate.', 'A dish called Pad Thai on a plate'], [at('Fresh Bread'), 'Bread sits on a board beside a knife.', 'Bread sits on a board beside a knife'],
  ];
  names.push(
    // the business's own name in small letters, a family name that is an animal's, and who only a person can be
    [at('Luna Cafe'), 'Luna cafe with small round tables and hanging plants.', '(name)'], [at('Zenith Spa'), 'Zenith spa entrance with two potted palms.', '(name)'], [at('Vista Dental Office'), 'Vista dental exam room with a chair.', '(name)'], [at('Fox Family Law'), 'Fox sits behind a wooden desk with a laptop.', '(name)'], [at('Rice Law Group'), 'Rice stands beside a bookcase in a gray suit.', '(name)'], [at('Crane Plumbing'), 'Crane fixes a sink with a wrench.', '(name)'],
    [at('Maria’s Kitchen'), 'Maria and her team stand in front of a brick wall.', '(name)'], [at('Maria’s Kitchen'), 'Maria in a blue apron at a stove.', '(name)'], [at('Jane Smith Law'), 'Jane with a client at a desk.', '(name)'], [at('Jane Smith Law'), 'Smith at a desk with a laptop.', '(name)'], [at('Joe’s Coffee Shop'), 'Joe behind a counter with an espresso machine.', '(name)'], [at('Rogers Roofing'), 'Rogers holding a hammer on a roof.', '(name)'],
    [at('Corner Shop', 'Boulder'), 'Boulder street at dusk with string lights overhead.', 'Street at dusk with string lights overhead'], [at('Corner Shop', 'Flint'), 'Flint barber shop with a striped pole by the door.', 'Barber shop with a striped pole by the door'], [at('Corner Shop', 'Orange'), 'Orange street fair with rows of white tents.', 'Street fair with rows of white tents'],
    // and what only describes: a trade, a material, what a crew does, a plant in a pot
    ...[['Dental Office', 'Dental office with a long white counter.'], ['Copper Kettle', 'Copper kettle on a stove.'], ['Harbor View Motel', 'Harbor view from a balcony with two chairs.'], ['Grand Hotel', 'Grand hotel lobby with a glass chandelier.'], ['Print Shop Plus', 'Print shop with a large press.'], ['Swift Movers', 'Movers wearing blue shirts load boxes into a white truck.'], ['Sparkle Cleaners', 'Cleaners holding mops stand in a bright hallway.'], ['Cactus Cafe', 'Cactus standing in a clay pot by a window.'], ['Paper Crane Books', 'Crane lifts a steel beam over a building site.'], ['Tony’s Deli', 'Deli with a customer at a glass counter.'], ['Magic Muffins', 'Muffins behind a counter in a glass case.']].map(([name, raw]) => [at(name), raw, raw.slice(0, -1)]),
    [at('Corner Shop', 'Boulder'), 'Boulder beside a gravel path.', 'Boulder beside a gravel path'], [at('Corner Shop', 'Orange'), 'Orange street signs beside a road.', 'Orange street signs beside a road'], [at('Corner Shop', 'Mobile'), 'Mobile salon in a white van.', 'Mobile salon in a white van'], [at('Corner Shop', 'Cedar'), 'Cedar fence beside a lawn.', 'Cedar fence beside a lawn'],
  );
  for (const [say, raw, want] of names) ok(`rule, names: ${raw}`, say(raw) === want, say(raw));
  for (const raw of ['Sam trims a beard with clippers.', 'Sam stands behind a counter.', 'Sam holds a tray of bread.', 'A man wearing a name tag that says Sam.']) ok(`rule, names: a person is never named, even from a badge that can be read: ${raw}`, at('Corner Shop')(raw, 'SAM') === '(name)', at('Corner Shop')(raw, 'SAM'));
  // a health practice: nobody is a patient, and an empty room is only a room
  const clinic = (raw) => words(raw, { health: true });
  for (const raw of ['A boy gets an X-ray.', 'A person getting a flu shot.', 'A person wearing a hospital gown looks out a window.', 'A man using a wheelchair in a hallway.', 'A girl holds an ice pack to her cheek.', 'A teenager with braces smiles.', 'A man with his arm in a cast.', 'A family in a waiting room.', 'A man having blood drawn.', 'A woman has a hearing aid fitted.', 'A boy waits at a front desk.', 'A man takes a pill.', 'A woman outside a clinic.', 'A father and son in a dental office.',
    // whoever they are called, and whatever they are doing indoors; and a body without its person
    'An athlete gets his shoulder taped.', 'A runner stretches a leg with a therapist.', 'Two friends sit in a waiting room.', 'An individual sits in a dental chair.', 'A student reads an eye chart.', 'A model smiles with bright white teeth.', 'A person tries on glasses in front of a mirror.', 'A boy covers one eye.', 'A mother holds a baby.', 'A person fills out a form on a clipboard.', 'A woman signs a form at a front desk.', 'A woman hugs a man in a hallway.', 'A family sits in a lobby.', 'A child in a winter coat sits on a bench by a door.', 'A baby bump under a white dress.',
    'A dentist leans over an open mouth.', 'A gloved hand holds a mirror inside an open mouth.', 'Hands press on a bare back.', 'A chiropractor adjusts a neck.', 'A nurse draws blood from an arm.', 'An arm with a bandage.', 'A dentist works on teeth under a bright lamp.', 'A mouth with metal braces.', 'An arm with a blood pressure cuff.', 'A worker with a back brace bends to lift a box.']) ok(`rule, a health practice: ${raw} is never kept`, clinic(raw) === '(health)', clinic(raw));
  for (const raw of ['Children’s books on a low table in a waiting room', 'A couple of orange chairs and a plant in the waiting room', 'Visitor chairs line the wall in a waiting room', 'A dentist washing her hands at a sink', 'A family photo on a desk in a waiting room', 'A child-size chair painted yellow in a dental office', 'A man paints a wall green outside a brick building', 'A woman walks a dog in a park', 'A woman in a white coat holds a clipboard at a clinic', 'An X-ray machine beside a dental chair',
    'A portrait of a smiling woman in a white shirt', 'A woman with short hair smiles at the camera', 'A smiling man in a suit stands in an office', 'A man and a woman stand side by side in front of a building', 'A smiling woman with long hair wearing a white coat', 'A man wearing a tie and a white lab coat stands in an office', 'A person in blue gloves holds a syringe', 'A person types on a laptop at a desk', 'Two people shake hands over a desk',
    'A waiting room with a toy table for children', 'A poster of a smiling woman on a clinic wall', 'A sign that reads "New Patients Welcome" on a window', 'A plastic model of a human spine on a desk', 'A tooth model with labels', 'A receptionist smiles behind a front desk', 'An eye chart on a wall behind an optician', 'A nurse holds a blood pressure cuff', 'The back of an office with two arm chairs']) ok(`rule, a health practice: ${raw} is fine`, clinic(raw) === raw, clinic(raw));
  // someone being treated, with nobody said to be there: by one part of them, or by what is going on
  for (const raw of ['A nurse in blue scrubs wraps a bandage around a hand.', 'A gloved hand holds a syringe near a cheek.', 'A pair of bare feet on an exam table covered with paper.', 'Two bare legs hang over the edge of an exam table.', 'A chiropractor presses both hands on bare shoulders.', 'An optometrist slides a pair of glasses onto a face.', 'A chin rests on a machine during an eye test.', 'A dentist points a small light at a smile with braces.', 'A doctor listens to a heartbeat with a stethoscope.', 'A laser device held against skin.', 'A nurse holds a hand beside a bed.', 'Clear tape holds a tube to the back of a hand.', 'A dental exam in progress.', 'A nurse gives an injection.', 'An occupied dental chair under a bright lamp.']) ok(`rule, a health practice: ${raw} is never kept`, clinic(raw) === '(health)', clinic(raw));
  for (const raw of ['A dental light on a long arm above a chair', 'An exam chair with a high back and wide arms', 'A knee brace on a white table', 'A neck pillow on a massage table', 'A wall clock with a white face and black hands', 'A dentist with a wide smile stands in a hallway', 'A doctor in a white coat with a stethoscope around the neck', 'A nurse washes both hands at a sink', 'A gloved hand holds a small dental mirror', 'A box of face masks on a counter', 'A framed photo of a family on a desk', 'A machine with a chin rest and a small screen', 'A smiling cartoon tooth painted on a wall', 'An X-ray of a hand on a lit screen']) ok(`rule, a health practice: ${raw} is fine`, clinic(raw) === raw, clinic(raw));
  // a picture on the wall excuses the picture, not the teeth being cleaned beneath it; and teeth are someone's whatever comes next
  for (const raw of ['A hygienist cleans teeth beneath a bright lamp.', 'A gloved hand polishes teeth gently.', 'A dentist works on teeth beside a smile logo on the wall.', 'A hygienist cleans teeth in a room with a cartoon mural.', 'A dentist fills a tooth beside a heart-shaped sticker.', 'A gloved hand rests on a knee beside a wall chart.', 'A masseuse works on a back beneath a framed drawing.', 'A dentist performs teeth whitening under a blue light.',
    'A massage table with two bare feet showing under a white towel.', 'A dental chair with a head on the headrest.', 'A massage table with a back lined with hot stones.', 'Feet in a tub of warm water with flower petals.', 'Legs stretched out on a padded table.', 'A cotton swab touches a cheek.']) ok(`rule, a health practice: ${raw} is never kept`, clinic(raw) === '(health)', clinic(raw));
  for (const raw of ['A model of teeth on a wooden desk', 'A poster of a spine on a white wall', 'A spine model on a desk beside a lamp', 'A teeth whitening kit on a glass shelf', 'Skin care products on a wooden shelf', 'A plaster cast of teeth on a blue tray', 'A set of false teeth in a glass beside a lamp', 'A sign shaped like a tooth above the door of a dental office', 'A chart of the human body beside an exam table', 'A dental chair with a curved back under a round lamp', 'A side table with thin legs on a rug beside a lamp', 'A massage table with a face cradle and a folded towel', 'A cartoon tooth on a pink wall']) ok(`rule, a health practice: ${raw} is fine`, clinic(raw) === raw, clinic(raw));
  ok('rule: a patient smile is only a smile, but not at a health practice', words('A trainer with a patient smile helps a woman.') === 'A trainer with a patient smile helps a woman' && clinic('A trainer with a patient smile helps a woman.') === '(health)', words('A trainer with a patient smile helps a woman.'));
  // before and after, what is wrong with somebody, and something being taken of them or done to them: all say who is there
  for (const raw of ['Before and after photos of a cheek with acne and then clear skin.', 'Close-up of a forearm with a red rash.', 'A foot with a bunion.', 'Teeth with gaps on the left and straight teeth on the right.', 'Close-up of skin with dry, flaky patches.', 'A leg with purple veins.',
    'A dentist takes an impression of teeth.', 'A gloved hand takes a mold of teeth.', 'A dentist takes a photo of a smile with a small camera.', 'A dentist holds a drill to a molar.', 'A dentist and an assistant perform a root canal.', 'A gloved hand places a crown.', 'A therapist massages a calf with oil.',
    'A dentist leans over a dental chair with a small mirror and a drill.', 'Hands clasped on a lap beside a box of tissues.', 'Two bare feet on a scale.', 'A dentist and an assistant work under a bright overhead light.', 'An assistant holds a suction tube beside a dental chair.',
  ]) ok(`rule, a health practice: ${raw}`, clinic(raw) === '(health)', clinic(raw));
  for (const raw of ['A brass plaque beside a hand sanitizer dispenser', 'A wooden chair with a stained back beside a lamp', 'A stained glass window above a waiting room bench', 'A plastic model of a tooth with a cavity on a desk', 'A poster about gum disease on a white wall', 'A camera and a ring light in a dental office', 'A massage chair beside a potted plant',
    'A set of white veneers on a plaster model', 'A metal tray of impression trays and tools', 'A treadmill in front of a wall of windows', 'A nurse holds a clipboard beside a desk', 'A dentist takes a book from a shelf',
  ]) ok(`rule, a health practice: ${raw}`, clinic(raw) === raw, clinic(raw));
  // whatever the word for them: their job or sport, their hair, "the elderly"; whoever it is that gets it done; and any part of a body
  for (const raw of ['A gymnast with a taped knee sits on a bench.', 'A schoolboy opens wide for the dentist.', 'A quarterback gets his shoulder examined.', 'A teacher sits in a dental chair with her mouth open.', 'A chef lies on a chiropractor’s table.', 'A farmer sits in a wheelchair beside a nurse.', 'A soldier in uniform rolls up a sleeve beside a nurse.',
    'A businessman sits in a dental chair.', 'A construction worker lies on a table while a chiropractor presses on his back.', 'A member of a gym lies face down on a massage table.', 'A blonde sits in a dental chair.', 'A wheelchair user rolls down a hallway.', 'The elderly exercise with a therapist.', 'Elders sit in wheelchairs in a sunny hallway.', 'A pensioner sits in an exam room.',
    'A pitcher gets his shoulder taped.', 'A nurse gets a flu shot.', 'A man’s ankle is wrapped in white tape.', 'Someone’s jaw is held steady by gloved hands.', 'A set of teeth before whitening.',
    // asked again of the words as they will stand: "a Latina" and "the young" are a person and people by then, and what said that she only poses is cut off
    'A Latina sits in a dental chair.', 'Two Asians wait in a row of chairs.', 'The young sit in a waiting room.', 'A woman with long brown hair and round glasses, in a navy blue blouse with white dots and a thin silver necklace, smiles at the camera.',
  ]) ok(`rule, a health practice: ${raw}`, clinic(raw) === '(health)', clinic(raw));
  for (const raw of ['A chiropractor points at a spine model', 'A physical therapist sets weights on a rack', 'A scientist looks into a microscope', 'A janitor mops a hallway', 'A member of the front desk staff answers a phone', 'Team members smile behind a front desk', 'A doctor has her arms crossed', 'A room has an exam table and a sink', 'A businessman in a suit shakes hands over a desk', 'A farmer stands in a garden outside',
    'A poster of a firefighter on a clinic wall', 'A toy soldier on a shelf in a waiting room', 'A waiting room with hunter green walls', 'A clear night guard in a blue case', 'A bottle of bonding agent on a tray', 'A teacher’s desk with a lamp', 'A trio of potted plants on a shelf', 'The blind on the window is half open',
  ]) ok(`rule, a health practice: ${raw}`, clinic(raw) === raw, clinic(raw));
  // at any business: a window's blind isn't people, and "the young and old" guesses at nobody
  for (const [raw, want] of [['Sunlight comes through the blind on the window.', 'Sunlight comes through the blind on the window'], ['The young and old dance together at a street party.', 'The young and old dance together at a street party'], ['The blind walk with canes in a parade.', 'People walk with canes in a parade'], ['The young and a few parents play a board game.', 'People and a few parents play a board game']]) ok(`rule: ${raw}`, words(raw) === want, words(raw));
  // an age or a race before any word for a person, and how old they look said in passing; the sentence still reads
  for (const [raw, want] of [
    ['A young Asian stylist blow-dries a client’s hair in a bright salon.', 'A stylist blow-dries a client’s hair in a bright salon'], ['An older barber hot-towels a man’s face.', 'A barber hot-towels a man’s face'], ['A Black pastry chef decorates a cake.', 'A pastry chef decorates a cake'], ['A young individual sits at a desk with a laptop.', 'An individual sits at a desk with a laptop'],
    ['A young dog walker holds three leashes.', 'A dog walker holds three leashes'], ['An older Black gentleman and a young cashier talk at a counter.', 'A gentleman and a cashier talk at a counter'], ['A child of about six holds a kite.', 'A child holds a kite'], ['A man (likely in his 40s) stands behind a bar.', 'A man stands behind a bar'],
    ['A couple appears happy holding their newborn baby.', 'A couple holding their newborn baby'], ['A group of smiling, diverse coworkers stand in an office.', 'A group of smiling coworkers stand in an office'], ['A young person, possibly a teenager, skateboards down a ramp.', 'A person skateboards down a ramp'], ['Two boys, both teenagers, stand beside a car.', 'Two boys stand beside a car'],
    ['A boy who looks like a teenager washes a car.', 'A boy washes a car'], ['A teacher who looks happy helps two children paint.', 'A teacher helps two children paint'], ['The elderly sit on benches in a park.', 'People sit on benches in a park'], ['A man who looks young sits by a window.', 'A man sits by a window'],
    ...['A young maple tree tied to a stake.', 'A young golden retriever sits on a rug.', 'A shelf of young adult books beside a window.', 'Young vines on a wire fence.', 'A white guitar and a black speaker on a stage.', 'A brown horse with a white blaze looks over a stall door.'].map((x) => [x, x.slice(0, -1)]),
  ]) ok(`rule, guesses: ${raw}`, words(raw) === want, words(raw));
  // what a shop is named for only describes; one word of its name, said of someone or something else, is the name
  for (const [name, raw] of [['Artisan Bread Co', 'Artisan bread on a wooden cutting board.'], ['Pressure Washing Pros', 'Pressure washing a concrete driveway beside a lawn.'], ['Karaoke Bar', 'Karaoke bar with purple lights and a small stage.'], ['Thrift Store', 'Thrift store with racks of clothes and shelves of books.'],
    ['Belgian Waffles', 'Belgian waffles with strawberries and cream.'], ['Ivy Cafe', 'Ivy covers the front of a brick building.'], ['Anchor Bar', 'Anchor on a sandy beach.'], ['Rose Cafe', 'Rose petals on a white tablecloth.'], ['American Tire', 'A wall with an American flag above a row of tires.'],
  ]) ok(`rule, names: ${raw}`, at(name)(raw) === raw.slice(0, -1), at(name)(raw));
  for (const [name, raw] of [['Maria Lopez Photography', 'Maria takes a photo of a bride.'], ['Maria Lopez Photography', 'Maria at a wedding with two cameras.'], ['Maria Lopez Photography', 'Lopez adjusts a camera on a tripod.'], ['Maria Lopez Photography', 'Headshot of Maria with curly hair.'], ['Tony’s Pizza', 'The owner, Tony, tosses dough.'],
    ['Luna Cafe', 'A paper cup from Luna on a table.'], ['Luna Cafe', 'Luna’s front counter with a pastry case.'],
  ]) ok(`rule, names: ${raw}`, at(name)(raw) === '(name)', at(name)(raw));
  ok('rule, names: one that can be read on the cup may stay', at('Luna Cafe')('A paper cup that reads "Luna Cafe" on a table.', 'Luna Cafe') === 'A paper cup that reads "Luna Cafe" on a table');
  // and what the first thing does goes with the place it did it
  for (const [raw, want] of [
    ['A white farmhouse with a wraparound porch, a red metal roof, two brick chimneys, and a row of dark green shutters stands among tall oak trees at the end of a long gravel drive.', 'A white farmhouse with a wraparound porch, a red metal roof, two brick chimneys, and a row of dark green shutters'],
    ['A sunlit living room with a long beige sofa, a round glass coffee table, a woven rug, two plants, and three tall windows that look out over a lake.', 'A sunlit living room with a long beige sofa, a round glass coffee table, a woven rug, two plants, and three tall windows'],
    ['A person in a straw hat picks ripe red tomatoes from tall green vines inside a long glass greenhouse and drops them into a wooden crate on the ground.', 'A person in a straw hat picks ripe red tomatoes from tall green vines inside a long glass greenhouse'],
    ['A bakery counter with a glass case of tarts and cookies, a chalkboard menu, a brass register, and two wooden cake stands beside a row of paper bags.', 'A bakery counter with a glass case of tarts and cookies, a chalkboard menu, a brass register, and two wooden cake stands'],
  ]) ok(`rule, too long: ${raw.slice(0, 60)}`, words(raw) === want, words(raw));
  const sys = W.photoWordsSystem({ health: false }), med = W.photoWordsSystem({ health: true });
  ok('the AI is told the rules', /never (say|name|guess)/i.test(sys) && /age/.test(sys) && /race/.test(sys) && /health/.test(sys) && /feel/.test(sys) && /125/.test(sys) && /about 15 words/.test(sys) && !/patient/i.test(sys) && /patient/i.test(med));
}
{
  fresh((w) => { w.presence_settings[0].industry_key = 'dental'; }); ai.words = { [NAMED]: 'A patient smiling in a dental chair', [COVER]: 'A dental chair by a window' };
  const r = await draft([NAMED, COVER]);
  ok('a health practice: a draft that hints at a patient is dropped with the reason, the other kept', missed(r, NAMED)?.reason === 'patient' && /look like a patient/.test(missed(r, NAMED).message) && drafted(r, COVER) === 'A dental chair by a window' && /patient/i.test(ai.calls[0].system), JSON.stringify(r.json));
}

{
  fresh(); ai.words = { [NAMED]: 'Maple & Main Barbers staff at work', [COVER]: 'A person who is sick in a chair' };
  const r = await draft([NAMED, COVER]);
  const name = missed(r, NAMED), health = missed(r, COVER);
  ok('a draft dropped for a name or for health says so without claiming more than was seen', name?.reason === 'name' && /the business, the town or a person/.test(name.message) && health?.reason === 'health' && /could/.test(health.message) && /yourself/.test(health.message), JSON.stringify(r.json));
}

// ═══ 6. Save ═══
{
  fresh();
  const r = await save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'ai' }, { id: HERO, words: 'A new red barber chair', was: 'Photo', by: 'person' }]);
  ok('Save keeps them', r.status === 200 && row(NAMED).alt_text === 'A barber trimming a beard' && row(HERO).alt_text === 'A new red barber chair' && r.json?.data?.saved?.length === 2 && !r.json?.data?.left?.length, JSON.stringify(r.json));
  const e1 = eventsFor(NAMED).at(-1), e2 = eventsFor(HERO).at(-1);
  ok('…and the change log says whose words they are, the field only', e1?.provenance === 'ai_approved' && e2?.provenance === 'human' && same(e1.detail.fields, ['alt_text']) && !/beard/.test(JSON.stringify(e1)), JSON.stringify(e1));
  const after = await list();
  ok('…and the count moves by just those', after.json?.data?.counts?.need === 9 && of(after, NAMED)?.kind === 'described' && of(after, HERO)?.kind === 'described');
  ok('only the ones pressed for were written', mediaWrites() === 2);
}
{
  fresh(); row(NAMED).alt_text = 'The front desk, with flowers';
  const r = await save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'ai' }]);
  ok('words someone typed meanwhile are kept, and shown', row(NAMED).alt_text === 'The front desk, with flowers' && left(r, NAMED)?.reason === 'changed' && left(r, NAMED)?.words === 'The front desk, with flowers' && !eventsFor(NAMED).length, JSON.stringify(r.json));
  fresh();
  const twice = [{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'ai' }];
  await save(twice); const b = await save(twice);
  ok('the same Save sent twice (a dropped answer) is saved, once', b.json?.data?.saved?.length === 1 && eventsFor(NAMED).filter((e) => e.action === 'update').length === 1, JSON.stringify(b.json));
}
{
  fresh();
  const no = await save([{ id: MINE, words: 'A barber chair', was: 'Two barber chairs by the front window', by: 'ai' }]);
  ok('the AI’s words never go over a person’s', row(MINE).alt_text === 'Two barber chairs by the front window' && left(no, MINE)?.reason === 'has_words', JSON.stringify(no.json));
  const yes = await save([{ id: MINE, words: 'A barber chair', was: 'Two barber chairs by the front window', by: 'ai', again: true }]);
  ok('…unless they asked for that photo again', row(MINE).alt_text === 'A barber chair' && yes.json?.data?.saved?.length === 1);
  const own = await save([{ id: CROP, words: 'Two chairs by the window', was: 'Two barber chairs by the front window', by: 'person' }]);
  ok('a person may always change their own words', row(CROP).alt_text === 'Two chairs by the window' && own.json?.data?.saved?.length === 1);
}
{
  fresh();
  const r = await save([
    { id: STANDIN, words: 'A person at work', was: 'A stand-in picture, to swap for a photo of the business', by: 'person' }, { id: UNUSED, words: 'A receipt', was: 'IMG_1.jpg', by: 'person' },
    { id: HOLDER, words: 'IMG_44.jpg', was: 'Placeholder', by: 'person' }, { id: NAMED, words: 'x', was: 'IMG_2034', by: 'person' }, { id: hex(2, 99), words: 'A door', was: 'x', by: 'person' },
  ]);
  ok('a stand-in keeps its words, so the site still knows to swap it', /^A stand-in/.test(row(STANDIN).alt_text) && left(r, STANDIN)?.reason === 'stand_in');
  ok('a file that isn’t on the site isn’t touched from here', row(UNUSED).alt_text === 'IMG_1.jpg' && left(r, UNUSED)?.reason === 'not_here');
  ok('a file name or a placeholder is never saved as a description', row(HOLDER).alt_text === 'Placeholder' && left(r, HOLDER)?.reason === 'not_words' && row(NAMED).alt_text === 'IMG_2034' && left(r, NAMED)?.reason === 'too_short', JSON.stringify(r.json));
  ok('an unknown photo is said', left(r, hex(2, 99))?.reason === 'not_here' && r.json?.data?.saved?.length === 0);
}
{
  fresh((w) => { w.presence_media.push(photo(ph(50), 'IMG_5000', { site_id: OTHER_SITE })); w.presence_settings[0].blocks.push({ type: 'image', image_id: ph(50) }); });
  const r = await save([{ id: ph(50), words: 'A door', was: 'IMG_5000', by: 'person' }]);
  ok('another site’s photo is never written, even named in a section here', row(ph(50)).alt_text === 'IMG_5000' && left(r, ph(50))?.reason === 'not_here' && !of(await list(), ph(50)));
}
{
  fresh(); db.failMethod.set('presence_media', 'PATCH');
  const r = await save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'ai' }]);
  ok('a save the database refuses is said, and never logged as done', r.status === 502 && left(r, NAMED)?.reason === 'failed' && !eventsFor(NAMED).length && row(NAMED).alt_text === 'IMG_2034', `${r.status} ${JSON.stringify(r.json)}`);
}
{
  fresh();
  ok('nothing to save: said', (await save([])).status === 400);
  ok('too many for one go: said, nothing written', (await save(Array.from({ length: 26 }, (_, i) => ({ id: ph(i + 1), words: 'A door', was: 'x', by: 'person' })))).status === 400 && mediaWrites() === 0);
}
{
  // words that are right as they are: a file that was named well, or a photographer's caption that fits
  fresh();
  const r = await save([{ id: SAVEDSEC, words: 'Front counter', was: 'Front counter', by: 'person' }, { id: COVER, words: 'A serene garden in Lakeview, Farland', was: 'A serene garden in Lakeview, Farland', by: 'person' }]);
  const after = await list();
  ok('a person can keep the words a photo has, and it stops asking', r.json?.data?.saved?.length === 2 && of(after, SAVEDSEC)?.kind === 'described' && of(after, COVER)?.kind === 'described', JSON.stringify([r.json, of(after, SAVEDSEC)]));
  ok('…which changes nothing on the site, so it is no change to publish', !eventsFor(SAVEDSEC).some((e) => e.action === 'update') && !eventsFor(COVER).length && row(SAVEDSEC).metadata.title === 'Front counter' && row(COVER).metadata.stock_id === '123');
  row(COVER).alt_text = 'Another caption';
  ok('…and it holds for those words only', of(await list(), COVER)?.kind === 'stock');
  const ai1 = await save([{ id: STOCKCROP, words: 'A serene garden in Lakeview, Farland', was: 'A serene garden in Lakeview, Farland', by: 'person' }, { id: NAMED, words: 'IMG_2034', was: 'IMG_2034', by: 'person' }]);
  ok('…never for a file name', left(ai1, NAMED)?.reason === 'not_words' && ai1.json?.data?.saved?.length === 1);
}

// ═══ 7. a photo inside a post: the words copied into the post follow ═══
{
  fresh();
  const r = await save([{ id: INPOST, words: 'A red [vintage] barber chair', was: 'IMG_7001', by: 'ai' }]);
  ok('the post’s own copy of the old words changes too', post().body_md === `Hello.\n\n${line('A red (vintage) barber chair', INPOST, 'The chair')}\n\nBye.` && row(INPOST).alt_text === 'A red [vintage] barber chair', post().body_md);
  ok('…and the change log has it', db.tables.presence_change_events.some((e) => e.entity_type === 'post' && e.entity_id === POST && same(e.detail.fields, ['body_md'])), JSON.stringify(r.json));
  ok('…and the answer brings the post’s new text, for a page that holds the old one', same(r.json?.data?.posts, [{ id: POST, body_md: post().body_md }]), JSON.stringify(r.json));
}
{
  fresh((w) => { w.presence_posts[0].body_md = `${line('My own words for this post', INPOST)}\n${line('IMG_7001', NAMED)}`; w.presence_media.find((m) => m.id === INPOST).alt_text = 'IMG_7001'; });
  await save([{ id: NAMED, words: 'A door', was: 'IMG_2034', by: 'person' }]);
  ok('words a person wrote in the post are kept', post().body_md.includes('My own words for this post'));
  ok('…and that photo isn’t counted: the page shows their words', !of(await list(), INPOST));
}
{
  fresh();
  // the post is being edited: it moves between the read and the write
  let once = true; const was = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => { if (once && (init.method || 'GET').toUpperCase() === 'PATCH' && String(url).includes('/presence_posts')) { once = false; Object.assign(post(), { body_md: `A line typed just now.\n\n${line('IMG_7001', INPOST)}`, updated_at: T(9) }); } return was(url, init); };
  await save([{ id: INPOST, words: 'A red barber chair', was: 'IMG_7001', by: 'ai' }]);
  globalThis.fetch = was;
  ok('a post being typed in keeps what was typed, and gets the words', post().body_md === `A line typed just now.\n\n${line('A red barber chair', INPOST)}`, post().body_md);
}
{
  fresh(); db.failMethod.set('presence_posts', 'PATCH');
  db.tables.presence_posts.push({ ...post(), id: hex(3, 2), title: 'Winter hours', slug: 'winter-hours' });
  const r = await save([{ id: INPOST, words: 'A red barber chair', was: 'IMG_7001', by: 'ai' }]);
  ok('the photo is saved but its two posts couldn’t be: both are named', row(INPOST).alt_text === 'A red barber chair' && same([...(r.json?.data?.saved?.[0]?.posts_left || [])].sort(), ['A new chair', 'Winter hours']), JSON.stringify(r.json));
}
// The database gives up on a slow answer after its time limit, and the write may have landed by then.
// `landed`: it did its work and only the answer was lost. `reads` too: nothing answers at all.
// `gateway`: its own error page comes in place of the database's answer, or its own plain 500
const silent = (table, times, { landed = false, reads = false, gateway = false } = {}) => {
  const was = globalThis.fetch, seen = { writes: 0, reads: 0 };
  globalThis.fetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase(), hit = String(url).includes(`/${table}?`);
    if (hit && method === 'PATCH') { seen.writes++; if (times-- > 0) { if (landed) await was(url, init); if (gateway) return gateway === 500 ? reply({ message: 'An unexpected error occurred', request_id: 'x1' }, 500) : new Response('<html><body><h1>504 Gateway Time-out</h1></body></html>', { status: 504 }); throw new DOMException('Signal timed out.', 'TimeoutError'); } }
    else if (hit && reads && method === 'GET' && seen.writes) { seen.reads++; throw new DOMException('Signal timed out.', 'TimeoutError'); }
    return was(url, init);
  };
  return { seen, back: () => { globalThis.fetch = was; } };
};
const whatever = async (fn) => { try { return await fn(); } catch (e) { return { status: 0, json: null, threw: String(e) }; } };
const CAPTION = 'Empty barber shop interior in Lakeview', stockInPost = (w) => { Object.assign(w.presence_media.find((m) => m.id === INPOST), { alt_text: CAPTION, ...stock }); w.presence_posts[0].body_md = line(CAPTION, INPOST); };
{
  fresh(stockInPost); const slow = silent('presence_posts', 9);
  const one = [{ id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'ai' }], first = await whatever(() => save(one)); slow.back();
  ok('a post whose write never answers is named, and the photo’s own words are saved', first.status === 200 && row(INPOST).alt_text === 'A red barber chair' && same(first.json?.data?.saved?.[0]?.posts_left, ['A new chair']), JSON.stringify(first));
  ok('…and it may land yet, so it isn’t said for certain', first.json?.data?.posts_unsure === true, JSON.stringify(first));
  const again = await whatever(() => save(one));
  ok('…and the same Save sent again finishes the post', again.status === 200 && again.json?.data?.saved?.length === 1 && !again.json.data.saved[0].posts_left && post().body_md === line('A red barber chair', INPOST), `${JSON.stringify(again)} ${post().body_md}`);
}
{
  fresh(stockInPost); const slow = silent('presence_posts', 1, { landed: true });
  const r = await whatever(() => save([{ id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'ai' }])); slow.back();
  ok('a post’s write that landed with its answer lost isn’t called left behind', r.status === 200 && !r.json?.data?.saved?.[0]?.posts_left && post().body_md === line('A red barber chair', INPOST), JSON.stringify(r));
  ok('…and the change log has it', db.tables.presence_change_events.filter((e) => e.entity_type === 'post' && e.entity_id === POST).length === 1);
}
{
  fresh(stockInPost); const slow = silent('presence_media', 1);
  const both = [{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'ai' }, { id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'ai' }];
  const r = await whatever(() => save(both)); slow.back();
  ok('one photo’s write never answers: the other is saved, its post too, and the one is said', r.status === 200 && same(r.json?.data?.saved?.map((x) => x.id), [INPOST]) && left(r, NAMED)?.reason === 'no_answer' && post().body_md === line('A red barber chair', INPOST), `${JSON.stringify(r)} ${post().body_md}`);
  // it lands a moment after Save looked: said as not known, so the page tells the next Save what it sent, and nobody is told someone else wrote it
  Object.assign(row(NAMED), { alt_text: 'A barber trimming a beard', updated_at: T(12) });
  const next = await save([{ id: NAMED, words: 'A barber trimming a long beard', was: 'IMG_2034', by: 'person', sent: ['A barber trimming a beard'] }]);
  ok('…and lands after all: the next Save knows those words for theirs', next.json?.data?.saved?.length === 1 && row(NAMED).alt_text === 'A barber trimming a long beard', JSON.stringify(next.json));
  fresh(); const lone = silent('presence_media', 1);
  const one = await whatever(() => save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'person' }])); lone.back();
  ok('…on its own too: nobody is told that nothing was changed', one.status === 502 && /may not have saved/.test(one.json?.message || '') && !/Nothing was changed/.test(one.json?.message || ''), JSON.stringify(one.json));
  fresh(); const door = silent('presence_media', 1, { gateway: true });
  const shut = await save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'person' }]); door.back();
  ok('…and so it goes for a gateway’s error page, which isn’t the database’s word', left(shut, NAMED)?.reason === 'no_answer' && /may not have saved/.test(shut.json?.message || ''), JSON.stringify(shut.json));
  fresh(); const bare = silent('presence_media', 1, { gateway: 500 });
  const five = await save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'person' }]); bare.back();
  ok('…or its plain 500 (was: “Nothing was changed”)', left(five, NAMED)?.reason === 'no_answer' && /may not have saved/.test(five.json?.message || '') && !/Nothing was changed/.test(JSON.stringify(five.json)), JSON.stringify(five.json));
  fresh(); db.failMethod.set('presence_media', 'PATCH');
  const no = await save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'person' }]); db.failMethod.delete('presence_media');
  ok('…but one the database turned down didn’t save, and that is what it says', left(no, NAMED)?.reason === 'failed' && no.status === 502, JSON.stringify(no.json));
}
{
  fresh(); const slow = silent('presence_media', 1, { landed: true });
  const r = await whatever(() => save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'ai' }])); slow.back();
  ok('a photo’s write that landed with its answer lost is saved, and logged as the AI’s words', r.status === 200 && r.json?.data?.saved?.length === 1 && eventsFor(NAMED).length === 1 && eventsFor(NAMED)[0].provenance === 'ai_approved', JSON.stringify(r));
}
{
  fresh(stockInPost); const one = [{ id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'ai' }];
  const both = await Promise.all([save(one), save(one)]);
  ok('a Save sent twice at the same moment: both say saved, and each change is in the log once', both.every((r) => r.status === 200 && r.json?.data?.saved?.length === 1 && !r.json.data.saved[0].posts_left) && eventsFor(INPOST).length === 1 && eventsFor(POST).length === 1 && post().body_md === line('A red barber chair', INPOST), `${JSON.stringify(both.map((r) => r.json))} ${eventsFor(INPOST).length} ${eventsFor(POST).length}`);
}
{
  // nothing answers any more: said once, and nobody waits a time limit for each of 25 photos in turn
  const many = Array.from({ length: 25 }, (_, i) => ph(60 + i));
  fresh((w) => { for (const id of many) w.presence_media.push(photo(id, `IMG_${id.slice(-4)}`)); w.presence_settings[0].blocks.push({ type: 'gallery', image_ids: many }); });
  const slow = silent('presence_media', 99, { reads: true });
  const r = await whatever(() => save(many.map((id) => ({ id, words: 'A door', was: `IMG_${id.slice(-4)}`, by: 'person' })))); slow.back();
  ok('the database stops answering: every photo is said, after five tries and not twenty-five', r.status === 502 && r.json?.data?.left?.length === 25 && slow.seen.writes === 5, `${r.status} ${slow.seen.writes} ${JSON.stringify(r).slice(0, 300)}`);
  ok('…without promising that nothing was changed, which it can’t know', /may not have saved/.test(r.json?.message || '') && !/Nothing was changed/.test(r.json?.message || '') && /may not have saved/.test(r.json?.data?.left?.[0]?.message || ''), JSON.stringify(r.json).slice(0, 300));
}
// Only the change log said who wrote a photo's words, in a write of its own. When that one was lost, a person's words
// went back on the list as the stock photographer's, and the next "Write descriptions" and Save put the AI's over them.
const STOCK_WORDS = 'A serene garden in Lakeview, Farland', OURS = 'Our own front garden in June';
{
  fresh(); db.failMethod.set('presence_change_events', 'POST');
  const r = await save([{ id: COVER, words: OURS, was: STOCK_WORDS, by: 'person' }, { id: GUESS, words: 'The kitchen counter, with bread', was: 'Kitchen counter', by: 'person' }]), l = await list();
  ok('the change log wouldn’t take its line: the words are still a person’s', r.json?.data?.saved?.length === 2 && of(l, COVER)?.kind === 'described' && of(l, GUESS)?.kind === 'described', JSON.stringify([of(l, COVER), of(l, GUESS)]));
}
{
  fresh(); const slow = silent('presence_media', 1, { landed: true, reads: true }), one = [{ id: COVER, words: OURS, was: STOCK_WORDS, by: 'person' }];
  const r = await whatever(() => save(one)); slow.back();
  const l = await list();
  ok('the words landed, no answer came, and the screen was closed: still a person’s words', r.status === 502 && row(COVER).alt_text === OURS && of(l, COVER)?.kind === 'described', `${JSON.stringify(r)} ${JSON.stringify(of(l, COVER))}`);
  const again = await save(one); await save(one);
  ok('…and pressed again it is saved, and in the history once', again.json?.data?.saved?.length === 1 && eventsFor(COVER).length === 1, `${JSON.stringify(again.json)} ${eventsFor(COVER).length}`);
}
{
  // someone names the photo and tags it while its description is being saved
  fresh(); let once = true; const was = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => { if (once && (init.method || 'GET').toUpperCase() === 'PATCH' && String(url).includes('/presence_media')) { once = false; Object.assign(row(NAMED), { tags: ['beard'], metadata: { title: 'Beard trim', favorite: true }, updated_at: T(9) }); } return was(url, init); };
  const r = await save([{ id: NAMED, words: 'A barber trimming a beard', was: 'IMG_2034', by: 'ai' }]); globalThis.fetch = was;
  ok('a name and a tag given at that moment are kept, and so is the description', r.json?.data?.saved?.length === 1 && row(NAMED).alt_text === 'A barber trimming a beard' && row(NAMED).metadata.title === 'Beard trim' && row(NAMED).metadata.favorite === true && same(row(NAMED).tags, ['beard']), `${JSON.stringify(r.json)} ${JSON.stringify(row(NAMED))}`);
}
{
  // the words landed and no answer came; then a typo is put right and Save is pressed again
  const typo = 'A red barbr chair', lost = async (by) => { fresh(stockInPost); const slow = silent('presence_media', 1, { landed: true, reads: true }); await whatever(() => save([{ id: INPOST, words: typo, was: CAPTION, by }])); slow.back(); };
  await lost('person');
  const r = await save([{ id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'person', sent: [typo] }]);
  ok('their own words, saved without an answer, are never called someone else’s', r.json?.data?.saved?.length === 1 && row(INPOST).alt_text === 'A red barber chair' && post().body_md === line('A red barber chair', INPOST), `${JSON.stringify(r.json)} ${post().body_md}`);
  await lost('ai');
  const ai2 = await save([{ id: INPOST, words: 'A chair in a barber shop', was: CAPTION, by: 'ai', sent: [typo] }]);
  ok('…nor is a draft of theirs that landed', ai2.json?.data?.saved?.length === 1 && row(INPOST).alt_text === 'A chair in a barber shop', JSON.stringify(ai2.json));
  await lost('person'); Object.assign(row(INPOST), { alt_text: 'The chair by the door' });
  const no = await save([{ id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'person', sent: [typo] }]);
  ok('…but words somebody else wrote since are kept', left(no, INPOST)?.reason === 'changed' && left(no, INPOST)?.words === 'The chair by the door' && row(INPOST).alt_text === 'The chair by the door', JSON.stringify(no.json));
}
// something else lands on the photo between Save's look at it and its write
const meanwhile = async (id, change, items) => {
  let once = true; const was = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => { if (once && (init.method || 'GET').toUpperCase() === 'PATCH' && String(url).includes('/presence_media')) { once = false; Object.assign(row(id), change, { updated_at: T(9) }); } return was(url, init); };
  try { return await save(items); } finally { globalThis.fetch = was; }
};
{
  fresh(); const DRAFT = 'Four chairs facing a long mirror', keptNow = { metadata: { ...row(COVER).metadata, alt_ok: STOCK_WORDS } };
  const r = await meanwhile(COVER, keptNow, [{ id: COVER, words: DRAFT, was: STOCK_WORDS, by: 'ai' }]);
  ok('somebody keeps a photo’s words at that very moment: the AI’s don’t go over them', row(COVER).alt_text === STOCK_WORDS && left(r, COVER)?.reason === 'changed' && left(r, COVER)?.words === STOCK_WORDS, JSON.stringify([r.json, row(COVER).alt_text]));
  fresh(); const TYPO = 'A barbr trimming a beard', RIGHT = 'A barber trimming a beard';
  const late = await meanwhile(NAMED, { alt_text: TYPO, metadata: { alt_ok: TYPO } }, [{ id: NAMED, words: RIGHT, was: 'IMG_2034', by: 'person', sent: [TYPO] }]);
  ok('their own Save from before lands at that moment: it isn’t called someone else’s', row(NAMED).alt_text === RIGHT && late.json?.data?.saved?.length === 1, JSON.stringify([late.json, row(NAMED).alt_text]));
  fresh(); const OWN = 'Two barber chairs by the front window';
  const back = await meanwhile(MINE, { alt_text: DRAFT, metadata: { alt_ok: DRAFT } }, [{ id: MINE, words: OWN, was: OWN, by: 'person', sent: [DRAFT] }]);
  ok('…and words put back over a draft that lands just then are the ones it has', row(MINE).alt_text === OWN && row(MINE).metadata.alt_ok === OWN && back.json?.data?.saved?.length === 1, JSON.stringify([back.json, row(MINE).alt_text, row(MINE).metadata]));
}
{
  // a post that wouldn't take the new words still has the photographer's, and the photo has a person's: it isn't lost
  fresh(stockInPost); db.failMethod.set('presence_posts', 'PATCH');
  const r = await save([{ id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'person' }]); db.failMethod.delete('presence_posts');
  ok('a post that wouldn’t save, read again and still the old words: said for certain', same(r.json?.data?.saved?.[0]?.posts_left, ['A new chair']) && !r.json.data.posts_unsure, JSON.stringify(r.json));
  const d = await draft([INPOST], { again: true });
  ok('…that photo can still have a new draft (was: “isn’t on the site any more”)', !!drafted(d, INPOST), JSON.stringify(d.json));
  const next = await save([{ id: INPOST, words: 'A red chair by a window', was: 'A red barber chair', by: 'person', had: [CAPTION] }]);
  ok('…and new words, with the old ones the post has: both follow', next.json?.data?.saved?.length === 1 && row(INPOST).alt_text === 'A red chair by a window' && post().body_md === line('A red chair by a window', INPOST), `${JSON.stringify(next.json)} ${post().body_md}`);
  fresh(stockInPost); const slow = silent('presence_posts', 9, { reads: true });
  const q = await whatever(() => save([{ id: INPOST, words: 'A red barber chair', was: CAPTION, by: 'person' }])); slow.back();
  ok('a post nobody could answer about may have the new words: not said for certain', q.json?.data?.posts_unsure === true && same(q.json?.data?.saved?.[0]?.posts_left, ['A new chair']), JSON.stringify(q.json));
}
{
  // keeping the words a photo has is a write too
  fresh(); let slow = silent('presence_media', 1, { landed: true });
  const r = await whatever(() => save([{ id: COVER, words: STOCK_WORDS, was: STOCK_WORDS, by: 'person' }])); slow.back();
  ok('words kept as they are, the answer lost: said as kept, since they were', r.status === 200 && r.json?.data?.saved?.length === 1 && of(await list(), COVER)?.kind === 'described', JSON.stringify(r.json));
  const many = Array.from({ length: 25 }, (_, i) => ph(60 + i));
  fresh((w) => { for (const id of many) w.presence_media.push(photo(id, STOCK_WORDS, stock)); w.presence_settings[0].blocks.push({ type: 'gallery', image_ids: many }); });
  slow = silent('presence_media', 99, { reads: true });
  const all = await whatever(() => save(many.map((id) => ({ id, words: STOCK_WORDS, was: STOCK_WORDS, by: 'person' })))); slow.back();
  ok('…and when nothing answers, five tries and not twenty-five, and no promise that nothing changed', all.status === 502 && slow.seen.writes === 5 && /may not have saved/.test(all.json?.message || '') && !/Nothing was changed/.test(JSON.stringify(all.json)), `${slow.seen.writes} ${JSON.stringify(all.json).slice(0, 300)}`);
}
{
  // the count is one line in Files' health and one row in the Search tab: it never takes them down with it
  fresh(); const was = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { if (String(url).includes('/presence_posts?')) throw new DOMException('Signal timed out.', 'TimeoutError'); return was(url, init); };
  const n = await whatever(() => quiet(() => R.photosNeedingWords(SITE))); globalThis.fetch = was;
  ok('a read that never answers leaves the count unknown, and is not an error', n === null, JSON.stringify(n));
}
{
  const media = { media_id: INPOST, alt: 'A red barber chair', variants: { w800: '/i.webp' } };
  const page = (alt) => postPageBody({ posts: [] }, { id: 'p', title: 'T', slug: 't', body_md: line(alt, INPOST), images: { [INPOST]: media }, tags: [], published_at: T(1) }, { img: (m) => `<img alt="${m.alt}">`, date: (x) => x, prE: () => '', frame: '' });
  ok('a post that copied a file name shows the photo’s own words', page('IMG_7001').includes('alt="A red barber chair"') && page('').includes('alt="A red barber chair"'));
  ok('…and one with words of its own shows those', page('The chair up close').includes('alt="The chair up close"'));
}

// ═══ 8. Files says the same number, and says whose words changed ═══
{
  fresh();
  const r = await call(() => A.handleAssetsHealth(site, {}));
  const n = (r.json?.data?.findings || []).filter((f) => f.kind === 'missing_alt').map((f) => f.asset_id);
  ok('Files’ “need a description” is the screen’s own count (was: never any)', n.length === 11 && n.includes(NAMED) && n.includes(COVER) && !n.includes(MINE) && !n.includes(UNUSED) && !n.includes(STANDIN), JSON.stringify(n.length));
  fresh(); db.fail.add('presence_change_events');
  const f = await call(() => A.handleAssetsHealth(site, {}));
  ok('…and a count it couldn’t make is left out, the rest still shows', f.status === 200 && !f.json.data.findings.some((x) => x.kind === 'missing_alt') && f.json.data.findings.some((x) => x.kind === 'unused'), `${f.status}`);
}
{
  const patch = (id, body) => call(() => A.handleAssetUpdate(new Request('http://stub.local/x', { method: 'PATCH', body: JSON.stringify(body) }), site, owner, id, {}));
  fresh();
  const r = await patch(COVER, { alt_text: 'A serene garden in Lakeview, Farland', tags: ['garden'] });
  ok('saving a photo’s tags doesn’t say its description changed', r.status === 200 && same(eventsFor(COVER).at(-1)?.detail?.fields, ['tags']) && of(await list(), COVER)?.kind === 'stock', JSON.stringify(eventsFor(COVER).at(-1)));
  const only = await patch(COVER, { alt_text: 'A serene garden in Lakeview, Farland' });
  ok('…a save with nothing changed is still answered as saved', only.status === 200 && only.json?.data?.ok === true, JSON.stringify(only.json));
  await patch(COVER, { alt_text: 'A striped pole by the door' });
  ok('…and a real change does', (eventsFor(COVER).at(-1)?.detail?.fields || []).includes('alt_text') && of(await list(), COVER)?.kind === 'described');
  db.tables.presence_change_events = [];
  ok('…on the photo itself too, so a lost line in the change log doesn’t make the words the photographer’s', of(await list(), COVER)?.kind === 'described' && row(COVER).metadata.stock_id === '123', JSON.stringify(row(COVER).metadata));
  await patch(GUESS, { name: 'Bread on the kitchen counter', alt_text: 'Bread on the kitchen counter' });
  ok('…and one typed as the photo’s name too is a person’s, not “the file’s name”', of(await list(), GUESS)?.kind === 'described', JSON.stringify(of(await list(), GUESS)));
}
{
  // the same photo inside a post: with only the photo described, the post kept the photographer's caption for good
  const patch = (id, body) => call(() => A.handleAssetUpdate(new Request('http://stub.local/x', { method: 'PATCH', body: JSON.stringify(body) }), site, owner, id, {}));
  fresh(stockInPost);
  const r = await patch(INPOST, { alt_text: 'A red barber chair' });
  ok('a photo described in Files’ own details: the post that copied its old words follows', r.status === 200 && post().body_md === line('A red barber chair', INPOST) && !r.json?.data?.note, `${JSON.stringify(r.json)} ${post().body_md}`);
  ok('…and the change log has both', eventsFor(INPOST).length === 1 && eventsFor(POST).length === 1);
  fresh(stockInPost); db.failMethod.set('presence_posts', 'PATCH');
  const no = await patch(INPOST, { alt_text: 'A red barber chair' });
  ok('…and one that wouldn’t save is named', no.status === 200 && row(INPOST).alt_text === 'A red barber chair' && /“A new chair” still has the old description/.test(no.json?.data?.note || ''), JSON.stringify(no.json));
  fresh(stockInPost); db.fail.add('presence_posts');
  const blind = await patch(INPOST, { alt_text: 'A red barber chair' });
  ok('…and posts that couldn’t be read are said to be unread', blind.status === 200 && /couldn’t check your blog posts/.test(blind.json?.data?.note || ''), JSON.stringify(blind.json));
  // the photo's write lands and its answer is lost: pressed again, the words are the same, so the post would keep the old ones for good
  fresh(stockInPost); let slow = silent('presence_media', 1, { landed: true });
  const lost = await whatever(() => patch(INPOST, { alt_text: 'A red barber chair' })); slow.back();
  ok('…and when the photo’s own answer is lost, but the words landed, the post follows all the same', lost.status === 200 && lost.json?.data?.asset?.alt_text === 'A red barber chair' && post().body_md === line('A red barber chair', INPOST) && eventsFor(INPOST).length === 1, `${JSON.stringify(lost).slice(0, 300)} ${post().body_md}`);
  for (const gateway of [true, 500]) {
    fresh(stockInPost); slow = silent('presence_media', 1, { landed: true, gateway });
    const page = await whatever(() => patch(INPOST, { alt_text: 'A red barber chair' })); slow.back();
    ok(`…a gateway’s ${gateway === 500 ? 'plain 500' : 'error page'} in its place too (was: “That file isn’t here”)`, page.status === 200 && post().body_md === line('A red barber chair', INPOST), JSON.stringify(page).slice(0, 200));
  }
  fresh(stockInPost); slow = silent('presence_media', 1);
  const never = await whatever(() => patch(INPOST, { alt_text: 'A red barber chair' })); slow.back();
  ok('…one that didn’t land is still an error, and nothing else moved', !!never.threw && row(INPOST).alt_text === CAPTION && post().body_md === line(CAPTION, INPOST) && !eventsFor(INPOST).length, JSON.stringify(never).slice(0, 200));
  // builder item 1013: a save the database turned down is no missing file
  db.failMethod.set('presence_media', 'PATCH');
  const turned = await patch(INPOST, { tags: ['counter'] }); db.failMethod.clear();
  ok('1013: a save of the details that was turned down says so (was: “That file isn’t here”)', turned.status === 502 && turned.json?.error === 'write_failed' && /didn’t save/.test(turned.json?.message) && !/isn’t here/.test(turned.json?.message), JSON.stringify(turned));
  const missing = await patch(hex(2, 9999), { tags: ['counter'] });
  ok('1013: …and a file that really isn’t there still says that', missing.status === 404 && /isn’t here/.test(missing.json?.message), JSON.stringify(missing));
  fresh((w) => { w.presence_posts[0].body_md = line('My own words for this post', INPOST); });
  await patch(INPOST, { alt_text: 'A red barber chair' }); await patch(INPOST, { tags: ['chair'] });
  ok('…but words a person wrote in the post stay', post().body_md === line('My own words for this post', INPOST) && !eventsFor(POST).length, post().body_md);
}
{
  fresh(); ai.words = { [NAMED]: 'Photo of a young man at Maple & Main Barbers' };
  const r = await call(() => A.handleAssetSuggest(site, owner, NAMED, {}));
  ok('the one-photo suggestion follows the same rules', r.json?.data?.proposal?.alt === 'A man', JSON.stringify(r.json));
  ok('…and sends the picture as the kind it is (was: a JPEG sent as WebP)', ai.calls[0]?.messages[0].content[0].source.media_type === 'image/jpeg');
  fresh((w) => { w.presence_settings[0].industry_key = 'dental'; }); ai.words = { [NAMED]: 'A patient in a chair' };
  const h = await call(() => A.handleAssetSuggest(site, owner, NAMED, {}));
  ok('…a health practice’s too', h.status === 502 && !h.json?.data && /yourself/.test(h.json?.message || ''), JSON.stringify(h.json));
}

{
  // Replace in Files, twice, by the page's own function and the real routes: words a person stood by stay the photo's, though
  // they are its name too. Was: kept once and lost the second time, for the mark that says so stayed on the old version
  fresh(); let n = 90;
  const answer = (r) => ({ ok: r.status < 300, status: r.status, body: r.json });
  const { stillFileName, replaceWith } = liftFrom('files.html', ['cameraName', 'titleOf', 'stillFileName', 'stays', 'PHOTO_MAX', 'fitPhoto', 'replaceWith'], { scope: {
    S: {}, toast: () => {}, followFile: async () => {}, dimsOf: async () => ({}), fileHash: async () => '', fetch: async () => ({ ok: true }),
    api: async (path, _method, body) => {
      if (path === '/media/upload-url') { db.tables.presence_media.push(photo(ph(++n), body.alt_text)); return { ok: true, body: { data: { media_id: ph(n), upload_url: 'https://store.example/put' } } }; }
      const [, , id, swap] = path.split('/');
      return answer(await call(() => (swap ? A.handleAssetReplace(req(body), site, owner, id, {}) : A.handleAssetUpdate(req(body), site, owner, id, {}))));
    },
  } });
  const inFiles = (id) => ({ ...row(id), kind: 'image', name: row(id).metadata.title || row(id).alt_text });
  const replace = async (id, name) => { await replaceWith(inFiles(id), { name, type: 'image/jpeg', size: 1000 }); return ph(n); };
  const first = await replace(KEPT, 'IMG_5521.jpg'), second = await replace(first, 'porch-in-july.jpg'), WORDS = 'Team photo on the porch';
  ok('replaced in Files twice, a photo keeps the words a person stood by, and its name', !!row(KEPT).deleted_at && !!row(first).deleted_at && row(first).alt_text === WORDS && row(second).alt_text === WORDS && row(second).metadata.title === WORDS, JSON.stringify([row(first).alt_text, row(second).alt_text, row(second).metadata]));
  ok('…its details never say “This is still the file name”, and the list knows whose words they are', ![first, second].some((id) => stillFileName(inFiles(id))) && of(await list(), second)?.kind === 'described', JSON.stringify([row(first).metadata, row(second).metadata]));
  const other = await replace(SAVEDSEC, 'counter-in-july.jpg');
  ok('…while words nobody stood by go with the old file, and the new one is not marked', row(other).alt_text === 'counter-in-july' && !('alt_ok' in row(other).metadata) && of(await list(), other)?.kind === 'file_name', JSON.stringify([row(other).alt_text, row(other).metadata, of(await list(), other)?.kind]));
  fresh(); n = 95; db.tables.presence_media.push(photo(ph(96), 'Three neighbors on the porch'));
  await call(() => A.handleAssetReplace(req({ with: ph(96) }), site, owner, KEPT, {}));
  ok('…and a new file that came with words of its own is not marked with the old ones', row(ph(96)).alt_text === 'Three neighbors on the porch' && !('alt_ok' in row(ph(96)).metadata), JSON.stringify(row(ph(96)).metadata));
}

// ═══ 9. the editor's Search tab counts what the screen counts ═══
// Its to-do list took the number from Site health, which counts a picture with no words at all: "IMG_2034" passed.
{
  const Search = await import(`${P}/routes/search_tab.ts`);
  const hosted = { ...site, edition: 'presence', status: 'live', last_published_at: T(1), custom_domain: 'maple-main.example' };
  const todo = async (over = {}) => (await quiet(() => Search.searchTabExtras({ ...hosted, ...over }, { address: { url: 'https://maple-main.example' }, consoleConnected: false, listingConnected: false, period: null, review: null })))
    .tasks.find((t) => t.key === 'health:accessibility.img_alt_missing');
  fresh();
  const need = (await list()).json.data.counts.need, t = await todo();
  ok('the Search tab says how many photos the screen lists', !!t && !t.done && t.title === `Describe ${need} photos for Google` && t.go === 'files', JSON.stringify(t));
  fresh((w) => { w.presence_settings[0] = { ...w.presence_settings[0], cover_media_id: MINE, blocks: [], pages: [], post_authors: [] }; w.presence_posts = []; });
  ok('…and nothing once every photo has words', (await list()).json.data.counts.need === 0 && !(await todo()), JSON.stringify(await todo()));
  const alt = [{ type: 'accessibility.img_alt_missing', severity: 'warning', n: 3 }], today = { site_id: SITE, day: '2026-12-21', issues: alt, created_at: T(21) };
  fresh((w) => { w.presence_health_days = [today]; }); db.fail.add('presence_change_events');
  ok('…a count it couldn’t make falls back to what Site health saw', (await todo())?.title === 'Describe 3 photos for Google', JSON.stringify(await todo()));
  fresh((w) => { w.presence_health_days = [today]; });
  ok('…and a site we only watch keeps Site health’s number: its photos aren’t here', (await todo({ edition: 'monitor' }))?.title === 'Describe 3 photos for Google', JSON.stringify(await todo({ edition: 'monitor' })));
}

// ═══ 10. a section's words for its photo may be a file's name too, as an old website brought in leaves them ═══
{
  const [A1, A2, A3] = [ph(70), ph(71), ph(72)];
  fresh((w) => {
    w.presence_media.push(photo(A1, 'IMG_2034.jpg'), photo(A2, 'Photo from the old website'), photo(A3, 'IMG_2036.jpg'));
    w.presence_settings[0].blocks.push({ type: 'image', image_id: A1, alt: 'IMG_2034.jpg' }, { type: 'stack', items: [{ kind: 'image', image_id: A2, alt: 'Placeholder image' }] }, { type: 'image', image_id: A3, alt: 'The door of the shop' });
  });
  const l = await list();
  ok('a photo whose section only gives a file’s name, or “Placeholder image”, is listed', of(l, A1)?.needs === true && of(l, A2)?.needs === true, JSON.stringify([of(l, A1), of(l, A2)]));
  ok('…and one its section describes is not', !of(l, A3));
  // and the page reads out the photo's own words there, once it has some
  const B = await import(`${P}/lib/site_blocks.ts`), { esc, attr } = await import(`${P}/lib/markdown.ts`);
  const drawn = (alt) => [...B.renderSiteBlocks(B.resolveBlockMedia([
    { type: 'image', image_id: A1, alt }, { type: 'stack', items: [{ kind: 'image', image_id: A1, alt }] },
    { type: 'freeform', height: 400, elements: [{ id: 'a', kind: 'image', x: 0, y: 0, w: 50, h: 50, z: 1, image: { image_id: A1, alt } }] },
  ], () => ({ variants: { w800: '/img/p-800.webp' }, alt: 'A red barber chair', width: 800, height: 600 })), { esc, attr, safeHref: (x) => x }).map((x) => x.html).join('').matchAll(/<img [^>]*?alt="([^"]*)"/g)].map((m) => m[1]);
  const thrice = (x) => [x, x, x];
  ok('the page reads the photo’s own words over a section’s “IMG_2034.jpg” or “Placeholder image”', ['IMG_2034.jpg', 'Placeholder image', ''].every((alt) => same(drawn(alt), thrice('A red barber chair'))), JSON.stringify(drawn('IMG_2034.jpg')));
  ok('…and a section’s real words still win', same(drawn('The door of the shop'), thrice('The door of the shop')), JSON.stringify(drawn('The door of the shop')));
}

// ═══ 11. a copy of a photo: whose words are they there? ═══
{
  // Files' Duplicate, on the same site
  fresh((w) => { w.presence_media.find((m) => m.id === GUESS).metadata = { title: 'kitchen-counter' }; });
  const had = new Set(db.tables.presence_media.map((m) => m.id));
  const made = () => db.tables.presence_media.filter((m) => !had.has(m.id)).map((m) => Object.assign(m, { created_at: T(20) }));   // the pretend table's own dates stand before the change log's
  for (const id of [GUESS, MINE]) await call(() => A.handleAssetDuplicate(site, owner, id, {}));
  const [guess, mine] = made();
  await call(() => A.handleAssetDuplicate(site, owner, guess.id, {}));
  db.tables.presence_settings[0].blocks.push({ type: 'gallery', image_ids: made().map((m) => m.id) });
  const l = await list();
  ok('a duplicate of a photo with a first guess still has a first guess, and so does its own duplicate', of(l, guess.id)?.kind === 'guess' && of(l, made()[2]?.id)?.kind === 'guess', JSON.stringify(made().map((m) => [m.alt_text, m.metadata, of(l, m.id)?.kind])));
  ok('…and one of a photo somebody described is described', of(l, mine.id)?.kind === 'described');
}
{
  // a template, or a whole site started from another: the change log that says whose words they are stays behind
  const K = await import(`${P}/agency/kit_io.ts`), there = { ...site, id: OTHER_SITE };
  fresh((w) => { w.presence_settings.push({ site_id: OTHER_SITE, blocks: [], pages: [], updated_at: T(1) }); w.presence_identity.push({ site_id: OTHER_SITE, business_name: 'Corner Cuts', updated_at: T(1) }); Object.assign(w, { presence_sites: [{ ...site }, { ...there }], presence_dev_customizations: [] }); });
  const here = Object.fromEntries((await list()).json.data.photos.map((p) => [p.words, p.kind]));
  const landed = await quiet(async () => K.applyLayoutTo(await K.layoutFromSite(SITE, { label: 'your Barber template' }), OTHER_SITE, owner, { label: 'your Barber template' }));
  const l = await call(() => R.handlePhotoWordsList(there, {})), photos = l.json?.data?.photos || [];
  ok('photos copied to another site need the same descriptions there: a stock caption, a first guess, where a photo goes', landed.applied === true && ['stock', 'guess', 'place', 'described'].every((k) => photos.some((p) => p.kind === k)) && photos.every((p) => here[p.words] === undefined || here[p.words] === p.kind), JSON.stringify(photos.map((p) => [p.words, here[p.words], p.kind])));
  const one = photos.find((p) => p.kind === 'stock');
  await call(() => R.handlePhotoWordsSave(req({ items: [{ id: one.id, words: 'Four barber chairs facing a long mirror', was: one.words, by: 'person' }] }), there, owner, {}));
  ok('…until somebody describes them there', of(await call(() => R.handlePhotoWordsList(there, {})), one.id)?.kind === 'described');
  // a photo whose section has words of its own is on no list here; there, the section may lose them
  fresh(); Object.assign(row(OWNALT), { alt_text: STOCK_WORDS, ...stock });
  const went = await quiet(() => R.withWordsKind(SITE, [{ id: OWNALT }, { id: MINE }, { id: hex(2, 98) }]));
  ok('…and one its section describes takes its mark along too', !of(await list(), OWNALT) && went[0].words === 'stock' && !('words' in went[1]) && !('words' in went[2]), JSON.stringify(went));
}
{
  // photos that came in before that was put right carry the old page's title and no mark. The old home page's own title is
  // kept as its first section's heading and as what Google shows; a page renamed since is told by its old address
  const old = (id, alt, page, over = {}) => photo(id, alt, { collection: 'import', metadata: { source: 'old_site', from: 'https://old.example/a.jpg', page: `https://www.maple-main.example${page}`, ...over } });
  const [HOME1, HOME2, MOVED, FRONT, REAL, MADE] = [71, 72, 73, 74, 75, 76].map(ph);
  const setUp = (w) => {
    w.presence_media.push(old(HOME1, 'Haircuts done right since 1998', '/'), old(HOME2, 'Your barbers on Main', '/'), old(MOVED, 'Our Story', '/our-story.html'), old(FRONT, 'Maple Main', '/'), old(REAL, 'Loaves on a rack', '/bread/'), old(MADE, 'Our Story', '/our-story.html', { alt_ok: 'Our Story' }));
    w.presence_settings[0].page_seo = { 'page:home-2': { title: 'Your barbers on Main | Maple & Main Barbers' } };
    w.presence_settings[0].pages.push({ slug: 'home-2', title: 'Old home page', blocks: [{ type: 'image_text', title: 'Haircuts done right since 1998', image_id: HOME1, body: 'x' }, { type: 'gallery', image_ids: [HOME2, MOVED, FRONT, REAL, MADE] }] });
  };
  fresh(setUp);
  const l = await list(), kind = (id) => of(l, id)?.kind;
  ok('a photo from the old home page, with that page’s title for words, needs a description', kind(HOME1) === 'place' && kind(HOME2) === 'place', JSON.stringify([HOME1, HOME2].map((id) => of(l, id))));
  ok('…and so does one from a page renamed since, and one with the old site’s name', kind(MOVED) === 'place' && kind(FRONT) === 'place', JSON.stringify([MOVED, FRONT].map((id) => of(l, id))));
  ok('…each told the true reason', [HOME1, HOME2, MOVED, FRONT].every((id) => of(l, id)?.why === 'That is a title from the old website, not what the photo shows.') && of(l, SHEET)?.why === 'That says where the photo goes, not what it shows.', JSON.stringify([of(l, HOME1)?.why, of(l, SHEET)?.why]));
  ok('…but words that say what it shows, or that a person kept, are a description', kind(REAL) === 'described' && kind(MADE) === 'described', JSON.stringify([REAL, MADE].map((id) => of(l, id))));
  const had = new Set(db.tables.presence_media.map((m) => m.id));
  for (const id of [MOVED, REAL]) await call(() => A.handleAssetDuplicate(site, owner, id, {}));
  const [again, right] = db.tables.presence_media.filter((m) => !had.has(m.id)).map((m) => Object.assign(m, { created_at: T(20) }));
  Object.assign(row(MOVED), { alt_text: 'A red chair', metadata: { ...row(MOVED).metadata, alt_ok: 'A red chair' } });
  db.tables.presence_settings[0].blocks.push({ type: 'gallery', image_ids: [again.id, right.id] });
  const two = await list();
  ok('…and a duplicate made of one still needs words after the first has them', of(two, MOVED)?.kind === 'described' && of(two, again.id)?.kind === 'place' && of(two, right.id)?.kind === 'described', JSON.stringify([of(two, again.id), of(two, right.id)]));
  Object.assign(row(MOVED), { alt_text: 'Our Story', metadata: { ...row(MOVED).metadata, alt_ok: undefined } });
  const went = await quiet(() => R.withWordsKind(SITE, [{ id: HOME1 }, { id: HOME2 }, { id: REAL }], [db.tables.presence_settings[0].pages, db.tables.presence_settings[0].page_seo]));
  ok('…and copied to another site, it takes that along', went[0].words === 'place' && went[1].words === 'place' && !('words' in went[2]), JSON.stringify(went));
}
{
  // photos brought in from an old website: one it said nothing about was given its page's title for a description
  const I = await import(`${P}/routes/site_import.ts`), HOST = 'old-bakery.example', was = globalThis.fetch;
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)]);
  const page = '<html><head><title>About us</title></head><body><main><h1>About us</h1><p>We bake every morning, and the shop opens at seven.</p><img src="/img/one.png"><h2>The team</h2><p>Five of us work here most days.</p><img src="/img/two.png" alt="Loaves on a rack"></main></body></html>';
  const wallet = '<html><head><title>Brown leather wallet</title></head><body><main><h1>Brown leather wallet</h1><p>Stitched by hand, with room for six cards and a few notes.</p><img src="/img/wallet.png" alt="Brown leather wallet"><h2>About us</h2><p>We have made these at the same bench since the start.</p><img src="/img/bench.png" alt="About us"></main></body></html>';
  // a blog post's picture is often given the post's own headline for words, by the old website's theme
  const LONG = 'Five ways to keep a loaf of sourdough fresh through a long, hot week without ever putting it in the fridge';
  const news = { '/blog/a': ['Dave’s five ways to keep a loaf fresh', 'Dave&#039;s five ways to keep a loaf fresh'], '/blog/b': ['Our oven is back', 'Featured image for “Our oven is back”'], '/blog/c': [LONG, LONG], '/blog/d': ['Bread for the weekend', 'A cut loaf on a wooden board'], '/blog/e': ['Sourdough', 'Sourdough starter in a glass jar'] };
  const post = ([title, alt], at) => `<html><head><title>${title} | Old Bakery</title><meta property="og:type" content="article"><meta property="article:published_time" content="2024-03-05"></head><body><main><article><h1>${title}</h1><img src="/img${at}.png" alt="${alt}"><p>Keep it cut side down on a board, and never in the fridge, or it goes stale in a day.</p></article></main></body></html>`;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname === HOST) return /\.png$/.test(u.pathname) ? new Response(PNG, { headers: { 'content-type': 'image/png' } }) : new Response(news[u.pathname] ? post(news[u.pathname], u.pathname) : u.pathname === '/wallet' ? wallet : page, { headers: { 'content-type': 'text/html' } });
    if (u.pathname.includes('/upload/sign/')) return reply({ url: '/object/upload/sign/x?token=t' });
    if (u.pathname.startsWith('/storage/v1/object/upload')) return reply({});
    return was(url, init);
  };
  fresh((w) => { w.presence_settings[0].page_seo = {}; Object.assign(w, { presence_redirects: [], presence_dev_customizations: [], presence_sales_templates: [], presence_sites: [{ ...site }] }); });
  const had = new Set(db.tables.presence_media.map((m) => m.id));
  const b = await call(() => I.handleImportBring(req({ from: HOST, urls: [`https://${HOST}/about-us`] }), site, owner, {}));
  await call(() => I.handleImportBring(req({ from: HOST, urls: [`https://${HOST}/wallet`] }), site, owner, {}));
  const blog = [];
  for (const at of Object.keys(news)) blog.push(await call(() => I.handleImportBring(req({ from: HOST, urls: [`https://${HOST}${at}`] }), site, owner, {})));
  globalThis.fetch = was;
  const l = await list(), everything = db.tables.presence_media.filter((m) => !had.has(m.id)), all = everything.filter((m) => !/\/blog\//.test(m.metadata.page)), shop = all.filter((m) => /wallet$/.test(m.metadata.page)), came = all.filter((m) => !shop.includes(m)), kinds = Object.fromEntries(came.map((m) => [m.alt_text, of(l, m.id)?.kind ?? null]));
  ok('a photo an old website said nothing about has only its page’s title: it still needs a description', came.length === 2 && kinds['About us'] === 'place', `${JSON.stringify(b.json).slice(0, 200)} ${JSON.stringify(kinds)}`);
  ok('…and one it described is described', [undefined, null, 'described'].includes(kinds['Loaves on a rack']) && came.find((m) => m.alt_text === 'Loaves on a rack')?.metadata?.words_were === 'described', JSON.stringify(kinds));
  const sold = Object.fromEntries(shop.map((m) => [m.alt_text, [of(l, m.id)?.kind ?? null, m.metadata.words_were]]));
  ok('…also when it is what its page is called: a product’s photo, in the old website’s own words', shop.length === 2 && same(sold['Brown leather wallet'], ['described', 'described']), JSON.stringify(sold));
  ok('…but a page’s usual name says nothing about a photo, whoever gave it', sold['About us']?.[0] === 'place', JSON.stringify(sold));
  const posted = Object.fromEntries(everything.filter((m) => /\/blog\//.test(m.metadata.page)).map((m) => [m.metadata.page.slice(-1), [of(l, m.id)?.kind ?? null, m.alt_text, of(l, m.id)?.why]]));
  ok('a blog post’s picture with only the post’s headline for words still needs a description', ['a', 'b', 'c'].every((x) => posted[x]?.[0] === 'place' && /title from the old website/.test(posted[x][2])), `${JSON.stringify(posted)} ${JSON.stringify(blog[0].json).slice(0, 200)}`);
  ok('…its words are kept as they were, and one that says what the photo shows is a description', posted.b?.[1] === 'Featured image for “Our oven is back”' && posted.d?.[0] === 'described' && posted.e?.[0] === 'described', JSON.stringify(posted));
  // brought in before that was marked: the words are the title of a page here
  const old = { collection: 'import', metadata: { source: 'old_site', from: `https://${HOST}/img/x.png`, page: `https://${HOST}/team` } };
  fresh((w) => { Object.assign(w.presence_media.find((m) => m.id === NAMED), { alt_text: 'Team', ...old }); Object.assign(w.presence_media.find((m) => m.id === HOLDER), { alt_text: 'Loaves on a rack', ...old }); w.presence_media.find((m) => m.id === MINE).alt_text = 'Team'; });
  const o = await list();
  ok('…also when it came in before this', of(o, NAMED)?.kind === 'place' && of(o, HOLDER)?.kind === 'described' && of(o, MINE)?.kind === 'described', JSON.stringify([NAMED, HOLDER, MINE].map((id) => of(o, id)?.kind)));
  // the owner likes those words, and heads a section with them
  db.tables.presence_settings[0].pages.push({ slug: 'bread', title: 'Our bread', blocks: [{ type: 'richtext', title: 'Loaves on a rack', body: 'x' }] });
  ok('…a section headed with a photo’s own words doesn’t make them a title', of(await list(), HOLDER)?.kind === 'described', JSON.stringify(of(await list(), HOLDER)));
}

{
  // a description longer than this screen takes, kept as it is, is never cut; and Files' details take 500 letters, so this does too
  const long = `A row of barber chairs. ${'Beside them stand a mirror, a shelf and a lamp. '.repeat(14)}`.trim(), typed = `A barber shop. ${'x'.repeat(8)} ${'It has a long shelf. '.repeat(21)}`.trim().slice(0, 480).trim();
  fresh((w) => { w.presence_media.find((m) => m.id === NAMED).alt_text = long; w.presence_media.find((m) => m.id === NAMED).metadata = { stock_id: 'x1' }; });
  let r = await save([{ id: NAMED, words: long, was: long, by: 'person' }]);
  ok('kept as they are: a long description loses nothing', long.length > 600 && r.status === 200 && r.json?.data?.saved?.[0]?.words === long && row(NAMED).alt_text === long, `${row(NAMED).alt_text.length} of ${long.length}`);
  fresh();
  r = await save([{ id: NAMED, words: typed, was: 'IMG_2034', by: 'person' }]);
  ok('typed: as long as Files’ own details allow', r.status === 200 && row(NAMED).alt_text === typed, `${row(NAMED).alt_text.length} of ${typed.length} ${JSON.stringify(r.json).slice(0, 200)}`);
}

// ═══ 12. who may, and what an open editor is told ═══
{
  ok('writing and saving need edit, as changing one description does', memberWriteNeeds('/assets/words', 'POST') === 'edit' && memberWriteNeeds('/media/words', 'POST') === 'edit', `${memberWriteNeeds('/assets/words', 'POST')} ${memberWriteNeeds('/media/words', 'POST')}`);
  ok('a Designer may use all three', designerAllowed('/assets/words', 'GET') && designerAllowed('/assets/words', 'POST') && designerAllowed('/media/words', 'POST'));
  ok('Save moves the draft’s version, so an open editor is told; asking the AI doesn’t, so it holds up no one’s save', movesDraft('POST', '/media/words') && !movesDraft('POST', '/assets/words'));
}

// ═══ 13. through the app's own router, each the first question a server is asked (item 761: a route's file loads when it is wanted) ═══
{
  Deno.env.delete('ANTHROPIC_KEY');   // AI is off there, so nothing can be asked of it
  const sites = { presence_sites: [{ ...site, created_at: T(1), updated_at: T(1) }], clients: [{ id: CLIENT, name: 'Maple & Main Barbers', email: owner.email, user_id: owner.userId }], memberships: [], tenants: [] };
  const ask = async (q) => (await askServer([{ jwt: 'jwt-owner', ...q }], { users: { 'jwt-owner': { id: owner.userId, email: owner.email } }, ownSite: { 'jwt-owner': SITE }, tables: { ...world(), ...sites } }))[0];
  const [listed, drafted, saved, nobody] = await Promise.all([
    ask({ route: '/assets/words' }), ask({ route: '/assets/words', method: 'POST', body: { ids: [NAMED] } }),
    ask({ route: '/media/words', method: 'POST', body: { items: [{ id: NAMED, words: 'Three barber chairs in a row', was: 'IMG_2034', by: 'person' }] } }),
    ask({ route: '/assets/words', jwt: '' }),
  ]);
  const said = (r) => r.error || `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`;
  fresh();
  ok('a server’s first question can be the list, and it says what every other server says', listed.status === 200 && listed.body.data.counts.total > 5 && same(listed.body.data.counts, (await list()).json.data.counts), said(listed));
  ok('…or a draft, and with AI off it says to type the words', drafted.status === 503 && drafted.body.error === 'suggest_unavailable', said(drafted));
  ok('…or a Save, and the photo has the words', saved.status === 200 && saved.body.data.saved[0]?.id === NAMED && saved.tables.presence_media.find((m) => m.id === NAMED)?.alt_text === 'Three barber chairs in a row', said(saved));
  ok('…and nobody signed in sees no list', nobody.status === 401 && !nobody.body?.data, said(nobody));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ PHOTO WORDS (776): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
