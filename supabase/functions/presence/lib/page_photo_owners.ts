// ── Whose the photos of a saved page or a template are (builder item 1229, Dec 2026) ──
// A saved page and a template bring copies of their photos. Put on the studio's own website, those copies are in its Files
// beside its own, and nothing on them said that a client's website was where they came from: the Email box, the pages made
// for clients, and a proposal's cover took each for the studio's own (lib/file_owners.ts, sales items 391 and 518).
// Whose each one was is written down as the page is saved, and goes on the copy. A page saved before that is looked up as it
// lands. What can't be told gets no line, so the copy is asked about; nothing here ever stops a save or a landing.
//
// ONLY on the studio's own website. On a client's website the owner reads their files' notes, and no client is ever told of
// another. Loaded when a page or a template with photos is saved or added.
import { svc, mustRows } from './db.ts';
import { studioOwnSite } from './studio_home.ts';
import { studioOwnSiteIds } from '../agency/auth.ts';
import { customersOfFiles } from './file_owners.ts';
import type { LayoutMedia } from './site_layout.ts';
import { UUID_RE } from './uuid.ts';

/** The studio asking: who it is, and its own website when that is on record. */
export interface Studio { agency_id: string; home_site_id?: string | null }
const low = (v: unknown) => String(v ?? '').trim().toLowerCase();
const uuids = (xs: unknown[]) => [...new Set(xs.map(low).filter((x) => UUID_RE.test(x)))];

/** The studio's own website, by the rule Home goes by (agency/routes.ts ownSiteOf); '' when it can't be told for certain. */
async function homeOf(studio: Studio): Promise<string> {
  if (studio.home_site_id) return low(studio.home_site_id);
  const own = await studioOwnSite(studio.agency_id);
  return own.ok && own.certain && own.site ? low(own.site.id) : '';
}

/** Whose each of these photos is, as customer ids (none: the studio's own), for the ones that can be told. `from`: the
 *  website the page was saved from, for a photo whose own record is gone. */
async function whoseWere(studio: Studio, home: string, photos: LayoutMedia[], from: string): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>(), ids = uuids(photos.map((m) => m.id));
  if (!home || !ids.length) return out;
  const found: Array<{ id: string; site_id: string; metadata?: Record<string, unknown> | null }> = [];
  for (let i = 0; i < ids.length; i += 80) found.push(...mustRows<any>(await svc(`presence_media?id=in.(${ids.slice(i, i + 80).join(',')})&select=id,site_id,metadata`), 'the photos'));
  const row = new Map(found.map((m) => [low(m.id), m])), siteOf = (id: string) => low(row.get(id)?.site_id || from);
  // on the studio's own website: the answer Files itself gives
  const ours = found.filter((m) => low(m.site_id) === home);
  if (ours.length) { const of = await customersOfFiles(home, ours); for (const m of ours) { const who = of(m.id); if (who) out.set(low(m.id), who); } }
  // on another: the customer whose website it is, or nobody's when that one is the studio's own too
  const sites = uuids(ids.map(siteOf)).filter((s) => s !== home), list = sites.join(',');
  if (!sites.length) return out;
  const [links, rows, own] = await Promise.all([
    svc(`presence_service_links?agency_site_id=eq.${home}&customer_site_id=in.(${list})&select=customer_site_id,customer_client_id`).then((r) => mustRows<any>(r, 'website links')),
    svc(`presence_sites?id=in.(${[home, ...sites].join(',')})&select=id,client_id`).then((r) => mustRows<any>(r, 'websites')),
    studioOwnSiteIds(studio.agency_id),
  ]);
  const clientOf = (s: string) => low(rows.find((x) => low(x.id) === s)?.client_id), mine = new Set([...own].map(low));
  for (const id of ids) {
    const s = siteOf(id);
    if (!s || s === home) continue;
    if (mine.has(s) || (clientOf(s) && clientOf(s) === clientOf(home))) { out.set(id, []); continue; }
    const who = uuids([...links.filter((l) => low(l.customer_site_id) === s).map((l) => l.customer_client_id), clientOf(s)]);
    if (who.length) out.set(id, who);
  }
  return out;
}
const untold = (what: string) => (e: unknown): Map<string, string[]> => { console.error(`[files] whose photos, ${what}: ${String((e as Error)?.message || e)}`); return new Map(); };

/** The photos of a page or a template being saved from `siteId`, each with whose it is (nothing said when nobody can tell). */
export async function withOwners<M extends LayoutMedia>(studio: Studio, siteId: string, photos: M[]): Promise<M[]> {
  if (!photos.length) return photos;
  const who = await homeOf(studio).then((home) => whoseWere(studio, home, photos, siteId)).catch(untold('saving'));
  return photos.map((m) => (who.has(low(m.id)) ? { ...m, owners: who.get(low(m.id)) } : m));
}

/** What to write on the copy of each photo landing on `siteId`: which file it was made from and whose that was. Nothing
 *  anywhere but on the studio's own website. `from`: the website the page or template was saved from. */
export async function landedNotes(studio: Studio, siteId: string, photos: LayoutMedia[], from: string): Promise<(m: LayoutMedia) => Record<string, unknown>> {
  const nothing = () => ({}), home = photos.length ? await homeOf(studio).catch(() => '') : '';
  if (!home || home !== low(siteId)) return nothing;
  const ask = photos.filter((m) => !Array.isArray(m.owners));   // saved before whose they are was written down
  const found = ask.length ? await whoseWere(studio, home, ask, from).catch(untold('landing')) : new Map<string, string[]>();
  return (m) => {
    const id = low(m.id), who = Array.isArray(m.owners) ? uuids(m.owners) : found.get(id);
    return UUID_RE.test(id) ? { made_from: id, ...(who ? { original_owners: { [id]: who } } : {}) } : {};
  };
}
