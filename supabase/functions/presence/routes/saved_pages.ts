// ── Add a page: the ready-made pages, and a page saved to the studio (builder list item 216) ──
// GET /pages/ready: every ready-made page by what it is for (lib/page_layouts.ts), with the
//   home layout this business's kind suits best. Asked for when Add a page opens.
// POST /pages/from-saved {saved_id, title, slug}: one of the studio's saved pages
//   (agency/saved_pages.ts) lands on this site as a page of its own. Only the studio can:
//   its members only, its own saved pages only, onto its clients' sites or its own. The
//   photos become this site's own copies, the saved sections it links to this site's own,
//   the old business's name in the words this one's, and the page joins the menu when the
//   site has a menu of its own. On a client's site the copy is recorded, so Publish lists
//   the sections still exactly as copied until they are changed or kept
//   (lib/copied_record.ts). A draft write: the editor sends it in the draft's line and it
//   answers the new version (lib/optimistic_lock.ts DRAFT_WRITE). It writes with the function's own key,
//   after its own checks (a member's seat can't reach it: lib/site_roles.ts lists it as one that checks
//   the caller itself), as Duplicate site and a template's pages do (agency/kit_io.ts).
import { json } from '../../_shared/http.ts';
import { svc, savedAfterAll } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { guardStaleDraft } from '../lib/optimistic_lock.ts';
import { agencySiteIds, studioMember } from '../agency/auth.ts';
import { inBatches, draftWith } from '../agency/kit_io.ts';
import { NOT_SWITCHED_ON, tableMissing } from '../agency/saved_pages.ts';
import { copyObject } from '../lib/media.ts';
import { swapIds, swapName, formsForCopy, printPageSections } from '../lib/site_layout.ts';
import { normalizePayload, landSavedPage, cleanSavedName } from '../lib/saved_pages.ts';
import { addCopiedPage, dropCopiedPage } from '../lib/copied_record.ts';
import { pageWays } from '../lib/copied_words.ts';
import { printOf } from '../lib/kit_setup.ts';
import { readyPagesFor, PAGE_GROUPS } from '../lib/page_layouts.ts';
import { starterKeyFor } from '../lib/starter_layouts.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';

const rows = <T,>(r: { ok?: boolean; json?: unknown }): T[] => (r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);

