// ── Send a template's change to the sites made from it: the routes (builder item 512, part two) ──
//   POST /agency/kits/:id/refresh   the template made again from the site it was saved from (manage)
//   GET  /agency/kits/:id/changes   every site made from it, and every change, to tick (read)
//   POST /agency/kits/:id/send      { changes: [{ site_id, key, seen }] }: only the ticked ones (manage)
// lib/kit_changes.ts decides what each change is and what sending one writes. A site is
// listed only when it is one of the studio's own (agencySiteIds) AND its record says it was
// made from this template; every read and write names that one site. A part that changed
// after the studio looked (its print isn't the one shown) is refused and never written over.
import { json } from '../../_shared/http.ts';
import { svc, savedAfterAll, mustRows, isReadFailed } from '../lib/db.ts';
import { can, agencySiteIds } from './auth.ts';
import type { AgencyMember } from './auth.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { readReservedJsonOrThrow, updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { zoneForBookings } from '../lib/business_zone.ts';   // builder item 998
import { removeTemplatePhotos } from '../lib/media.ts';
import { addCopiedWords } from '../lib/copied_record.ts';
import { wayPrints } from '../lib/copied_words.ts';
import { kitFromSite, layoutFromSite, setupFromSite, inBatches, leftOf, noteCopies } from './kit_io.ts';
import { layoutCounts } from '../lib/site_layout.ts';
import { normalizeFromTemplate, setupSummary, formsOf, SETUP_COLUMNS, type FromTemplate } from '../lib/kit_setup.ts';
import { templateParts, siteParts, diffParts, replaceForm, bookingTypeOps, replaceSaved, proposalForSend, type SiteNow, type Part, type Change } from '../lib/kit_changes.ts';
import type { KitPayload } from '../lib/kits.ts';

const rows = <T,>(r: { ok?: boolean; json?: unknown } | null): T[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);
const notRead = () => ({ ok: false, json: null as unknown });
const OWN_ROWS = [...Object.values(RESERVED_NAMES), '__services_catalog__', '__crm_contact_fields__'].map((n) => `&name=neq.${encodeURIComponent(n)}`).join('');
export const MAX_SEND = 200;   // changes in one send

/** The studio's own sites made from this template, with each one's record. Read a batch
 *  of sites at a time (a long list would outgrow the address). ReadFailed when one couldn't be. */
export async function sitesFromTemplate(agencyId: string, kitId: string | null): Promise<Array<{ site_id: string; rec: FromTemplate }>> {
  // builder item 1237: agencySiteIds takes a read that failed for no sites at all
  const mine = await svc(`presence_agency_clients?agency_id=eq.${agencyId}&status=eq.active&select=site_id&limit=1000`).catch(notRead);
  const ids = mustRows<{ site_id: string }>(mine, 'your clients').map((x) => x.site_id).filter((x) => UUID_RE.test(x));
  const out: Array<{ site_id: string; rec: FromTemplate }> = [];
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const r = await svc(`presence_sales_templates?site_id=in.(${part.join(',')})&kind=eq.proposal&name=eq.${encodeURIComponent(RESERVED_NAMES.fromTemplate)}&deleted_at=is.null&select=site_id,body&order=updated_at.desc&limit=200`).catch(notRead);
    const seen = new Set<string>();
    for (const row of mustRows<{ site_id: string; body: string }>(r, 'which sites were made from it')) {
      if (seen.has(row.site_id) || !part.includes(row.site_id)) continue;   // the newest row per site, and only the sites asked about
      seen.add(row.site_id);
      let rec: FromTemplate | null = null;
      try { rec = normalizeFromTemplate(JSON.parse(String(row.body || 'null'))); } catch { rec = null; }
      if (rec && (kitId === null || rec.kit_id === kitId.toLowerCase())) out.push({ site_id: row.site_id, rec });
    }
  }
  return out;
}

