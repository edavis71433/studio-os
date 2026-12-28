// ── Starter kits: the reads and writes (Phase CP-1) ──────────────────────────
// lib/kits.ts decides what a kit carries and what applying it may touch (pure,
// test-locked). These do the I/O, for the kit routes in routes.ts and for
// Duplicate site (agency/sites.ts), so a kit is made and applied one way only.
// Item 145: a site's pages and sections travel too (layoutFromSite and
// applyLayoutTo; lib/site_layout.ts says what they carry). Item 512: and a
// template's set-up, its booking types, follow-ups, review ask, to-do lists,
// checklists and proposal templates (setupFromSite and applySetupTo;
// lib/kit_setup.ts says what travels and what landing may touch). Callers fence
// both sites to the agency first; every read here names its one site.
import { svc, mustRows, ReadFailed } from '../lib/db.ts';
import { buildKitPayload, applyPlan, kitFor, VOICE_LEFT } from '../lib/kits.ts';
import type { KitPayload } from '../lib/kits.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { zoneForBookings } from '../lib/business_zone.ts';   // builder item 998
import type { Principal } from '../../_shared/auth.ts';
import { copyObject } from '../lib/media.ts';
import { serializeDraft } from '../lib/serializer.ts';
import { getTemplate, latestTemplateVersion } from '../lib/render.ts';
import { LAYOUT_COLUMNS, MAX_LAYOUT_MEDIA, menuForCopy, swapIds, swapName, formsForCopy, layoutMediaIds, layoutLinkedIds, layoutCounts, firstPhotos, photosLeft } from '../lib/site_layout.ts';
import type { SiteLayout, LayoutMedia, LayoutLibraryItem, LayoutColumn } from '../lib/site_layout.ts';
import { recordCopied, addCopiedWords } from '../lib/copied_record.ts';
import { wayPrints, servicePrint, questionPrint } from '../lib/copied_words.ts';
import { buildSetup, normalizeSetup, planSetup, mergeSaved, setupBase, formPrints, SETUP_COLUMNS, MAX_SETUP_TYPES, type KitSetup, type FromTemplate, type Waiting } from '../lib/kit_setup.ts';
import { LIST_LIMITS } from '../lib/site_limits.ts';
import { savedTodoLists, MAX_TODO_LISTS } from '../lib/todo_templates.ts';
import { savedTemplates, MAX_SAVED_PROJECT_TEMPLATES } from '../lib/project_templates.ts';
import { readReservedJsonOrThrow, updateReservedJson, writeReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';

type Studio = import('../lib/page_photo_owners.ts').Studio;
const rows = <T,>(r: { ok?: boolean; json?: unknown }): T[] => (r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);
const UUIDISH = /^[0-9a-f-]{36}$/i;
/** id=in.(…) reads, a batch at a time (a long list would outgrow the address) */
export async function readByIds<T>(table: string, siteId: string, ids: string[], select: string, extra = ''): Promise<T[]> {
  const out: T[] = [];
  const clean = ids.filter((x) => UUIDISH.test(x));
  // round eight: a read that failed stops the copy, never a template quietly short of what it names
  for (let i = 0; i < clean.length; i += 80) out.push(...mustRows<T>(await svc(`${table}?site_id=eq.${siteId}&id=in.(${clean.slice(i, i + 80).join(',')})${extra}&select=${select}&limit=200`), table.replace('presence_', '').replace(/_/g, ' ')));
  return out;
}
/** `fn` over `items`, a few at a time */
export async function inBatches<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  return out;
}

/** A site's pages and sections as a layout: the settings columns that carry them
 *  (the menu keeps only links to its own pages), the look and its own CSS, the
 *  saved sections they link to, and the photos and files they use. With
 *  `keepPhotosIn` (a storage folder) the photos are copied there now, so a
 *  template outlives the site it was saved from; otherwise they are read from
 *  the site itself when the layout lands. With `studio`, whose each photo is goes
 *  with it (builder item 1229). */
