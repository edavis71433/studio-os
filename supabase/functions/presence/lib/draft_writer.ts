// ── The Draft Writer (reconciliation §3) — the ONE gate into the draft ───────
// Every structured mutation that isn't a client keystroke enters the draft
// here: restore today, AI proposals (M9) and cross-product patches tomorrow.
// First caller: restore-to-draft. Semantics (frozen):
//   • REPLACE, never merge — but the current draft is preserved first as a
//     retained safety snapshot ("we set your work aside, nothing is lost").
//   • Entities in the draft but absent from the applied snapshot are HIDDEN,
//     not deleted (the toggle philosophy, applied to time).
//   • Media references that no longer resolve are dropped, counted, and told.
//   • A restore (opts.settings) also brings back the website's settings: sections,
//     pages, the menu, the header and footer choices (lib/draft_settings.ts).
//   • The client's restore keeps the sections their studio locked (item 155): it is
//     refused, before anything is written, when it would remove or change one.
import { svc, svcPages, mustRows } from './db.ts';
import { publishActorKind } from './actor_kind.ts';
import { serializeDraft, variantPath, readMediaByIds } from './serializer.ts';
import { putBackUsed } from './media_trash.ts';
import type { DraftRows, MediaManifestEntry } from './serializer.ts';
import { draftSettingsOf, insertSnapshot, noDraftSettingsColumn, settingsBack, settingsFromContent } from './draft_settings.ts';
import type { DraftSettings } from './draft_settings.ts';
import { restoreUnderLocks } from './section_lock.ts';
import type { LockedEdit } from './section_lock.ts';
import { writeChangeEvent } from './provenance.ts';
import { canon } from './diff.ts';
import { zoneWords } from './booking_words.ts';
import { normalizeSnapshotContent, snapshotContentUsable } from './render_types.ts';
import type { Snapshot, SnapshotContent } from './render_types.ts';
import type { Principal } from '../../_shared/auth.ts';
import type { SiteRow } from './site.ts';

export interface ApplyResult {
  ok: boolean;
  error?: string;
  applied?: { entities: number; hidden: number; dropped_media: number; details?: string[]; zone?: string };   // details: the Business details it changed, by name (item 673); zone: the time zone that stayed as it is today (item 998)
  locked?: LockedEdit[];   // error 'section_locked': what the client's restore would have done to them
  partial?: boolean;              // builder item 249/254: a write after the safety copy failed, so the draft is part-way
  safety_snapshot_id?: string;    // the copy taken first, to put the draft back from
}

/** Builder item 254: the answer a restore route gives when the Draft Writer says no. Pure.
 *  Before the safety copy nothing is written, so "unchanged" is true. After it, the draft
 *  may hold some of the version and not the rest, and the honest offer is to put the
 *  draft back from that copy (POST /restore-to-draft { snapshot_id }). */
export function restoreFailedBody(res: ApplyResult): { error: string; message: string; safety_snapshot_id?: string; put_back?: string } {
  if (res.error === 'safety_copy_failed') return { error: 'restore_failed', message: 'We couldn’t set your current draft aside as a safety copy, so nothing was changed. Try again in a moment.' };
  if (res.partial) return {
    error: 'restore_partial',
    message: 'That stopped part-way: some of that version is in your draft and some isn’t. “Put my draft back” brings back the copy we set aside first.',
    ...(res.safety_snapshot_id ? { safety_snapshot_id: res.safety_snapshot_id, put_back: 'Put my draft back' } : {}),
  };
  return { error: 'restore_failed', message: 'That didn’t work — your draft is unchanged and nothing was lost.' };
}

interface MediaManifestRow { media_id: string; storage_path: string; variants: Array<{ output_path: string }> }
type KeptSnapshot = { content: unknown; media_manifest?: MediaManifestRow[]; content_contract_version: number; template_slug: string; template_version: string; dev_customization?: { theme_tokens?: Record<string, string>; custom_css?: string; custom_html?: string } | null; draft_settings?: DraftSettings | null };

/** Map a MediaRef (or a share image's path) back to a still-existing media_id via the
 *  snapshot's media manifest (variant paths are deterministic per storage_path; a file
 *  that isn't a photo has its original's path). One that no longer resolves is null,
 *  and its storage path joins `gone`, so a photo used twice is counted once. Pure. */
