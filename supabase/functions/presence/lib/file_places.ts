// ── Everywhere a file is used beside the website's own pages (builder item 1010, Dec 22 2026) ──
// Files' Replace moved the website's own uses (routes/assets.ts repointSite) and said every place showed the new
// file. These stayed on the old one, which opens nowhere once it is put away, and which the clean-up deleted for good
// eight days later (lib/media_gc.ts): an email waiting to go out, the client portal's cover, a proposal's cover, a
// cost's receipt, and the files on project and support messages. So did a file on a portal page or in a hand-over
// kit, the map drawn of the address, the welcome email, the files sent with an email and what a client sent on the
// content form.
//
// Two kinds of place:
//   · one the studio can still change moves to the new file (movePlaces);
//   · one that went out keeps the file it went out with: a message, an email some people have, a proposal the client
//     was sent. That file stays stored and still opens for them (lib/media.ts STILL_OPENS) for as long as one names it.
// What was taken off the site and can still be put back for 30 days (a post, a service, a deleted page; builder item 921)
// moves like the first kind and is named to nobody. It comes back with the photo it had, not with a gap.
// Agreements and invoices name no file. A sent proposal is never written here.
//
// Replace, its Undo and an approved replacement ask this list, and so do Delete, the file's own panel and the
// clean-up, so none can know a place the others don't. A place that can't be read is never "not used here": the read
// throws, and the caller changes nothing. Loaded only when one of them asks.
import { svc, mustRows } from './db.ts';
import { tableMissing } from './table_missing.ts';
import { RESERVED_NAMES, readReservedJsonOrThrow } from './reserved_store.ts';
import { swapPostImage } from './blog.ts';
import { mediaIdsIn, repointSettingsMedia } from './dam.ts';
import { PAGE_KEEP_DAYS } from './site_trash.ts';
import { placeMapFor, placeMapShown, type PlaceMapLoc } from './place_map_core.ts';
import type { SnapshotContent } from './render_types.ts';

export interface FilePlace {
  surface: string;    // what kind of place, for the link on the file's panel
  label: string;      // the place as its owner knows it
  sent: boolean;      // it went out with this file, so it keeps it
  site: boolean;      // it shows on the website: a change there goes live at the next publish
  holds: boolean;     // Delete is refused while it names the file
  hidden: boolean;    // in Recently deleted: moved or kept like the others, and never named to anyone
  at?: string;        // the proposal, deal, project or request it is on, for that link
}
/** A place with its row, and the write that moves it (none: it keeps the file). */
interface Found extends FilePlace { key: string; move?: (toId: string) => { path: string; patch: Record<string, unknown> } }

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const enc = encodeURIComponent;
const swap = (text: unknown, fromId: string, toId: string) => String(text ?? '').replace(new RegExp(fromId, 'gi'), toId);
const named = (what: string, name: unknown, none = 'Untitled') => `${what} “${String(name || '').trim() || none}”`;

/** What each saved setting that names a file is called, and how it takes a new one. A setting that isn't here is kept
 *  as it is and keeps its file, rather than losing it. */
const SETTINGS: Record<string, { surface: string; label: string; site?: boolean; sent?: boolean; holds?: boolean }> = {
  [RESERVED_NAMES.portalSettings]: { surface: 'portal', label: 'the cover of your client portal' },
  [RESERVED_NAMES.portalPages]: { surface: 'portal', label: 'a page in your client portal' },
  [RESERVED_NAMES.handoverKit]: { surface: 'handover', label: 'the hand-over kit' },
  // on the website's own pages; deleting the drawn map in Files is how it is taken off, so it holds nothing back
  [RESERVED_NAMES.placeMap]: { surface: 'map', label: 'the map of your address', site: true, holds: false },
  // what a client sent stays what they sent, and they can still take it back
  [RESERVED_NAMES.intakeAnswers]: { surface: 'intake', label: 'what was sent on the content form', sent: true, holds: false },
};
/** Notes on which photos a new site came with (lib/copied_record.ts): not places. Moved, the studio's own new photo
 *  would be called a leftover of the copied site. */
