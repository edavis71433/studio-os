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
//     next ones go on the services (item 483),
//   · what Publish demands, asked once (item 809): a phone or an email, where they are (a street
//     address, or the towns they serve when they go to their customers) and their hours (Monday to
//     Friday 9 to 5, by appointment, or open 24 hours), so a new site isn't stopped for them later.
// Nothing here calls the AI, emails anyone or publishes anything. Every part is best-effort: a site
// is never undone for want of one of them, and the ready card says what landed.
import { svc } from '../lib/db.ts';
import { copyObject } from '../lib/media.ts';
import { isClientUpload } from '../lib/dam.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { tradeWords, vocabFor } from '../lib/industry_vocab.ts';
import { isHealthPractice } from '../lib/health_practice.ts';   // builder item 555: its Book a visit page names no treatment
import { kindWords, stockPhoto } from '../lib/cover_photo.ts';
import { townParts } from './first_draft.ts';
import { zoneOfPlace } from '../lib/business_clock.ts';   // builder item 998
import { UUID_RE } from '../lib/uuid.ts';
import { bookingPageBlocks, listWords, ownWordsPlace, startDescription, welcomePost, START_BOOKING_MIN } from '../lib/new_site_answers.ts';
import { TYPICAL_HOURS } from '../lib/site_left.ts';   // builder item 809
import type { StartAsk } from '../lib/new_site_answers.ts';
export { cleanStart } from '../lib/new_site_answers.ts';
import type { Principal } from '../../_shared/auth.ts';

