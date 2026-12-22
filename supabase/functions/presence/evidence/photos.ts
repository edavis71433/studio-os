// ── What a page's photos weigh (builder item 912) ────────────────────────────
// No page sends a photo as it was uploaded: each goes out as copies 400 to 1,600 pixels wide, as AVIF and as WebP
// (lib/photo_files.ts). So a photo is heavy by the copy a visitor's browser takes, never by its upload, and only where a
// page shows it. The pages name the copies (/img/<key>-<width>…), and the host's list of the live site's files says what
// each one weighs (lib/netlify.ts siteFileSizes). Pure.
import { variantPath } from '../lib/serializer.ts';

/** A copy over this is heavy on a phone. */
export const HEAVY_KB = 600;

/** A page that names a photo, with the copies its body shows: none when only the page's head or a script names it (the
 *  site's own icon, the picture for sharing). */
export interface PhotoPlace { page: string; files: string[] }

const COPY = /\/img\/([0-9a-f]{8})-\d+(?:\.v\d+)?\.(?:avif|webp)/g;
/** The part of its copies' names that says which photo it is. */
export const photoKey = (storagePath: string): string => variantPath(storagePath, 0).slice(5, 13);

/** Every photo the pages name, by its key, page by page. */
export function photosOnPages(pages: Array<{ path: string; html: string }>): Map<string, PhotoPlace[]> {
  const out = new Map<string, PhotoPlace[]>();
  for (const { path, html } of pages) {
    const here = new Map<string, Set<string>>();
    for (const [, key] of html.matchAll(COPY)) if (!here.has(key)) here.set(key, new Set());
    const body = html.slice(Math.max(0, html.search(/<body[\s>]/i))).replace(/<script[\s\S]*?<\/script>/gi, '');
    for (const [file, key] of body.matchAll(COPY)) here.get(key)?.add(file);
    for (const [key, files] of here) out.set(key, [...(out.get(key) || []), { page: path, files: [...files] }]);
  }
  return out;
}

/** The page where a photo weighs most, and what its copy weighs there: the widest AVIF the live site holds, or the widest
 *  WebP where it holds no AVIF of it (avifToDrop left it out). Null when the host's list has none of its copies. */
export function heaviestCopy(places: PhotoPlace[], sizes: Record<string, number>): { page: string; kb: number } | null {
  let worst: { page: string; kb: number } | null = null;
  for (const { page, files } of places) {
    const weights = (ext: string) => files.filter((f) => f.endsWith(ext) && sizes[f] > 0).map((f) => sizes[f]);
    const avif = weights('.avif');
    const kb = Math.round(Math.max(0, ...(avif.length ? avif : weights('.webp'))) / 1024);
    if (kb > (worst?.kb ?? 0)) worst = { page, kb };
  }
  return worst;
}
