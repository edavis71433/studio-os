// ── Builder item 562: the client sites' enquiries in the studio's Inbox, from the enquiries themselves ──
// The Nov 30 hands-on test: Done on Home ("Marks it read. It stays in the Inbox.") took a client
// site's enquiry out of the studio's Inbox altogether, and out of "waiting for a reply", though
// nobody had replied. The Inbox drew those rows from Home's Needs you list (item 517), and a read
// enquiry leaves that list. They now come from the enquiries: every one on the client sites the
// studio looks after, whatever its state, newest first, as the studio's own Enquiries queue lists
// its own. A site the studio turned off on Home and in the bell (item 126) sends none, and spam
// stays in that site's own Spam. Each one waits for a reply until someone replies to it, or files
// it as not a fit (enquiryWaitsForAnswer); reading it is not an answer.
import { svc } from '../lib/db.ts';
import { filesOf } from '../lib/form_files.ts';
import { enquiryState } from '../lib/enquiry_state.ts';
import { leadReplies, leadNote } from '../routes/commercial.ts';
import { wholeMessages } from '../lib/whole_messages.ts';   // builder item 1277: an older message with every answer too
import type { ReadRows } from '../lib/own_person.ts';

/** The studio Inbox lists the newest this many; `more` says it was cut. */
export const SITE_ENQUIRIES_PAGE = 100;

/** An enquiry still waits for a reply until someone replies, or files it as not a fit. Reading
 *  it, from Home's Done or the site's own Messages, is not an answer. Pure. */
export function enquiryWaitsForAnswer(e: { status?: string | null; spam?: boolean | null }): boolean {
  const st = String(e?.status ?? 'new');
  return e?.spam !== true && (st === 'new' || st === 'read');
}

export interface SiteEnquiryRow {
  id: string; site_id: string; form_kind?: string | null; name?: string | null; email?: string | null; phone?: string | null;
  message?: string | null; status?: string | null; created_at?: string | null; fields?: unknown;
}

/** The rows the studio Inbox draws, each naming whose site it came in on. Pure. */
export function shapeSiteEnquiries(rows: SiteEnquiryRow[], names: Record<string, string>, clientOfSite: ReadonlyMap<string, string>, page = SITE_ENQUIRIES_PAGE) {
  const list = (rows || []).slice(0, page).map(({ fields, ...s }) => ({
    ...s,
    customer_name: names[String(s.site_id)] || 'A customer',   // whose site (`customer` is enquiryState's own: made a customer)
    client_id: clientOfSite.get(String(s.site_id)) || null,
    replies: leadReplies(fields), note: leadNote(fields), files: filesOf(fields),
    waits: enquiryWaitsForAnswer(s),
    ...enquiryState(s.status, null, false),
  }));
  return { enquiries: list, more: (rows || []).length > page };
}

const SITE_ID_RE = /^[0-9a-f-]{36}$/i;
const ENQUIRY_COLS = 'id,site_id,form_kind,name,email,phone,message,status,created_at,fields';
const enquiriesOn = (ids: string[]) => svc(`presence_form_submissions?site_id=in.(${ids.join(',')})&spam=eq.false&select=${ENQUIRY_COLS}&order=created_at.desc&limit=${SITE_ENQUIRIES_PAGE + 1}`);

/** The read: the active, heard client sites' enquiries (never spam), newest first. Null when it failed. */
export async function readSiteEnquiries(siteIds: string[], names: Record<string, string>, clientOfSite: ReadonlyMap<string, string>) {
  const ids = [...new Set((siteIds || []).filter((x) => SITE_ID_RE.test(String(x))))];
  if (!ids.length) return { enquiries: [], more: false };
  const r = await enquiriesOn(ids);
  if (!r.ok || !Array.isArray(r.json)) return null;
  return shapeSiteEnquiries(await wholeMessages(r.json as SiteEnquiryRow[]), names, clientOfSite);
}

// ── Sales item 206: the Inbox's slowest read, made short ──
// GET /agency/site-enquiries ran the whole portfolio gather (about twenty reads, four waits one
// after another: every client site's moments, plans, drafts, reviews, runs, notices and files)
// to learn three things: which client sites are active, whose they are and their names. This
// reads just those, and starts the enquiries' own read beside them: four waits became three on
// production's Dec 12 timings (0.7 to 0.9 s for this call). The names follow the gather's rule
// exactly (the business name a customer goes by, else the client record's), which
// tests/presence/inbox_speed_206_test.mjs checks against the gather itself.
export interface SiteEnquiryInputs { ids: string[]; clientNames: Record<string, string>; clientOfSite: Map<string, string> }
const rowsOf = (r: { ok?: boolean; json?: unknown } | null): any[] => (r && r.ok && Array.isArray(r.json) ? r.json as any[] : []);

