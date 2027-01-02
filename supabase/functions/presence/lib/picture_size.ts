// ── How wide and how tall a picture is, read from its first bytes (builder item 1405) ───────────
// A photo added in the editor comes with its size. One a client sends in the content form, one from an old website
// brought over and one added on a project came with none, so the page didn't know that an upright photo is upright: it
// was drawn two screens tall, and the words under it jumped down when it arrived. The size is read here when the picture
// is stored, and the scheduled check of new files fills it in for the ones already in Files. Nothing is decoded.
import { svc } from './db.ts';
import { BUCKET } from './media_facts.ts';
import { jpegOrientation } from './media_guard.ts';

export type PictureSize = { width: number; height: number };
const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
/** A side longer than any real picture's is a broken file's, and the database has no room for the number. */
const SIDE_MAX = 65_535;
const real = (width: number, height: number): PictureSize | null => (width > 0 && height > 0 && width <= SIDE_MAX && height <= SIDE_MAX ? { width, height } : null);

/** The size a picture is drawn at, from the start of its file, or null when that part doesn't say. A JPEG marked to be
 *  turned on its side gives its size as people see it. Pure. */
export function pictureSize(b: Uint8Array): PictureSize | null {
  if (b.length >= 24 && b[0] === 0x89 && text(b, 1, 3) === 'PNG') {
    const u32 = (i: number) => b[i] * 2 ** 24 + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
    return text(b, 12, 4) === 'IHDR' ? real(u32(16), u32(20)) : null;
  }
  if (b.length >= 30 && text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP') {
    const kind = text(b, 12, 4), u16 = (i: number) => b[i] | (b[i + 1] << 8);
    if (kind === 'VP8X') return real(1 + (u16(24) | (b[26] << 16)), 1 + (u16(27) | (b[29] << 16)));
    if (kind === 'VP8 ') return b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a ? real(u16(26) & 0x3fff, u16(28) & 0x3fff) : null;
    if (kind === 'VP8L') return b[20] === 0x2f ? real(1 + (u16(21) & 0x3fff), 1 + (((b[22] >> 6) | (b[23] << 2) | (b[24] << 10)) & 0x3fff)) : null;
    return null;
  }
  if (!(b.length >= 3 && b[0] === 0xff && b[1] === 0xd8)) return null;
  for (let i = 2; i + 8 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }                                               // filler between segments
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xda || m === 0xd9) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {          // the frame: its height, then its width
      const h = (b[i + 5] << 8) | b[i + 6], w = (b[i + 7] << 8) | b[i + 8];
      return (jpegOrientation(b) ?? 1) >= 5 ? real(h, w) : real(w, h);               // 5 to 8 lie on their side
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

/** Keep the size on the file's row. Only where there is none: a size that came with the photo stays. True when it is kept. */
export async function keepSize(siteId: string, mediaId: string, size: PictureSize | null | undefined): Promise<boolean> {
  return !!size && !!(await svc(`presence_media?id=eq.${mediaId}&site_id=eq.${siteId}&width=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(size) }).catch(() => null))?.ok;
}

/** Part of the scheduled check of new files (lib/upload_check.ts reads which): photos already in Files with no size. One
 *  whose first half a megabyte doesn't say, that storage didn't answer for, or whose size wouldn't save, is looked at again in a month
 *  (check_after: a file already checked doesn't use it for anything else). */
export async function fillPictureSizes(fetchImpl: typeof fetch, nowMs: number, bare: unknown): Promise<number> {
  const url = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, ''), key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  let filled = 0;
  for (const m of bare as Array<{ id: string; site_id: string; storage_path: string }>) {
    let size: PictureSize | null = null;
    try {
      const got = await fetchImpl(`${url}/storage/v1/object/authenticated/${BUCKET}/${m.storage_path.replace(`${BUCKET}/`, '')}`, { headers: { Authorization: `Bearer ${key}`, apikey: key, Range: 'bytes=0-524287' } });
      if (got.ok) size = pictureSize(new Uint8Array(await got.arrayBuffer())); else await got.body?.cancel();
    } catch { /* looked at again later */ }
    if (await keepSize(m.site_id, m.id, size)) filled++;
    else await svc(`presence_media?id=eq.${m.id}&site_id=eq.${m.site_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ check_after: new Date(nowMs + 30 * 86_400_000).toISOString() }) }).catch(() => {});
  }
  return filled;
}