export function mediaResolver(mediaManifest: MediaManifestRow[], liveMedia: Array<{ id: string; storage_path: string }>, gone: Set<string>) {
  const byVariant = new Map<string, string>(); // output_path -> storage_path
  for (const m of mediaManifest || []) for (const v of m.variants || []) byVariant.set(v.output_path, m.storage_path);
  const liveByPath = new Map(liveMedia.map((m) => [m.storage_path, m.id]));
  return (ref: { variants?: Record<string, string>; original?: string } | string | null | undefined): string | null => {
    const paths = typeof ref === 'string' ? [ref] : [...Object.values(ref?.variants || {}), ...(ref?.original ? [ref.original] : [])];
    if (!paths.length) return null;
    for (const p of paths) {
      const sp = byVariant.get(p) ?? [...liveByPath.keys()].find((k) => variantPath(k, 800) === p || variantPath(k, 400) === p || variantPath(k, 1600) === p);
      if (sp && liveByPath.has(sp)) return liveByPath.get(sp)!;
    }
    gone.add(byVariant.get(paths[0]) ?? paths[0]);
    return null;
  };
}

/** The words a restore adds when photos it would have brought back have left the
 *  library, with a leading space; '' when none did. Pure. */
export function leftOffSentence(n: number, from: string): string {
  return n ? ` ${n} photo${n > 1 ? 's' : ''} from ${from} ${n > 1 ? 'are' : 'is'} no longer in your library and ${n > 1 ? 'were' : 'was'} left off.` : '';
}

// Builder item 673: a restore put the Business details back without a word, and left three of them as
// they were (the kind of business, "We go to our customers", and an address the version didn't have).
// They all go back now, and the answer names the ones that changed.
const DETAIL_NAMES: Array<[string, Array<keyof SnapshotContent['identity']>]> = [
  ['name', ['business_name']], ['tagline', ['tagline']], ['description', ['description']], ['short description', ['short_description']], ['story', ['story']],
  ['phone', ['phone']], ['email', ['email']], ['where you work', ['service_area']], ['emergency line', ['emergency_line']], ['second line at the top of Home', ['opening_more']],
  ['booking link', ['booking_url']], ['booking button', ['booking_label']], ['ordering link', ['ordering_url']], ['social links', ['social']], ['Google listing words', ['seo_title', 'seo_description']],
];
/** The Business details that differ between the draft set aside and the version brought back, as Business details names them. Pure. */
export function detailsChanged(before: SnapshotContent, after: SnapshotContent): string[] {
  const blank = (v: unknown): unknown => (v == null || v === false || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Object.keys(v as object).length) ? '' : v);
  const differ = (a: unknown, b: unknown): boolean => canon(blank(a)) !== canon(blank(b));
  const out: string[] = [], kind = (c: SnapshotContent) => String(c.settings?.industry || 'generic');
  if (after.settings?.industry && kind(before) !== kind(after)) out.push('kind of business');
  for (const [name, keys] of DETAIL_NAMES) if (keys.some((k) => differ(before.identity?.[k], after.identity?.[k]))) out.push(name);
  const a = before.locations?.[0], b = after.locations?.[0];
  const at = (l: unknown) => (l || {}) as Record<string, unknown>;
  const some = (keys: string[]) => keys.some((k) => differ(at(a)[k], at(b)[k]));
  const street = (l: typeof a) => [l?.address_line1, l?.address_line2, l?.city, l?.region, l?.postal_code].some((x) => String(x || '').trim());
  if (some(['goes_to_customers'])) out.push(`“We go to our customers” (${b?.goes_to_customers === true ? 'on' : 'off'})`);
  if (some(['address_line1', 'address_line2', 'city', 'region', 'postal_code'])) out.push(street(b) ? 'address' : 'address (that version had none)');
  if (some(['hours', 'hours_mode', 'holiday_exceptions', 'temporarily_closed', 'temporarily_closed_note'])) out.push('hours');
  if (some(['phone'])) out.push('the address’s own phone');
  if (differ(before.locations?.[1], after.locations?.[1])) out.push('second location');
  return out;
}
/** What a restore says about them, with a leading space; '' when none changed. `zone`: the time zone that stayed. Pure. */
export function detailsSentence(names: string[] | undefined, zone = ''): string {
  const n = names || [], stays = zone ? ` Your time zone stays ${zone}.` : ''; if (!n.length) return stays;
  const shown = n.length > 7 ? [...n.slice(0, 6), `${n.length - 6} more`] : n;
  return ` Business details put back as they were then: ${shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0]}.${stays}`;
}

