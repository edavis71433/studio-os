// GET /site — the room's home view. Plain-language summary only: identity,
// location, voice, counts, last published, draft status. No history, snapshots,
// media, or AI (M3 scope). Reads content through siteDb (RLS-scoped for an owner);
// counts + draft status via service role (fast; and draft compares against
// publishes, which clients can't read directly).
import { json } from '../../_shared/http.ts';
import { svc, svcCount, type SiteDb } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import { listTemplates, latestTemplateVersion, getTemplate } from '../lib/render.ts';
import { limitsFor } from '../lib/site_limits.ts';   // builder item 527
import { draftHashForSite } from '../lib/draft_hash.ts';
import { writeChangeEvent, draftChangesOnly } from '../lib/provenance.ts';
import { resolveSiteRoleCached } from '../lib/workspace.ts';
import type { Principal } from '../../_shared/auth.ts';
import { siteLive } from '../lib/site_live.ts';
import { identityRead, EDITOR_IDENTITY_COLS } from './identity.ts';   // builder item 559
import { siteVocab } from '../lib/industry_vocab.ts';

// ── Phase CP-1 (FD-T8): template catalog + switch ───────────────────────────
// Switching NEVER touches content — the same structured facts re-render through
// the new template (the whole point of the architecture). Owner-only; the old
// look remains restorable because every published version pins its template.
export function handleTemplatesList(site: SiteRow, cors: Record<string, string>) {
  return json({ data: { current: { slug: site.template_slug, version: site.template_version }, templates: listTemplates() } }, 200, cors);
}

