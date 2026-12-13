// ── Stand-in pictures (builder list items 331 and 332) ─────────────────────────
// Until the stock library's key is in (item 263), a first draft made in + New site has no
// photo to open with. It gets a stand-in instead: one photo per kind of business, kept in the
// app (thumbs/stand-ins/<family>.jpg; approved Pexels photos, credited in scripts/stand-ins/CREDITS.md), the
// same pictures the template pictures in + New site use. A stand-in is imported into the site's own Files
// like any photo, so it is self-hosted and replaceable in one click, and it says what it is:
// its alt text starts with STAND_IN_ALT, the publish check warns while one is still the
// opening photo, and the Files collection is "stand-in". Pure, apart from the one fetch.
import { FAMILIES, familyOf } from './design_gallery.ts';

/** The words every stand-in carries as its alt text. The publish check looks for them. */
export const STAND_IN_ALT = 'A stand-in picture, to swap for a photo of the business';

/** Builder items 476 and 583: a kind of business can have a photo of its own; every other kind
 *  shares its family's. A law firm is the Editorial design's sample, so its own photo also ends the
 *  twin with Business Classic in + New site. Approved by the studio owner on Dec 6 2026. */
export const KIND_STAND_INS: Readonly<Record<string, string>> = { law: 'law', landscaping: 'lawn' };

/** Every stand-in picture in the app: one per family, then the kinds' own. */
export const STAND_IN_NAMES: readonly string[] = [...FAMILIES, ...Object.values(KIND_STAND_INS)];

/** The stand-in for a kind of business: its own, else its family's. Pure. */
export const standInFor = (industryKey: string | null | undefined): string => KIND_STAND_INS[String(industryKey || '')] || familyOf(industryKey);

/** Where a stand-in lives in the app, by its name (a family, or a kind with its own). */
export const standInPath = (name: string): string => `thumbs/stand-ins/${name}.jpg`;

/** Is this photo a stand-in (by its alt text)? Pure. */
export const isStandIn = (alt: unknown): boolean => String(alt || '').startsWith(STAND_IN_ALT);

/** A stand-in's bytes from the app, or null. A JPEG starts FF D8 FF; anything else (an HTML
 *  404 page) isn't the picture. */
export async function fetchStandIn(name: string, fetcher: typeof fetch = fetch): Promise<Uint8Array | null> {
  const app = (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
  try {
    const r = await fetcher(`${app}/${standInPath(name)}`);
    if (!r.ok) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
  } catch { return null; }
}
