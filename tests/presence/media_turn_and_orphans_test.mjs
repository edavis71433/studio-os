// ── Round eight (Dec 13 review, L07 #1 and #3): phone photos keep their turn, abandoned uploads go ──
//   deno run --allow-read --allow-env --allow-net tests/presence/media_turn_and_orphans_test.mjs
// L07 #1: to take the location out of a photo, the strip (lib/media_guard.ts stripJpegExif) dropped
// its whole EXIF block, and the "turn me a quarter" mark phone cameras write went with it, so a phone
// photo sent through the content form or brought in from an old site showed on its side. Now the mark
// is written back on its own, in a block holding nothing else.
// L07 #3: the daily look for uploads that never finished (lib/media_gc.ts) read the 100 oldest live
// files of every site and asked storage about each. Real files are the oldest, so the same 100 were
// asked about every day and an abandoned upload behind them was never reached; and it ran only in one
// 15-minute window a day. Now it looks only at files the upload check never found in storage
// (checked_at), every run, so it reaches them and asks storage about nothing else.
// Fake names only; the photos are made up byte by byte.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const u8 = (a) => new Uint8Array(a);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const contains = (hay, needle) => { outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return true; } return false; };
const seg = (marker, payload) => u8([0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload]);

/** A phone photo's EXIF: Orientation, the camera's make and a pointer to where it was taken, in
 *  either byte order. */
function exifPayload(orientation, le) {
  const w16 = (v) => (le ? [v & 0xff, (v >> 8) & 0xff] : [(v >> 8) & 0xff, v & 0xff]);
  const w32 = (v) => (le ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff] : [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  const make = ascii('SamplePhone\0');
  const gpsText = ascii('GPSLatitude 34.18N GPSLongitude 118.31W\0');
  // IFD0 at 8: 3 entries (Make, Orientation, GPS pointer), then the make text, then the "GPS" block
  const ifdLen = 2 + 3 * 12 + 4;
  const makeAt = 8 + ifdLen, gpsAt = makeAt + make.length;
  const tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...w16(42), ...w32(8), ...w16(3),
    ...w16(0x010f), ...w16(2), ...w32(make.length), ...w32(makeAt),
    ...w16(0x0112), ...w16(3), ...w32(1), ...w16(orientation), 0, 0,
    ...w16(0x8825), ...w16(4), ...w32(1), ...w32(gpsAt),
    ...w32(0), ...make, ...gpsText];
  return [...ascii('Exif'), 0, 0, ...tiff];
}
function phonePhoto(orientation, le = false) {
  return join([u8([0xff, 0xd8]), seg(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), seg(0xe1, exifPayload(orientation, le)),
    seg(0xdb, Array.from({ length: 65 }, (_, i) => i & 0xff)), u8([0xff, 0xda, 0x00, 0x08, 1, 1, 0x00, 0x00, 0x3f, 0x00]), u8([0xaa, 0xbb, 0xcc, 0xdd, 0xee]), u8([0xff, 0xd9])]);
}
/** The orientation a JPEG carries, read here on its own (not with the code under test). */
function orientationOf(b) {
  let i = 2;
  while (i + 3 < b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (m === 0xe1 && contains(b.subarray(i + 4, i + 10), ascii('Exif'))) {
      const t = i + 10, le = b[t] === 0x49;
      const r16 = (a) => (le ? b[a] | (b[a + 1] << 8) : (b[a] << 8) | b[a + 1]);
      const r32 = (a) => (le ? (b[a] | (b[a + 1] << 8) | (b[a + 2] << 16) | (b[a + 3] << 24)) >>> 0 : ((b[a] << 24) | (b[a + 1] << 16) | (b[a + 2] << 8) | b[a + 3]) >>> 0);
      const ifd = t + r32(t + 4), n = r16(ifd);
      for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (r16(e) === 0x0112) return r16(e + 8); }
    }
    i += 2 + len;
  }
  return null;
}

