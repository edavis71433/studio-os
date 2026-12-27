// ── Recently deleted pages, kept 30 days (builder list item 154, Nov 2026 review) ──
// Deleting a page in the editor gave a 20-second Undo and a "Before deleting"
// checkpoint, but restoring a checkpoint or a version never brought the page back:
// the draft writer (lib/draft_writer.ts) rewrote business details, hours and the
// lists, never the pages (since item 187 it brings back pages, sections and the menu
// too, lib/draft_settings.ts). Now every page that leaves a draft, a restore's
// included, is kept exactly as it was stored, for 30 days, by a trigger on
// presence_settings (migration 0154), and Versions lists them here; Put back adds one
// page to the draft as it was and changes nothing else. The live site waits for a
// publish, as with any edit.
//
//   GET  /pages/deleted                → the list, newest first
//   POST /pages/deleted/:id/restore    → put one back (its own address, or the first free "-2")
//
// Builder item 921: the same for a blog post. Remove has only ever marked the row (deleted_at), on
// Services, reviews and questions too, so bringing one back is taking the mark off:
//   GET  /posts/deleted                                       → the posts removed in the last 30 days
//   POST /(offerings|testimonials|faqs|posts)/:id/restore     → one of them back, as it was
import { json } from '../../_shared/http.ts';
import { svc, mustRows, isReadFailed, type SiteDb } from '../lib/db.ts';
import { tableMissing } from '../lib/table_missing.ts';   // builder item 868
import { writeChangeEvent } from '../lib/provenance.ts';
import { putBackUsed } from '../lib/media_trash.ts';
import { guardStaleDraft } from '../lib/optimistic_lock.ts';
import { PAGE_SLUG_RE } from '../lib/page_ops.ts';
import { daysLeft, deletedPagesList, freeSlug, PAGE_KEEP_DAYS } from '../lib/site_trash.ts';
import { SPECS, aNoun, listFull } from './content.ts';
import type { DeletedPageRow } from '../lib/site_trash.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const rowsOf = <T,>(r: { ok?: boolean; json?: unknown }): T[] => (r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);
const since = () => new Date(Date.now() - PAGE_KEEP_DAYS * 86_400_000).toISOString();

/** GET /pages/deleted — the pages deleted in the last 30 days. Before migration
 *  0154 there is no table: the list is empty and says why. */
export async function handleDeletedPages(site: SiteRow, cors: Record<string, string>) {
  const r = await svc(`presence_deleted_pages?site_id=eq.${site.id}&deleted_at=gt.${encodeURIComponent(since())}&select=id,slug,title,page,deleted_at&order=deleted_at.desc&limit=40`);
  if (!r.ok) {
    const missing = tableMissing(r);
    return json({ data: [], ready: !missing, message: missing ? 'Deleted pages are kept once one database step is done.' : 'Deleted pages couldn’t load just now.' }, missing ? 200 : 502, cors);
  }
  return json({ data: deletedPagesList(rowsOf<DeletedPageRow>(r), new Date().toISOString()), ready: true, keep_days: PAGE_KEEP_DAYS }, 200, cors);
}