/** A kept snapshot as a restore reads it, with the settings it kept. A database without
 *  migration 0169 has none to give. Null when it isn't this site's. */
export async function snapshotForRestore(siteId: string, snapshotId: string): Promise<KeptSnapshot | null> {
  const read = (more: string) => svc(`presence_snapshots?id=eq.${snapshotId}&site_id=eq.${siteId}&select=content,media_manifest,content_contract_version,template_slug,template_version,dev_customization${more}&limit=1`);
  let s = await read(',draft_settings');
  if (noDraftSettingsColumn(s)) s = await read('');
  // round eight (Dec 13 review): a read that failed is not "that version is gone"; it stops with "try again"
  return mustRows<KeptSnapshot>(s, 'that version')[0] ?? null;
}

export async function applySnapshotToDraft(
  site: SiteRow,
  snapshot: KeptSnapshot,
  principal: Principal,
  summary: string,
  current?: { snapshot: Snapshot; mediaManifest: MediaManifestEntry[]; draftSettings?: DraftSettings; rows?: DraftRows } | null,   // the draft as the caller already read it
  opts: { settings?: boolean } = {},   // a restore: bring back the sections, pages, menu, header and footer too
): Promise<ApplyResult> {
  // the gate refuses unusable content no matter who calls — REPLACE semantics
  // applied from a degenerate snapshot would blank the draft
  if (!snapshotContentUsable(snapshot.content)) return { ok: false, error: 'unusable_snapshot' };
  const c: SnapshotContent = normalizeSnapshotContent(structuredClone(snapshot.content));
  const actorKind = publishActorKind(principal);   // audit change 2: 'operator' when scoped into a client

  let entities = 0, hidden = 0;
  const gone = new Set<string>();   // storage paths of the photos left off, each once

  // 1. media resolver against current library, and what step 5 writes into the settings:
  // the section order, and on a restore all of the website's own — Home's sections, the
  // pages, the menu, the header and footer, the logo, cover and share image, the
  // announcement. As the snapshot kept them; one from before 0169 rebuilds them from its
  // content. Worked out before anything is written, so a refused restore writes nothing.
  // Item 208: only the photos the version kept, by id (every photo it showed is in its
  // manifest), so a site with more than 1,000 files can't have one called gone. A version
  // with no manifest reads every live file, a page at a time.
  const keptIds = [...new Set((snapshot.media_manifest || []).map((m) => String(m.media_id || '').toLowerCase()).filter((id) => /^[0-9a-f-]{36}$/.test(id)))];
  // Item 218: a photo the version kept that has since gone in the Trash comes back out of it,
  // so the restored draft keeps it instead of leaving it off
  if (keptIds.length) await putBackUsed(site.id, keptIds, principal, 'the version brought back to the draft uses it');
  // Round eight (Dec 13 review, L05 #4): a read that fails stops the restore here, before anything is
  // written (readMediaByIds throws); every page of the library or none, never "these photos are gone"
  let mediaRows: Array<{ id: string; storage_path: string; alt_text?: string | null }>;
  if (keptIds.length) mediaRows = await readMediaByIds(site.id, keptIds, 'id,storage_path,alt_text');
  else {
    const all = await svcPages(`presence_media?site_id=eq.${site.id}&deleted_at=is.null&select=id,storage_path,alt_text`, 'id');
    if (!all || all.truncated) return { ok: false, error: 'media: the library couldn’t be read' };
    mediaRows = all.rows;
  }
  const resolve = mediaResolver(snapshot.media_manifest || [], mediaRows, gone);
  let back: DraftSettings = { category_order: c.settings?.category_order || [] };
  if (opts.settings && snapshot.draft_settings && typeof snapshot.draft_settings === 'object') {
    const live = new Set(mediaRows.map((m) => String(m.id).toLowerCase()));
    const pathOf = new Map((snapshot.media_manifest || []).map((m) => [String(m.media_id).toLowerCase(), m.storage_path]));
    // the photos that version showed and the library no longer holds
    const goneIds = new Set([...pathOf.keys()].filter((id) => !live.has(id)));
    const took = new Set<string>();
    back = settingsBack(snapshot.draft_settings, goneIds, took);
    for (const id of took) gone.add(pathOf.get(id) || id);
  } else if (opts.settings) {
    const altById = new Map(mediaRows.map((m) => [m.id, m.alt_text ?? '']));
    back = settingsFromContent(c.settings, resolve, (id) => altById.get(id));
  }
  // Item 155: the client's restore keeps the sections their studio locked, the rule every
  // save keeps (lib/section_lock.ts). One the version holds as it is now keeps its lock;
  // one it would remove or change refuses the restore here, before the safety copy or
  // anything else is written. The studio and platform staff are never stopped.
  if (opts.settings && actorKind === 'client') {
    const now = await svc(`presence_settings?site_id=eq.${site.id}&select=blocks,pages&limit=1`);
    if (!now.ok) return { ok: false, error: `settings: ${now.status}` };
    const kept = restoreUnderLocks(now.json?.[0] ?? {}, { blocks: back.blocks, pages: back.pages });
    if (kept.edits.length) return { ok: false, error: 'section_locked', locked: kept.edits };
    back = { ...back, blocks: kept.blocks, pages: kept.pages };
  }

  // 2. safety snapshot — the current draft is set aside, never lost. Builder item 254: it
  // used to be best-effort, so "your previous draft was set aside" could be said of a copy
  // that was never kept. Now the restore refuses to start unless the copy saved, and every
  // write after it says which copy to put the draft back from if it fails.
  let safetyId = '', details: string[] = [], zone = '';
  try {
    let cur = current || null;
    if (!cur) {
      const { getTemplate } = await import('./render.ts');
      const t = getTemplate(site.template_slug, site.template_version);
      if (t) cur = await serializeDraft(site.id, t.manifest, { templateSlug: site.template_slug, templateVersion: site.template_version, now: new Date().toISOString() });
    }
    if (cur) {
      const ins = await insertSnapshot({
        site_id: site.id, content: cur.snapshot.content, media_manifest: cur.mediaManifest,
        content_contract_version: cur.snapshot.content_contract_version,
        template_slug: site.template_slug, template_version: site.template_version,
        dev_customization: cur.snapshot.dev_customization ?? null,  // Phase B1: safety snapshot keeps the current dev layer too
        created_by: principal.userId, created_by_kind: actorKind,
      }, cur.draftSettings ?? (cur.rows ? draftSettingsOf(cur.rows.presence_settings?.[0]) : null));   // and the sections, pages and menu as stored
      safetyId = ins.ok ? String(ins.json?.[0]?.id || '') : '';
      if (opts.settings) details = detailsChanged(normalizeSnapshotContent(structuredClone(cur.snapshot.content)), c);
    }
  } catch { safetyId = ''; }
  if (!safetyId) return { ok: false, error: 'safety_copy_failed' };
  // Builder item 914: the kept count of what stands in the way of a publish (lib/unfinished.ts) is of the draft as it was. The
  // database empties it for every line in the history but a restore's (0229), so this does, also when it stops part way
  const recount = () => svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ unfinished_sections: null }) }).catch(() => null);
  // a refusal from here on leaves the draft part-way, and names the copy to put it back from
  const partWay = async (error: string): Promise<ApplyResult> => { await recount(); return { ok: false, error, partial: true, safety_snapshot_id: safetyId }; };

  // 3. identity (singleton upsert)
  const i = c.identity || ({} as SnapshotContent['identity']);
  const identBody: Record<string, unknown> = {
    site_id: site.id, business_name: i.business_name || '', description: i.description || '',
    phone: i.phone || '', email: i.email || '', tagline: i.tagline || '', story: i.story || '',
    service_area: i.service_area || '', booking_url: i.booking_url || '', ordering_url: i.ordering_url || '',
    social: i.social || {}, seo_title: i.seo_title || '', seo_description: i.seo_description || '',
    short_description: i.short_description || '',   // builder list item 127 (0182)
    // Round eight (Dec 13 review, L05 #4): the three the serializer carries since items 469 (0312) and
    // 619 (0400). Left out, a restore kept today's words for them; a version without them clears them.
    emergency_line: i.emergency_line || '', opening_more: i.opening_more || '', booking_label: i.booking_label || '',
  };
  const putIdent = (body: Record<string, unknown>) => svc('presence_identity?on_conflict=site_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body),
  });
  // a database without a newer column answers 400: step down past each, newest first, as before 0182
  const without = (body: Record<string, unknown>, cols: string[]) => Object.fromEntries(Object.entries(body).filter(([k]) => !cols.includes(k)));
  let identRes = await putIdent(identBody);
  for (const cols of [['opening_more', 'booking_label'], ['opening_more', 'booking_label', 'emergency_line'], ['opening_more', 'booking_label', 'emergency_line', 'short_description']]) {
    if (identRes.ok || identRes.status !== 400) break;
    identRes = await putIdent(without(identBody, cols));
  }
  if (!identRes.ok) return partWay(`identity: ${identRes.status}`);
  entities++;

  // 4. location (v1 singleton; unique site_id). Builder item 673: a version that had no address puts
  // back none (today's stayed, without a word). The row is emptied, not deleted, and keeps its time
  // zone, which the calendar reads and no version without an address says.
  const l = c.locations?.[0];
  if (l || opts.settings) {
    // round eight: a read that failed is not "no address yet" (a second row would be tried)
    const locQ = await svc(`presence_locations?site_id=eq.${site.id}&select=id,timezone&limit=1`);
    if (!locQ.ok || !Array.isArray(locQ.json)) return partWay(`location: ${locQ.status}`);
    const existing = locQ.json[0], clock = (z: unknown) => zoneWords(String(z || 'America/Los_Angeles'));
    if (l && existing && clock(existing.timezone) !== clock(l.timezone)) zone = clock(existing.timezone);
    // builder list item 127: the version's second location comes back too, or goes if it had none
    const l2 = c.locations?.[1];
    const fields: Record<string, unknown> = {
      site_id: site.id, address_line1: l?.address_line1 || '', address_line2: l?.address_line2 || '',
      city: l?.city || '', region: l?.region || '', postal_code: l?.postal_code || '',
      ...(l ? { country: l.country || 'US' } : {}),
      // builder item 998: the zone is picked for the business, Bookings with it, so a version brings back none: one from before
      // the pick put it on Pacific time again
      ...(l && !existing ? { timezone: l.timezone || 'America/Los_Angeles' } : {}),
      phone: l?.phone || '', hours: l?.hours || [],
      holiday_exceptions: l?.holiday_exceptions || [], temporarily_closed: !!l?.temporarily_closed,
      temporarily_closed_note: l?.temporarily_closed_note || '',
      goes_to_customers: l?.goes_to_customers === true, hours_mode: l?.hours_mode || '',   // items 334 and 472: kept by every version, and left out here
      second_location: l2 ? { label: l2.label || '', address_line1: l2.address_line1 || '', address_line2: l2.address_line2 || '', city: l2.city || '', region: l2.region || '', postal_code: l2.postal_code || '', phone: l2.phone || '', same_hours: l2.same_hours === true, hours: l2.same_hours === true ? [] : (l2.hours || []) } : null,
    };
    const write = (body: string) => existing
      ? svc(`presence_locations?id=eq.${existing.id}`, { method: 'PATCH', body })
      : svc('presence_locations', { method: 'POST', body });
    if (l || existing) {
      let r = await write(JSON.stringify(fields));
      // a database without a newer column (0441, 0255, 0182) answers 400: step down past each, newest first
      for (const cols of [['hours_mode'], ['hours_mode', 'goes_to_customers'], ['hours_mode', 'goes_to_customers', 'second_location']]) {
        if (r.ok || r.status !== 400) break;
        r = await write(JSON.stringify(without(fields, cols)));
      }
      if (!r.ok) return partWay(`location: ${r.status}`);
      entities++;
    }
  }

  // 5. settings, as step 1 worked them out, and the kind of business the version was drawn for (item
  // 673: it sets the site's words, and stayed today's). Account settings in the same row are left alone.
  const kind = opts.settings && c.settings?.industry ? { industry_key: String(c.settings.industry) } : {};
  const setRes = await svc('presence_settings?on_conflict=site_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ site_id: site.id, ...back, ...kind }),
  });
  if (!setRes.ok) return partWay(`settings: ${setRes.status}`);   // round eight: the section order too, not only a full restore's settings
  if (opts.settings) entities++;

  // 6. collection sync — upsert by original id; hide what the snapshot lacks
  const syncCollection = async (
    table: string, snapIds: Set<string>,
    rows: Array<Record<string, unknown> & { id: string }>,
  ) => {
    for (const row of rows) {
      const r = await svc(`${table}?on_conflict=id`, {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(row),
      });
      if (!r.ok) throw new Error(`${table}: ${r.status} ${r.text?.slice(0, 120)}`);
      entities++;
    }
    // round eight: what is showing has to be read, and the hide has to land; either failing is a part-way stop
    const current = mustRows<{ id: string }>(await svc(`${table}?site_id=eq.${site.id}&deleted_at=is.null&is_visible=is.true&select=id`), `${table}: what is showing`);
    const toHide = current.filter((x) => !snapIds.has(x.id)).map((x) => x.id);
    if (toHide.length) {
      const h = await svc(`${table}?site_id=eq.${site.id}&id=in.(${toHide.join(',')})`, { method: 'PATCH', body: JSON.stringify({ is_visible: false }) });
      if (!h.ok) throw new Error(`${table}: hiding ${h.status}`);
      hidden += toHide.length;
    }
  };

  try {
    await syncCollection('presence_offerings', new Set(c.offerings.map((o) => o.id)),
      c.offerings.map((o, idx) => ({ id: o.id, site_id: site.id, name: o.name, category: o.category, description: o.description || '', price_text: o.price_text || '', media_id: resolve(o.media), is_visible: true, sort_order: o.sort_order ?? idx, deleted_at: null })));
    await syncCollection('presence_testimonials', new Set(c.testimonials.map((t) => t.id)),
      c.testimonials.map((t, idx) => ({ id: t.id, site_id: site.id, quote: t.quote, author: t.author, source: t.source || '', quote_date: t.quote_date || null, is_visible: true, sort_order: t.sort_order ?? idx, deleted_at: null })));
    await syncCollection('presence_faqs', new Set(c.faqs.map((f) => f.id)),
      c.faqs.map((f, idx) => ({ id: f.id, site_id: site.id, question: f.question, answer: f.answer, is_visible: true, sort_order: f.sort_order ?? idx, deleted_at: null })));
  } catch (e) {
    return partWay(String(e).slice(0, 200));
  }

  // 7. posts: snapshot posts return to published; published drafts not in the snapshot step back to draft.
  // Round eight (Dec 13 review, L05 #4): a post that fails to write is a part-way stop, before any newer
  // post is stepped back: skipped, the newer post holding its address went to draft and the Updates
  // page lost both.
  for (const p of c.posts) {
    const r = await svc('presence_posts?on_conflict=id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      // item 40: a version that knew the post's category and author brings them back too
      body: JSON.stringify({ id: p.id, site_id: site.id, title: p.title, slug: p.slug, body_md: p.body_md, excerpt: p.excerpt || '', hero_media_id: resolve(p.hero), status: 'published', published_at: p.published_at, deleted_at: null,
        ...(p.category ? { category: p.category.id } : {}), ...(p.author ? { author: p.author.id } : {}) }),
    });
    if (!r.ok) return partWay(`post “${String(p.title || p.slug).slice(0, 60)}”: ${r.status}`);
    entities++;
  }
  const snapPostIds = new Set(c.posts.map((p) => p.id));
  const pubQ = await svc(`presence_posts?site_id=eq.${site.id}&deleted_at=is.null&status=eq.published&select=id`);
  if (!pubQ.ok || !Array.isArray(pubQ.json)) return partWay(`posts: ${pubQ.status}`);
  const demote = (pubQ.json as Array<{ id: string }>).filter((x) => !snapPostIds.has(x.id)).map((x) => x.id);
  if (demote.length) {
    const d = await svc(`presence_posts?site_id=eq.${site.id}&id=in.(${demote.join(',')})`, { method: 'PATCH', body: JSON.stringify({ status: 'draft' }) });
    if (!d.ok) return partWay(`posts: stepping back ${d.status}`);
    hidden += demote.length;
  }

  // 7b. Phase B1: restore the Developer-Mode layer too, so restore-to-draft brings
  // back the exact customization of that version (or clears it if the version had
  // none) — the draft matches the restored snapshot completely.
  {
    const d = snapshot.dev_customization || null;
    const dw = await svc('presence_dev_customizations?on_conflict=site_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        site_id: site.id,
        theme_tokens: d?.theme_tokens ?? {},
        custom_css: d?.custom_css ?? '',
        custom_html: d?.custom_html ?? '',
        updated_by: principal.userId || 'restore',
        updated_at: new Date().toISOString(),
      }),
    });
    if (!dw.ok) return partWay(`style: ${dw.status}`);   // round eight: checked like every step before it
  }

  await recount();

  // 8. provenance — one event, names only
  await writeChangeEvent({ siteId: site.id, entityType: 'restore', entityId: null, action: 'restore', summary, principal, provenance: 'human' });

  return { ok: true, applied: { entities, hidden, dropped_media: gone.size, details, ...(zone ? { zone } : {}) }, safety_snapshot_id: safetyId };
}
