// ── Builder item 749 (live checks, Dec 21): a map tile with a small palette no longer sinks the whole map ───────────
//   deno run --allow-read --allow-env --allow-net tests/presence/map_tiles_749_test.mjs
// Two real public addresses that OpenStreetMap finds drew no map on the server. The map is put together from up to 12
// tiles, and every tile must read or no map is kept (PR 703 review S5). The tile reader took only 8 bits a pixel, but
// a PNG with a palette of 16 colours or fewer may be written at 4, 2 or 1 bits a pixel, as a quiet tile (a park, open
// water, a big roof) can be: one such tile, and the address had no map, with "tiles" as the reason. It reads them now.
// No fetch leaves this machine: the address lookup and the tiles are stand-ins.
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const M = await import('../../supabase/functions/presence/lib/map_picture.ts');

// ── a small PNG writer, for the stand-in tiles ──
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (kind, data) => { const k = [...kind].map((c) => c.charCodeAt(0)); return [...u32(data.length), ...k, ...data, ...u32(crc32(new Uint8Array([...k, ...data])))]; };
async function deflate(bytes) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); }
/** A w by h PNG with a palette, `depth` bits a pixel; pixel (x, y) takes palette entry index(x, y). Filter 0 on each row. */
async function palettePng(w, h, depth, palette, index) {
  const perByte = 8 / depth, stride = Math.ceil(w / perByte);
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = y * (stride + 1) + 1 + Math.floor(x / perByte), shift = 8 - depth * (1 + (x % perByte));
    raw[at] |= (index(x, y) & ((1 << depth) - 1)) << shift;
  }
  return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...u32(w), ...u32(h), depth, 3, 0, 0, 0]), ...chunk('PLTE', palette.flat()), ...chunk('IDAT', [...await deflate(raw)]), ...chunk('IEND', [])]);
}
/** A w by h grey PNG, `depth` bits a pixel, every pixel `v` (in its own bits). */
async function greyPng(w, h, depth, v) {
  const perByte = 8 / depth, stride = Math.ceil(w / perByte);
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (stride + 1) + 1 + Math.floor(x / perByte)] |= v << (8 - depth * (1 + (x % perByte)));
  return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...u32(w), ...u32(h), depth, 0, 0, 0, 0]), ...chunk('IDAT', [...await deflate(raw)]), ...chunk('IEND', [])]);
}

const PARK = [170, 211, 223], GRASS = [200, 250, 204], ROAD = [255, 255, 255], ROOF = [217, 208, 201];
const px = (img, x, y) => [...img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

// ═══ A. the tile reader ═══
{
  const four = await M.decodePng(await palettePng(256, 256, 4, [PARK, GRASS, ROAD, ROOF], (x, y) => (x < 128 ? (y < 128 ? 0 : 1) : (y < 128 ? 2 : 3))));
  ok('A1: a 4-bit palette tile reads', !!four && four.width === 256 && four.height === 256, JSON.stringify(four && { w: four.width, h: four.height }));
  ok('A2: …each pixel its palette colour, in its place', !!four && JSON.stringify([px(four, 3, 3), px(four, 3, 200), px(four, 200, 3), px(four, 255, 255)]) === JSON.stringify([[...PARK, 255], [...GRASS, 255], [...ROAD, 255], [...ROOF, 255]]));
  const two = await M.decodePng(await palettePng(256, 256, 2, [PARK, ROAD, ROOF], (x) => x % 3));
  ok('A3: a 2-bit palette tile reads, pixel by pixel', !!two && JSON.stringify([px(two, 0, 9), px(two, 1, 9), px(two, 2, 9), px(two, 255, 9)]) === JSON.stringify([[...PARK, 255], [...ROAD, 255], [...ROOF, 255], [...PARK, 255]]));
  const one = await M.decodePng(await palettePng(255, 4, 1, [PARK, ROAD], (x) => (x === 254 ? 1 : 0)));
  ok('A4: a 1-bit palette tile reads, a width that isn’t a whole number of bytes too', !!one && one.width === 255 && JSON.stringify([px(one, 253, 2), px(one, 254, 2)]) === JSON.stringify([[...PARK, 255], [...ROAD, 255]]));
  const grey = await M.decodePng(await greyPng(16, 2, 4, 15));
  ok('A5: a 4-bit grey tile reads at full strength (15 of 15 is white)', !!grey && JSON.stringify(px(grey, 5, 1)) === JSON.stringify([255, 255, 255, 255]));
  const eight = await M.decodePng(await palettePng(8, 2, 8, [PARK, ROAD], (x) => x & 1));
  ok('A6: an 8-bit palette tile reads as before', !!eight && JSON.stringify([px(eight, 0, 0), px(eight, 1, 0)]) === JSON.stringify([[...PARK, 255], [...ROAD, 255]]));
  ok('A7: a broken file still reads as nothing', (await M.decodePng(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]))) === null);
}

// ═══ B. a whole map, with quiet tiles among the busy ones ═══
{
  const busy = await palettePng(256, 256, 8, Array.from({ length: 40 }, (_, i) => [i * 6, 120, 255 - i * 6]), (x, y) => (x + y) % 40);
  const quiet = await palettePng(256, 256, 4, [PARK, GRASS], (x, y) => ((x >> 5) + (y >> 5)) & 1);
  const asked = [];
  const fetcher = async (url) => {
    const u = String(url); asked.push(u);
    if (u.startsWith('https://geocoding.geo.census.gov/')) return new Response(JSON.stringify({ result: { addressMatches: [{ coordinates: { x: -118.2551, y: 34.0505 }, matchedAddress: '12 ELM ST, BURBANK, CA, 91502', addressComponents: { zip: '91502', city: 'BURBANK', state: 'CA', streetName: 'ELM', suffixType: 'ST' } }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
    const m = /\/16\/(\d+)\/(\d+)\.png$/.exec(u);
    if (m) return new Response((+m[1] + +m[2]) % 2 ? quiet : busy, { status: 200, headers: { 'content-type': 'image/png' } });
    return new Response('', { status: 404 });
  };
  const drawn = await M.drawPlaceMap('12 Elm St, Burbank, CA 91502', fetcher, 'US');
  ok('B1: an address whose tiles include quiet ones gets its map', !('error' in drawn) && drawn.png instanceof Uint8Array && drawn.png.length > 1000, JSON.stringify('error' in drawn ? drawn : { bytes: drawn.png.length }));
  ok('B2: …found once, every tile asked for, nothing else', asked.filter((u) => u.includes('geocoding.geo.census.gov')).length === 1 && asked.filter((u) => u.includes('tile.openstreetmap.org')).length >= 6 && asked.every((u) => u.includes('geocoding.geo.census.gov') || u.includes('tile.openstreetmap.org')));
  const back = 'error' in drawn ? null : await M.decodePng(drawn.png);
  ok('B3: the map is a picture of the right size', !!back && back.width === M.MAP_W && back.height === M.MAP_H, JSON.stringify(back && { w: back.width, h: back.height }));
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
if (failed) Deno.exit(1);