/** The names the gather gives each site (agency/routes.ts gather: bizBySite, else the client record's name). */
export async function siteNamesLikeGather(sites: Array<{ id: string; client_id?: string | null }>, serviceLinks: Array<{ agency_site_id?: string; customer_site_id?: string; customer_client_id?: string }>, reader?: ReadRows): Promise<Record<string, string>> {
  const [{ loadCustomerNames }, { rowsOrThrow }] = await Promise.all([import('../lib/customer_names.ts'), import('../lib/own_person.ts')]);
  const read = reader || rowsOrThrow;
  const clientIds = [...new Set(sites.map((s) => String(s.client_id || '')).filter((x) => SITE_ID_RE.test(x)))];
  const nameByClient: Record<string, string> = {};
  if (clientIds.length) for (const c of await read(`clients?id=in.(${clientIds.join(',')})&select=id,name&limit=1000`).catch(() => [] as any[])) nameByClient[String(c.id)] = c.name;
  const bizBySite: Record<string, string> = {};
  try {
    const byStudio = new Map<string, typeof serviceLinks>();
    for (const l of serviceLinks) if (l.agency_site_id && l.customer_site_id && l.customer_client_id) byStudio.set(String(l.agency_site_id), [...(byStudio.get(String(l.agency_site_id)) || []), l]);
    const studios = [...byStudio];
    const named = await Promise.all(studios.map(([studioSite, ls]) => loadCustomerNames(studioSite, ls.map((l) => ({ clientId: String(l.customer_client_id), clientName: nameByClient[String(l.customer_client_id)], customerSiteId: String(l.customer_site_id) })), read)
      .catch(() => ({} as Awaited<ReturnType<typeof loadCustomerNames>>))));
    studios.forEach(([, ls], i) => { for (const l of ls) { const n = named[i][String(l.customer_client_id)]; if (n && n.name && !bizBySite[String(l.customer_site_id)]) bizBySite[String(l.customer_site_id)] = n.name; } });
  } catch { /* the stored names stand */ }
  return Object.fromEntries(sites.map((s) => [s.id, bizBySite[s.id] || nameByClient[String(s.client_id || '')] || '']));
}

/** The whole answer for GET /agency/site-enquiries: the studio's active client sites the studio
 *  still hears from (item 126), their enquiries, and whose each is. `quietOf` reads the studio's
 *  switches (it waits on the studio's own site, so it runs beside the first read). Null when the
 *  client list or the enquiries couldn't be read. */
export async function readStudioSiteEnquiries(agencyId: string, quietOf: Promise<Set<string>>) {
  const linksQ = await svc(`presence_agency_clients?agency_id=eq.${agencyId}&status=eq.active&select=site_id&limit=1000`);
  if (!linksQ.ok || !Array.isArray(linksQ.json)) return null;
  const all = [...new Set(rowsOf(linksQ).map((l) => String(l.site_id || '')).filter((x) => SITE_ID_RE.test(x)))];
  if (!all.length) return { enquiries: [], more: false };
  // the sites, whose customers they are, the switches and the enquiries themselves, side by side
  const [sitesQ, slQ, quiet, enqQ] = await Promise.all([
    svc(`presence_sites?id=in.(${all.join(',')})&select=id,client_id&limit=1000`),
    svc(`presence_service_links?customer_site_id=in.(${all.join(',')})&status=eq.active&select=agency_site_id,customer_site_id,customer_client_id&limit=1000`).catch(() => ({ ok: false, json: [] as unknown[] })),
    quietOf.catch(() => new Set<string>()),
    enquiriesOn(all),
  ]);
  const heard = all.filter((x) => !quiet.has(x.toLowerCase()));
  let enq = enqQ;
  // a site the studio turned off sends none: when one of its enquiries took a place in a full page, read again without it
  if (heard.length !== all.length && enq.ok && Array.isArray(enq.json) && (enq.json as any[]).some((e) => quiet.has(String(e.site_id).toLowerCase()))) {
    enq = heard.length ? await enquiriesOn(heard) : { ok: true, json: [] } as any;
  }
  if (!enq.ok || !Array.isArray(enq.json)) return null;
  const sites = rowsOf(sitesQ) as Array<{ id: string; client_id?: string | null }>;
  const clientOfSite = new Map(sites.filter((x) => x && x.id && x.client_id).map((x) => [String(x.id), String(x.client_id)]));
  const names = await siteNamesLikeGather(sites, rowsOf(slQ));
  const rows = (enq.json as SiteEnquiryRow[]).filter((e) => !quiet.has(String(e.site_id).toLowerCase()));
  return shapeSiteEnquiries(await wholeMessages(rows), names, clientOfSite);
}
