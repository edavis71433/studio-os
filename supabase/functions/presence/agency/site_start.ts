// ── What + New site's questions put on a new site, before any AI (builder items 481 to 484) ──────
// A believable first draft took 22 presses and 5 to 12 minutes (the Nov 29 review): the studio typed
// three services, a town and a tone into + New site, and none of it reached the site unless the AI
// first draft was ticked and came back. The answers are the owner's facts, so they now land as they
// are when the site is made, AI or not:
//   · the three things they offer become the site's services (names only; the first draft, when
//     ticked, writes a line for each on the same services, never a second set),
//   · the town is where the site says it works,
//   · what makes them different, in their own words, is the opening's line under the name,
//   · a customer's phone and email from their record go into Business details (item 484),
//   · a booking page, when ticked: Book a visit, with "What you can book" filled from those services,
//     each made a booking service of an hour, and online booking left off until the owner confirms
//     the lengths and turns it on in Bookings (item 482),
//   · a blog, when ticked: a first post. With the first draft ticked the writer writes it; without,
//     a short welcome built only from their own answers, so the Updates page is in the menu (item 482),
//   · their own photos, sent to their project and picked in + New site from their questionnaire's
//     answers, copied into the site in place of the stand-ins: the first opens the home page, the
//     next ones go on the services (item 483).
// Nothing here calls the AI, emails anyone or publishes anything. Every part is best-effort: a site
// is never undone for want of one of them, and the ready card says what landed.
import { svc } from '../lib/db.ts';
import { copyObject } from '../lib/media.ts';
import { isClientUpload } from '../lib/dam.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { tradeWords, vocabFor } from '../lib/industry_vocab.ts';
import { listReadyPages } from '../lib/page_layouts.ts';
import { UUID_RE } from '../lib/uuid.ts';
import type { StoredBlock } from '../lib/site_blocks.ts';
import type { Principal } from '../../_shared/auth.ts';

export interface StartAbout { services: string[]; town: string; different: string }
export interface StartMake { booking: boolean; blog: boolean; draft: boolean }
export interface StartAsk { about: StartAbout; make: StartMake; photos: string[] }
export interface StartOutcome {
  services: number; area: boolean; line: boolean; description: boolean; from_record: string[];
  booking: { page: boolean; types: number } | null; blog: 'post' | 'draft' | null;
  photos: number; cover_theirs: boolean;
}

/** The longest an answer may be: a service and a town as + New site's boxes take them, their own words a little more. */
export const START_MAX = { service: 80, town: 80, different: 300 } as const;
/** Their photos, at most: one to open the home page, one on each of the three services. */
export const START_PHOTOS_MAX = 4;
/** The length every booking service made here starts at, for the owner to confirm in Bookings. */
export const START_BOOKING_MIN = 60;

const line = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The answers as + New site sent them, made safe: up to three services (no repeats), a town, their words, the
 *  ticks and up to four photo ids. Pure. */