/** What one site has now, for the review and for a send. Each read names this site. */
export async function readSiteNow(siteId: string): Promise<SiteNow & { settings_at: string | null; read_ok: boolean }> {
  const [identQ, setQ, typesQ, bookQ, todo, projects, propQ] = await Promise.all([
    svc(`presence_identity?site_id=eq.${siteId}&select=business_name&limit=1`).catch(notRead),
    svc(`presence_settings?site_id=eq.${siteId}&select=blocks,pages,updated_at,${SETUP_COLUMNS.join(',')}&limit=1`).catch(notRead),
    svc(`presence_appointment_types?site_id=eq.${siteId}&deleted_at=is.null&select=id,name,duration_min,price_cents,description,active,sort_order&order=sort_order.asc,name.asc&limit=100`).catch(notRead),
    svc(`presence_booking_settings?site_id=eq.${siteId}&select=slot_interval_min,buffer_min,lead_time_hours,max_days_ahead,auto_confirm,intro&limit=1`).catch(notRead),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.todoLists).catch(() => undefined),
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.projectTemplates).catch(() => undefined),
    svc(`presence_sales_templates?site_id=eq.${siteId}&kind=eq.proposal&deleted_at=is.null${OWN_ROWS}&select=id,name,title,body,line_items&order=updated_at.desc&limit=200`).catch(notRead),
  ]);
  const settings = rows<Record<string, unknown>>(setQ)[0] || null;
  const okAll = [setQ, typesQ, bookQ, propQ].every((q) => q.ok !== false) && todo !== undefined && projects !== undefined;
  return {
    name: String(rows<{ business_name?: string }>(identQ)[0]?.business_name || '').trim(),
    settings, settings_at: settings ? String(settings.updated_at || '') : null,
    types: rows(typesQ), booking: rows<Record<string, unknown>>(bookQ)[0] || null,
    todo_lists: todo, project_templates: projects, proposals: rows(propQ),
    read_ok: okAll,
  };
}

/** One site's changes, from the template now. */
function changesFor(kit: KitPayload, now: SiteNow, rec: FromTemplate): { tpl: Map<string, Part>; site: Map<string, Part>; changes: Change[] } {
  const tpl = templateParts(kit, now.name), site = siteParts(now);
  return { tpl, site, changes: diffParts(tpl, site, rec.base) };
}

