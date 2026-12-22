// ── Media hardening (Presence CMS Phase 1, M6) ───────────────────────────────
//   deno run --allow-read --allow-env tests/presence/media_hardening_test.mjs
// Pure decision helpers (magic-byte · EXIF strip · quota · GC eligibility) +
// structural wiring checks. No network.
Deno.env.delete('MAX_MEDIA_FILES');
Deno.env.delete('MAX_MEDIA_BYTES');
Deno.env.delete('MEDIA_GC_RETENTION_MS');
Deno.env.delete('MEDIA_GC_ORPHAN_MS');

const G = await import('../../supabase/functions/presence/lib/media_guard.ts');
const { sniffType, magicMatchesMime, stripJpegExif, hasJpegExif, mediaQuota, quotaExceeded, DEFAULT_MAX_MEDIA_FILES, DEFAULT_MAX_MEDIA_BYTES } = G;
const GC = await import('../../supabase/functions/presence/lib/media_gc.ts');
const { agedPast, gcRetentionMs, gcOrphanMs, DEFAULT_GC_RETENTION_MS, DEFAULT_GC_ORPHAN_MS } = GC;

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note ? ' — ' + note : ''}`); };

// ── byte fixtures ──
const JPEG_SIG = [0xff, 0xd8, 0xff];
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP_SIG = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
const PDF_SIG = [0x25, 0x50, 0x44, 0x46, 0x2d];
const u8 = (arr) => new Uint8Array(arr);

// A minimal-but-well-formed JPEG: SOI · APP0(JFIF) · APP1(EXIF, w/ fake GPS) · SOS · scan · EOI
function buildJpegWithExif() {
  const seg = (marker, payload) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
  const app0 = seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]); // "JFIF\0" + fields
  const exifPayload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, /*GPS-ish junk*/ 0x47, 0x50, 0x53, 0x11, 0x22, 0x33, 0x44];
  const app1 = seg(0xe1, exifPayload);
  const sos = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00];
  const scan = [0xaa, 0xbb, 0xcc, 0xdd, 0xee]; // pretend compressed image data
  const eoi = [0xff, 0xd9];
  return u8([0xff, 0xd8, ...app0, ...app1, ...sos, ...scan, ...eoi]);
}

// ── magic-byte: sniff true type from the leading bytes ──
ok('sniff: JPEG signature → image/jpeg', sniffType(u8([...JPEG_SIG, 0xe0, 0])) === 'image/jpeg');
ok('sniff: PNG signature → image/png', sniffType(u8(PNG_SIG)) === 'image/png');
ok('sniff: WebP RIFF/WEBP → image/webp', sniffType(u8(WEBP_SIG)) === 'image/webp');
ok('sniff: %PDF- → application/pdf', sniffType(u8(PDF_SIG)) === 'application/pdf');
ok('sniff: garbage → null (unrecognized rejected)', sniffType(u8([0x00, 0x01, 0x02, 0x03, 0x04, 0x05])) === null);

// ── magic-byte: declared MIME must MATCH the binary (polyglot/mismatch rejected) ──
ok('valid: real JPEG declared image/jpeg → accepted', magicMatchesMime(u8([...JPEG_SIG, 0xe0]), 'image/jpeg') === true);
ok('valid: real PNG declared image/png → accepted', magicMatchesMime(u8(PNG_SIG), 'image/png') === true);
ok('polyglot: PNG bytes declared image/jpeg → REJECTED', magicMatchesMime(u8(PNG_SIG), 'image/jpeg') === false);
ok('polyglot: JPEG bytes declared image/png → REJECTED', magicMatchesMime(u8([...JPEG_SIG, 0]), 'image/png') === false);
ok('malformed: garbage declared image/jpeg → REJECTED', magicMatchesMime(u8([0, 1, 2, 3, 4, 5, 6, 7]), 'image/jpeg') === false);
ok('short: truncated JPEG (2 bytes) declared image/jpeg → REJECTED', magicMatchesMime(u8([0xff, 0xd8]), 'image/jpeg') === false);

// ── EXIF strip (JPEG) ──
{
  const jpeg = buildJpegWithExif();
  ok('exif: fixture starts WITH an APP1/EXIF segment', hasJpegExif(jpeg) === true);
  const stripped = stripJpegExif(jpeg);
  ok('exif: APP1/EXIF removed after strip (GPS + camera metadata gone)', hasJpegExif(stripped) === false);
  ok('exif: strip shrank the file (metadata dropped)', stripped.length < jpeg.length);
  ok('exif: still a valid JPEG signature after strip', magicMatchesMime(stripped, 'image/jpeg') === true);
  // image data preserved: the SOS marker + scan bytes + EOI survive verbatim
  const hasSeq = (hay, needle) => { outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return true; } return false; };
  ok('exif: compressed image data (scan) preserved — never decoded/corrupted', hasSeq(stripped, [0xaa, 0xbb, 0xcc, 0xdd, 0xee]));
  ok('exif: SOS marker preserved', hasSeq(stripped, [0xff, 0xda]));
  ok('exif: the "Exif" APP1 bytes are gone', !hasSeq(stripped, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]));
  // idempotent + safe on non-JPEG
  ok('exif: strip is idempotent (second pass no-ops)', stripJpegExif(stripped).length === stripped.length);
  ok('exif: non-JPEG (PNG) passes through unchanged', (() => { const p = u8(PNG_SIG); return stripJpegExif(p).length === p.length; })());
  ok('exif: a JPEG without APP1 → hasJpegExif false', hasJpegExif(stripped) === false);
}

// ── Builder item 436: a photo of any size goes through ──
// The strip used to build its copy with out.push(...bytes), and spreading a few hundred
// thousand bytes into one call runs out of stack: every stock photo, a new site's first draft
// and a client's photo on the content form crashed above about 110 kB, while these tests used
// a 40-byte picture. So these run real sizes: a 2 MB photo carrying where it was taken, made
// here, and every stand-in picture the first draft imports, then every picture the app serves.
{
  const join = (parts) => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };
  const seg = (marker, payload) => u8([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload]);
  const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
  const be16 = (v) => [(v >> 8) & 0xff, v & 0xff];
  const be32 = (v) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  const contains = (hay, needle) => { outer: for (let i = 0; i + needle.length <= hay.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer; return true; } return false; };
  const sameBytes = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

  // EXIF the way a phone writes it: a big-endian TIFF header, IFD0 pointing at a GPS IFD, and a
  // made-up place, 12°34′56″ N 65°43′21″ W. Then the same place again as XMP, in a second APP1.
  const exifGps = [
    ...ascii('Exif'), 0, 0,
    0x4d, 0x4d, 0x00, 0x2a, ...be32(8), // "MM", 42, IFD0 at 8
    ...be16(1), ...be16(0x8825), ...be16(4), ...be32(1), ...be32(26), ...be32(0), // GPSInfo → the GPS IFD at 26
    ...be16(4),
    ...be16(1), ...be16(2), ...be32(2), ...ascii('N'), 0, 0, 0, // GPSLatitudeRef
    ...be16(2), ...be16(5), ...be32(3), ...be32(80), // GPSLatitude: three rationals at 80
    ...be16(3), ...be16(2), ...be32(2), ...ascii('W'), 0, 0, 0, // GPSLongitudeRef
    ...be16(4), ...be16(5), ...be32(3), ...be32(104), // GPSLongitude at 104
    ...be32(0),
    ...[12, 34, 56, 65, 43, 21].flatMap((v) => [...be32(v), ...be32(1)]),
  ];
  const xmpGps = [...ascii('http://ns.adobe.com/xap/1.0/'), 0, ...ascii('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="12,34.9333N" exif:GPSLongitude="65,43.35W"/></rdf:RDF></x:xmpmeta>')];
  // a colour profile near the 64 kB a segment can hold: a big segment that must stay
  const icc = [...ascii('ICC_PROFILE'), 0, 1, 1, ...Array.from({ length: 60000 }, (_, k) => (k * 7) & 0x7f)];
  // the picture itself: 2 MB of noise, each 0xFF stuffed with a 0x00 and a restart marker
  // every 4 kB, the way an encoder writes the scan
  const scan = new Uint8Array(2 * 1024 * 1024 + 4096);
  let used = 0, seed = 436;
  for (let k = 0; used < 2 * 1024 * 1024; k++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    scan[used++] = seed >>> 24;
    if (scan[used - 1] === 0xff) scan[used++] = 0x00;
    if (k % 4096 === 4095) { scan[used++] = 0xff; scan[used++] = 0xd0 + ((k >> 12) & 7); }
  }
  const frame = [
    seg(0xdb, [0x00, ...Array.from({ length: 64 }, (_, k) => 1 + (k % 50))]), // DQT
    seg(0xc0, [8, ...be16(1500), ...be16(2000), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]), // SOF0: 2000 × 1500
    seg(0xc4, [0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05]), // DHT
    seg(0xdd, be16(4096)), // DRI
    u8([0xff, 0xda, 0x00, 0x0c, 3, 1, 0x00, 2, 0x11, 3, 0x11, 0x00, 0x3f, 0x00]), // SOS
    scan.subarray(0, used),
    u8([0xff, 0xd9]),
  ];
  const app0 = seg(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const photo = join([u8([0xff, 0xd8]), app0, seg(0xe1, exifGps), seg(0xe2, icc), seg(0xe1, xmpGps), ...frame]);
  const photoWithoutPlace = join([u8([0xff, 0xd8]), app0, seg(0xe2, icc), ...frame]);
  const EXIF_HEAD = [...ascii('Exif'), 0, 0, 0x4d, 0x4d, 0x00, 0x2a];

  ok('item 436: the made-up photo is over 2 MB and says where it was taken, in EXIF GPS and in XMP',
    photo.length > 2 * 1024 * 1024 && hasJpegExif(photo) && contains(photo, EXIF_HEAD) && contains(photo, ascii('exif:GPSLatitude')));
  let cleaned = null, crash = '';
  try { cleaned = stripJpegExif(photo); } catch (e) { crash = String(e).slice(0, 160); }
  ok('item 436: a 2 MB photo goes through the strip (it ran out of stack before)', cleaned instanceof Uint8Array, crash);
  ok('item 436: where it was taken is gone: no EXIF, no GPS, no XMP',
    !!cleaned && !hasJpegExif(cleaned) && !contains(cleaned, EXIF_HEAD) && !contains(cleaned, ascii('GPSLatitude')) && !contains(cleaned, ascii('http://ns.adobe.com/xap/1.0/')));
  ok('item 436: everything else is kept byte for byte: the picture, its colour profile, its tables and restart markers',
    !!cleaned && sameBytes(cleaned, photoWithoutPlace), cleaned ? `${cleaned.length} bytes, ${photoWithoutPlace.length} expected` : '');
  ok('item 436: the cleaned photo is still a JPEG, and a second pass changes nothing',
    !!cleaned && magicMatchesMime(cleaned, 'image/jpeg') && sameBytes(stripJpegExif(cleaned), cleaned));

  // Real pictures. What the strip should give, worked out on its own: walk the segments up to
  // the scan and leave out each APP1; everything from the scan on is kept as it is.
  const withoutApp1 = (b) => {
    const parts = [b.subarray(0, 2)];
    let at = 2;
    while (at + 3 < b.length && b[at] === 0xff && b[at + 1] !== 0xda) {
      const m = b[at + 1];
      const end = (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) ? at + 2 : at + 2 + ((b[at + 2] << 8) | b[at + 3]);
      if (m !== 0xe1) parts.push(b.subarray(at, end));
      at = end;
    }
    parts.push(b.subarray(at));
    return join(parts);
  };
  const jpegsUnder = (dir) => {
    const found = [];
    for (const e of [...Deno.readDirSync(new URL(dir, ROOT))].sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory) { for (const p of jpegsUnder(`${dir}${e.name}/`)) found.push(p); } else if (/\.jpe?g$/i.test(e.name)) found.push(`${dir}${e.name}`);
    }
    return found;
  };
  const throughTheStrip = (paths) => {
    const wrong = [];
    let biggest = 0;
    for (const p of paths) {
      const b = Deno.readFileSync(new URL(p, ROOT));
      biggest = Math.max(biggest, b.length);
      let out = null;
      try { out = stripJpegExif(b); } catch (e) { wrong.push(`${p}: ${String(e).slice(0, 60)}`); continue; }
      if (!magicMatchesMime(out, 'image/jpeg') || hasJpegExif(out) || !sameBytes(out, withoutApp1(b))) wrong.push(`${p}: changed`);
    }
    return { wrong, biggest };
  };

  // every stand-in a first draft can import (lib/stand_in.ts): one for each family, and the kinds
  // with a photo of their own (items 476 + 583: a law firm, a landscaper)
  const { STAND_IN_NAMES, standInPath } = await import('../../supabase/functions/presence/lib/stand_in.ts');
  const standIns = jpegsUnder('thumbs/stand-ins/');
  const named = STAND_IN_NAMES.map((n) => standInPath(n));
  ok('item 436: each kind of business has its stand-in, and nothing else is in that folder',
    named.length === 12 && named.every((p) => standIns.includes(p)) && standIns.length === named.length, standIns.join(', '));
  const si = throughTheStrip(standIns);
  ok('item 436: every stand-in picture goes through the strip whole (9 of 10 crashed it before)',
    standIns.length === named.length && si.wrong.length === 0 && si.biggest > 200_000, si.wrong.join('; '));

  // and every other picture the app serves: Playwright shots, Pexels photos, camera photos
  const served = ['thumbs/', 'life/', 'case-studies/'].flatMap(jpegsUnder).filter((p) => !standIns.includes(p));
  const all = throughTheStrip(served);
  ok('item 436: every other picture the app serves goes through the strip, losing only its APP1',
    served.length >= 100 && all.wrong.length === 0, `${served.length} pictures; ${all.wrong.slice(0, 5).join('; ')}`);
}

// ── per-site quota (count + storage) ──
{
  const limits = { maxFiles: 1000, maxBytes: 1000 };
  ok('quota: under both limits → allowed', quotaExceeded(10, 100, 50, limits).exceeded === false);
  ok('quota: at file count → blocked (reason=count)', (() => { const r = quotaExceeded(1000, 0, 1, limits); return r.exceeded && r.reason === 'count'; })());
  ok('quota: would exceed bytes → blocked (reason=bytes)', (() => { const r = quotaExceeded(5, 951, 50, limits); return r.exceeded && r.reason === 'bytes'; })());
  ok('quota: exactly filling bytes → allowed (boundary)', quotaExceeded(5, 900, 100, limits).exceeded === false);
  ok('quota: defaults are 1000 files / 1GB when env unset', mediaQuota().maxFiles === DEFAULT_MAX_MEDIA_FILES && mediaQuota().maxBytes === DEFAULT_MAX_MEDIA_BYTES && DEFAULT_MAX_MEDIA_FILES === 1000 && DEFAULT_MAX_MEDIA_BYTES === 1024 * 1024 * 1024);
  Deno.env.set('MAX_MEDIA_FILES', '25');
  ok('quota: MAX_MEDIA_FILES env overrides the default (configurable)', mediaQuota().maxFiles === 25);
  Deno.env.set('MAX_MEDIA_FILES', '0');
  ok('quota: non-positive env falls back to default', mediaQuota().maxFiles === DEFAULT_MAX_MEDIA_FILES);
  Deno.env.delete('MAX_MEDIA_FILES');
}

// ── GC eligibility (deterministic, fail-safe) ──
{
  const NOW = 1_000_000_000_000;
  const RET = DEFAULT_GC_RETENTION_MS;
  ok('gc: soft-deleted older than retention → eligible', agedPast(new Date(NOW - RET - 1000).toISOString(), NOW, RET) === true);
  ok('gc: soft-deleted within retention → NOT eligible (undo window)', agedPast(new Date(NOW - 1000).toISOString(), NOW, RET) === false);
  ok('gc: null timestamp → NOT eligible (fail-safe keep)', agedPast(null, NOW, RET) === false);
  ok('gc: unparseable timestamp → NOT eligible', agedPast('not-a-date', NOW, RET) === false);
  ok('gc: retention default 7d, orphan default 48h', gcRetentionMs() === DEFAULT_GC_RETENTION_MS && DEFAULT_GC_RETENTION_MS === 7 * 24 * 60 * 60_000 && gcOrphanMs() === DEFAULT_GC_ORPHAN_MS && DEFAULT_GC_ORPHAN_MS === 48 * 60 * 60_000);
}

// ── structural wiring: guards actually applied in the pipeline + GC on the cron ──
{
  const media = read('supabase/functions/presence/lib/media.ts');
  ok('wiring: createUpload enforces the per-site quota BEFORE issuing a URL', /quotaExceeded\(/.test(media) && /mediaQuota\(\)/.test(media) && /quota_exceeded/.test(media));
  // item 144: the database counts and sums (0165 presence_media_usage), still for this one site
  ok('tenant: quota usage query is SITE-scoped (no cross-tenant count)', /rpc\/presence_media_usage', \{ method: 'POST', body: JSON\.stringify\(\{ p_site: siteId \}\) \}/.test(media) && /where m\.site_id = p_site and m\.deleted_at is null/.test(read('supabase/migrations/0165_media_usage.sql')));
  ok('wiring: importImage validates magic bytes (rejects polyglots)', /magicMatchesMime\(bytes, mime\)/.test(media) && /invalid_image/.test(media));
  ok('wiring: importImage strips EXIF from the stored JPEG original', /stripJpegExif\(bytes\)/.test(media));
  // FD-AUD1: delete must refuse while the image is the site's logo/OG/cover or embedded in a block
  // builder item 927: the settings come through readMediaSettings, which every door that asks where a photo is used shares
  ok('delete-guard: deleteMedia checks presence_settings (logo/og/cover/blocks) before deleting', /readMediaSettings\(siteId, 'logo_media_id,og_media_id,cover_media_id,blocks/.test(media) && /presence_settings\?site_id=eq\.\$\{siteId\}&select=\$\{\[cols, \.\.\.late\]/.test(media));
  ok('delete-guard: logo/og/cover/block references block the delete with a named reason', /logo_media_id === mediaId/.test(media) && /your logo/.test(media) && /a section on your website/.test(media));

  const sys = read('supabase/functions/presence/routes/system.ts');
  ok('wiring: media GC runs on the default cron cycle (no owner cron change)', /const media_gc = await step\('media_gc', \(\) => reapMedia\(/.test(sys));
  ok('wiring: media GC also has a dedicated task', /task === 'media_gc'/.test(sys));

  // ONE store / no second pipeline: variants still come from the render transform (EXIF-safe output path)
  const lib = read('supabase/functions/presence/lib/media.ts');
  ok('invariant: publish variants still ride the render transform (orientation-safe, EXIF-free output)', /render\/image\/authenticated/.test(lib));

  // ── The SIGNING contract ("the photos are broken in the preview image") ────
  // A signed transform URL that can't resolve is worse than no URL at all: the
  // page renders an <img> around it and the browser draws a broken-image glyph
  // over a file that is perfectly intact. Two ways we produced exactly that, both
  // pinned here because neither fails at sign time — only when the URL is FETCHED.
  const room = read('supabase/functions/presence/routes/room.ts');
  // These are CODE assertions — the comments in both files necessarily name the
  // bad value in order to explain it, so strip comments before matching.
  const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const libCode = code(lib), roomCode = code(room);
  // 1. The signers don't name a format: it follows the request's Accept header, so
  //    a preview serves what the browser can show. Only the render route in
  //    fetchVariants names one (see the transform contract in lib/media.ts).
  ok('sign: no signed transform names format:\'webp\' — the format follows Accept',
    !/format:\s*'webp'/.test(libCode) && !/format:\s*'webp'/.test(roomCode));
  ok('sign: thumbnails/crops still transform (width + resize + quality), they just don\'t name a format',
    /transform: \{ width, resize: WIDTH_ONLY_RESIZE, quality: 72 \}/.test(lib) && /resize: 'cover', quality/.test(lib));
  // 2. expiresIn belongs in the BODY. media.ts has said so in a comment since
  //    signThumb was written — while previewUrlMap and room.ts passed it in the
  //    query string, so every URL they signed came back null.
  ok('sign: expiresIn is ALWAYS in the body — never a query string (the sign endpoint 400s on it)',
    !/object\/sign\/[^`]*\?expiresIn=/.test(libCode) && !/object\/sign\/[^`]*\?expiresIn=/.test(roomCode));
  ok('sign: every signer names expiresIn in its JSON body', (lib.match(/expiresIn/g) || []).length >= 4);
  // 3. The fallback: the same private object, untransformed, so a transform that
  //    cannot be served still leaves the owner looking at their photo.
  ok('fallback: signOriginal signs the object with NO transform at all',
    /export async function signOriginal\(/.test(lib) && !/signOriginal[\s\S]{0,400}transform:/.test(lib));
  ok('fallback: signDownload is signOriginal + the friendly filename (one signer, no drift)',
    /const url = await signOriginal\(storagePath, 600\)/.test(lib));
  ok('fallback: signOriginalImage refuses a document (nothing for an <img> to fall back TO)',
    /signOriginalImage[\s\S]{0,200}isImageMime\(mime\)/.test(lib));

  const assets = read('supabase/functions/presence/routes/assets.ts');
  ok('wiring: the detail panel ships thumb_fallback beside the transformed thumb',
    /signOriginalImage\(asset\.storage_path/.test(assets) && /thumb_fallback: thumbFallback/.test(assets));
  ok('wiring: the social crops ship ONE fallback_url for all four ratios (a fifth sign, not four more)',
    /fallback_url: fallback/.test(assets) && (assets.match(/signOriginalImage\(/g) || []).length === 2);

  // The page must never leave a broken-image glyph on screen — a preview that
  // cannot load falls back once, then says so in words.
  const files = read('files.html');
  ok('honesty: files.html wires an error path onto every preview img (data-pv), not an inline onerror',
    /function wirePreviews\(/.test(files) && /data-pv\b/.test(files) && !/onerror="/.test(files));
  ok('honesty: a preview tries data-fallback ONCE, then replaces itself with a sentence',
    /data-fallback/.test(files) && /class="pvfail"/.test(files) && /Preview unavailable/.test(files));
  ok('honesty: an <img> that already failed before wiring is caught (complete && !naturalWidth)',
    /im\.complete&&!im\.naturalWidth/.test(files));
  ok('honesty: roster thumbnails (a CSS background — no onerror) fall back to their icon',
    /function wireThumbs\(/.test(files) && /data-thumb=/.test(files) && /data-ic=/.test(files));
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ MEDIA HARDENING (M6): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