export async function handleReadyPages(site: SiteRow, cors: Record<string, string>) {
  let industry = 'generic', goesOut = false;
  // builder item 704: a business that goes to its customers gets Book a visit's words for a visit at their place
  const [r, l] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=industry_key&limit=1`).catch(() => null),
    svc(`presence_locations?site_id=eq.${site.id}&select=goes_to_customers&order=created_at.asc&limit=1`).catch(() => null),
  ]);
  if (r?.ok && Array.isArray(r.json) && r.json[0]?.industry_key) industry = String(r.json[0].industry_key);   // else the generic layout leads
  if (l?.ok && Array.isArray(l.json) && l.json[0]?.goes_to_customers === true) goesOut = true;   // else the words for a visit to them
  return json({ data: { groups: PAGE_GROUPS, pages: readyPagesFor({ goesOut }), recommended: starterKeyFor(industry) } }, 200, cors);
}

export async function handlePageFromSaved(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const stale = await guardStaleDraft(req, site, cors);
  if (stale) return stale;
  let b: Record<string, unknown> = {};
  try { const x = await req.json(); if (x && typeof x === 'object') b = x; } catch { /* answered below */ }
  const savedId = String(b.saved_id || '').toLowerCase();
  if (!UUID_RE.test(savedId)) return json({ error: 'bad_request', message: 'Say which saved page to add.' }, 400, cors);
  const member = await studioMember({ jwt: req.headers.get('x-dds-user-jwt') || '', studioWant: principal.studioWant });   // builder 784a
  if (!member) return json({ error: 'forbidden', message: 'Only your studio can add its saved pages.' }, 403, cors);
  // a client's site the studio is working in, or the studio's own (opened as itself, with no seat)
  const ownSite = !principal.scope && !principal.member;
  if (!ownSite && !(await agencySiteIds(member.agency_id, true)).includes(site.id)) {
    return json({ error: 'not_found', message: 'This site isn’t one of your studio’s.' }, 404, cors);
  }
  const q = await svc(`presence_saved_pages?id=eq.${savedId}&agency_id=eq.${member.agency_id}&select=name,payload,created_from_site&limit=1`);
  if (!q.ok) return tableMissing(q) ? json({ ...NOT_SWITCHED_ON, message: 'Saved pages aren’t switched on yet. Nothing was added.' }, 503, cors)
    : json({ error: 'read_failed', message: 'We couldn’t read that saved page just now. Nothing was added.' }, 502, cors);
  const saved = rows<{ name?: string; payload?: unknown; created_from_site?: string | null }>(q)[0];
  if (!saved) return json({ error: 'not_found', message: 'That saved page isn’t one of your studio’s.' }, 404, cors);
  const payload = normalizePayload(saved.payload);
  if (!payload || !payload.blocks.length) return json({ error: 'empty_page', message: 'That saved page has no sections.' }, 422, cors);

  const [cur, identQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=blocks,pages,nav,updated_at&limit=1`),
    svc(`presence_identity?site_id=eq.${site.id}&select=business_name&limit=1`),
  ]);
  // this business's name goes into the words in place of the old one's, so it has to be read too
  if (!cur.ok || !identQ.ok) return json({ error: 'read_failed', message: 'We couldn’t load your pages just now. Nothing was added.' }, 502, cors);
  const settings = (rows<Record<string, unknown>>(cur)[0] || {}) as { blocks?: unknown; pages?: unknown; nav?: unknown };
  const title = cleanSavedName(b.title).slice(0, 60) || cleanSavedName(saved.name).slice(0, 60) || payload.title;
  // nothing is copied for a page that can't land
  const check = landSavedPage(settings, payload, { title, slug: b.slug, map: {}, toName: '' });
  if ('error' in check) return json({ error: check.error, message: check.message }, 422, cors);

  const toName = String(rows<{ business_name?: string }>(identQ)[0]?.business_name || '').trim();
  const label = `your “${cleanSavedName(saved.name) || payload.title}” page`;
  const by = principal.email || principal.userId || null;
  const map: Record<string, string> = {};
  // the photos and files: this site's own copies, never a file shared with the studio's folder
  const notes = await (await import('../lib/page_photo_owners.ts')).landedNotes(member, site.id, payload.media, String(saved.created_from_site || ''));   // builder item 1229: whose each was, on the studio's own website only
  const made = await inBatches(payload.media, 6, async (m) => {
    const path = await copyObject(site.id, m.storage_path, m.mime || 'image/jpeg');
    if (!path) return null;
    const ins = await svc('presence_media', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      site_id: site.id, storage_path: path, alt_text: String(m.alt_text || '').trim().length >= 3 ? m.alt_text : 'Photo', mime: m.mime || '', bytes: m.bytes ?? null,
      width: m.width ?? null, height: m.height ?? null, focal_x: m.focal_x ?? null, focal_y: m.focal_y ?? null,
      metadata: { copied_from: label, ...(m.words ? { words_were: m.words } : {}), ...notes(m) }, asset_status: 'approved',
    }) });
    const id = rows<{ id: string }>(ins)[0]?.id;
    if (!id) return null;
    map[String(m.id).toLowerCase()] = id;
    return id;
  });
  const photos = made.filter((x): x is string => !!x);
  // the saved sections it links to: this site's own
  const libraryMade: string[] = [];
  for (const it of payload.library) {
    const ins = await svc('presence_content_library', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      site_id: site.id, name: String(it.name || 'Saved section').slice(0, 80), kind: 'block', payload: swapName(swapIds(formsForCopy(it.payload), map), payload.from_name, toName), created_by: by,   // item 512: no other business's form alerts
    }) });
    const id = rows<{ id: string }>(ins)[0]?.id;
    if (id) { map[String(it.id).toLowerCase()] = id; libraryMade.push(id); }
  }
  // nothing half-made lingers: on any way out without the page, the copies go back out (builder item 737,
  // review Dec 13, L15 #18: the second landing check answered 422 and left them; the photos' files are
  // removed with their rows by the media clean-up, as a deleted photo's are)
  const cleanUp = async () => {
    if (photos.length) await svc(`presence_media?site_id=eq.${site.id}&id=in.(${photos.join(',')})`, { method: 'PATCH', body: JSON.stringify({ deleted_at: new Date().toISOString() }) }).catch(() => null);
    if (libraryMade.length) await svc(`presence_content_library?site_id=eq.${site.id}&id=in.(${libraryMade.join(',')})`, { method: 'DELETE' }).catch(() => null);
  };
  // The page lands on the pages as they are when it is written: the write names the row's updated_at, and a
  // change in between (an edit in the editor while the photos copied) makes it read again and land once more,
  // so nobody's change is written over with the copy read before (builder item 737, L15 #18).
  // Builder item 1239: a write can have landed though its answer was an error or never came. The page was then added
  // a second time, or its photos were taken out under it. So every try is kept, and looked for before the next one.
  type Row = { blocks?: unknown; pages?: unknown; nav?: unknown; updated_at?: unknown };
  type Landing = Exclude<ReturnType<typeof landSavedPage>, { error: string }>;
  const HERE = `presence_settings?site_id=eq.${site.id}&select=blocks,pages,nav,updated_at&limit=1`;
  const tried: Landing[] = [];
  let land: Landing | null = null, row: Row | null = null, lost: { status?: number } | null = null;   // lost: a try nobody can say of whether it landed
  const isThere = (r: { ok?: boolean; json?: unknown }): boolean => {
    const s = rows<Row>(r)[0], prints = new Set((Array.isArray(s?.pages) ? s.pages : []).map((p) => printOf(p)));
    const mine = s && tried.find((t) => prints.has(printOf(t.page)));
    if (mine) { land = mine; row = s; }
    return !!mine;
  };
  // builder item 1231: on a client's site the page's sections, photos and ways to reach somebody are on the list before the page is written
  const listed: Array<{ was: Awaited<ReturnType<typeof addCopiedPage>>; prints: string[]; ways: string[] }> = [];
  const list = async (l: Landing): Promise<boolean> => {
    if (ownSite) return true;
    try {
      const content = await draftWith(site.id, String(site.template_slug || ''), String(site.template_version || ''), { pages: l.pages, ...(l.nav ? { nav: l.nav } : {}) });
      const prints = printPageSections(content, l.page.slug), ways = pageWays(content, l.page.slug);
      const was = await addCopiedPage(site.id, label, prints, photos, String(by || ''), ways);
      if (was) listed.push({ was, prints, ways });
      return !!was;
    } catch { return false; }
  };
  const giveUp = async (body: { error: string; message: string }, code: number) => {
    await cleanUp();
    if (listed.length) await dropCopiedPage(site.id, listed[0].was!.was, listed.flatMap((x) => x.prints), photos, String(by || ''), listed.flatMap((x) => x.ways)).catch(() => null);
    return json(body, code, cors);
  };
  let setRow: Row | null = rows<Row>(cur)[0] || null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      const again = await svc(HERE).catch(() => null);
      if (!again || !again.ok) break;
      if (isThere(again)) break;
      setRow = rows<Row>(again)[0] || null;
    }
    const next = landSavedPage(setRow || {}, payload, { title, slug: b.slug, map, toName });
    if ('error' in next) return await giveUp({ error: next.error, message: next.message }, 422);
    if (!(await list(next))) return await giveUp({ error: 'write_failed', message: 'We couldn’t save just now, so the page wasn’t added. Try again in a moment.' }, 502);
    tried.push(next);
    const body = { pages: next.pages, ...(next.nav ? { nav: next.nav } : {}) };
    const w = await (setRow && setRow.updated_at
      ? svc(`presence_settings?site_id=eq.${site.id}&updated_at=eq.${encodeURIComponent(String(setRow.updated_at))}&select=site_id,pages,nav`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...body, updated_at: new Date().toISOString() }) })
      : svc(`presence_settings?on_conflict=site_id&select=site_id,pages,nav`, { method: 'POST', headers: { Prefer: setRow ? 'resolution=merge-duplicates,return=representation' : 'return=representation' }, body: JSON.stringify({ site_id: site.id, ...body }) })
    ).catch(() => null);
    if (w?.ok && w.json?.[0]) { land = next; row = w.json[0] as Row; break; }
    if (!w || (!w.ok && w.status !== 409 && lost?.status !== 0)) lost = { status: w?.status || 0 };
    // a refusal other than "changed meanwhile" (no row matched) or "made meanwhile" (409) is not tried again
    if (w && !w.ok && w.status !== 409) break;
  }
  if (!land) {
    const there = lost ? await savedAfterAll(lost, HERE, isThere) : false;
    if (there === null) return json({ error: 'cannot_tell', message: 'We can’t tell whether that page was added. Reload the editor and look at your pages before you add it again.' }, 502, cors);
    if (!there) return await giveUp({ error: 'write_failed', message: 'That didn’t save. Nothing was added.' }, 502);
  }
  const { page, pages: pagesNow, nav: navNow } = land! as Landing, here = row! as Row;
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'create', summary: `Added the “${page.title}” page from the studio’s saved pages`, principal, provenance: 'human', fields: navNow ? ['pages', 'nav'] : ['pages'] });
  return json({ data: {
    slug: page.slug, title: page.title, pages: here.pages ?? pagesNow, nav: here.nav ?? navNow ?? null,
    sections: page.blocks.length, photos: photos.length, photos_failed: payload.media.length - photos.length + (payload.summary.photos_failed || 0), ...(payload.summary.photos_over ? { photos_over: payload.summary.photos_over } : {}), recorded: !ownSite,   // on a client's site Publish lists what is still as copied
  } }, 201, cors);
}