const ONLY_NOTES: ReadonlySet<string> = new Set([RESERVED_NAMES.copiedFrom, RESERVED_NAMES.fromTemplate]);

const EMAIL_WAITS: Record<string, string> = { draft: 'draft', scheduled: 'scheduled', canceled: 'canceled' };
const PROPOSAL_WORDS: Record<string, string> = { sent: 'already sent', accepted: 'accepted', declined: 'declined', withdrawn: 'withdrawn' };

/** Every place of this site that names the file, each with the write that would move it. Throws ReadFailed when one
 *  can't be read; a table its migration hasn't made yet holds nothing. */
async function find(siteId: string, id: string): Promise<Found[]> {
  const ask = async (path: string, what: string) => { const r = await svc(path); return !r.ok && tableMissing(r) ? [] : mustRows<any>(r, `where the file is used (${what})`); };
  // an email or a proposal not sent yet comes first, so many that were can't hide it. A message in Recently deleted comes last
  const first = '&order=deleted_at.asc.nullsfirst&limit=1';
  const back = `deleted_at=gt.${enc(new Date(Date.now() - PAGE_KEEP_DAYS * 86_400_000).toISOString())}`;   // can still be put back (routes/deleted_pages.ts)
  const says = (text: unknown, what: string) => String(text ?? '').toLowerCase().includes(what);   // the row itself says it, not only the search that found it
  const [emails, settings, proposals, costs, mailed, projectMsgs, supportMsgs, services, posts, pages] = await Promise.all([
    ask(`presence_broadcasts?site_id=eq.${siteId}&body=ilike.*media:${id}*&select=id,subject,status,body,updated_at&order=sent_at.desc.nullsfirst&limit=500`, 'emails').then((r) => r.filter((b) => says(b.body, `media:${id}`))),
    ask(`presence_sales_templates?site_id=eq.${siteId}&body=ilike.*${id}*&deleted_at=is.null&select=id,name,body,updated_at&limit=100`, 'saved settings').then((r) => r.filter((t) => says(t.body, id))),
    ask(`presence_proposals?site_id=eq.${siteId}&page->cover->>photo_id=eq.${id}&select=id,deal_id,title,status,page,updated_at,deleted_at&order=sent_at.desc.nullsfirst&limit=500`, 'proposals'),
    ask(`presence_customer_costs?site_id=eq.${siteId}&receipt_media_id=eq.${id}&select=id,label,deal_id,deleted_at&limit=500`, 'costs'),
    ask(`presence_sent_emails?site_id=eq.${siteId}&files=cs.${enc(JSON.stringify([{ media_id: id }]))}&select=id,subject,files&order=created_at.desc&limit=500`, 'files sent with an email').then((r) => r.filter((m) => says(JSON.stringify(m.files), id))),
    ask(`presence_project_messages?site_id=eq.${siteId}&attachment_media_id=eq.${id}&select=id,project_id,deleted_at${first}`, 'project messages'),
    ask(`presence_support_messages?site_id=eq.${siteId}&attachment_media_id=eq.${id}&select=id,request_id,deleted_at${first}`, 'support messages'),
    ask(`presence_offerings?site_id=eq.${siteId}&media_id=eq.${id}&${back}&select=id&limit=1`, 'removed services'),
    ask(`presence_posts?site_id=eq.${siteId}&or=(hero_media_id.eq.${id},body_md.ilike.*media:${id}*)&${back}&select=id,hero_media_id,body_md,updated_at&limit=500`, 'removed posts'),
    ask(`presence_deleted_pages?site_id=eq.${siteId}&page->>blocks=ilike.*${id}*&${back}&select=id,page&limit=500`, 'deleted pages').then((r) => r.filter((p) => says(JSON.stringify(p.page), id))),
  ]);
  const out: Found[] = [];
  const add = (f: Partial<Found> & Pick<Found, 'key' | 'surface' | 'label'>) => out.push({ sent: false, site: false, holds: true, hidden: false, ...f });

  // an email: a long send goes back to "scheduled" between batches and a broken one to "draft" (lib/broadcast.ts), so
  // one that waits may be with some people already. They keep the photo they got, and the rest get the same email
  const begun = new Set(await Promise.all(emails.filter((b) => EMAIL_WAITS[b.status]).map(async (b) =>
    (await ask(`presence_broadcast_sends?site_id=eq.${siteId}&broadcast_id=eq.${b.id}&select=id&limit=1`, 'who an email went to')).length ? b.id : '')));
  for (const b of emails) {
    const waits = EMAIL_WAITS[b.status], partly = begun.has(b.id);
    add({
      key: `email ${b.id}`, surface: 'email', sent: !waits || partly, holds: b.status !== 'sent' && b.status !== 'canceled',
      label: `${named('the email', b.subject)} (${partly ? 'partly sent' : waits || 'already sent'})`,
      ...(waits && !partly ? { move: (to: string) => ({ path: `presence_broadcasts?id=eq.${b.id}&site_id=eq.${siteId}&status=eq.${b.status}&updated_at=eq.${enc(String(b.updated_at))}`, patch: { body: swapPostImage(b.body, id, to), updated_at: new Date().toISOString() } }) } : {}),
    });
  }

  for (const t of settings) {
    const name = String(t.name || '');
    if (ONLY_NOTES.has(name)) continue;
    const write = (body: (to: string) => string) => (to: string) => ({ path: `presence_sales_templates?id=eq.${t.id}&site_id=eq.${siteId}&updated_at=eq.${enc(String(t.updated_at))}`, patch: { body: body(to), updated_at: new Date().toISOString() } });
    if (name === RESERVED_NAMES.joinWelcome) {
      // the welcome email's words move; the ones that went out keep their photo, and the setting says which (past_photos)
      const { pastPhotos } = await import('./join_welcome.ts');
      let w: Record<string, unknown> = {}; try { w = JSON.parse(String(t.body)) || {}; } catch { /* it names nothing we can move */ }
      const now = says(w.body, `media:${id}`);
      if (now) add({ key: `setting ${t.id}`, surface: 'welcome', label: 'the welcome email', move: write((to) => { const next = { ...w, body: swapPostImage(w.body, id, to) }; return JSON.stringify({ ...next, ...pastPhotos(w, next) }); }) });
      if (!now || Number(w.sent) > 0) add({ key: `welcomed ${t.id}`, surface: 'welcome', label: 'the welcome emails already sent', sent: true, holds: false });
      continue;
    }
    const known = SETTINGS[name];
    add({ key: `setting ${t.id}`, surface: known?.surface || 'other', label: known?.label || 'a saved setting', sent: known ? !!known.sent : true, site: !!known?.site, holds: known ? known.holds !== false : false,
      ...(known && !known.sent ? { move: write((to) => swap(t.body, id, to)) } : {}) });
  }

  // sales item 540: a proposal on a deleted deal is on no list, so the sentence says where its deal is
  const dealIds = [...new Set(proposals.map((p) => p.deal_id).filter(Boolean))];
  const goneDeals = new Set(dealIds.length ? (await ask(`presence_deals?site_id=eq.${siteId}&id=in.(${dealIds.join(',')})&deleted_at=not.is.null&select=id&limit=500`, 'deals')).map((d) => d.id) : []);
  for (const p of proposals) {
    const draft = p.status === 'draft';
    add({
      key: `proposal ${p.id}`, surface: 'proposal', at: p.id, sent: !draft, holds: draft || p.status === 'sent' || p.status === 'accepted', hidden: !!p.deleted_at,
      label: `${named('the cover of the proposal', p.title)} (${draft ? 'draft' : PROPOSAL_WORDS[p.status] || 'already sent'}${goneDeals.has(p.deal_id) ? ', and its deal is in Recently deleted' : ''})`,
      ...(draft ? { move: (to: string) => ({ path: `presence_proposals?id=eq.${p.id}&site_id=eq.${siteId}&status=eq.draft&updated_at=eq.${enc(String(p.updated_at))}`, patch: { page: { ...p.page, cover: { ...p.page?.cover, photo_id: to } } } }) } : {}),
    });
  }
  for (const c of costs) add({ key: `cost ${c.id}`, surface: 'cost', ...(c.deal_id ? { at: c.deal_id } : {}), label: named('the receipt on the cost', c.label, 'a cost'), hidden: !!c.deleted_at, move: (to) => ({ path: `presence_customer_costs?id=eq.${c.id}&site_id=eq.${siteId}&receipt_media_id=eq.${id}`, patch: { receipt_media_id: to } }) });
  for (const m of mailed) add({ key: `sent ${m.id}`, surface: 'sent_email', label: named('a file sent with the email', m.subject), sent: true, holds: false });
  for (const m of projectMsgs) add({ key: 'project messages', surface: 'message', at: m.project_id, label: 'an attachment in a project message', sent: true, hidden: !!m.deleted_at });
  for (const m of supportMsgs) add({ key: 'support messages', surface: 'request', at: m.request_id, label: 'an attachment in a support request', sent: true, hidden: !!m.deleted_at });

  // taken off the site, and able to come back. Services in one write, whichever name it, so one put back just then moves too
  if (services.length) add({ key: 'removed services', surface: 'removed', label: 'a removed service', hidden: true, move: (to) => ({ path: `presence_offerings?site_id=eq.${siteId}&media_id=eq.${id}`, patch: { media_id: to } }) });
  for (const p of posts) {
    add({ key: `removed post ${p.id}`, surface: 'removed', label: 'a removed post', hidden: true, move: (to) => ({
      path: `presence_posts?id=eq.${p.id}&site_id=eq.${siteId}&updated_at=eq.${enc(String(p.updated_at))}`,
      patch: { ...(says(p.hero_media_id, id) ? { hero_media_id: to } : {}), ...(says(p.body_md, `media:${id}`) ? { body_md: swapPostImage(p.body_md, id, to) } : {}) },
    }) });
  }
  // the page's photos move as those of a page on the site do (lib/dam.ts); one it can't reach keeps the file
  for (const p of pages) add({ key: `deleted page ${p.id}`, surface: 'removed', label: 'a deleted page', hidden: true,
    ...(mediaIdsIn([p.page]).has(id) ? { move: (to: string) => ({ path: `presence_deleted_pages?id=eq.${p.id}&site_id=eq.${siteId}`, patch: { page: (repointSettingsMedia({ pages: [p.page] }, id, to).pages as unknown[])[0] } }) } : {}) });
  return out;
}