export interface StartOutcome {
  services: number; area: boolean; line: boolean; description: boolean; from_record: string[];
  booking: { page: boolean; types: number } | null; blog: 'post' | 'draft' | null;
  photos: number; cover_theirs: boolean;
  /** builder item 809: what Publish demands, as it landed: how to reach them, where they are, the hours */
  facts: { contact: string[]; where: 'shop' | 'goes' | null; hours: 'typical' | 'appointment' | 'always' | null };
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
async function copyTheirPhotos(siteId: string, ownSiteId: string, clientId: string, ids: string[], businessName: string, services: readonly string[] = []): Promise<string[]> {
  if (!ids.length || !UUID_RE.test(ownSiteId) || !UUID_RE.test(clientId)) return [];
  const read = await svc(`presence_media?site_id=eq.${ownSiteId}&id=in.(${ids.join(',')})&select=id,storage_path,mime,alt_text,bytes,width,height,focal_x,focal_y,metadata,deleted_at`).catch(() => null);
  const found = rowsOf<{ id: string; storage_path: string; mime: string; alt_text?: string; bytes?: number; width?: number; height?: number; focal_x?: number; focal_y?: number; metadata?: Record<string, unknown>; deleted_at?: string | null }>(read);
  const keep = theirPhotos(ids, found, clientId);
  const byId = new Map(found.map((m) => [String(m.id).toLowerCase(), m]));
  const out: string[] = [];
  // in order: the first one picked opens the home page, the next ones go on the services. Each is described by where it
  // goes, never by the upload's own words, which are often a file name or "Client upload"
  const altFor = (n: number) => (n > 0 && services[n - 1] ? `${services[n - 1]} at ${businessName}` : `A photo from ${businessName}`).slice(0, 300);
  for (const id of keep) {
    const m = byId.get(id)!;
    const path = await copyObject(siteId, m.storage_path, m.mime || 'image/jpeg').catch(() => null);
    if (!path) continue;
    const ins = await svc('presence_media', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      site_id: siteId, storage_path: path, alt_text: altFor(out.length), mime: m.mime || '',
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
  const out: StartOutcome = { services: 0, area: false, line: false, description: false, from_record: [], booking: null, blog: null, photos: 0, cover_theirs: false, facts: { contact: [], where: null, hours: null } };
  const { siteId, ask, principal } = o;
  const facts = ask.facts || { phone: '', email: '', where: '', street: '', city: '', region: '', zip: '', area: '', hours: '' };
  try {
    // their photos first, so the opening and the services can carry them
    const photos = o.clientId && o.ownSiteId ? await copyTheirPhotos(siteId, o.ownSiteId, o.clientId, ask.photos, o.name, ask.about.services).catch(() => []) : [];
    out.photos = photos.length;
    if (photos[0]) {
      const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, cover_media_id: photos[0] }) }).catch(() => null);
      out.cover_theirs = !!w?.ok;
      if (w?.ok) await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'update', summary: 'Opened the home page with one of their own photos', principal, provenance: 'human', fields: ['cover_media_id'] }).catch(() => {});
    }
    // the identity: their line, where they work, a description from their own words, their phone and email
    const identR = await svc(`presence_identity?site_id=eq.${siteId}&select=tagline,opening_more,description,service_area,phone,email&limit=1`).catch(() => null);
    const identRow = rowsOf<Record<string, string | null>>(identR)[0] || null, ident = identRow || {};
    const empty = (k: string) => !String(ident[k] || '').trim();
    const fill: Record<string, string> = {};
    // their words: under the name when they fit its 140 characters, else whole as the opening's second line
    const own = ownWordsPlace(ask.about.different);
    if (own.tagline && empty('tagline')) fill.tagline = own.tagline;
    if (own.opening_more && empty('opening_more')) fill.opening_more = own.opening_more;
    // builder item 809: the towns they serve, as typed, before the town the words are about
    if (facts.where === 'goes' && facts.area && empty('service_area')) fill.service_area = facts.area;
    if (ask.about.town && empty('service_area') && !fill.service_area) fill.service_area = ask.about.town;
    const desc = startDescription(ask.about);
    if (desc && empty('description')) fill.description = desc;
    // builder item 809: the phone and email typed in + New site, else (item 484) their record's
    if (facts.phone && empty('phone')) fill.phone = facts.phone;
    if (facts.email && empty('email')) fill.email = facts.email;
    const typed = (['phone', 'email'] as const).filter((k) => k in fill);
    const rec = o.record || {};
    if (rec.phone && empty('phone') && !fill.phone) fill.phone = String(rec.phone).slice(0, 32);
    if (rec.email && empty('email') && !fill.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(rec.email))) fill.email = String(rec.email).slice(0, 254);
    if (Object.keys(fill).length && identR?.ok) {
      // the row the site was made with, else a new one with its name: what landed is what is said
      const w = identRow
        ? await svc(`presence_identity?site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(fill) }).catch(() => null)
        : await svc('presence_identity', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: siteId, business_name: o.name, description: '', phone: '', email: '', ...fill }) }).catch(() => null);
      if (rowsOf(w).length) {
        out.line = 'tagline' in fill || 'opening_more' in fill; out.area = 'service_area' in fill; out.description = 'description' in fill;
        out.from_record = (['phone', 'email'] as const).filter((k) => k in fill && !typed.includes(k));
        out.facts.contact = [...typed];
        const said = [out.line ? 'their own words under the name' : '', out.area ? 'where they work' : '', out.description ? 'a line on what they offer' : '', ...typed.map((k) => `their ${k}`), ...out.from_record.map((k) => `their ${k} from their record`)].filter(Boolean);
        await writeChangeEvent({ siteId, entityType: 'identity', entityId: null, action: 'update', summary: `Added ${listWords(said)} from the new-site questions`, principal, provenance: 'human', fields: Object.keys(fill) }).catch(() => {});
      }
    }
    // builder item 584: the town is the City (and State) box too, as the first draft does, when they're empty.
    // Builder item 809: and where they are and their hours, as + New site asked, so Publish has them: a street
    // address, or that they go to their customers; Monday to Friday 9 to 5, by appointment, or open 24 hours.
    // Only what was said, over boxes still empty. A read that fails writes nothing.
    const place = townParts(ask.about.town);
    if (place.city || facts.where || facts.hours) {
      const locR = await svc(`presence_locations?site_id=eq.${siteId}&select=*&order=created_at.asc&limit=1`).catch(() => null);
      const loc = rowsOf<Record<string, unknown> & { id?: string }>(locR)[0];
      if (locR?.ok) {
        const blank = (k: string) => !String((loc || {})[k] ?? '').trim();
        const at: Record<string, unknown> = {};
        if (facts.where === 'shop') {
          if (facts.street && blank('address_line1')) at.address_line1 = facts.street;
          if (facts.city && blank('city')) at.city = facts.city;
          if (facts.region && blank('region')) at.region = facts.region;
          if (facts.zip && blank('postal_code')) at.postal_code = facts.zip;
          if (loc?.goes_to_customers === true) at.goes_to_customers = false;
        } else if (facts.where === 'goes' && loc?.goes_to_customers !== true) at.goes_to_customers = true;
        if (place.city && blank('city') && !at.city) { at.city = place.city; if (place.region && blank('region') && !at.region) at.region = place.region; }
        const noWeek = !Array.isArray(loc?.hours) || !(loc!.hours as unknown[]).length;
        if (facts.hours === 'typical' && noWeek) { at.hours = TYPICAL_HOURS; if (String(loc?.hours_mode || '')) at.hours_mode = ''; }
        else if ((facts.hours === 'appointment' || facts.hours === 'always') && !String(loc?.hours_mode || '')) at.hours_mode = facts.hours;
        // builder item 998: its town's own clock, for the site and for Bookings (a kit's settings may be in already); every site started on Pacific time
        if ('city' in at) Object.assign(at, zoneOfPlace({ city: at.city, region: at.region ?? loc?.region }));
        if (at.timezone) await svc(`presence_booking_settings?site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ timezone: at.timezone }) }).catch(() => null);
        if (Object.keys(at).length) {
          const w = await (loc?.id ? svc(`presence_locations?id=eq.${loc.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(at) })
            : svc('presence_locations', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ site_id: siteId, ...at }) })).catch(() => null);
          if (w?.ok) {
            const addr = ['address_line1', 'postal_code'].some((k) => k in at);
            out.facts.where = facts.where === 'shop' && addr ? 'shop' : facts.where === 'goes' && 'goes_to_customers' in at ? 'goes' : null;
            out.facts.hours = 'hours' in at ? 'typical' : at.hours_mode === 'appointment' || at.hours_mode === 'always' ? at.hours_mode as 'appointment' | 'always' : null;
            const said = [addr ? 'their address' : '', 'goes_to_customers' in at && at.goes_to_customers ? 'that they go to their customers' : '', !addr && 'city' in at ? 'their town' : '', out.facts.hours ? 'their hours' : ''].filter(Boolean);
            if (said.length && (out.facts.where || out.facts.hours)) await writeChangeEvent({ siteId, entityType: 'location', entityId: null, action: 'update', summary: `Added ${listWords(said)} from the new-site questions`, principal, provenance: 'human', fields: Object.keys(at) }).catch(() => {});
          }
        }
      }
    }
    // the services, filed under the trade's word ("Services", "Menu", "Classes")
    const category = tradeWords(vocabFor(o.industry || 'generic')).category;
    const had = rowsOf<{ name: string }>(await svc(`presence_offerings?site_id=eq.${siteId}&deleted_at=is.null&select=name&limit=200`).catch(() => null)).map((r) => String(r.name || '').trim().toLowerCase());
    const newOnes = ask.about.services.filter((s) => !had.includes(s.toLowerCase()));
    if (newOnes.length) {
      const ins = await svc('presence_offerings', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(newOnes.map((name, i) => ({
        site_id: siteId, name, category, description: '', price_text: '', is_visible: true, sort_order: had.length + i + 1, media_id: photos[i + 1] || null,   // builder item 885: on every row, or the database refuses them all
      }))) }).catch(() => null);
      const made = rowsOf<{ id: string; name: string; media_id?: string | null }>(ins);
      out.services = made.length;
      if (out.services) await writeChangeEvent({ siteId, entityType: 'offering', entityId: null, action: 'create', summary: `Added ${out.services} ${out.services === 1 ? 'service' : 'services'} from the new-site questions`, principal, provenance: 'human', fields: ['name'] }).catch(() => {});
      // a photo on each, as the draft beside the questions showed: their own first (above), else a stock photo of the
      // service when the library answers, the same one the first draft would fetch (it skips a service with a photo)
      const kind = kindWords(o.industry);
      await Promise.all(made.filter((m) => !m.media_id).map(async (m) => {
        const id = await stockPhoto(siteId, `${m.name} ${kind}`, false, m.name).catch(() => null);
        if (id) await svc(`presence_offerings?id=eq.${m.id}&site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ media_id: id }) }).catch(() => null);
      }));
    }
    // item 482: the booking page, with what can be booked from those services. Each is made a booking service of an
    // hour, switched off: none can be booked until the owner checks its length and switches it on in Bookings, even
    // where online booking is already on.
    if (ask.make.booking) {
      const types = rowsOf<{ name: string; duration_min?: number; price_cents?: number | null; active?: boolean }>(await svc(`presence_appointment_types?site_id=eq.${siteId}&deleted_at=is.null&select=name,duration_min,price_cents,active&order=sort_order.asc&limit=60`).catch(() => null));
      const have = new Set(types.map((t) => String(t.name || '').trim().toLowerCase()));
      const toMake = ask.about.services.filter((s) => !have.has(s.toLowerCase()));
      let made = 0;
      if (toMake.length) {
        const ins = await svc('presence_appointment_types', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(toMake.map((name, i) => ({
          site_id: siteId, name, duration_min: START_BOOKING_MIN, active: false, sort_order: types.length + i,
        }))) }).catch(() => null);
        made = rowsOf(ins).length;
      }
      const bookable = [...types, ...toMake.slice(0, made)];
      const setR = await svc(`presence_settings?site_id=eq.${siteId}&select=pages,nav&limit=1`).catch(() => null);
      const set = rowsOf<{ pages?: Array<{ slug?: string }> | null; nav?: Array<Record<string, unknown>> | null }>(setR)[0] || {};
      const pages = Array.isArray(set.pages) ? set.pages : [];
      let page = pages.some((p) => p && p.slug === 'book-a-visit');
      if (!page && setR?.ok) {
        const nav = Array.isArray(set.nav) && set.nav.length ? [...set.nav, { label: 'Book a visit', href: '/book-a-visit/' }] : null;
        // builder item 704: one that goes to its customers gets words for a visit at their place (the place as saved above)
        const goesOut = rowsOf<{ goes_to_customers?: boolean }>(await svc(`presence_locations?site_id=eq.${siteId}&select=goes_to_customers&order=created_at.asc&limit=1`).catch(() => null))[0]?.goes_to_customers === true;
        const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({
          site_id: siteId, pages: [...pages, { slug: 'book-a-visit', title: 'Book a visit', blocks: bookingPageBlocks(bookable, { goesOut, health: isHealthPractice(o.industry) }) }], ...(nav ? { nav } : {}),
        }) }).catch(() => null);
        page = !!w?.ok;
        if (page) await writeChangeEvent({ siteId, entityType: 'settings', entityId: null, action: 'create', summary: `Added the Book a visit page${made ? `, with ${made} ${made === 1 ? 'service' : 'services'} to book, switched off until their lengths are checked` : ''}`, principal, provenance: 'human', fields: nav ? ['pages', 'nav'] : ['pages'] }).catch(() => {});
      }
      // review Dec 13 (report 11 #6): the home page's main button books there, unless the owner gave a booking link. It
      // could only take a full https address, so a new site opened with "See our services" and the owner published, copied
      // the live address in and published again
      if (page) {
        const idR = await svc(`presence_identity?site_id=eq.${siteId}&select=booking_url&limit=1`).catch(() => null);
        if (idR?.ok && !String(rowsOf<{ booking_url?: string }>(idR)[0]?.booking_url || '').trim()) {
          const w = await svc(`presence_identity?site_id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ booking_url: '/book-a-visit/' }) }).catch(() => null);
          if (w?.ok) await writeChangeEvent({ siteId, entityType: 'identity', entityId: null, action: 'update', summary: 'Pointed the main button at the Book a visit page', principal, provenance: 'human', fields: ['booking_url'] }).catch(() => {});
        }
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
          if (w?.ok) { out.blog = 'post'; await writeChangeEvent({ siteId, entityType: 'post', entityId: null, action: 'create', summary: 'Added a first post to the blog from the new-site questions', principal, provenance: 'human', fields: ['title', 'body_md'] }).catch(() => {}); }
        }
      }
    }
  } catch (e) {
    console.warn('[start] the new-site answers didn’t all land:', String(e).slice(0, 200));
  }
  return out;
}