export async function layoutFromSite(siteId: string, opts: { label?: string; keepPhotosIn?: string; studio?: Studio } = {}): Promise<SiteLayout> {
  const [setQ, devQ, siteQ, identQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=${LAYOUT_COLUMNS.join(',')}&limit=1`),
    svc(`presence_dev_customizations?site_id=eq.${siteId}&select=custom_css&limit=1`),
    svc(`presence_sites?id=eq.${siteId}&select=template_slug&limit=1`),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`),
  ]);
  // round eight (Dec 13 review): a read that failed made a template with no pages, no look or no CSS
  const row = mustRows<Record<string, unknown>>(setQ, 'the pages and sections')[0] || {};
  const [devRows, siteRows, identRows] = [mustRows<{ custom_css?: string }>(devQ, 'the site’s own CSS'), mustRows<{ template_slug?: string }>(siteQ, 'the site’s look'), mustRows<{ business_name?: string }>(identQ, 'the business name')];
  const settings: Partial<Record<LayoutColumn, unknown>> = {};
  // item 512: a form travels without its own alert addresses and thank-you link
  for (const c of LAYOUT_COLUMNS) if (row[c] !== undefined && row[c] !== null) settings[c] = c === 'nav' ? menuForCopy(row[c]) : formsForCopy(row[c]);
  const linked = layoutLinkedIds(settings);
  const library = linked.length ? (await readByIds<LayoutLibraryItem>('presence_content_library', siteId, linked, 'id,name,payload')).map((it) => ({ id: it.id, name: it.name, payload: formsForCopy(it.payload) })) : [];
  const ids = layoutMediaIds(settings, library);
  const first = firstPhotos(ids, ids.length ? await readByIds<LayoutMedia>('presence_media', siteId, ids, 'id,storage_path,mime,alt_text,bytes,width,height,focal_x,focal_y', '&deleted_at=is.null') : []);
  let media = first.media;
  media = await (await import('../routes/photo_words.ts')).withWordsKind(siteId, media, [settings, library]);
  if (opts.studio) media = await (await import('../lib/page_photo_owners.ts')).withOwners(opts.studio, siteId, media);
  if (opts.keepPhotosIn) {
    const kept = await inBatches(media, 6, async (m) => { const p = await copyObject(opts.keepPhotosIn!, m.storage_path, m.mime || 'image/jpeg'); return p ? { ...m, storage_path: p } : null; });
    media = kept.filter((m): m is LayoutMedia => !!m);
  }
  const left = photosLeft(first.over, first.media.length - media.length);   // item 1190: said on the page
  const fromName = String(identRows[0]?.business_name || '').trim();
  return {
    v: 1, from_name: fromName, from_label: String(opts.label || fromName || 'another site').slice(0, 120),
    template_slug: String(siteRows[0]?.template_slug || '') || null,
    settings, custom_css: String(devRows[0]?.custom_css || ''), library, media, ...(Object.keys(left).length ? { left } : {}),
  };
}

/** Land a layout on a NEW site: fill-only-empty, like a kit — a site that already
 *  has pages or sections keeps its own. The photos and files become the site's
 *  own copies (never a file shared with another site, whose clean-up could remove
 *  it), saved sections become its own, the old business's name in the words
 *  becomes this one's, the look is set, and the copy is recorded so publishing
 *  can say what is still exactly as copied (lib/copied_record.ts). With `studio`,
 *  a copy on the studio's own website keeps whose its photo was (builder item
 *  1229); `from` is the website the layout was saved from. */