// ── The map drawn of the address (builder item 1280) ──
// No setting names it, only the server's own note (lib/place_map.ts), so Files said "Not on your site" of a map the Contact
// page shows, and whoever tidied up what isn't used took it off the site without a word. Files names it now. It still holds
// nothing back: deleting it in Files is how it is taken off.
export interface MapRead { note: unknown; loc: PlaceMapLoc }
/** The note and the main address, or null when one couldn't be read. */
export async function readMap(siteId: string): Promise<MapRead | null> {
  const [note, loc] = await Promise.all([
    readReservedJsonOrThrow(siteId, RESERVED_NAMES.placeMap).then((n) => ({ n }), () => null),
    svc(`presence_locations?site_id=eq.${siteId}&order=created_at.asc&limit=1&select=address_line1,address_line2,city,region,postal_code,country,goes_to_customers`).catch(() => null),
  ]);
  return note && loc?.ok && Array.isArray(loc.json) ? { note: note.n, loc: loc.json[0] } : null;
}
/** Which photo is the map and where the site shows it, by the rule its pages are drawn with (placeMapShown); null when no
 *  page does: the address changed, or every place for a map has a picture of its own. Pure. */
export function mapUse(read: MapRead, settings: Record<string, unknown> | null, library: Array<{ id: string; payload?: unknown }>): { id: string; label: string } | null {
  const map = placeMapFor(read.note, read.loc);
  if (!map) return null;
  const saved = new Map(library.map((it) => [String(it.id).toLowerCase(), it.payload]));
  // the sections as they are stored: one linked to a saved section shows what that holds, and a picture is named by its id
  const maps = (blocks: unknown) => (Array.isArray(blocks) ? blocks : []).map((b) => (b?.type === 'linked' ? saved.get(String(b.ref || '').toLowerCase()) : b) as Record<string, unknown> | undefined)
    .filter((b) => b?.type === 'map').map((b) => ({ type: 'map', address: b!.address, image: b!.image_media_id ? {} : null }));
  const pages = (Array.isArray(settings?.pages) ? settings!.pages as Array<Record<string, unknown>> : []).filter(Boolean).map((p) => ({ serves: p.serves, access: p.access, blocks: maps(p.blocks) }));
  const shown = placeMapShown({ blocks: maps(settings?.blocks), pages, place_map: { image: { alt: '', variants: {} }, address: map.address } } as unknown as SnapshotContent['settings']);
  return shown.image ? { id: map.media_id.toLowerCase(), label: `the map of your address, ${shown.contact ? 'on your Contact page' : 'in a Map section'}` } : null;
}

