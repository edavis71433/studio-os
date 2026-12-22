// ── Builder item 776: what the AI is shown of a photo, and told about the business ──
// Both the list of photos to describe (routes/photo_words.ts) and the one-photo suggestion in Files
// (routes/assets.ts) use these, so a photo is opened, and a business is named, one way.
import { mustRows, svc } from './db.ts';
import { signThumb } from './media.ts';
import { sniffType } from './media_guard.ts';
import { fetchT } from '../../_shared/fetch_t.ts';
import { kindWords } from './cover_photo.ts';
import { isHealthPractice } from './health_practice.ts';
import { plain } from './not_words.ts';
import type { About } from './photo_words.ts';

const COPY_WIDTH = 512;               // enough to describe a photo by, and few tokens
const COPY_MAX = 2 * 1024 * 1024;     // a small copy is well under this; a bigger answer is not one
const PHOTO_KINDS = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** A small copy of a photo, with nothing of where or when it was taken, as the kind its own bytes say
 *  it is, or null when it won't open. The photo store picks a copy's kind from what the request accepts;
 *  the one-photo suggestion asked for none and called every answer WebP, and the AI turns down a photo
 *  whose kind is not the one it was told. */
export async function smallCopy(photo: { storage_path: string; mime?: string | null }): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const url = await signThumb(photo.storage_path, photo.mime || '', COPY_WIDTH);
  if (!url) return null;
  try {
    const r = await fetchT(url, { headers: { Accept: 'image/webp,image/jpeg;q=0.9,image/png;q=0.9' } });
    if (!r.ok || Number(r.headers.get('content-length') || 0) > COPY_MAX) { await r.body?.cancel(); return null; }
    const bytes = new Uint8Array(await r.arrayBuffer());
    const kind = sniffType(bytes);
    return kind && PHOTO_KINDS.has(kind) && bytes.byteLength <= COPY_MAX ? { bytes, mime: kind } : null;
  } catch { return null; }
}

/** The business a site is for: its name, its town, what kind it is, and whether it is a health
 *  practice. A read that fails is thrown, never taken as "no name": the rules need to know it. */
export async function aboutSite(siteId: string, industryKey: unknown): Promise<About> {
  const [who, where] = await Promise.all([
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).then((r) => mustRows(r, 'the business’s name')),
    svc(`presence_locations?site_id=eq.${siteId}&select=city&order=created_at.asc&limit=1`).then((r) => mustRows(r, 'the business’s town')),
  ]);
  return { name: plain(who[0]?.business_name), town: plain(where[0]?.city), kind: kindWords(industryKey as string | null), health: isHealthPractice(industryKey) };
}
