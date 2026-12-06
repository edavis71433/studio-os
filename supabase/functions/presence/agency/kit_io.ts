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
import { svc } from '../lib/db.ts';
import { buildKitPayload, applyPlan } from '../lib/kits.ts';
import type { KitPayload } from '../lib/kits.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import type { Principal } from '../../_shared/auth.ts';
import { copyObject } from '../lib/media.ts';
import { serializeDraft } from '../lib/serializer.ts';
import { getTemplate, latestTemplateVersion } from '../lib/render.ts';
import { LAYOUT_COLUMNS, MAX_LAYOUT_MEDIA, menuForCopy, swapIds, swapName, formsForCopy, layoutMediaIds, layoutLinkedIds, layoutCounts } from '../lib/site_layout.ts';
import type { SiteLayout, LayoutMedia, LayoutLibraryItem, LayoutColumn } from '../lib/site_layout.ts';
import { recordCopied } from '../lib/copied_record.ts';
import { buildSetup, normalizeSetup, planSetup, mergeSaved, setupBase, formPrints, SETUP_COLUMNS, MAX_SETUP_TYPES, type KitSetup, type FromTemplate, type Waiting } from '../lib/kit_setup.ts';
import { savedTodoLists, MAX_TODO_LISTS } from '../lib/todo_templates.ts';
import { savedTemplates, MAX_SAVED_PROJECT_TEMPLATES } from '../lib/project_templates.ts';
import { readReservedJsonOrThrow, updateReservedJson, writeReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';

const rows = <T,>(r: { ok?: boolean; json?: unknown }): T[] => (r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);
const UUIDISH = /^[0-9a-f-]{36}$/i;
/** id=in.(…) reads, a batch at a time (a long list would outgrow the address) */
export async function readByIds<T>(table: string, siteId: string, ids: string[], select: string, extra = ''): Promise<T[]> {
  const out: T[] = [];
  const clean = ids.filter((x) => UUIDISH.test(x));
  for (let i = 0; i < clean.length; i += 80) out.push(...rows<T>(await svc(`${table}?site_id=eq.${siteId}&id=in.(${clean.slice(i, i + 80).join(',')})${extra}&select=${select}&limit=200`)));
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
 *  the site itself when the layout lands. */
export async function layoutFromSite(siteId: string, opts: { label?: string; keepPhotosIn?: string } = {}): Promise<SiteLayout> {
  const [setQ, devQ, siteQ, identQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=${LAYOUT_COLUMNS.join(',')}&limit=1`),
    svc(`presence_dev_customizations?site_id=eq.${siteId}&select=custom_css&limit=1`),
    svc(`presence_sites?id=eq.${siteId}&select=template_slug&limit=1`),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`),
  ]);
  const row = rows<Record<string, unknown>>(setQ)[0] || {};
  const settings: Partial<Record<LayoutColumn, unknown>> = {};
  // item 512: a form travels without its own alert addresses and thank-you link
  for (const c of LAYOUT_COLUMNS) if (row[c] !== undefined && row[c] !== null) settings[c] = c === 'nav' ? menuForCopy(row[c]) : formsForCopy(row[c]);
  const linked = layoutLinkedIds(settings);
  const library = linked.length ? (await readByIds<LayoutLibraryItem>('presence_content_library', siteId, linked, 'id,name,payload')).map((it) => ({ id: it.id, name: it.name, payload: formsForCopy(it.payload) })) : [];
  const ids = layoutMediaIds(settings, library);
  let media = (ids.length ? await readByIds<LayoutMedia>('presence_media', siteId, ids, 'id,storage_path,mime,alt_text,bytes,width,height,focal_x,focal_y', '&deleted_at=is.null') : []).slice(0, MAX_LAYOUT_MEDIA);
  if (opts.keepPhotosIn) {
    const kept = await inBatches(media, 6, async (m) => { const p = await copyObject(opts.keepPhotosIn!, m.storage_path, m.mime || 'image/jpeg'); return p ? { ...m, storage_path: p } : null; });
    media = kept.filter((m): m is LayoutMedia => !!m);
  }
  const fromName = String(rows<{ business_name?: string }>(identQ)[0]?.business_name || '').trim();
  return {
    v: 1, from_name: fromName, from_label: String(opts.label || fromName || 'another site').slice(0, 120),
    template_slug: String(rows<{ template_slug?: string }>(siteQ)[0]?.template_slug || '') || null,
    settings, custom_css: String(rows<{ custom_css?: string }>(devQ)[0]?.custom_css || ''), library, media,
  };
}