export async function applyLayoutTo(layout: SiteLayout, siteId: string, principal: Principal, opts: { label?: string; studio?: Studio; from?: string } = {}) {
  const counts = layoutCounts(layout.settings || {});
  if (!counts.sections && !counts.pages) return { applied: false as const, skipped: null };
  const [curQ, identQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=blocks,pages&limit=1`),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`),
  ]);
  // Round eight (Dec 13 review): fill-only-empty needs to know what is there. A read of the site's
  // own pages that failed was taken as "none", and the template's pages were written over them; a
  // read of its name that failed left the old business's name in every copied word.
  if (!curQ.ok || !Array.isArray(curQ.json) || !identQ.ok || !Array.isArray(identQ.json)) {
    return { applied: false as const, skipped: 'pages and sections (we couldn’t check this site’s own just now)' };
  }
  const cur = rows<{ blocks?: unknown[]; pages?: unknown[] }>(curQ)[0];
  if ((Array.isArray(cur?.blocks) && cur!.blocks.length) || (Array.isArray(cur?.pages) && cur!.pages.length)) {
    return { applied: false as const, skipped: 'pages and sections (this site already has its own)' };
  }
  const label = String(opts.label || layout.from_label || 'another site');
  const toName = String(rows<{ business_name?: string }>(identQ)[0]?.business_name || '').trim();
  const by = principal.email || principal.userId || null;
  const map: Record<string, string> = {};
  // the photos and files: the new site's own copies
  const photosIn = (layout.media || []).slice(0, MAX_LAYOUT_MEDIA);
  const notes = opts.studio ? await (await import('../lib/page_photo_owners.ts')).landedNotes(opts.studio, siteId, photosIn, String(opts.from || '')) : () => ({});
  const made = await inBatches(photosIn, 6, async (m) => {
    const path = await copyObject(siteId, m.storage_path, m.mime || 'image/jpeg');
    if (!path) return null;
    const ins = await svc('presence_media', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      site_id: siteId, storage_path: path, alt_text: String(m.alt_text || '').trim().length >= 3 ? m.alt_text : 'Photo', mime: m.mime || '', bytes: m.bytes ?? null,
      width: m.width ?? null, height: m.height ?? null, focal_x: m.focal_x ?? null, focal_y: m.focal_y ?? null,
      metadata: { copied_from: label, ...(m.words ? { words_were: m.words } : {}), ...notes(m) }, asset_status: 'approved',
    }) });
    const id = rows<{ id: string }>(ins)[0]?.id;
    if (!id) return null;
    map[String(m.id).toLowerCase()] = id;
    return id;
  });
  const photos = made.filter((x): x is string => !!x);
  // the saved sections they link to: the new site's own (item 512: a form in one comes
  // without its alert addresses and thank-you link, even from a template saved before)
  for (const it of layout.library || []) {
    const ins = await svc('presence_content_library', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      site_id: siteId, name: String(it.name || 'Saved section').slice(0, 120), kind: 'block', payload: swapName(swapIds(formsForCopy(it.payload), map), layout.from_name, toName), created_by: by,
    }) });
    const id = rows<{ id: string }>(ins)[0]?.id;
    if (id) map[String(it.id).toLowerCase()] = id;
  }
  const patch: Record<string, unknown> = {};
  for (const c of LAYOUT_COLUMNS) if (c in layout.settings) patch[c] = swapName(swapIds(c === 'nav' ? layout.settings[c] : formsForCopy(layout.settings[c]), map), layout.from_name, toName);
  const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, ...patch }) });
  if (!w.ok) {
    // nothing half-made lingers: the copies go back out, the saved sections too (round eight, report L01
    // #14: they stayed, and a second try added a second set)
    if (photos.length) await svc(`presence_media?site_id=eq.${siteId}&id=in.(${photos.join(',')})`, { method: 'PATCH', body: JSON.stringify({ deleted_at: new Date().toISOString() }) }).catch(() => null);
    const madeSections = (layout.library || []).map((it) => map[String(it.id).toLowerCase()]).filter((x): x is string => !!x && UUIDISH.test(x));
    if (madeSections.length) await svc(`presence_content_library?site_id=eq.${siteId}&id=in.(${madeSections.join(',')})`, { method: 'DELETE' }).catch(() => null);
    return { applied: false as const, skipped: 'pages and sections (that didn’t save)' };
  }
  // the look's own CSS, only onto a site that has none
  if (layout.custom_css) {
    // round eight: only when the read said the site has none; a failed read wrote the look's CSS over the site's own
    const devQ = await svc(`presence_dev_customizations?site_id=eq.${siteId}&select=custom_css&limit=1`).catch(notRead);
    const dev = devQ.ok && Array.isArray(devQ.json) ? (devQ.json as Array<{ custom_css?: string }>) : null;
    if (dev && !String(dev[0]?.custom_css || '').trim()) await svc('presence_dev_customizations?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, custom_css: layout.custom_css }) });
  }
  // the look: the layout's template at its latest version, as Styles would set it
  let look: string | null = null;
  const site = rows<{ template_slug?: string; template_version?: string }>(await svc(`presence_sites?id=eq.${siteId}&select=template_slug,template_version&limit=1`))[0] || {};
  let slug = String(site.template_slug || ''), version = String(site.template_version || '');
  const want = layout.template_slug ? latestTemplateVersion(layout.template_slug) : null;
  const tpl = want && layout.template_slug ? getTemplate(layout.template_slug, want) : null;
  if (tpl && layout.template_slug !== slug) {
    const lw = await svc(`presence_sites?id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ template_slug: layout.template_slug, template_version: want }) });
    if (lw.ok) {
      look = tpl.manifest.name; slug = layout.template_slug!; version = want!;
      await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Changed the site’s look to ${tpl.manifest.name}`, principal, provenance: 'human', fields: ['template_slug'] });
    }
  } else if (tpl) look = tpl.manifest.name;
  await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Copied the pages and sections from ${label}`, principal, provenance: 'human', fields: ['blocks', 'pages', 'nav'] });
  // the record: every section as it arrived, and the copies, so publishing can tell what's untouched
  const t = getTemplate(slug, version);
  let recorded = false;
  if (t) {
    try {
      const d = await serializeDraft(siteId, t.manifest, { templateSlug: slug, templateVersion: version, now: new Date().toISOString() });
      recorded = await recordCopied(siteId, label, d.snapshot.content, photos, String(by || ''));
    } catch { recorded = false; }
  }
  // item 512: the forms as they landed, printed, so a later change to a template can tell
  return { applied: true as const, pages: counts.pages, sections: counts.sections, menu: Array.isArray(patch.nav) ? (patch.nav as unknown[]).length : 0, photos: photos.length, photos_failed: (layout.media || []).length - photos.length + (Number(layout.left?.photos_failed) || 0), ...photosLeft(Number(layout.left?.photos_over) || 0, 0), look, recorded, forms: formPrints(patch, toName) };
}

// ── Builder list item 512: the rest of a template's set-up ──────────────────────
const notRead = () => ({ ok: false, json: null as unknown });
// Studio OS's own rows in the sales-templates table (routes/sales.ts lists templates the same way)
const NOT_OWN_ROWS = [...Object.values(RESERVED_NAMES), '__services_catalog__', '__crm_contact_fields__'].map((n) => `&name=neq.${encodeURIComponent(n)}`).join('');
/** A site's set-up for a template (lib/kit_setup.ts buildSetup says what travels). Each
 *  read names this one site, and buildSetup keeps only the columns it names. A read that
 *  fails stops the save (ReadFailed), never a template quietly short of a part; the one
 *  exception is a database without a newer settings column (a 400), whose words travel
 *  as not read. Callers read this before they copy any photo (round eight). */
export async function setupFromSite(siteId: string): Promise<KitSetup> {
  const [typesQ, bookQ, setQ, todo, projects, propQ] = await Promise.all([
    svc(`presence_appointment_types?site_id=eq.${siteId}&deleted_at=is.null&select=name,duration_min,price_cents,description,active,sort_order,deleted_at&order=sort_order.asc,name.asc&limit=${MAX_SETUP_TYPES}`).catch(notRead),
    svc(`presence_booking_settings?site_id=eq.${siteId}&select=enabled,slot_interval_min,buffer_min,lead_time_hours,max_days_ahead,auto_confirm,intro&limit=1`).catch(notRead),
    svc(`presence_settings?site_id=eq.${siteId}&select=${SETUP_COLUMNS.join(',')}&limit=1`).catch(notRead),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.todoLists).catch(() => { throw new ReadFailed('the to-do lists'); }),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.projectTemplates).catch(() => { throw new ReadFailed('the project checklists'); }),
    // the site's proposal templates; Studio OS's own rows share the table under __names__ and never
    // travel (left out here as the templates list leaves them out, and by buildSetup whatever their name)
    svc(`presence_sales_templates?site_id=eq.${siteId}&kind=eq.proposal&deleted_at=is.null${NOT_OWN_ROWS}&select=kind,name,title,body,line_items,deleted_at&order=updated_at.desc&limit=100`).catch(notRead),
  ]);
  // round eight (Dec 13 review): a part that couldn't be read stops the save; it used to travel as "none".
  // The follow-up words keep one exception: a 400 is a database without a newer column yet, and they
  // travel as not read (null), as before.
  if (!setQ.ok && (setQ as { status?: number }).status !== 400) throw new ReadFailed('the follow-up words');
  return buildSetup({
    types: mustRows(typesQ, 'the booking types'), booking: mustRows<Record<string, unknown>>(bookQ, 'how booking works')[0] || null,
    settings: setQ.ok ? (rows<Record<string, unknown>>(setQ)[0] || {}) : null,
    todo_lists: todo, project_templates: projects, proposals: mustRows(propQ, 'the proposal templates'),
  });
}

/** Land a template's set-up on a site (lib/kit_setup.ts planSetup): fill-only-empty, never a
 *  switch turned on, booking left off. Every write is this site's own. Says what landed, what
 *  didn't and why, what waits to be turned on, and the print of each part that landed. */
export async function applySetupTo(raw: KitSetup, siteId: string, principal: Principal, names: { from: string; to: string }, label: string) {
  const setup = normalizeSetup(raw);
  const empty = { applied: null, skipped: [] as string[], waiting: [] as Waiting[], base: {} as Record<string, string>, words: {} as Record<string, string>, ways: [] as string[] };
  if (!setup) return empty;
  const by = String(principal.email || principal.userId || 'studio');
  const undef = Symbol('unread');
  const [typesQ, bookQ, setQ, todo, projects, propQ] = await Promise.all([
    svc(`presence_appointment_types?site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=100`).catch(notRead),
    svc(`presence_booking_settings?site_id=eq.${siteId}&select=enabled&limit=1`).catch(notRead),
    svc(`presence_settings?site_id=eq.${siteId}&select=${SETUP_COLUMNS.join(',')}&limit=1`).catch(notRead),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.todoLists).catch(() => undef),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.projectTemplates).catch(() => undef),
    svc(`presence_sales_templates?site_id=eq.${siteId}&kind=eq.proposal&deleted_at=is.null&select=name&limit=1000`).catch(notRead),
  ]);
  const ok = (q: { ok?: boolean }) => q.ok !== false;
  const book = rows<{ enabled?: boolean }>(bookQ)[0];
  const plan = planSetup(setup, {
    types: ok(typesQ) ? rows(typesQ).length : null,
    booking: ok(bookQ) ? { row: !!book, on: book?.enabled === true } : null,
    settings: ok(setQ) ? (rows<Record<string, unknown>>(setQ)[0] || {}) : null,
    todo_lists: todo === undef ? undefined : todo,
    project_templates: projects === undef ? undefined : projects,
    proposal_names: ok(propQ) ? rows<{ name?: string }>(propQ).map((r) => String(r.name || '')) : null,
  }, names);
  const skipped = plan.skipped.slice();
  const landed = { types: 0, window: false, words: 0, days: 0, todo_lists: 0, project_templates: 0, proposals: 0 };
  // a part that didn't save leaves the plan, so the record never prints what isn't there
  if (plan.types.length) {
    const w = await svc('presence_appointment_types', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(plan.types.map((t) => ({ site_id: siteId, ...t }))) }).catch(notRead);
    if (w.ok) landed.types = plan.types.length; else { skipped.push('booking types (they didn’t save)'); plan.types = []; plan.waiting = plan.waiting.filter((k) => k !== 'booking'); }
  }
  if (plan.window) {
    // booking stays off; a row made in between by someone else is theirs, so it is never written over
    const w = await svc('presence_booking_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify({ site_id: siteId, enabled: false, ...await zoneForBookings(siteId), ...plan.window }) }).catch(notRead);
    if (w.ok && rows(w).length) landed.window = true; else { skipped.push('how booking works (this site has its own now)'); plan.window = null; }
  }
  if (Object.keys(plan.settings).length) {
    const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, ...plan.settings }) }).catch(notRead);
    if (w.ok) { for (const k of Object.keys(plan.settings)) { if (k.endsWith('_days')) landed.days++; else landed.words++; } }
    else { skipped.push('the follow-up words and days (they didn’t save)'); plan.settings = {}; }
  }
  const nowIso = new Date().toISOString();
  if (plan.todo_lists.length) {
    let added: string[] = [];
    const out = await updateReservedJson(siteId, RESERVED_NAMES.todoLists, (cur) => { const m = mergeSaved(cur, plan.todo_lists, savedTodoLists, MAX_TODO_LISTS, () => crypto.randomUUID(), nowIso); added = m.added; return m.list; }, by);
    if (!out) added = [];
    if (added.length < plan.todo_lists.length) skipped.push(added.length ? 'some to-do lists (this site has one by that name now)' : 'the to-do lists (they didn’t save)');
    plan.todo_lists = plan.todo_lists.filter((l) => added.includes(l.name));
    landed.todo_lists = plan.todo_lists.length;
  }
  if (plan.project_templates.length) {
    let added: string[] = [];
    const out = await updateReservedJson(siteId, RESERVED_NAMES.projectTemplates, (cur) => { const m = mergeSaved(cur, plan.project_templates, savedTemplates, MAX_SAVED_PROJECT_TEMPLATES, () => crypto.randomUUID(), nowIso); added = m.added; return m.list; }, by);
    if (!out) added = [];
    if (added.length < plan.project_templates.length) skipped.push(added.length ? 'some project checklists (this site has one by that name now)' : 'the project checklists (they didn’t save)');
    plan.project_templates = plan.project_templates.filter((t) => added.includes(t.name));
    landed.project_templates = plan.project_templates.length;
  }
  if (plan.proposals.length) {
    const w = await svc('presence_sales_templates', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(plan.proposals.map((p) => ({ site_id: siteId, kind: 'proposal', name: p.name, title: p.title, body: p.body, line_items: p.line_items, created_by: by }))) }).catch(notRead);
    if (w.ok) landed.proposals = plan.proposals.length; else { skipped.push('the proposal templates (they didn’t save)'); plan.proposals = []; }
  }
  const got = [landed.types ? `${landed.types} booking type${landed.types === 1 ? '' : 's'}` : '', landed.window ? 'how booking works' : '', landed.words || landed.days ? 'the follow-up words and days' : '',
    landed.todo_lists ? `${landed.todo_lists} to-do list${landed.todo_lists === 1 ? '' : 's'}` : '', landed.project_templates ? `${landed.project_templates} project checklist${landed.project_templates === 1 ? '' : 's'}` : '',
    landed.proposals ? `${landed.proposals} proposal template${landed.proposals === 1 ? '' : 's'}` : ''].filter(Boolean);
  if (got.length) await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Brought in the set-up from ${label}: ${got.join(', ')}. Nothing was switched on.`, principal, provenance: 'human', fields: ['starter_kit'] }).catch(() => {});
  const base = setupBase(plan, names.to);
  // item 1205: the parts with words in them, for the list before a publish (a number of days, or a slot's length, is none)
  const words = Object.fromEntries(Object.entries(base).filter(([k]) => !k.endsWith('_days') && (k !== 'booking:window' || plan.window?.intro)));
  return { applied: landed, skipped, waiting: plan.waiting, base, words, ways: wayPrints([plan.types, plan.window, plan.settings, plan.todo_lists, plan.project_templates, plan.proposals]) };
}