/** POST /pages/deleted/:id/restore — one page back into the draft, as it was. */
export async function handleDeletedPageRestore(req: Request, db: SiteDb, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad_request', message: 'Which page should come back?' }, 400, cors);
  const stale = await guardStaleDraft(req, site, cors);
  if (stale) return stale;
  const kept = rowsOf<DeletedPageRow>(await svc(`presence_deleted_pages?id=eq.${id}&site_id=eq.${site.id}&deleted_at=gt.${encodeURIComponent(since())}&select=id,slug,title,page,deleted_at&limit=1`))[0];
  const page = kept && kept.page && typeof kept.page === 'object' && !Array.isArray(kept.page) ? kept.page as Record<string, unknown> : null;
  if (!kept || !page) return json({ error: 'not_found', message: 'That page isn’t kept any more.' }, 404, cors);
  const cur = await db(`presence_settings?site_id=eq.${site.id}&select=pages&limit=1`);
  if (!cur.ok) return json({ error: 'read_failed', message: 'We couldn’t load your pages just now.' }, 502, cors);
  const pages: Array<Record<string, unknown>> = Array.isArray(cur.json?.[0]?.pages) ? cur.json[0].pages : [];
  if (pages.length >= 40) return json({ error: 'too_many', message: 'Your site has as many pages as it can hold. Remove one first.' }, 409, cors);
  const want = PAGE_SLUG_RE.test(String(kept.slug)) ? String(kept.slug) : 'page';
  const slug = freeSlug(want, pages.map((p) => String(p?.slug || '')));
  const back = { ...page, slug };
  const w = await db(`presence_settings?on_conflict=site_id&select=site_id,pages`, {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ site_id: site.id, pages: [...pages, back] }),
  });
  if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }, 502, cors);
  // it's back in the draft: off the list (the trigger also clears it when the sections match)
  await svc(`presence_deleted_pages?id=eq.${id}&site_id=eq.${site.id}`, { method: 'DELETE' }).catch(() => null);
  const title = String(page.title || kept.title || slug);
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Put back the page “${title}”${slug !== want ? ` as /${slug}/` : ''}`, principal, provenance: 'human', fields: ['pages'] });
  // item 218: a photo the page shows that has since gone in the Trash comes back out of it with the page
  await putBackUsed(site.id, JSON.stringify(page).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || [], principal, 'a page put back from Versions shows it');
  return json({ data: { slug, title, moved: slug !== want, pages: w.json[0].pages ?? [...pages, back] } }, 200, cors);
}

// ── A blog post, or a row of the other three lists (builder item 921) ─────────
type GonePost = { id: string; title: string | null; status: string; published_at: string | null; deleted_at: string };

/** The posts the live site shows: those in the version published last. Null when that couldn't be read, so nobody is
 *  told a post is or isn't on the site. */
async function livePosts(siteId: string): Promise<Set<string> | null> {
  try {
    const last = mustRows<{ snapshot_id: string }>(await svc(`presence_publishes?site_id=eq.${siteId}&status=eq.live&snapshot_id=not.is.null&select=snapshot_id&order=created_at.desc&limit=1`), 'the last publish')[0];
    if (!last) return new Set();
    const snap = mustRows<{ posts?: Array<{ id?: unknown }> | null }>(await svc(`presence_snapshots?id=eq.${last.snapshot_id}&site_id=eq.${siteId}&select=posts:content->posts&limit=1`), 'the live version')[0];
    return snap ? new Set((snap.posts || []).map((p) => String(p?.id))) : null;
  } catch { return null; }
}

/** GET /posts/deleted: the posts removed in the last 30 days, newest first, each with the days left and whether the live
 *  site still shows it (it does until the next publish). */
export async function handleDeletedPosts(site: SiteRow, cors: Record<string, string>) {
  const r = await svc(`presence_posts?site_id=eq.${site.id}&deleted_at=gt.${encodeURIComponent(since())}&select=id,title,status,published_at,deleted_at&order=deleted_at.desc&limit=100`);
  if (!r.ok || !Array.isArray(r.json)) return json({ error: 'read_failed', message: 'Deleted posts couldn’t load just now.' }, 502, cors);
  const now = new Date().toISOString(), gone = r.json as GonePost[];
  const live = gone.length ? await livePosts(site.id) : new Set<string>();
  return json({
    data: gone.map((p) => ({ id: p.id, title: String(p.title || 'Untitled post').slice(0, 160), status: p.status, published_at: p.published_at, deleted_at: p.deleted_at, days_left: daysLeft(now, p.deleted_at, PAGE_KEEP_DAYS), on_live: live ? live.has(p.id) : null })),
    keep_days: PAGE_KEEP_DAYS,
  }, 200, cors);
}

/** POST /(offerings|testimonials|faqs|posts)/:id/restore: one removed row back in the draft as it was, for the Undo beside
 *  "Removed" and for a post in Versions. The live site waits for a publish, as with any edit. Remove hides a service, a
 *  review or a question as well, so the caller says whether it was shown ({ is_visible }). */
export async function handleItemRestore(req: Request, db: SiteDb, site: SiteRow, principal: Principal, entity: string, id: string, cors: Record<string, string>) {
  const spec = SPECS[entity];
  if (!spec || !/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad_request', message: 'Which one should come back?' }, 400, cors);
  const stale = await guardStaleDraft(req, site, cors);
  if (stale) return stale;
  const asked = await req.json().catch(() => null) as { is_visible?: unknown } | null;
  const one = `${spec.table}?id=eq.${id}&site_id=eq.${site.id}`;
  const unread = () => json({ error: 'read_failed', message: `We couldn’t look for that ${spec.noun} just now, so nothing was changed. Please try again.` }, 502, cors);
  let row: Record<string, unknown> | undefined;
  try { row = mustRows<Record<string, unknown>>(await svc(`${one}&select=${spec.select},deleted_at&limit=1`), `that ${spec.noun}`)[0]; } catch (e) { if (!isReadFailed(e)) throw e; return unread(); }
  const shaped = (r: Record<string, unknown>) => { const { deleted_at: _d, ...rest } = r; return rest; };
  if (!row || (row.deleted_at && !((daysLeft(new Date().toISOString(), String(row.deleted_at), PAGE_KEEP_DAYS) ?? 0) > 0))) return json({ error: 'not_found', message: `That ${spec.noun} isn’t kept any more.` }, 404, cors);
  if (!row.deleted_at) return json({ data: shaped(row) }, 200, cors);   // it is back already: another tab, or a second press

  const patch: Record<string, unknown> = { deleted_at: null };
  if ('is_visible' in spec.fields) {
    patch.is_visible = asked?.is_visible !== false;
    const full = await listFull(site, entity, patch.is_visible === true);   // builder item 527: a list goes over its number by no door
    if (full) return json({ error: 'list_full', message: full }, 422, cors);
  }
  // a post set for a time that has passed since would go straight onto the site: it comes back as a draft
  const late = row.status === 'scheduled' && !(Date.parse(String(row.published_at)) > Date.now());
  if (late) Object.assign(patch, { status: 'draft', published_at: null });
  const w = await db(`${one}&deleted_at=not.is.null&select=${spec.select}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!w.ok) return json({ error: 'write_failed', message: 'That didn’t work — nothing was changed. Please try again.' }, 502, cors);
  const back = w.json?.[0] as Record<string, unknown> | undefined;
  if (!back) return json({ data: { ...shaped(row), ...(patch.is_visible === undefined ? {} : { is_visible: patch.is_visible }) } }, 200, cors);   // two presses at once: the other one did it
  await writeChangeEvent({ siteId: site.id, entityType: spec.entityType, entityId: id, action: 'restore', summary: `Put back ${aNoun(spec.noun)}`, principal, provenance: 'human' });
  // item 218: a photo it shows that has since gone in the Trash comes out of it too
  await putBackUsed(site.id, JSON.stringify([back.hero_media_id, back.media_id, back.body_md]).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || [], principal, `${aNoun(spec.noun)} that was put back shows it`);
  const live = entity === 'posts' && back.status === 'published' ? await livePosts(site.id) : null;
  return json({ data: { ...back, ...(late ? { time_passed: true } : {}), ...(live ? { on_live: live.has(id) } : {}) } }, 200, cors);
}
