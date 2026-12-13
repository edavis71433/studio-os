// ── Media guard (Presence CMS Phase 1, M6) ───────────────────────────────────
// Pure, no-I/O media-hardening decisions: magic-byte signature validation, a
// safe JPEG EXIF/GPS strip, and per-site quota math. The route/lib wire these to
// storage + the DB. Kept pure so the security rules are unit-testable.

// ── magic-byte signatures (validate the BINARY, not the MIME/extension) ──
const SIG: Array<{ mime: string; test: (b: Uint8Array) => boolean }> = [
  { mime: 'image/jpeg', test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', test: (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a },
  { mime: 'image/webp', test: (b) => b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 }, // RIFF....WEBP
  { mime: 'application/pdf', test: (b) => b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d }, // %PDF-
];

/** Detect a file's true type from its leading bytes, or null if unrecognized. Pure. */
export function sniffType(bytes: Uint8Array): string | null {
  for (const s of SIG) if (s.test(bytes)) return s.mime;
  return null;
}

/** True only when the binary signature MATCHES the declared MIME — rejects
 *  malformed files and polyglots (a declared image whose bytes are something
 *  else, or a valid image with a mismatched declared type). Pure. */
export function magicMatchesMime(bytes: Uint8Array, declaredMime: string): boolean {
  const detected = sniffType(bytes);
  return detected !== null && detected === declaredMime;
}

// ── The "turn me" mark (EXIF Orientation, tag 0x0112) — round eight, Dec 13 review L07 #1 ──
// Phone cameras store an upright photo sideways and write a mark saying how to turn it. The strip
// below drops the whole EXIF block for the location in it, and the mark went with it, so nothing
// later could turn the photo: a phone photo from the content form showed on its side. The mark is
// read first and, when it says to turn (2 to 8; 1 is "as stored"), written back on its own in a
// block that holds nothing else: no place, no camera, no date.

/** The Orientation an APP1 EXIF segment's payload holds (1 to 8), or null. `seg` starts at the
 *  segment's length field. Every offset is checked against the segment's own end. Pure. */
function orientationIn(bytes: Uint8Array, segStart: number, segEnd: number): number | null {
  const p = segStart + 2;   // the payload, after the two length bytes
  if (p + 14 > segEnd) return null;
  // "Exif\0\0"
  if (bytes[p] !== 0x45 || bytes[p + 1] !== 0x78 || bytes[p + 2] !== 0x69 || bytes[p + 3] !== 0x66 || bytes[p + 4] !== 0 || bytes[p + 5] !== 0) return null;
  const t = p + 6;   // the TIFF header
  const le = bytes[t] === 0x49 && bytes[t + 1] === 0x49;
  if (!le && !(bytes[t] === 0x4d && bytes[t + 1] === 0x4d)) return null;
  const u16 = (at: number) => (le ? bytes[at] | (bytes[at + 1] << 8) : (bytes[at] << 8) | bytes[at + 1]);
  const u32 = (at: number) => (le ? (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0 : ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0);
  if (u16(t + 2) !== 42) return null;
  const ifd = t + u32(t + 4);
  if (ifd < t + 8 || ifd + 2 > segEnd) return null;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > segEnd) return null;
    if (u16(e) !== 0x0112) continue;
    if (u16(e + 2) !== 3 || u32(e + 4) < 1) return null;   // a SHORT, one value
    const v = u16(e + 8);
    return v >= 1 && v <= 8 ? v : null;
  }
  return null;
}

/** The Orientation mark a JPEG carries (1 to 8), or null when it has none. Pure. */
export function jpegOrientation(bytes: Uint8Array): number | null {
  if (!(bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8)) return null;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { i += 2; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2 || i + 2 + len > bytes.length) return null;
    if (marker === 0xe1) { const o = orientationIn(bytes, i + 2, i + 2 + len); if (o !== null) return o; }
    i += 2 + len;
  }
  return null;
}

/** An APP1 segment holding only an Orientation mark: "Exif\0\0", a big-endian TIFF header and one
 *  IFD with one entry. 36 bytes. Pure. */
export function orientationOnlyApp1(o: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xe1, 0x00, 0x22,                       // APP1, length 34
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,           // "Exif\0\0"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // "MM", 42, IFD0 at 8
    0x00, 0x01,                                   // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, o & 0xff, 0x00, 0x00,   // Orientation, SHORT, 1, the value
    0x00, 0x00, 0x00, 0x00,                       // no next IFD
  ]);
}