/** The template a site was made from, what waits there and the print of each part as it
 *  landed (lib/kit_setup.ts FromTemplate), on the site's own reserved row. */
async function recordFromTemplate(siteId: string, rec: FromTemplate): Promise<boolean> {
  return writeReservedJson(siteId, RESERVED_NAMES.fromTemplate, rec, rec.by || 'studio').catch(() => false);
}

// Item 1190: how the business sounds is kept in its brand profile, where Business details saves it and the AI writer
// reads it (writer/facts.ts). Kits read and wrote presence_voice, retired in July (0029), so no copy ever brought it.
const VOICE_COLS = 'voice_characteristics,preferred_vocabulary,never_claims';

/** A site's setup as a kit: services, FAQs, voice, colors, industry and the
 *  template it uses. buildKitPayload leaves every business fact out. */
export async function kitFromSite(siteId: string): Promise<KitPayload> {
  const [siteQ, off, faqs, voiceQ, setQ, devQ, identQ, placeQ] = await Promise.all([
    svc(`presence_sites?id=eq.${siteId}&select=template_slug&limit=1`),
    svc(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&is_visible=is.true&select=name,category,description,price_text,sort_order&order=sort_order.asc,created_at.asc,id.asc&limit=${LIST_LIMITS.offerings}`),
    svc(`presence_faqs?site_id=eq.${siteId}&deleted_at=is.null&is_visible=is.true&select=question,answer,sort_order&order=sort_order.asc,created_at.asc&limit=${LIST_LIMITS.faqs}`),
    svc(`presence_brand_profile?site_id=eq.${siteId}&select=${VOICE_COLS}&limit=1`),
    svc(`presence_settings?site_id=eq.${siteId}&select=industry_key,category_order&limit=1`),
    svc(`presence_dev_customizations?site_id=eq.${siteId}&select=theme_tokens&limit=1`),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name,phone&limit=1`),
    svc(`presence_locations?site_id=eq.${siteId}&select=address_line1,postal_code,phone&limit=1`),
  ]);
  // round eight (Dec 13 review): a read that failed made a kit with no services, FAQs or colours
  const [site, offerings, faqRows, voice, set, devRows, ident, place] = [mustRows(siteQ, 'the site'), mustRows(off, 'the services'), mustRows(faqs, 'the FAQs'), mustRows(voiceQ, 'the voice'), mustRows(setQ, 'the settings'), mustRows(devQ, 'the colours'), mustRows(identQ, 'the business’s details'), mustRows(placeQ, 'the business’s address')];
  return buildKitPayload({
    industry_key: set[0]?.industry_key, template_slug: site[0]?.template_slug,
    category_order: set[0]?.category_order, offerings, faqs: faqRows,
    voice: voice[0] ? { tone_notes: voice[0].voice_characteristics, preferred_vocabulary: voice[0].preferred_vocabulary, never_claim: voice[0].never_claims } : null, theme_tokens: devRows[0]?.theme_tokens ?? null,
    from_name: ident[0]?.business_name, own: { phones: [ident[0]?.phone, place[0]?.phone], street: place[0]?.address_line1, zip: place[0]?.postal_code },
  });
}