/** Land a layout on a NEW site: fill-only-empty, like a kit — a site that already
 *  has pages or sections keeps its own. The photos and files become the site's
 *  own copies (never a file shared with another site, whose clean-up could remove
 *  it), saved sections become its own, the old business's name in the words
 *  becomes this one's, the look is set, and the copy is recorded so publishing
 *  can say what is still exactly as copied (lib/copied_record.ts). */
export async function applyLayoutTo(layout: SiteLayout, siteId: string, principal: Principal, opts: { label?: string } = {}) {
  const counts = layoutCounts(layout.settings || {});
  if (!counts.sections && !counts.pages) return { applied: false as const, skipped: null };
  const [curQ, identQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${siteId}&select=blocks,pages&limit=1`),
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`),
  ]);
  const cur = rows<{ blocks?: unknown[]; pages?: unknown[] }>(curQ)[0];
  if ((Array.isArray(cur?.blocks) && cur!.blocks.length) || (Array.isArray(cur?.pages) && cur!.pages.length)) {
    return { applied: false as const, skipped: 'pages and sections (this site already has its own)' };
  }
  const label = String(opts.label || layout.from_label || 'another site');
  const toName = String(rows<{ business_name?: string }>(identQ)[0]?.business_name || '').trim();
  const by = principal.email || principal.userId || null;
  const map: Record<string, string> = {};
  // the photos and files: the new site's own copies
  const made = await inBatches((layout.media || []).slice(0, MAX_LAYOUT_MEDIA), 6, async (m) => {
    const path = await copyObject(siteId, m.storage_path, m.mime || 'image/jpeg');
    if (!path) return null;
    const ins = await svc('presence_media', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      site_id: siteId, storage_path: path, alt_text: String(m.alt_text || '').trim().length >= 3 ? m.alt_text : 'Photo', mime: m.mime || '', bytes: m.bytes ?? null,
      width: m.width ?? null, height: m.height ?? null, focal_x: m.focal_x ?? null, focal_y: m.focal_y ?? null,
      metadata: { copied_from: label }, asset_status: 'approved',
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
    // nothing half-made lingers: the copies go back out
    if (photos.length) await svc(`presence_media?site_id=eq.${siteId}&id=in.(${photos.join(',')})`, { method: 'PATCH', body: JSON.stringify({ deleted_at: new Date().toISOString() }) }).catch(() => null);
    return { applied: false as const, skipped: 'pages and sections (that didn’t save)' };
  }
  // the look's own CSS, only onto a site that has none
  if (layout.custom_css) {
    const dev = rows<{ custom_css?: string }>(await svc(`presence_dev_customizations?site_id=eq.${siteId}&select=custom_css&limit=1`))[0];
    if (!String(dev?.custom_css || '').trim()) await svc('presence_dev_customizations?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, custom_css: layout.custom_css }) });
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
  return { applied: true as const, pages: counts.pages, sections: counts.sections, menu: Array.isArray(patch.nav) ? (patch.nav as unknown[]).length : 0, photos: photos.length, photos_failed: (layout.media || []).length - photos.length, look, recorded, forms: formPrints(patch, toName) };
}

// ── Builder list item 512: the rest of a template's set-up ──────────────────────
const notRead = () => ({ ok: false, json: null as unknown });
// Studio OS's own rows in the sales-templates table (routes/sales.ts lists templates the same way)
const NOT_OWN_ROWS = [...Object.values(RESERVED_NAMES), '__services_catalog__', '__crm_contact_fields__'].map((n) => `&name=neq.${encodeURIComponent(n)}`).join('');
/** A site's set-up for a template (lib/kit_setup.ts buildSetup says what travels). Each
 *  read names this one site, and buildSetup keeps only the columns it names. A read that
 *  fails leaves its part empty rather than stopping the save. */
export async function setupFromSite(siteId: string): Promise<KitSetup> {
  const [typesQ, bookQ, setQ, todo, projects, propQ] = await Promise.all([
    svc(`presence_appointment_types?site_id=eq.${siteId}&deleted_at=is.null&select=name,duration_min,price_cents,description,active,sort_order,deleted_at&order=sort_order.asc,name.asc&limit=${MAX_SETUP_TYPES}`).catch(notRead),
    svc(`presence_booking_settings?site_id=eq.${siteId}&select=enabled,slot_interval_min,buffer_min,lead_time_hours,max_days_ahead,auto_confirm,intro&limit=1`).catch(notRead),
    svc(`presence_settings?site_id=eq.${siteId}&select=${SETUP_COLUMNS.join(',')}&limit=1`).catch(notRead),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.todoLists).catch(() => null),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.projectTemplates).catch(() => null),
    // the site's proposal templates; Studio OS's own rows share the table under __names__ and never
    // travel (left out here as the templates list leaves them out, and by buildSetup whatever their name)
    svc(`presence_sales_templates?site_id=eq.${siteId}&kind=eq.proposal&deleted_at=is.null${NOT_OWN_ROWS}&select=kind,name,title,body,line_items,deleted_at&order=updated_at.desc&limit=100`).catch(notRead),
  ]);
  return buildSetup({
    types: rows(typesQ), booking: rows<Record<string, unknown>>(bookQ)[0] || null,
    settings: setQ.ok !== false ? (rows<Record<string, unknown>>(setQ)[0] || {}) : null,
    todo_lists: todo, project_templates: projects, proposals: rows(propQ),
  });
}

/** Land a template's set-up on a site (lib/kit_setup.ts planSetup): fill-only-empty, never a
 *  switch turned on, booking left off. Every write is this site's own. Says what landed, what
 *  didn't and why, what waits to be turned on, and the print of each part that landed. */
export async function applySetupTo(raw: KitSetup, siteId: string, principal: Principal, names: { from: string; to: string }, label: string) {
  const setup = normalizeSetup(raw);
  const empty = { applied: null, skipped: [] as string[], waiting: [] as Waiting[], base: {} as Record<string, string> };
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
    const w = await svc('presence_booking_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify({ site_id: siteId, enabled: false, ...plan.window }) }).catch(notRead);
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
  return { applied: landed, skipped, waiting: plan.waiting, base: setupBase(plan, names.to) };
}

/** The template a site was made from, what waits there and the print of each part as it
 *  landed (lib/kit_setup.ts FromTemplate), on the site's own reserved row. */
async function recordFromTemplate(siteId: string, rec: FromTemplate): Promise<boolean> {
  return writeReservedJson(siteId, RESERVED_NAMES.fromTemplate, rec, rec.by || 'studio').catch(() => false);
}

/** A site's setup as a kit: services, FAQs, voice, colors, industry and the
 *  template it uses. buildKitPayload leaves every business fact out. */
export async function kitFromSite(siteId: string): Promise<KitPayload> {
  const [siteQ, off, faqs, voiceQ, setQ, devQ] = await Promise.all([
    svc(`presence_sites?id=eq.${siteId}&select=template_slug&limit=1`),
    svc(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&is_visible=is.true&select=name,category,description,price_text,sort_order&order=sort_order.asc&limit=100`),
    svc(`presence_faqs?site_id=eq.${siteId}&deleted_at=is.null&is_visible=is.true&select=question,answer,sort_order&order=sort_order.asc&limit=50`),
    svc(`presence_voice?site_id=eq.${siteId}&select=tone_notes,preferred_vocabulary,never_claim&limit=1`),
    svc(`presence_settings?site_id=eq.${siteId}&select=industry_key,category_order&limit=1`),
    svc(`presence_dev_customizations?site_id=eq.${siteId}&select=theme_tokens&limit=1`),
  ]);
  return buildKitPayload({
    industry_key: setQ.json?.[0]?.industry_key, template_slug: siteQ.json?.[0]?.template_slug,
    category_order: setQ.json?.[0]?.category_order, offerings: off.json ?? [], faqs: faqs.json ?? [],
    voice: voiceQ.json?.[0] ?? null, theme_tokens: devQ.json?.[0]?.theme_tokens ?? null,
  });
}

/** Apply a kit to a site, fill-only-empty (applyPlan), and record it on the
 *  site's history under `summary`. Says what was applied and what was skipped.
 *  A kit saved as "my template" (item 145) brings its pages too (applyLayoutTo),
 *  named `opts.label` on the new site when given. Item 512: and the rest of its
 *  set-up (applySetupTo), switched off; `opts.kit` names the template, so the site
 *  keeps which template it came from, what waits and how each part landed. */
export async function applyKitTo(kit: KitPayload, siteId: string, principal: Principal, summary: string, opts: { label?: string; kit?: { id: string; name: string } } = {}) {
  const [off, faqs, voiceQ, setQ, devQ] = await Promise.all([
    svc(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=1`),
    svc(`presence_faqs?site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=1`),
    svc(`presence_voice?site_id=eq.${siteId}&select=tone_notes,preferred_vocabulary,never_claim&limit=1`),
    svc(`presence_settings?site_id=eq.${siteId}&select=industry_key,category_order&limit=1`),
    svc(`presence_dev_customizations?site_id=eq.${siteId}&select=theme_tokens&limit=1`),
  ]);
  const v0 = voiceQ.json?.[0];
  const plan = applyPlan(kit, {
    offerings_count: (off.json ?? []).length, faqs_count: (faqs.json ?? []).length,
    has_voice: !!(v0 && (v0.tone_notes || v0.preferred_vocabulary || v0.never_claim)),
    has_tokens: Object.keys(devQ.json?.[0]?.theme_tokens ?? {}).length > 0,
    industry_key: String(setQ.json?.[0]?.industry_key || 'generic'),
    category_order_count: (setQ.json?.[0]?.category_order ?? []).length,
  });
  if (plan.insert_offerings.length) {
    await svc('presence_offerings', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(plan.insert_offerings.map((o) => ({ ...o, site_id: siteId }))) });
  }
  if (plan.insert_faqs.length) {
    await svc('presence_faqs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(plan.insert_faqs.map((f) => ({ ...f, site_id: siteId }))) });
  }
  if (plan.set_voice) await svc(`presence_voice?on_conflict=site_id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, ...plan.set_voice }) });
  const setPatch: Record<string, unknown> = {};
  if (plan.set_industry) setPatch.industry_key = plan.set_industry;
  if (plan.set_category_order) setPatch.category_order = plan.set_category_order;
  if (Object.keys(setPatch).length) await svc(`presence_settings?on_conflict=site_id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, ...setPatch }) });
  if (plan.set_tokens) await svc(`presence_dev_customizations?on_conflict=site_id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, theme_tokens: plan.set_tokens, custom_css: '', custom_html: '' }) });
  await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary, principal, provenance: 'human', fields: ['starter_kit'] });
  const skipped = plan.skipped.slice();
  let layout: Awaited<ReturnType<typeof applyLayoutTo>> | null = null;
  if (kit.layout) {
    try { layout = await applyLayoutTo(kit.layout, siteId, principal, opts); }
    catch { layout = { applied: false as const, skipped: 'pages and sections (that didn’t go through)' }; }
    if (!layout.applied && layout.skipped) skipped.push(layout.skipped);
  }
  // item 512: the rest of the template's set-up, switched off, and the record of where it came from
  let setup: Awaited<ReturnType<typeof applySetupTo>> | null = null;
  if (kit.layout && (kit.setup || opts.kit)) {
    const toName = String(rows<{ business_name?: string }>(await svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).catch(notRead))[0]?.business_name || '').trim();
    const names = { from: String(kit.layout.from_name || ''), to: toName };
    if (kit.setup) {
      try { setup = await applySetupTo(kit.setup, siteId, principal, names, String(opts.label || 'the template')); }
      catch { setup = { applied: null, skipped: ['the rest of the set-up (that didn’t go through)'], waiting: [], base: {} }; }
      skipped.push(...setup.skipped);
    }
    // a template saved before item 512 has no set-up, and its sites still keep where they came from
    const base = { ...(layout && layout.applied ? layout.forms : {}), ...(setup ? setup.base : {}) };
    const waiting = setup ? setup.waiting : [];
    if (opts.kit && (Object.keys(base).length || waiting.length)) {
      await recordFromTemplate(siteId, { v: 1, kit_id: opts.kit.id, name: String(opts.kit.name || '').slice(0, 80), at: new Date().toISOString(), by: String(principal.email || principal.userId || 'studio'), to_name: names.to, waiting, base });
    }
  }
  // the forms' prints stay on the site's record; the page hears what landed
  const said = layout && layout.applied ? (({ forms: _prints, ...rest }) => rest)(layout) : layout;
  return {
    applied: { offerings: plan.insert_offerings.length, faqs: plan.insert_faqs.length, voice: !!plan.set_voice, colors: !!plan.set_tokens, industry: plan.set_industry || null },
    skipped, ...(said ? { layout: said } : {}), ...(setup ? { setup: { applied: setup.applied, waiting: setup.waiting } } : {}),
  };
}