export async function handlePutTemplate(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const role = await resolveSiteRoleCached(principal, jwt, site.id);
  const isOperator = principal.kind === 'staff' || principal.kind === 'system';
  if (!isOperator && role !== 'business_owner') return json({ error: 'forbidden', message: 'Only the account owner can change the site’s look.' }, 403, cors);
  let b: any = {}; try { b = await req.json(); } catch { /* */ }
  const slug = String(b?.slug || '');
  const version = latestTemplateVersion(slug);
  const t = version ? getTemplate(slug, version) : null;
  if (!t) return json({ error: 'bad_template', message: 'That look isn’t available.' }, 400, cors);
  if (slug === site.template_slug) return json({ data: { ok: true, unchanged: true } }, 200, cors);
  // builder item 963: one design has its menu at /menu/ whatever the kind of business, so a change to it or from it can move that page
  const kind = await svc(`presence_settings?site_id=eq.${site.id}&select=industry_key&limit=1`);
  if (!kind.ok) return json({ error: 'read_failed', message: 'We couldn’t check your kind of business just now. Nothing was changed.' }, 502, cors);
  const offersAt = (design: string) => siteVocab(kind.json?.[0]?.industry_key, design).offeringPath;
  const w = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ template_slug: slug, template_version: version }) });
  if (!w.ok) return json({ error: 'write_failed', message: 'That didn’t save.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Changed the site’s look to ${t.manifest.name}`, principal, provenance: 'human', fields: ['template_slug'] });
  if (offersAt(site.template_slug) !== offersAt(slug)) await (await import('./content.ts')).offeringMoved(site, principal, offersAt(site.template_slug), offersAt(slug));
  return json({ data: { ok: true, slug, version, name: t.manifest.name } }, 200, cors);
}

// Counted by the database under the service role (item 144): fetching the ids to count
// them came back in pages of 1,000 rows, so a long-running site's posts or photos would
// have stopped at 1,000.
// Builder item 744 (review L15 #19g): a count that couldn't be read is null, never 0, so a hiccup
// can't say "0 of 12".
async function count(table: string, siteId: string, extra = ''): Promise<number | null> {
  return await svcCount(`${table}?site_id=eq.${siteId}${extra}`).catch(() => null);
}

// The location row, widest read first. 0441 adds hours_mode (builder item 472: never asked for here
// until Dec 21, so the Hours card's choice never showed), 0255 goes_to_customers (item 334) and 0182
// second_location (item 127); a database without a pack's column answers 400, so the read steps down
// one pack at a time and the editor never goes dark ahead of one. `fields` says which of them the
// database has, so Business details shows the switch and the choice only once they can save.
// (The second location was never in this read before, so the editor opened without it.)
const LOCATION_COLS = 'address_line1,address_line2,city,region,postal_code,country,phone,timezone,hours,holiday_exceptions,temporarily_closed,temporarily_closed_note';
async function locationRead(db: SiteDb, siteId: string): Promise<{ ok: boolean; status: number; json: unknown; fields: string[] }> {
  let last: { ok: boolean; status: number; json?: unknown } = { ok: false, status: 0 };
  for (const fields of [['second_location', 'goes_to_customers', 'hours_mode'], ['second_location', 'goes_to_customers'], ['second_location'], []]) {
    last = await db(`presence_locations?site_id=eq.${siteId}&select=${[LOCATION_COLS, ...fields].join(',')}&limit=1`);
    if (last.ok || last.status !== 400) return { ok: last.ok, status: last.status, json: last.json, fields: last.ok ? fields : [] };
  }
  return { ok: last.ok, status: last.status, json: last.json, fields: [] };
}

export async function handleGetSite(db: SiteDb, site: SiteRow, cors: Record<string, string>) {
  // Everything the home view needs runs in ONE concurrent batch: the three
  // singletons through siteDb (RLS proves an owner's ownership), the five counts,
  // and the two draft-status probes. One round-trip depth, not three.
  const [ident, loc, voice, nOff, nTes, nFaq, nPos, nMed, evR, pubR, draftHash, liveR] = await Promise.all([
    // builder item 559: every Business details field, the story, short description and emergency line too
    identityRead(db, site.id, EDITOR_IDENTITY_COLS),
    locationRead(db, site.id),
    // M9.5G: voice now lives in the Brand Profile (one canonical source);
    // the /site payload keeps its frozen shape via the mapping below
    db(`presence_brand_profile?site_id=eq.${site.id}&select=voice_characteristics,preferred_vocabulary,never_claims&limit=1`),
    count('presence_offerings',    site.id, '&deleted_at=is.null&is_visible=is.true'),
    count('presence_testimonials', site.id, '&deleted_at=is.null&is_visible=is.true'),
    count('presence_faqs',         site.id, '&deleted_at=is.null&is_visible=is.true'),
    count('presence_posts',        site.id, '&deleted_at=is.null&status=eq.published'),
    count('presence_media',        site.id, '&deleted_at=is.null'),
    // draft status: latest change event vs latest live publish (service role —
    // publishes are default-deny to clients).
    svc(`presence_change_events?site_id=eq.${site.id}&${draftChangesOnly()}&select=created_at&order=created_at.desc&limit=1`),   // item 239: not a launch or preview line
    svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=created_at&order=created_at.desc&limit=1`),
    // M3: the canonical draft-version hash (compute-on-read from the ONE serializer).
    // Fail-soft — a serialize hiccup returns null and never blocks the home view.
    draftHashForSite(site).catch(() => null),
    // item 261: the two facts the one "live" rule needs that the site row the request carries doesn't hold
    svc(`presence_sites?id=eq.${site.id}&select=offline_at,uptime_fail_streak&limit=1`).catch(() => ({ json: null as unknown })),
  ]);
  const counts = { offerings: nOff, testimonials: nTes, faqs: nFaq, posts: nPos, media: nMed };
  const lastEvent = Array.isArray(evR.json) && evR.json.length ? evR.json[0].created_at : null;
  const lastLive = Array.isArray(pubR.json) && pubR.json.length ? pubR.json[0].created_at : null;
  const hasUnpublishedChanges = !!lastEvent && (!lastLive || new Date(lastEvent).getTime() > new Date(lastLive).getTime());

  return json({
    data: {
      // Item 63: the page reads the address, the hosting, the publish date and the template
      // name from `site`. Without them a published site read as "Not live yet" and Private,
      // and never offered its live link.
      site: {
        id: site.id, status: site.status, template: `${site.template_slug} ${site.template_version}`, edition: site.edition,
        template_slug: site.template_slug, template_version: site.template_version,
        custom_domain: site.custom_domain, netlify_site_id: site.netlify_site_id, last_published_at: site.last_published_at,
      },
      identity: (Array.isArray(ident.json) && ident.json[0]) || null,
      // builder item 559: the details this read could bring; a box outside it is read-only in the editor
      identity_fields: ident.fields,
      location: (Array.isArray(loc.json) && loc.json[0]) || null,
      // builder list item 334: the location columns this database has beyond the first ones
      location_fields: loc.fields,
      voice: (Array.isArray(voice.json) && voice.json[0])
        ? { tone_notes: voice.json[0].voice_characteristics || '', preferred_vocabulary: voice.json[0].preferred_vocabulary || '', never_claim: voice.json[0].never_claims || '' }
        : null,
      counts,
      // builder item 527: what the site holds of each list, so the editor says the count before the limit
      limits: limitsFor(getTemplate(site.template_slug, site.template_version)?.manifest),
      last_published_at: site.last_published_at,
      // builder list item 261: ONE rule for "is this site live" (lib/site_live.ts siteLive), the
      // same one Sites, Home and Health Center use. The editor's bar, its "See live site" and the
      // blog's Publish menu read `live.is_live`; `live.published` says it has gone live once.
      live: siteLive(site, { id: site.id, ...((Array.isArray((liveR as { json?: unknown }).json) && ((liveR as { json: Array<Record<string, unknown>> }).json[0])) || {}) }),
      has_unpublished_changes: hasUnpublishedChanges,
      // M3: canonical draft fingerprint. Foundation for M8/M9 + unpublished-changes
      // detection + publish summaries — surfaced here, consumed later. Null only if
      // the template is unavailable. Does NOT change has_unpublished_changes above.
      draft_hash: draftHash,
    },
  }, 200, cors);
}