export function cleanStart(b: unknown): StartAsk {
  const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const about = (o.about && typeof o.about === 'object' ? o.about : {}) as Record<string, unknown>;
  const make = (o.make && typeof o.make === 'object' ? o.make : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const services = (Array.isArray(about.services) ? about.services : []).map((s) => line(s, START_MAX.service)).filter((s) => {
    const k = s.toLowerCase(); if (!s || seen.has(k)) return false; seen.add(k); return true;
  }).slice(0, 3);
  const photos = [...new Set((Array.isArray(o.photos) ? o.photos : []).map((x) => String(x || '').toLowerCase()).filter((x) => UUID_RE.test(x)))].slice(0, START_PHOTOS_MAX);
  return {
    about: { services, town: line(about.town, START_MAX.town), different: line(about.different, START_MAX.different) },
    make: { booking: make.booking === true, blog: make.blog === true, draft: make.draft === true },
    photos,
  };
}

/** "A, B and C". Pure. */
export function listWords(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** A service as it reads inside a sentence: "Drain cleaning" becomes "drain cleaning", but a name keeps its capitals
 *  ("LED lighting", "Sunday Brunch"). Pure. */
export function midSentence(s: string): string {
  return /^[A-Z][a-z']*(\s+[a-z0-9].*)?$/.test(s) || /^[A-Z][a-z']*$/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** The site's description from their answers alone, or '' without a service: "Leak repair, water heaters and drain
 *  cleaning in Burbank, CA." Only their own words, joined; nothing added. Pure. */
export function startDescription(a: StartAbout): string {
  if (!a.services.length) return '';
  const words = listWords(a.services.map((s, i) => (i ? midSentence(s) : s)));
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${a.town ? ` in ${a.town}` : ''}.`.slice(0, 500);
}

/** A booking service's length in words: "1 hour", "45 minutes", "1 hour 30 minutes". Pure. */
export function lengthWords(min: number): string {
  const m = Math.max(0, Math.round(Number(min) || 0)), h = Math.floor(m / 60), r = m % 60;
  const hours = h ? `${h} hour${h === 1 ? '' : 's'}` : '', mins = r ? `${r} minute${r === 1 ? '' : 's'}` : '';
  return [hours, mins].filter(Boolean).join(' ') || '0 minutes';
}

/** Item 482: the Book a visit page's sections with "What you can book" filled from the services to book, each with
 *  its length (and its price when it has one), in place of "A service, Another service, One more". The rest of the
 *  ready-made page as Add a page brings it. With nothing to book, the page as it is. Pure. */
export function bookingPageBlocks(bookable: ReadonlyArray<{ name: string; duration_min: number; price_text?: string | null }>): StoredBlock[] {
  const page = listReadyPages().find((p) => p.key === 'book_a_visit');
  const blocks = structuredClone(page ? page.blocks : []) as unknown as Array<Record<string, unknown>>;
  const items = bookable.filter((t) => String(t.name || '').trim()).slice(0, 12);
  return blocks.map((b) => {
    const out = { ...b };
    if (typeof out.id === 'string') out.id = `${out.type}_${out.id}`;   // the editor's own ids for a page it adds
    if (b.type === 'cards' && b.id === 'bookable' && items.length) {
      out.cards = items.map((t) => ({ heading: String(t.name).trim().slice(0, 120), text: [lengthWords(t.duration_min), String(t.price_text || '').trim()].filter(Boolean).join(' · ') }));
    }
    return out;
  }) as unknown as StoredBlock[];
}

/** Item 482: a blog's first post from their answers alone, when there's no first draft to write one. Null with
 *  nothing to say. Pure. */
export function welcomePost(name: string, a: StartAbout): { title: string; slug: string; body_md: string; excerpt: string } | null {
  const biz = line(name, 120);
  if (!biz || (!a.services.length && !a.different)) return null;
  const parts = [
    `Welcome to ${biz}’s new website.`,
    a.services.length ? `We offer ${listWords(a.services.map(midSentence))}${a.town ? ` in ${a.town}` : ''}.` : '',
    a.different ? a.different.replace(/([^.!?])$/, '$1.') : '',
    'Have a look around, and get in touch any time.',
  ].filter(Boolean);
  return { title: 'Welcome to our new website', slug: 'welcome-to-our-new-website', body_md: parts.join('\n\n'), excerpt: parts.slice(0, 2).join(' ').slice(0, 300) };
}

/** Which of these photos may come to the new site: client uploads on the studio's own site, sent by this customer,
 *  pictures only, in the order picked. Pure over the rows read. */
export function theirPhotos(ids: readonly string[], rows: ReadonlyArray<{ id: string; mime?: string | null; metadata?: Record<string, unknown> | null; deleted_at?: string | null }>, clientId: string): string[] {
  const ok = new Map(rows.filter((r) => !r.deleted_at && /^image\/(jpeg|png|webp)$/.test(String(r.mime || ''))
    && isClientUpload({ metadata: r.metadata || {} } as never) && String((r.metadata || {}).upload_customer || '') === clientId).map((r) => [String(r.id).toLowerCase(), true]));
  return ids.filter((id) => ok.has(String(id).toLowerCase()));
}

const rowsOf = <T,>(r: { ok?: boolean; json?: unknown } | null | undefined): T[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);

/** Copies their photos into the site and returns the new ids, in order. Each copy is the site's own file. */
async function copyTheirPhotos(siteId: string, ownSiteId: string, clientId: string, ids: string[], businessName: string): Promise<string[]> {
  if (!ids.length || !UUID_RE.test(ownSiteId) || !UUID_RE.test(clientId)) return [];
  const read = await svc(`presence_media?site_id=eq.${ownSiteId}&id=in.(${ids.join(',')})&select=id,storage_path,mime,alt_text,bytes,width,height,focal_x,focal_y,metadata,deleted_at`).catch(() => null);
  const found = rowsOf<{ id: string; storage_path: string; mime: string; alt_text?: string; bytes?: number; width?: number; height?: number; focal_x?: number; focal_y?: number; metadata?: Record<string, unknown>; deleted_at?: string | null }>(read);
  const keep = theirPhotos(ids, found, clientId);
  const byId = new Map(found.map((m) => [String(m.id).toLowerCase(), m]));
  const out: string[] = [];
  for (const id of keep) {   // in order: the first one picked opens the home page
    const m = byId.get(id)!;
    const path = await copyObject(siteId, m.storage_path, m.mime || 'image/jpeg').catch(() => null);
    if (!path) continue;
    const ins = await svc('presence_media', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      site_id: siteId, storage_path: path, alt_text: String(m.alt_text || '').trim().length >= 3 ? m.alt_text : `A photo from ${businessName}`.slice(0, 300), mime: m.mime || '',
      bytes: m.bytes ?? null, width: m.width ?? null, height: m.height ?? null, focal_x: m.focal_x ?? null, focal_y: m.focal_y ?? null,
      metadata: { copied_from: 'their questionnaire answers', client_upload: true }, asset_status: 'approved',
    }) }).catch(() => null);
    const nid = rowsOf<{ id: string }>(ins)[0]?.id;
    if (nid) out.push(String(nid));
  }
  return out;
}

/** Puts the answers on the new site. `own` is the studio's own site (where a customer's photos are); `clientId` the
 *  customer's record when the site is made for one. Never throws. */
export async function startSite(o: {
  siteId: string; name: string; industry: string; ask: StartAsk; principal: Principal;
  clientId?: string | null; ownSiteId?: string | null; record?: { phone?: string; email?: string } | null;
}): Promise<StartOutcome> {
  const out: StartOutcome = { services: 0, area: false, line: false, description: false, from_record: [], booking: null, blog: null, photos: 0, cover_theirs: false };
  const { siteId, ask, principal } = o;
  const event = (summary: string, entityType: string, fields: string[]) => writeChangeEvent({ siteId, entityType, entityId: null, action: 'update', summary, principal, provenance: 'human', fields }).catch(() => {});
  try {
    // their photos first, so the opening and the services can carry them
    const photos = o.clientId && o.ownSiteId ? await copyTheirPhotos(siteId, o.ownSiteId, o.clientId, ask.photos, o.name).catch(() => []) : [];
    out.photos = photos.length;
    if (photos[0]) {
      const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, cover_media_id: photos[0] }) }).catch(() => null);
      out.cover_theirs = !!w?.ok;
      if (w?.ok) await event('Opened the home page with one of their own photos', 'settings', ['cover_media_id']);
    }
    // the identity: their line, where they work, a description from their own words, their phone and email
    const identR = await svc(`presence_identity?site_id=eq.${siteId}&select=tagline,description,service_area,phone,email&limit=1`).catch(() => null);
    const ident = rowsOf<Record<string, string | null>>(identR)[0] || {};
    const empty = (k: string) => !String(ident[k] || '').trim();
    const fill: Record<string, string> = {};
    if (ask.about.different && empty('tagline')) fill.tagline = ask.about.different;
    if (ask.about.town && empty('service_area')) fill.service_area = ask.about.town;
    const desc = startDescription(ask.about);
    if (desc && empty('description')) fill.description = desc;
    const rec = o.record || {};
    if (rec.phone && empty('phone')) fill.phone = String(rec.phone).slice(0, 32);
    if (rec.email && empty('email') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(rec.email))) fill.email = String(rec.email).slice(0, 254);
    if (Object.keys(fill).length && identR?.ok) {
      const w = await svc(`presence_identity?site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fill) }).catch(() => null);
      if (w?.ok) {
        out.line = 'tagline' in fill; out.area = 'service_area' in fill; out.description = 'description' in fill;
        out.from_record = (['phone', 'email'] as const).filter((k) => k in fill);
        const said = [out.line ? 'their own words under the name' : '', out.area ? 'where they work' : '', out.description ? 'a line on what they offer' : '', ...out.from_record.map((k) => `their ${k} from their record`)].filter(Boolean);
        await event(`Added ${listWords(said)} from the new-site questions`, 'identity', Object.keys(fill));
      }
    }
    // the services, filed under the trade's word ("Services", "Menu", "Classes")
    const category = tradeWords(vocabFor(o.industry || 'generic')).category;
    const had = rowsOf<{ name: string }>(await svc(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&select=name&limit=200`).catch(() => null)).map((r) => String(r.name || '').trim().toLowerCase());
    const newOnes = ask.about.services.filter((s) => !had.includes(s.toLowerCase()));
    if (newOnes.length) {
      const ins = await svc('presence_offerings', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(newOnes.map((name, i) => ({
        site_id: siteId, name, category, description: '', price_text: '', is_visible: true, sort_order: had.length + i + 1, ...(photos[i + 1] ? { media_id: photos[i + 1] } : {}),
      }))) }).catch(() => null);
      out.services = rowsOf(ins).length;
      if (out.services) await event(`Added ${out.services} ${out.services === 1 ? 'service' : 'services'} from the new-site questions`, 'offering', ['name']);
    }
    // item 482: the booking page, with what can be booked from those services
    if (ask.make.booking) {
      const types = rowsOf<{ name: string; duration_min: number; price_cents?: number | null }>(await svc(`presence_appointment_types?site_id=eq.${siteId}&deleted_at=is.null&select=name,duration_min,price_cents&order=sort_order.asc&limit=60`).catch(() => null));
      const have = new Set(types.map((t) => String(t.name || '').trim().toLowerCase()));
      const toMake = ask.about.services.filter((s) => !have.has(s.toLowerCase()));
      let made = 0;
      if (toMake.length) {
        const ins = await svc('presence_appointment_types', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(toMake.map((name, i) => ({
          site_id: siteId, name, duration_min: START_BOOKING_MIN, active: true, sort_order: types.length + i,
        }))) }).catch(() => null);
        made = rowsOf(ins).length;
      }
      const bookable = [...types.map((t) => ({ name: t.name, duration_min: t.duration_min, price_text: t.price_cents != null ? `$${(t.price_cents / 100).toFixed(t.price_cents % 100 ? 2 : 0)}` : '' })),
        ...toMake.slice(0, made).map((name) => ({ name, duration_min: START_BOOKING_MIN }))];
      const setR = await svc(`presence_settings?site_id=eq.${siteId}&select=pages,nav&limit=1`).catch(() => null);
      const set = rowsOf<{ pages?: Array<{ slug?: string }> | null; nav?: Array<Record<string, unknown>> | null }>(setR)[0] || {};
      const pages = Array.isArray(set.pages) ? set.pages : [];
      let page = pages.some((p) => p && p.slug === 'book-a-visit');
      if (!page && setR?.ok) {
        const nav = Array.isArray(set.nav) && set.nav.length ? [...set.nav, { label: 'Book a visit', href: '/book-a-visit/' }] : null;
        const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({
          site_id: siteId, pages: [...pages, { slug: 'book-a-visit', title: 'Book a visit', blocks: bookingPageBlocks(bookable) }], ...(nav ? { nav } : {}),
        }) }).catch(() => null);
        page = !!w?.ok;
        if (page) await event(`Added the Book a visit page${made ? `, with ${made} ${made === 1 ? 'service' : 'services'} to book at an hour each` : ''}`, 'settings', nav ? ['pages', 'nav'] : ['pages']);
      }
      out.booking = { page, types: made };
    }
    // item 482: the blog. The first draft writes its post; without one, a welcome from their own answers
    if (ask.make.blog) {
      if (ask.make.draft) out.blog = 'draft';
      else {
        const post = welcomePost(o.name, ask.about);
        const have = rowsOf(await svc(`presence_posts?site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=1`).catch(() => null)).length;
        if (post && !have) {
          const w = await svc('presence_posts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
            site_id: siteId, ...post, status: 'published', published_at: new Date().toISOString(), noindex: false,
          }) }).catch(() => null);
          if (w?.ok) { out.blog = 'post'; await event('Added a first post to the blog from the new-site questions', 'post', ['title', 'body_md']); }
        }
      }
    }
  } catch (e) {
    console.warn('[start] the new-site answers didn’t all land:', String(e).slice(0, 200));
  }
  return out;
}