/** A template's save that was refused, or whose answer was lost on the way back, can have been made all
 *  the same, so the template itself is asked (`q` finds it only as this save leaves it). true: it was
 *  saved. false: it wasn't, and the photos copied for it can go. null: there is no telling yet, so
 *  those photos stay where they are: taking them out of a template that did save leaves it bare. */
export async function savedAfterAll(w: { status?: number }, q: string): Promise<boolean | null> {
  const r = await svc(`presence_starter_kits?${q}&select=id&limit=1`).catch(() => null);
  if (!r?.ok || !Array.isArray(r.json)) return null;
  if (r.json.length) return true;
  return !w.status || w.status > 500 ? null : false;   // no answer, or a door in between: it may still land
}

/** What a kit itself had to leave behind, for the answer to a save (item 1190). */
export const leftOf = (kit: KitPayload): { skipped?: string[] } => (kit.voice_left ? { skipped: [VOICE_LEFT] } : {});

/** Apply a kit to a site, fill-only-empty (applyPlan), and record it on the
 *  site's history under `summary`. Says what was applied and what was skipped.
 *  A kit saved as "my template" (item 145) brings its pages too (applyLayoutTo),
 *  named `opts.label` on the new site when given. Item 512: and the rest of its
 *  set-up (applySetupTo), switched off; `opts.kit` names the template, so the site
 *  keeps which template it came from, what waits and how each part landed. */