const plain = ({ key: _k, move: _m, ...p }: Found): FilePlace => p;

/** Every place of this site that names the file. Throws ReadFailed when one can't be read. */
export async function filePlaces(siteId: string, mediaId: string): Promise<FilePlace[]> {
  const id = String(mediaId || '').toLowerCase();
  return ID_RE.test(id) ? (await find(siteId, id)).map(plain) : [];
}

/** What a seat may read of the places. A Designer's or a Developer's sees the website and never the business, and a
 *  client's reviewer only what was shared with them (lib/site_roles.ts): what is off the website is one line for them,
 *  with no name in it. Pure. */
export function placesFor(places: FilePlace[], websiteSeat: boolean): FilePlace[] {
  const off = websiteSeat ? places.filter((p) => !p.site) : [];
  return off.length ? [...places.filter((p) => p.site), { surface: 'business', label: OFF_WEBSITE, sent: off.every((p) => p.sent), site: false, holds: off.some((p) => p.holds), hidden: false }] : places;
}
export const OFF_WEBSITE = 'something outside the website';

const ROUNDS = 4;   // a place saved again while it moves is read again and kept; one that never stops changing is said
/** Move every place the studio can still change to the new file. `moved` and `keeps` are what the answer names; `why` is
 *  the place that wouldn't change, or the read that failed: then the old file stays, and pressing again finishes it. */