// ── EXIF strip (JPEG) — remove the APP1 segment(s) that carry EXIF/GPS/XMP and
//    camera metadata. Structural (segment-level) — it NEVER decodes or touches
//    the compressed image data, so it can't corrupt the picture. Non-JPEG bytes
//    pass through unchanged (PNG/WebP output metadata is already stripped by the
//    publish/preview transform, which is also the orientation-safe path). A photo
//    marked to be turned keeps that mark alone, where its EXIF block was (above). ──
export function stripJpegExif(bytes: Uint8Array): Uint8Array {
  // not a JPEG → nothing to strip here
  if (!(bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8)) return bytes;
  // What to keep, as [start, end) runs of the input (and, at most once, the orientation-only block),
  // joined once at the end with set(). Never spread the bytes into a call (out.push(...part)): that
  // runs out of stack on any photo over about 110 kB, which crashed stock photos, first drafts and
  // the content form (item 436). A run that starts where the last one ended joins it.
  const parts: Array<[number, number] | Uint8Array> = [[0, 2]]; // SOI
  const take = (from: number, to: number) => {
    const last = parts[parts.length - 1];
    if (Array.isArray(last) && last[1] === from) last[1] = to;
    else parts.push([from, to]);
  };
  let turned = false;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) break; // desync → bail safely (keep tail)
    const marker = bytes[i + 1];
    // Start Of Scan (0xDA): compressed image data follows to EOI — copy the rest verbatim.
    if (marker === 0xda) break;
    // standalone markers without a length (RSTn / SOI / EOI / TEM) — copy 2 bytes
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { take(i, i + 2); i += 2; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3]; // segment length includes these 2 bytes
    if (len < 2 || i + 2 + len > bytes.length) break; // malformed → bail safely (keep tail)
    // DROP APP1 (0xE1): EXIF + GPS + XMP live here. Keep every other segment. Round eight (L07 #1):
    // a photo marked to be turned (2 to 8) gets the mark back, alone, where its EXIF block was.
    if (marker === 0xe1) {
      if (!turned) { const o = orientationIn(bytes, i + 2, i + 2 + len); if (o !== null && o !== 1) { parts.push(orientationOnlyApp1(o)); turned = true; } }
    } else take(i, i + 2 + len);
    i += 2 + len;
  }
  take(i, bytes.length); // the tail: the scan to EOI, or everything after a desync
  let size = 0;
  for (const p of parts) size += Array.isArray(p) ? p[1] - p[0] : p.length;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    if (Array.isArray(p)) { out.set(bytes.subarray(p[0], p[1]), at); at += p[1] - p[0]; }
    else { out.set(p, at); at += p.length; }
  }
  return out;
}

/** True if the JPEG still carries an APP1/EXIF segment (used by tests). Pure. */
export function hasJpegExif(bytes: Uint8Array): boolean {
  if (!(bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8)) return false;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return false;
    const marker = bytes[i + 1];
    if (marker === 0xda) return false;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { i += 2; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) return false;
    if (marker === 0xe1) return true;
    i += 2 + len;
  }
  return false;
}

// ── per-site quota (configurable; enforced BEFORE accepting an upload) ──
export const DEFAULT_MAX_MEDIA_FILES = 1000;
export const DEFAULT_MAX_MEDIA_BYTES = 1024 * 1024 * 1024; // 1 GB per site
export function mediaQuota(): { maxFiles: number; maxBytes: number } {
  const f = Number(Deno.env.get('MAX_MEDIA_FILES'));
  const b = Number(Deno.env.get('MAX_MEDIA_BYTES'));
  return {
    maxFiles: Number.isFinite(f) && f > 0 ? f : DEFAULT_MAX_MEDIA_FILES,
    maxBytes: Number.isFinite(b) && b > 0 ? b : DEFAULT_MAX_MEDIA_BYTES,
  };
}
/** Would accepting `addBytes` more push this site over a limit? Pure. */
export function quotaExceeded(currentFiles: number, currentBytes: number, addBytes: number, limits: { maxFiles: number; maxBytes: number }): { exceeded: boolean; reason?: 'count' | 'bytes' } {
  if (currentFiles >= limits.maxFiles) return { exceeded: true, reason: 'count' };
  if (currentBytes + Math.max(0, addBytes) > limits.maxBytes) return { exceeded: true, reason: 'bytes' };
  return { exceeded: false };
}
