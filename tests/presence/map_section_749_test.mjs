// ── Builder item 749: a map pinned on the saved address, with Directions (review Dec 13, 11 #9, 12 K10) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/map_section_749_test.mjs
//
// The Contact page had no map and a Map section showed one only from the owner's own picture. Now
// the server draws the map of the business's address once (the Census Bureau's address lookup and
// OpenStreetMap's tiles, played here by a stand-in fetch), keeps it in Files, and the Contact page and any Map
// section without a picture show it, with Directions and OpenStreetMap's credit. Published pages
// still load nothing from another company. Every business here is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest({ unique: { presence_sales_templates: [['site_id', 'kind', 'name']] } });
const P = '../../supabase/functions/presence';
const MP = await import(`${P}/lib/map_picture.ts`).catch(() => null);
const PM = await import(`${P}/lib/place_map.ts`).catch(() => null);
const { encodePng } = await import(`${P}/lib/icon_png.ts`);
const { validateBlocks, resolveBlockMedia, renderSiteBlocks } = await import(`${P}/lib/site_blocks.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { fullFixture } = await import('./full_fixture.mjs');
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const IMG = { alt: 'Map of 123 Olive Ave, Burbank, CA 91502', variants: { w400: '/img/map-400.webp', w800: '/img/map-800.webp' }, width: 800, height: 450 };
const PLACE = { name: 'Bread & Butter', address: '123 Olive Ave, Burbank, CA 91502' };
// the lookup's answer, in its own shape (map_lookup_749_test.mjs holds the lookup itself)
const CENSUS = 'https://geocoding.geo.census.gov/';
// the lookup's answer, in its own shape, for the address it was asked about
const found = (lat, lon, asked = 'https://x/?address=123 Olive Ave') => {
  const [, number, streetName, suffixType] = /^(\d+) (\w+) (\w+)/.exec(new URL(String(asked)).searchParams.get('address').toUpperCase());
  return new Response(JSON.stringify({ result: { addressMatches: [{ coordinates: { x: lon, y: lat }, matchedAddress: `${number} ${streetName} ${suffixType}, BURBANK, CA, 91502`, addressComponents: { zip: '91502', city: 'BURBANK', state: 'CA', streetName, suffixType } }] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const nowhere = () => new Response(JSON.stringify({ result: { addressMatches: [] } }), { status: 200 });
const draw = (blocks, ctx = {}) => renderSiteBlocks(resolveBlockMedia(validateBlocks(blocks), () => null, ctx.place ? { hasPlace: true } : undefined), { esc, attr, safeHref, ...ctx }).map((x) => x.html).join('');

// ═══ the section: no picture of its own shows the business's map, with Directions and the credit ═══
{
  const html = draw([{ type: 'map' }], { place: PLACE, placeMap: IMG });
  ok('a new Map section (no address, no picture) shows the map of the business’s address', /class="block wrap block-map"/.test(html) && html.includes('/img/map-800.webp') && html.includes('123 Olive Ave, Burbank'), html.slice(0, 200));
  ok('…with Directions to that address', /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=123%20Olive%20Ave/.test(html));
  ok('…and OpenStreetMap’s credit under the map, as its licence asks', /OpenStreetMap<\/a> contributors/.test(html));
  const own = draw([{ type: 'map', address: '9 Elm St, Glendale, CA', image_media_id: '5e5e5e5e-1111-4222-8333-444455556666' }], { place: PLACE, placeMap: IMG });
  ok('a section with its own address elsewhere does not show the business’s map', !own.includes('/img/map-800.webp'));
  ok('with no map drawn yet, a section still gives the address and Directions', /Get directions/.test(draw([{ type: 'map' }], { place: PLACE })));
  ok('with no business address, an empty Map section is still empty (the editor’s placeholder asks for one)', resolveBlockMedia(validateBlocks([{ type: 'map' }]), () => null).length === 0);
  // a business that goes to its customers keeps its address off the site: the editor's placeholder must not ask for "your address"
  const asks = renderSiteBlocks([{ type: 'empty', of: 'map' }], { esc, attr, safeHref }).map((x) => x.html).join('').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  ok('…and it asks for an address to show, never “your address”', /Add an address, or a picture of your map/.test(asks) && !/your address/i.test(asks), asks);
  const visitor = draw([{ type: 'map' }], { place: PLACE, placeMap: IMG });
  ok('the page loads nothing from another company: no iframe, no outside picture', !/<iframe|src="https?:\/\//.test(visitor));
}

// ═══ the Contact page ═══
{
  const fx = fullFixture('aurora');
  const SITE = { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' };
  const loc = fx.content.locations[0];
  const addr = PM ? PM.placeMapAddress(loc) : '';
  const withMap = structuredClone(fx); withMap.content.settings.place_map = { image: IMG, address: addr };
  const files = await renderSnapshot(withMap, SITE);
  const contact = String(files['contact/index.html'] || '');
  ok('the Contact page shows the map of the address, under the address and hours', /class="block-map ct-map"/.test(contact) && contact.includes('/img/map-800.webp') && /OpenStreetMap/.test(contact), contact ? 'no map on the Contact page' : 'no contact page');
  const css = Object.entries(files).find(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k))?.[1] || '';
  ok('…and the site’s styles keep the map’s rules', String(css).includes('.block-map .map-img img') && String(css).includes('.map-credit'));
  const none = String((await renderSnapshot(fx, SITE))['contact/index.html'] || '');
  ok('with no map drawn, the Contact page is as it was', !/ct-map/.test(none));
  const out = structuredClone(withMap); out.content.locations[0] = { ...loc, goes_to_customers: true };
  ok('a business that goes to its customers shows no map of its base', !/ct-map/.test(String((await renderSnapshot(out, SITE))['contact/index.html'] || '')));
  // looked at by hand, Dec 26: "Find us" sat right on the card above it, on a computer and a phone, in all eight looks
  const LOOKS = ['atelier', 'aurora', 'business-classic', 'editorial', 'harbor', 'meadow', 'restaurant-classic', 'slate'], tight = [];
  for (const slug of LOOKS) {
    const s = fullFixture(slug); s.content.settings.place_map = { image: IMG, address: PM.placeMapAddress(s.content.locations[0]) };
    const page = String((await renderSnapshot(s, { ...SITE, formEndpoint: 'https://example-site.example/send' }))['contact/index.html'] || '');
    const above = (tag) => /style="[^"]*margin-top:(\d+px)/.exec((page.match(tag) || [''])[0])?.[1] || 'none', map = above(/<div [^>]*\bct-map\b[^>]*>/), form = above(/<form [^>]*\bpresence-form\b[^>]*>/);
    if (map === 'none' || map !== form) tight.push(`${slug}: ${map} above the map, ${form} above the form`);
  }
  ok('the map stands as clear of what is above it as the form under it does, in every look', !tight.length, tight.join('; '));
}

// ═══ the picture: where the place falls, the tiles read and put together, the pin ═══
if (!MP) ok('lib/map_picture.ts draws the map', false, 'not there');
else {
  const f = MP.mapFrame(-118.3089, 34.1808);
  ok('the place is the middle of the picture', Math.abs(f.pin.x - 384) <= 1 && Math.abs(f.pin.y - 216) <= 1, JSON.stringify(f.pin));
  ok('the tiles cover the picture, 6 to 12 of them (few asks of the map’s source)', f.tiles.length >= 6 && f.tiles.length <= 12 && f.tiles.every((t) => t.at.x > -256 && t.at.x < 768 && t.at.y > -256 && t.at.y < 432), String(f.tiles.length));
  // a palette PNG, as map tiles are, with its rows filtered three ways
  const pal = [[240, 238, 230], [255, 255, 255], [170, 211, 223], [233, 175, 80]];
  const crc = (() => { const t = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); return (b) => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
  const chunk = (type, data) => { const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer); dv.setUint32(0, data.length); out.set(new TextEncoder().encode(type), 4); out.set(data, 8); dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length))); return out; };
  const W = 256, H = 256, idx = (x, y) => (x < 128 ? (y < 128 ? 0 : 2) : (y < 128 ? 1 : 3));
  const rows = []; let prev = new Uint8Array(W);
  for (let y = 0; y < H; y++) {
    const cur = new Uint8Array(W).map((_, x) => idx(x, y));
    const ft = y % 3;   // 0 none, 1 sub, 2 up
    const fl = cur.map((v, x) => (ft === 1 ? (v - (x ? cur[x - 1] : 0)) & 255 : ft === 2 ? (v - prev[x]) & 255 : v));
    rows.push(Uint8Array.of(ft), fl); prev = cur;
  }
  const rawLen = rows.reduce((n, r) => n + r.length, 0), raw = new Uint8Array(rawLen); let o = 0; for (const r of rows) { raw.set(r, o); o += r.length; }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, W); new DataView(ihdr.buffer).setUint32(4, H); ihdr.set([8, 3, 0, 0, 0], 8);
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', ihdr), chunk('PLTE', Uint8Array.from(pal.flat())), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); o = 0; for (const p of parts) { png.set(p, o); o += p.length; }
  const d = await MP.decodePng(png);
  const at = (x, y) => d ? Array.from(d.rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)) : null;
  ok('a palette tile is read pixel for pixel', !!d && d.width === 256 && JSON.stringify(at(10, 10)) === JSON.stringify(pal[0]) && JSON.stringify(at(200, 10)) === JSON.stringify(pal[1]) && JSON.stringify(at(10, 200)) === JSON.stringify(pal[2]) && JSON.stringify(at(200, 200)) === JSON.stringify(pal[3]), JSON.stringify([at(10, 10), at(200, 200)]));
  const rgbaTile = new Uint8Array(256 * 256 * 4).map((_, i) => (i % 4 === 3 ? 255 : i % 4 === 0 ? 120 : 200));
  const d2 = await MP.decodePng(await encodePng(256, 256, rgbaTile));
  ok('a colour tile is read too', !!d2 && d2.rgba[0] === 120 && d2.rgba[1] === 200 && d2.rgba[3] === 255);
  ok('a file that isn’t a PNG is refused', (await MP.decodePng(new TextEncoder().encode('<html>not a tile</html>'))) === null);
  // the whole drawing, from a stand-in lookup and stand-in tiles
  const asked = [];
  const fetcher = async (url, init = {}) => {
    const u = String(url); asked.push({ u, ua: init?.headers?.['User-Agent'] || '' });
    if (u.startsWith(CENSUS)) return found(34.1808, -118.3089);
    if (u.startsWith('https://tile.openstreetmap.org/16/')) return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } });
    return new Response('no', { status: 404 });
  };
  const made = await MP.drawPlaceMap('123 Olive Ave, Burbank, CA 91502', fetcher);
  const pic = made && made.png ? await MP.decodePng(made.png) : null;
  const px = (x, y) => (pic ? Array.from(pic.rgba.subarray((y * 768 + x) * 4, (y * 768 + x) * 4 + 3)) : null);
  const red = px(384, 182), dot = px(384, 191);
  ok('the map is drawn: 768 by 432, the red pin over the spot, a white dot in its head', !!pic && pic.width === 768 && pic.height === 432 && red[0] > 180 && red[1] < 120 && dot[0] > 240 && dot[1] > 240, JSON.stringify({ red, dot }));
  ok('one address lookup and the tiles, each saying who asks', asked.filter((a) => a.u.startsWith(CENSUS)).length === 1 && asked.filter((a) => /tile\.openstreetmap/.test(a.u)).length === f.tiles.length && asked.every((a) => /StudioOS-Map/.test(a.ua)), JSON.stringify(asked.length));
  ok('an address the lookup can’t find draws nothing', (await MP.drawPlaceMap('1 Nowhere At All, Burbank, CA 91502', async () => nowhere())).error === 'not_found');
  // a live site's own note, Dec 21: a lookup the map service turned away was kept as "not found", and left for a day
  const why = async (answer) => (await MP.drawPlaceMap('123 Olive Ave, Burbank, CA 91502', answer)).error;
  ok('a lookup the map service turns away is kept as that, with its number, never as "not found"', (await why(async () => new Response('Access blocked', { status: 403 }))) === 'lookup_403' && (await why(async () => new Response('', { status: 429 }))) === 'lookup_429');
  ok('…and one that gets no answer, or one it can’t read, as that', (await why(async () => { throw new TypeError('down'); })) === 'lookup_failed' && (await why(async () => new Response('<html>', { status: 200 }))) === 'lookup_failed');
  const due = (reason, minutes) => PM.placeMapDue({ address: '123 Olive Ave', failed_at: '2026-12-21T20:00:00Z', reason }, '123 Olive Ave', Date.parse('2026-12-21T20:00:00Z') + minutes * 60000);
  ok('…so it’s asked again after an hour, not a day; an address the map doesn’t know still waits the day', !due('lookup_429', 59) && due('lookup_429', 60) && due('lookup_failed', 60) && !due('not_found', 60) && !due('tiles', 60) && due('not_found', 24 * 60));
  // PR 703 review S4, S5: the country goes with OpenStreetMap's lookup (outside the US); a tile that doesn't come keeps no map
  let lookupUrl = '';
  await MP.drawPlaceMap('123 Queen St W, Toronto, ON M5H 2M9', async (url, init) => { if (/nominatim/.test(String(url))) { lookupUrl = String(url); return new Response(JSON.stringify([{ lat: '43.65', lon: '-79.38' }]), { status: 200 }); } return fetcher(url, init); }, 'CA');
  ok('S4: the lookup names the location’s country', /&countrycodes=ca&/.test(lookupUrl), lookupUrl);
  let n = 0;
  const gap = await MP.drawPlaceMap('123 Olive Ave, Burbank, CA 91502', async (url, init) => (/tile\./.test(String(url)) && ++n === 2 ? new Response('', { status: 503 }) : fetcher(url, init)));
  ok('S5: with one tile missing, no half-grey map is made (it is tried again later)', !gap.png && gap.error === 'tiles_503', JSON.stringify(gap.error || Object.keys(gap)));
}

// ═══ kept: drawn once per address, in Files, and the draft reads it ═══
if (!PM) ok('lib/place_map.ts keeps the map', false, 'not there');
else {
  const SITE = 'abab1111-2222-4333-8444-555566667777';
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.includes('/upload/sign/') && (init.method || 'GET').toUpperCase() === 'POST') return new Response(JSON.stringify({ url: '/object/upload/sign/x?token=t' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname.startsWith('/storage/v1/object/upload/sign/')) return new Response('{}', { status: 200 });
    return inner(url, init);
  };
  const tile = await encodePng(256, 256, new Uint8Array(256 * 256 * 4).fill(230));
  let lookups = 0, tilesDown = false;
  const fetcher = async (url) => { const u = String(url); if (u.startsWith(CENSUS)) { lookups++; return found(34.18, -118.31, u); } return tilesDown ? new Response('', { status: 503 }) : new Response(tile, { status: 200 }); };
  const loc = { site_id: SITE, address_line1: '123 Olive Ave', city: 'Burbank', region: 'CA', postal_code: '91502', created_at: '2026-01-01T00:00:00Z' };
  db.reset({ presence_locations: [loc], presence_media: [], presence_sales_templates: [], presence_sites: [{ id: SITE, client_id: 'c1', template_slug: 'aurora', template_version: '1.0.0' }] });
  const now = Date.parse('2026-12-13T20:00:00Z');
  const r1 = await PM.ensurePlaceMap(SITE, now, fetcher);
  const note = () => { const row = (db.tables.presence_sales_templates || []).find((x) => x.name === RESERVED_NAMES.placeMap && !x.deleted_at); try { return row ? JSON.parse(row.body) : null; } catch { return null; } };
  const media = (db.tables.presence_media || []).filter((m) => m.collection === 'map');
  ok('the map is drawn once and kept in Files', r1 === 'drawn' && media.length === 1 && note()?.media_id === media[0].id && /123 Olive Ave/.test(note()?.address || ''), JSON.stringify({ r1, media: media.length, note: note() }));
  ok('…the next preview draws nothing again', (await PM.ensurePlaceMap(SITE, now + 60_000, fetcher)) === 'kept' && lookups === 1);
  ok('the draft reads it for the address as it is now', !!PM.placeMapFor(note(), loc) && !PM.placeMapFor(note(), { ...loc, address_line1: '9 Elm St' }));
  db.tables.presence_locations[0] = { ...loc, address_line1: '9 Elm St' };
  tilesDown = true;
  ok('a new address draws a new map; one that fails is noted', (await PM.ensurePlaceMap(SITE, now + 120_000, fetcher)) === 'failed' && !!note()?.failed_at);
  tilesDown = false;
  ok('…and is tried again an hour later, not before (the map’s own pictures were refused, which says nothing of the address)', note()?.reason === 'tiles_503' && (await PM.ensurePlaceMap(SITE, now + 60 * 60_000, fetcher)) === 'kept' && (await PM.ensurePlaceMap(SITE, now + 62 * 60_000, fetcher)) === 'drawn');
  // the owner deleted the map in Files: that address isn't drawn again
  for (const m of db.tables.presence_media) m.deleted_at = '2026-12-14T00:00:00Z';
  db.tables.presence_sales_templates.forEach((r) => { if (r.name === RESERVED_NAMES.placeMap) r.body = JSON.stringify({ address: '9 Elm St, Burbank, CA 91502' }); });
  ok('a map the owner deleted is not drawn again', (await PM.ensurePlaceMap(SITE, now + 50 * 3600_000, fetcher)) === 'kept');
  db.tables.presence_locations[0] = { ...loc, goes_to_customers: true };
  ok('a business that goes to its customers gets no map', (await PM.ensurePlaceMap(SITE, now + 80 * 3600_000, fetcher)) === 'skipped');
  // PR 703 review S6, S3: a failed read of the note, or the hour's draws used up, draws nothing
  db.tables.presence_locations[0] = { ...loc, address_line1: '77 Pine St' };
  const keep2 = globalThis.fetch, before = lookups;
  globalThis.fetch = async (url, init = {}) => (String(url).includes('presence_sales_templates') && (init.method || 'GET') === 'GET' ? new Response('{"message":"timeout"}', { status: 500 }) : keep2(url, init));
  const r6 = await PM.ensurePlaceMap(SITE, now + 90 * 3600_000, fetcher);
  globalThis.fetch = async (url, init = {}) => (new URL(String(url)).pathname === '/rest/v1/rpc/rate_hit' ? new Response('false', { status: 200, headers: { 'Content-Type': 'application/json' } }) : keep2(url, init));
  const r3 = await PM.ensurePlaceMap(SITE, now + 91 * 3600_000, fetcher);
  globalThis.fetch = keep2;
  ok('S6: a failed read of the note draws nothing; S3: past the hour’s draws, nothing is looked up', r6 === 'skipped' && r3 === 'skipped' && lookups === before, JSON.stringify({ r6, r3, lookups: lookups - before }));
  globalThis.fetch = inner;
}

const failed = results.filter((r) => !r.p);
console.log(`\n════ MAP SECTION, ITEM 749: ${results.length - failed.length}/${results.length} ${failed.length ? 'FAILED' : 'PASSED'} ════`);
if (failed.length) Deno.exit(1);