// ═══ 1. L07 #1: the turn mark survives the strip, and nothing else does ═══
const G = await import('../../supabase/functions/presence/lib/media_guard.ts');
for (const [o, le, label] of [[6, false, 'turned a quarter, big-endian'], [8, true, 'turned the other way, little-endian'], [3, false, 'upside down']]) {
  const photo = phonePhoto(o, le);
  const out = G.stripJpegExif(photo);
  ok(`a phone photo ${label}: the turn mark is kept (was: dropped with the location, so it showed sideways)`, orientationOf(out) === o, String(orientationOf(out)));
  ok(`…and where it was taken and the camera are gone`, !contains(out, ascii('GPSLatitude')) && !contains(out, ascii('SamplePhone')));
  ok(`…the picture is byte for byte the same, and a second pass changes nothing`, contains(out, [0xaa, 0xbb, 0xcc, 0xdd, 0xee]) && G.magicMatchesMime(out, 'image/jpeg') && JSON.stringify([...G.stripJpegExif(out)]) === JSON.stringify([...out]));
}
{
  const out = G.stripJpegExif(phonePhoto(1));
  ok('a photo stored upright (mark 1): no EXIF at all after the strip, as before', !G.hasJpegExif(out) && !contains(out, ascii('SamplePhone')));
}

// ═══ 2. L07 #3: uploads that never finished are reached ═══
const restore = pinClock('2026-12-13T18:00:00Z');   // well outside 03:00 to 03:15 UTC
const db = installFakePostgrest({});
const pg = globalThis.fetch;
const heads = [];
const ABANDONED = 'aaaaaaaa-0000-4000-8000-000000000001', RECENT = 'aaaaaaaa-0000-4000-8000-000000000002';
globalThis.fetch = (url, init = {}) => {
  const u = new URL(String(url));
  if (u.pathname.startsWith('/storage/v1/object/')) {
    if ((init.method || 'GET').toUpperCase() === 'HEAD') heads.push(u.pathname);
    // only the abandoned upload is missing from storage
    return Promise.resolve(new Response(null, { status: u.pathname.includes(ABANDONED) ? 404 : 200 }));
  }
  return pg(url, init);
};
const { reapMedia } = await import('../../supabase/functions/presence/lib/media_gc.ts');
const SITE = 'bbbbbbbb-0000-4000-8000-000000000001';
const world = () => ({
  presence_media: [
    // 150 real files, uploaded long ago and found in storage by the upload check
    ...Array.from({ length: 150 }, (_, i) => ({ id: `cccccccc-0000-4000-8000-${String(i).padStart(12, '0')}`, site_id: SITE, storage_path: `presence-media/${SITE}/real-${i}.jpg`, deleted_at: null, trashed_at: null, checked_at: '2026-06-01T00:00:00Z', created_at: `2026-05-${String(1 + (i % 28)).padStart(2, '0')}T00:00:00Z` })),
    // an upload whose link was never used, three days ago
    { id: ABANDONED, site_id: SITE, storage_path: `presence-media/${SITE}/${ABANDONED}.jpg`, deleted_at: null, trashed_at: null, checked_at: null, created_at: '2026-12-10T12:00:00Z' },
    // one still within its 48 hours
    { id: RECENT, site_id: SITE, storage_path: `presence-media/${SITE}/${RECENT}.jpg`, deleted_at: null, trashed_at: null, checked_at: null, created_at: '2026-12-13T17:00:00Z' },
  ],
});
{
  db.reset(world()); heads.length = 0;
  const r = await reapMedia(100);
  const left = new Set(db.tables.presence_media.map((m) => m.id));
  ok('an upload that never finished, three days old: removed on an ordinary run (was: only 03:00 to 03:15 UTC, and never reached behind 100 real files)', !left.has(ABANDONED), JSON.stringify(r));
  ok('…one still within its 48 hours stays, and every real file stays', left.has(RECENT) && db.tables.presence_media.length === 151);
  ok('…and storage is asked about it alone, not about the real files (was: the same 100 every day)', heads.length === 1 && heads[0].includes(ABANDONED), `${heads.length} asked`);
}
{
  db.reset(world()); heads.length = 0;
  await reapMedia(100, { orphans: true });
  ok('the same with the look switched on by hand', !db.tables.presence_media.some((m) => m.id === ABANDONED) && heads.length === 1, `${heads.length} asked`);
}
{
  db.reset(world()); heads.length = 0;
  db.failMethod.set('presence_media', 'GET');
  const r = await reapMedia(100).catch((e) => ({ threw: String(e) }));
  db.failMethod.delete('presence_media');
  ok('a read that fails removes nothing and asks storage nothing', db.tables.presence_media.length === 152 && heads.length === 0 && !('threw' in r), JSON.stringify(r));
}
restore();

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