export async function applyKitTo(kit: KitPayload, siteId: string, principal: Principal, summary: string, opts: { label?: string; kit?: { id: string; name: string }; studio?: Studio; from?: string } = {}) {
  const [off, faqs, voiceQ, setQ, devQ, nameQ] = await Promise.all([
    svc(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=1`),
    svc(`presence_faqs?site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=1`),
    svc(`presence_brand_profile?site_id=eq.${siteId}&select=${VOICE_COLS}&limit=1`),
    svc(`presence_settings?site_id=eq.${siteId}&select=industry_key,category_order&limit=1`),
    svc(`presence_dev_customizations?site_id=eq.${siteId}&select=theme_tokens&limit=1`),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`),
  ]);
  // Round eight (Dec 13 review): fill-only-empty decides from these reads, so each has to work.
  // A failed one was taken as an empty site: the kit's services added beside the site's own, its
  // colours and voice written over the site's.
  const [offRows, faqRows, voiceRows, setRows, devRows, nameRows] = [mustRows(off, 'the services'), mustRows(faqs, 'the FAQs'), mustRows(voiceQ, 'the voice'), mustRows(setQ, 'the settings'), mustRows(devQ, 'the colours'), mustRows(nameQ, 'the business’s name')];
  const v0 = voiceRows[0];   // its brand profile's three columns
  // item 1190: the old business's name in the services, the questions and the voice becomes this one's, as it does in the pages
  const plan = applyPlan(kitFor(kit, String(nameRows[0]?.business_name || '')), {
    offerings_count: offRows.length, faqs_count: faqRows.length,
    has_voice: !!(v0 && (v0.voice_characteristics || v0.preferred_vocabulary || v0.never_claims)),
    has_tokens: Object.keys(devRows[0]?.theme_tokens ?? {}).length > 0,
    industry_key: String(setRows[0]?.industry_key || 'generic'),
    category_order_count: (setRows[0]?.category_order ?? []).length,
  });
  // L01 #2: each write is checked; a part counts only when its write said yes, as applySetupTo does
  const skipped = plan.skipped.slice();
  const wrote = async (path: string, body: unknown, merge = false) => (await svc(path, { method: 'POST', headers: { Prefer: `${merge ? 'resolution=merge-duplicates,' : ''}return=minimal` }, body: JSON.stringify(body) }).catch(notRead)).ok === true;
  if (plan.insert_offerings.length && !(await wrote('presence_offerings', plan.insert_offerings.map((o) => ({ ...o, site_id: siteId }))))) {
    skipped.push('the services (they didn’t save)'); plan.insert_offerings = [];
  }
  if (plan.insert_faqs.length && !(await wrote('presence_faqs', plan.insert_faqs.map((f) => ({ ...f, site_id: siteId }))))) {
    skipped.push('the FAQs (they didn’t save)'); plan.insert_faqs = [];
  }
  if (plan.set_voice && !(await wrote('presence_brand_profile?on_conflict=site_id', { site_id: siteId, voice_characteristics: plan.set_voice.tone_notes, preferred_vocabulary: plan.set_voice.preferred_vocabulary, never_claims: plan.set_voice.never_claim }, true))) {
    skipped.push('the voice (it didn’t save)'); plan.set_voice = null;
  }
  const setPatch: Record<string, unknown> = {};
  if (plan.set_industry) setPatch.industry_key = plan.set_industry;
  if (plan.set_category_order) setPatch.category_order = plan.set_category_order;
  if (Object.keys(setPatch).length && !(await wrote('presence_settings?on_conflict=site_id', { site_id: siteId, ...setPatch }, true))) {
    skipped.push('the kind of business and the menu order (they didn’t save)'); plan.set_industry = null; plan.set_category_order = null;
  }
  // L01 #1: the colours only. custom_css: '' and custom_html: '' rode along and wiped a site's own CSS and HTML.
  if (plan.set_tokens && !(await wrote('presence_dev_customizations?on_conflict=site_id', { site_id: siteId, theme_tokens: plan.set_tokens }, true))) {
    skipped.push('the colours (they didn’t save)'); plan.set_tokens = null;
  }
  const landedAny = plan.insert_offerings.length || plan.insert_faqs.length || plan.set_voice || plan.set_tokens || plan.set_industry || plan.set_category_order;
  if (landedAny) await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary, principal, provenance: 'human', fields: ['starter_kit'] });
  let layout: Awaited<ReturnType<typeof applyLayoutTo>> | null = null;
  if (kit.layout) {
    try { layout = await applyLayoutTo(kit.layout, siteId, principal, opts); }
    catch { layout = { applied: false as const, skipped: 'pages and sections (that didn’t go through)' }; }
    if (!layout.applied && layout.skipped) skipped.push(layout.skipped);
  }
  // item 512: the rest of the template's set-up, switched off, and the record of where it came from
  let setup: Awaited<ReturnType<typeof applySetupTo>> | null = null;
  if (kit.layout && (kit.setup || opts.kit)) {
    const identQ = await svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).catch(notRead);
    const toName = String(rows<{ business_name?: string }>(identQ)[0]?.business_name || '').trim();
    const names = { from: String(kit.layout.from_name || ''), to: toName };
    // round eight: with the name unread, the set-up's words would keep the old business's name
    if (kit.setup && (!identQ.ok || !Array.isArray(identQ.json))) {
      setup = { applied: null, skipped: ['the rest of the set-up (we couldn’t read this business’s name just now)'], waiting: [], base: {}, words: {}, ways: [] };
      skipped.push(...setup.skipped);
    } else if (kit.setup) {
      try { setup = await applySetupTo(kit.setup, siteId, principal, names, String(opts.label || 'the template')); }
      catch { setup = { applied: null, skipped: ['the rest of the set-up (that didn’t go through)'], waiting: [], base: {}, words: {}, ways: [] }; }
      skipped.push(...setup.skipped);
    }
    // a template saved before item 512 has no set-up, and its sites still keep where they came from
    const base = { ...(layout && layout.applied ? layout.forms : {}), ...(setup ? setup.base : {}) };
    const waiting = setup ? setup.waiting : [];
    if (opts.kit && (Object.keys(base).length || waiting.length)) {
      await recordFromTemplate(siteId, { v: 1, kit_id: opts.kit.id, name: String(opts.kit.name || '').slice(0, 80), at: new Date().toISOString(), by: String(principal.email || principal.userId || 'studio'), to_name: names.to, waiting, base });
    }
  }
  // item 1205: what landed besides the pages is on the list before a publish too, until it is changed or kept
  const listed = await addCopiedWords(siteId, String(opts.label || kit.layout?.from_label || 'another site').slice(0, 120), {
    services: plan.insert_offerings.map((o) => servicePrint({ ...o })), questions: plan.insert_faqs.map((f) => questionPrint({ ...f })), setup: setup?.words,
    ways: [...wayPrints([plan.insert_offerings.map((o) => [o.name, o.description, o.price_text]), plan.insert_faqs.map((f) => [f.question, f.answer])]), ...(setup?.ways || [])],
  }, String(principal.email || principal.userId || 'studio')).catch(() => false);
  if (!listed || (layout && layout.applied && !layout.recorded)) skipped.push('the list of what was copied (it didn’t save, so read the whole site before you publish)');
  // the forms' prints stay on the site's record; the page hears what landed
  const said = layout && layout.applied ? (({ forms: _prints, ...rest }) => rest)(layout) : layout;
  return {
    applied: { offerings: plan.insert_offerings.length, faqs: plan.insert_faqs.length, voice: !!plan.set_voice, colors: !!plan.set_tokens, industry: plan.set_industry || null },
    skipped, ...(said ? { layout: said } : {}), ...(setup ? { setup: { applied: setup.applied, waiting: setup.waiting } } : {}),
  };
}