/** Write the ticked parts for one site. Returns each one's result and the new prints. */
async function sendToSite(siteId: string, kit: KitPayload, now: Awaited<ReturnType<typeof readSiteNow>>, rec: FromTemplate, asked: Array<{ key: string; seen: string }>, by: string): Promise<{ results: Array<{ key: string; ok: boolean; why?: string; label?: string }>; base: Record<string, string>; reach: string[]; words: { setup: Record<string, string>; ways: string[] } }> {
  const { tpl, site, changes } = changesFor(kit, now, rec);
  const byKey = new Map(changes.map((c) => [c.key, c]));
  const results: Array<{ key: string; ok: boolean; why?: string; label?: string }> = [];
  const base: Record<string, string> = {};
  const go: Array<{ key: string; t: Part; s: Part | undefined }> = [];
  for (const a of asked) {
    const c = byKey.get(a.key), t = tpl.get(a.key), s = site.get(a.key);
    const current = s ? s.print : '';
    // nothing to send there now: the two agree already, or the template no longer has it
    if (!c || !t) { results.push({ key: a.key, ok: false, why: 'no_change', ...(t || s ? { label: (t || s)!.label } : {}) }); continue; }
    if (current !== a.seen) { results.push({ key: a.key, ok: false, why: 'changed', label: c.label }); continue; }
    if (!c.sendable) { results.push({ key: a.key, ok: false, why: 'not_sendable', label: c.label }); continue; }
    go.push({ key: a.key, t, s });
  }
  // the draft and the follow-up words: one write, and only if nobody saved in between
  const settingsParts = go.filter((g) => g.key.startsWith('form:') || g.key.startsWith('followups:'));
  if (settingsParts.length) {
    let st: Record<string, unknown> = { ...(now.settings || {}) };
    const patch: Record<string, unknown> = {};
    const placed: string[] = [];
    for (const g of settingsParts) {
      if (g.key.startsWith('form:')) {
        const p = replaceForm(st, g.key, g.t.value as Record<string, unknown>);
        if (!p) { results.push({ key: g.key, ok: false, why: 'missing', label: g.t.label }); continue; }
        st = { ...st, ...p }; Object.assign(patch, p); placed.push(g.key);
      } else { const col = g.key.slice('followups:'.length); patch[col] = g.t.value; st[col] = g.t.value; placed.push(g.key); }
    }
    if (placed.length) {
      const guard = now.settings_at ? `&updated_at=eq.${encodeURIComponent(now.settings_at)}` : '';
      const w = await svc(`presence_settings?site_id=eq.${siteId}${guard}&select=site_id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }) }).catch(notRead);
      const landed = w.ok !== false && rows(w).length > 0;
      for (const k of placed) { results.push(landed ? { key: k, ok: true, label: tpl.get(k)!.label } : { key: k, ok: false, why: 'changed', label: tpl.get(k)!.label }); if (landed) base[k] = tpl.get(k)!.print; }
    }
  }
  for (const g of go) {
    if (g.key.startsWith('form:') || g.key.startsWith('followups:')) continue;
    let ok = false;
    if (g.key === 'booking:types') {
      const ops = bookingTypeOps(now.types || [], g.t.value as Array<Record<string, unknown>>);
      const at = new Date().toISOString();
      const writes = [
        ...ops.change.map((c) => svc(`presence_appointment_types?id=eq.${c.id}&site_id=eq.${siteId}&deleted_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...c.set, updated_at: at }) })),
        ...(ops.add.length ? [svc('presence_appointment_types', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(ops.add.map((t) => ({ site_id: siteId, ...t }))) })] : []),
        ...(ops.remove.length ? [svc(`presence_appointment_types?site_id=eq.${siteId}&id=in.(${ops.remove.filter((x) => UUID_RE.test(x)).join(',')})&deleted_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ deleted_at: at, active: false }) })] : []),
      ];
      ok = (await Promise.all(writes.map((p) => p.catch(notRead)))).every((r) => r.ok !== false);
    } else if (g.key === 'booking:window') {
      const w = g.t.value as Record<string, unknown>;
      const fields = { slot_interval_min: w.slot_interval_min, buffer_min: w.buffer_min, lead_time_hours: w.lead_time_hours, max_days_ahead: w.max_days_ahead, auto_confirm: w.auto_confirm, intro: w.intro };
      // whether the site takes bookings is never sent: a new row starts with booking off
      const r = g.s ? await svc(`presence_booking_settings?site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }) }).catch(notRead)
        : await svc('presence_booking_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify({ site_id: siteId, enabled: false, ...await zoneForBookings(siteId), ...fields }) }).catch(notRead);
      ok = r.ok !== false && (!!g.s || rows(r).length > 0);
    } else if (g.key.startsWith('todo:') || g.key.startsWith('project:')) {
      const kind = g.key.startsWith('todo:') ? 'todo' as const : 'project' as const;
      const v = g.t.value as { name: string; items?: unknown[]; milestones?: unknown[] };
      const listName = g.s ? String((g.s.value as { name?: string }).name || v.name) : v.name;
      let room = true;
      const out = await updateReservedJson(siteId, kind === 'todo' ? RESERVED_NAMES.todoLists : RESERVED_NAMES.projectTemplates, (cur) => { const next = replaceSaved(cur, kind, listName, (kind === 'todo' ? v.items : v.milestones) || [], () => crypto.randomUUID(), new Date().toISOString()); if (!next) { room = false; return cur; } return next; }, by);
      ok = !!out && room;
      if (!room) { results.push({ key: g.key, ok: false, why: 'full', label: g.t.label }); continue; }
    } else if (g.key.startsWith('proposal:')) {
      const v = g.t.value as { name: string };
      const doc = proposalForSend(g.t.value);
      const id = g.s ? String((g.s.value as { id?: string }).id || '') : '';
      const r = id && UUID_RE.test(id)
        ? await svc(`presence_sales_templates?id=eq.${id}&site_id=eq.${siteId}&kind=eq.proposal&deleted_at=is.null&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...doc, updated_at: new Date().toISOString() }) }).catch(notRead)
        : await svc('presence_sales_templates', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: siteId, kind: 'proposal', name: String(v.name || '').slice(0, 120), ...doc, created_by: by }) }).catch(notRead);
      ok = r.ok !== false && rows(r).length > 0;
    }
    results.push(ok ? { key: g.key, ok: true, label: g.t.label } : { key: g.key, ok: false, why: 'failed', label: g.t.label });
    if (ok) base[g.key] = g.t.print;
  }
  // item 1205: what was sent with a phone number, an email or an address in it
  const reach = Object.keys(base).filter((k) => wayPrints(tpl.get(k)!.value).length);
  return { results, base, reach, words: { setup: Object.fromEntries(reach.filter((k) => !k.startsWith('form:')).map((k) => [k, base[k]])), ways: wayPrints(reach.map((k) => tpl.get(k)!.value)) } };
}

/** The kit routes for sending changes on, or null when the route is someone else's. */
export async function handleKitSend(req: Request, route: string, method: string, member: AgencyMember, principal: Principal, cors: Record<string, string>): Promise<Response | null> {
  const m = route.match(/^\/agency\/kits\/([0-9a-f-]{36})\/(refresh|changes|send)$/);
  if (!m) return null;
  const [, kitId, what] = m;
  if ((what === 'changes') !== (method === 'GET') || (what !== 'changes' && method !== 'POST')) return null;
  if (!can(member.role, what === 'changes' ? 'read' : 'manage_clients')) return json({ error: 'forbidden', message: 'Your role can’t do that.' }, 403, cors);
  const kq = await svc(`presence_starter_kits?id=eq.${kitId}&agency_id=eq.${member.agency_id}&select=id,name,payload,created_from_site&limit=1`).catch(notRead);
  // builder item 1237: a read that failed isn't "not one of yours"; nothing was written before it
  const unread = (it: string) => json({ error: 'read_failed', ...(what === 'changes' ? { message: `We couldn’t read ${it} just now. Press Look again in a minute.` } : { nothing: true, message: `We couldn’t read ${it} just now, so nothing was ${what === 'send' ? 'sent' : 'changed'}. Try again in a moment.` }) }, 502, cors);
  if (!kq.ok) return unread('that template');
  const kit = rows<{ id: string; name: string; payload: KitPayload; created_from_site: string | null }>(kq)[0];
  if (!kit) return json({ error: 'not_found', message: 'Not one of your templates.' }, 404, cors);
  if (!kit.payload || !kit.payload.layout) return json({ error: 'not_a_template', message: 'A starter kit has no pages, so there is nothing to send on. Save a site as a template instead.' }, 409, cors);
  const by = String(member.email || principal.email || 'studio');

  // ── update the template from the site it was saved from ──
  if (what === 'refresh') {
    const from = String(kit.created_from_site || '');
    if (!UUID_RE.test(from) || !(await agencySiteIds(member.agency_id, true)).includes(from)) return json({ error: 'site_gone', message: 'The site it was saved from isn’t one of yours any more, so it can’t be updated from there.' }, 409, cors);
    const payload = await kitFromSite(from);
    // the set-up is read before any photo is copied (round eight, PR 695's review): a read that fails
    // stops the update with nothing left in the template folder
    const setup = await setupFromSite(from);
    payload.layout = await layoutFromSite(from, { label: `your “${kit.name}” template`, keepPhotosIn: `templates/${member.agency_id}`, studio: member });
    const c = layoutCounts(payload.layout.settings);
    payload.layout_summary = { pages: c.pages, sections: c.sections, photos: payload.layout.media.length, ...(payload.layout.left || {}) };
    payload.setup = setup;
    payload.setup_summary = setupSummary(payload.setup, formsOf(payload.layout.settings).length);
    payload.save = crypto.randomUUID();   // this save's own number: when its answer is lost, the template says whether it landed
    const w = await svc(`presence_starter_kits?id=eq.${kitId}&agency_id=eq.${member.agency_id}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ payload, industry_key: payload.industry_key, updated_at: new Date().toISOString() }) }).catch(notRead);
    const oldPhotos = (kit.payload.layout.media || []).map((x) => String(x?.storage_path || ''));
    const newPhotos = payload.layout.media.map((x) => String(x.storage_path || ''));
    const saved = w.ok !== false ? rows(w).length > 0 : await savedAfterAll(w as { status?: number }, `presence_starter_kits?id=eq.${kitId}&agency_id=eq.${member.agency_id}&payload->>save=eq.${payload.save}&select=id&limit=1`);
    if (saved === null) {
      await noteCopies(member.agency_id, `template ${kitId}`, [...oldPhotos, ...newPhotos]);   // one of the two sets is left over, and there is no telling which
      return json({ error: 'cannot_tell', message: 'We can’t tell whether that saved. Update it again to be sure.' }, 502, cors);
    }
    if (!saved) {
      await removeTemplatePhotos(member.agency_id, newPhotos).catch(() => 0);   // nothing half-kept
      return json({ error: 'write_failed', message: 'That didn’t save. The template is as it was.' }, 502, cors);
    }
    await removeTemplatePhotos(member.agency_id, oldPhotos.filter((p) => !newPhotos.includes(p))).catch(() => 0);
    const made = await sitesFromTemplate(member.agency_id, kitId).catch(() => null);   // the template is updated: with no count, the page keeps the one it has
    return json({ data: { id: kitId, name: kit.name, summary: payload.layout_summary, setup: payload.setup_summary, ...leftOf(payload), ...(made ? { sites: made.length } : {}) } }, 200, cors);
  }

  const made = await sitesFromTemplate(member.agency_id, kitId).catch((e) => { if (isReadFailed(e)) return null; throw e; });
  if (!made) return unread('which sites were made from it');

  // ── every site made from it, and every change ──
  if (what === 'changes') {
    const sites = await inBatches(made, 4, async ({ site_id, rec }) => {
      const now = await readSiteNow(site_id);
      if (!now.read_ok) return { site_id, name: now.name, made_at: rec.at, unread: true, changes: [] as Change[] };
      return { site_id, name: now.name, made_at: rec.at, changes: changesFor(kit.payload, now, rec).changes };
    });
    return json({ data: { id: kitId, name: kit.name, sites } }, 200, cors);
  }

  // ── send the ticked ones ──
  let b: { changes?: unknown } = {}; try { b = await req.json(); } catch { /* answered below */ }
  const asked = (Array.isArray(b.changes) ? b.changes : []).slice(0, MAX_SEND + 1).map((x) => (x && typeof x === 'object' ? x as Record<string, unknown> : {}))
    .map((x) => ({ site_id: String(x.site_id || '').toLowerCase(), key: String(x.key || '').slice(0, 300), seen: String(x.seen ?? '') }))
    .filter((x) => UUID_RE.test(x.site_id) && /^(form|booking|followups|todo|project|proposal):/.test(x.key));
  if (!asked.length) return json({ error: 'bad_request', message: 'Tick the changes to send.' }, 400, cors);
  if (asked.length > MAX_SEND) return json({ error: 'too_many', message: `Send at most ${MAX_SEND} changes at once.` }, 400, cors);
  const recs = new Map(made.map((x) => [x.site_id.toLowerCase(), x.rec]));
  const bySite = new Map<string, Array<{ key: string; seen: string }>>();
  const results: Array<{ site_id: string; key: string; ok: boolean; why?: string; label?: string; unlisted?: true }> = [];
  for (const a of asked) {
    if (!recs.has(a.site_id)) { results.push({ site_id: a.site_id, key: a.key, ok: false, why: 'not_from_template' }); continue; }
    if (!bySite.has(a.site_id)) bySite.set(a.site_id, []);
    if (!bySite.get(a.site_id)!.some((x) => x.key === a.key)) bySite.get(a.site_id)!.push({ key: a.key, seen: a.seen });
  }
  for (const [siteId, list] of bySite) {
    const rec = recs.get(siteId)!;
    const now = await readSiteNow(siteId);
    if (!now.read_ok) { for (const a of list) results.push({ site_id: siteId, key: a.key, ok: false, why: 'unread' }); continue; }
    const sent = await sendToSite(siteId, kit.payload, now, rec, list, by);
    for (const r of sent.results) results.push({ site_id: siteId, ...r });
    if (Object.keys(sent.base).length) {
      // the site's record now holds these parts as they were sent, so the next change compares with them
      await updateReservedJson(siteId, RESERVED_NAMES.fromTemplate, (cur) => { const r = normalizeFromTemplate(cur); return r ? { ...r, base: { ...r.base, ...sent.base } } : cur; }, by).catch(() => null);
      // what can reach somebody is on that site's list before its next publish; a list that doesn't save is said, under those parts (item 1205)
      if (!(await addCopiedWords(siteId, `your “${kit.name}” template`.slice(0, 120), sent.words, by).catch(() => false))) for (const r of results) if (r.site_id === siteId && sent.reach.includes(r.key)) r.unlisted = true;
      const labels = sent.results.filter((r) => r.ok && r.label).map((r) => r.label!.replace(/^The /, 'the '));
      await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: `Sent from your “${kit.name}” template: ${labels.join('; ')}`.slice(0, 500), principal, provenance: 'human', fields: ['starter_kit'] }).catch(() => {});
    }
  }
  const okN = results.filter((r) => r.ok).length;
  return json({ data: { sent: okN, refused: results.length - okN, results } }, 200, cors);
}