export async function movePlaces(siteId: string, fromId: string, toId: string): Promise<{ ok: true; moved: FilePlace[]; keeps: FilePlace[] } | { ok: false; why: string }> {
  const from = String(fromId || '').toLowerCase(), to = String(toId || '').toLowerCase();
  if (!ID_RE.test(from) || !ID_RE.test(to) || from === to) return { ok: true, moved: [], keeps: [] };
  const moved = new Map<string, FilePlace>();
  for (let round = 0; ; round++) {
    let found: Found[];
    try { found = await find(siteId, from); } catch (e) { console.error('file places: read failed', siteId, (e as Error)?.message); return { ok: false, why: 'the read of where it is used' }; }
    const next = found.filter((f) => f.move);
    if (!next.length) return { ok: true, moved: [...moved.values()].filter((p) => !p.hidden), keeps: found.filter((f) => !f.hidden).map(plain) };
    if (round >= ROUNDS) return { ok: false, why: `${next[0].label}, which kept changing,` };
    for (const f of next) {
      const { path, patch } = f.move!(to);
      const w = await svc(path, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) }).catch(() => null);
      if (!w || !w.ok || !Array.isArray(w.json)) return { ok: false, why: f.label };
      if (w.json.length) moved.set(f.key, plain(f));   // none: it changed just before, so it is read again
    }
  }
}
