// ── A photo to open every new site with (builder list item 454) ────────────────────────────
// A new site arrived with no photo, so the opening picked was not the one delivered: "Words over
// the photo" with an estimate form opened as a plain heading with no photo and no form, and
// nothing said why. Only a first draft fetched a photo, and only when the studio ticked it. Now
// every new site made in + New site gets one cover photo of its kind of business: a stock photo
// when the library answers, else the kind's stand-in picture (lib/stand_in.ts), which the
// publish check asks to be swapped. The site's own photo is never replaced. What arrived is said
// on the "website is ready" card, with a way to choose one when none did.
//
// Never throws: a photo is a nicety, and a site is never undone for want of one.
import { svc } from './db.ts';
import { stockProvider } from './stock/registry.ts';
import { importImage } from './media.ts';
import { writeChangeEvent } from './provenance.ts';
import { BUSINESS_KINDS, familyOf } from './design_gallery.ts';
import { STAND_IN_ALT, fetchStandIn, standInFor } from './stand_in.ts';
import type { Principal } from '../../_shared/auth.ts';

export type CoverOutcome = 'stock' | 'stand_in' | 'none';
export interface CoverAnswer { photo: CoverOutcome; kept: boolean }

/** The kind of business in words ("Hair salon"), from the site's industry key. Pure. */
export function kindWords(industryKey: string | null | undefined): string {
  const k = String(industryKey || '');
  for (const kind of BUSINESS_KINDS) {
    const exact = kind.exact.find((e) => e.key === k);
    if (exact) return exact.key === 'generic' ? 'local business' : exact.label.toLowerCase();
    if (kind.key === k) return kind.key === 'generic' ? 'local business' : kind.label.toLowerCase();
  }
  return 'local business';
}

/** One stock photo for a search, imported into the site's own Files, or null. A landscape one
 *  is picked for an opening when the library has it. */
export async function stockPhoto(siteId: string, query: string, landscape: boolean, alt: string): Promise<string | null> {
  const provider = stockProvider();
  if (!provider.available()) return null;
  try {
    const imgs = await provider.search(query, 1);
    const pick = (landscape ? imgs.find((i) => (i.width || 0) > (i.height || 0)) : null) || imgs[0];
    if (!pick) return null;
    const dl = await provider.download(pick.id);
    if (!dl) return null;
    const res = await importImage(siteId, dl.bytes, dl.mime, (pick.alt || alt).slice(0, 300), {
      width: dl.width, height: dl.height, collection: 'stock',
      metadata: { source: provider.key, source_name: provider.name, stock_id: pick.id, license: provider.license.name, license_url: provider.license.url, ...(pick.credit ? { attribution: pick.credit.slice(0, 120) } : {}) },
    });
    return 'media_id' in res ? String(res.media_id) : null;
  } catch (e) { console.warn('[cover] a stock photo didn’t come through:', String(e).slice(0, 200)); return null; }
}

/** A cover already set says what it is: a stand-in by its Files collection, else a real photo. */
async function keptCover(siteId: string): Promise<CoverAnswer | null> {
  const set = await svc(`presence_settings?site_id=eq.${siteId}&select=cover_media_id&limit=1`).catch(() => null);
  const id = String(((Array.isArray(set?.json) && set!.json[0]) || {}).cover_media_id || '');
  if (!id) return null;
  const m = await svc(`presence_media?id=eq.${id}&site_id=eq.${siteId}&select=collection&limit=1`).catch(() => null);
  const collection = String(((Array.isArray(m?.json) && m!.json[0]) || {}).collection || '');
  return { photo: collection === 'stand-in' ? 'stand_in' : 'stock', kept: true };
}

/** The photo a new site opens with: the one it has, else a stock photo of its kind, else the
 *  kind's stand-in, else none. Writes presence_settings.cover_media_id and says so in the change
 *  list. Never throws. */
export async function ensureCoverPhoto(siteId: string, industryKey: string | null | undefined, principal: Principal): Promise<CoverAnswer> {
  try {
    const kept = await keptCover(siteId);
    if (kept) return kept;
    const kind = kindWords(industryKey);
    const setCover = async (mediaId: string) => {
      const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, cover_media_id: mediaId }) }).catch(() => null);
      if (w?.ok) await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: 'Added a photo to open the home page with', principal, provenance: 'ai_approved', fields: ['cover_media_id'] }).catch(() => {});
      return !!w?.ok;
    };
    const stock = await stockPhoto(siteId, kind, true, kind);
    if (stock && await setCover(stock)) return { photo: 'stock', kept: false };
    const family = familyOf(industryKey), name = standInFor(industryKey);   // a law firm's own, a landscaper's own, else the family's
    const bytes = await fetchStandIn(name);
    if (!bytes) return { photo: 'none', kept: false };
    const res = await importImage(siteId, bytes, 'image/jpeg', STAND_IN_ALT, { width: 1600, height: 1000, collection: 'stand-in', metadata: { stand_in: true, family, ...(name !== family ? { photo: name } : {}) } }).catch(() => null);
    return res && 'media_id' in res && await setCover(String(res.media_id)) ? { photo: 'stand_in', kept: false } : { photo: 'none', kept: false };
  } catch (e) {
    console.warn('[cover] no photo to open with:', String(e).slice(0, 200));
    return { photo: 'none', kept: false };
  }
}
