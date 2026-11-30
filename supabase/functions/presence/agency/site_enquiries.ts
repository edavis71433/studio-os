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

/** The read: the active, heard client sites' enquiries (never spam), newest first. Null when it failed. */
export async function readSiteEnquiries(siteIds: string[], names: Record<string, string>, clientOfSite: ReadonlyMap<string, string>) {
  const ids = [...new Set((siteIds || []).filter((x) => /^[0-9a-f-]{36}$/i.test(String(x))))];
  if (!ids.length) return { enquiries: [], more: false };
  const r = await svc(`presence_form_submissions?site_id=in.(${ids.join(',')})&spam=eq.false&select=id,site_id,form_kind,name,email,phone,message,status,created_at,fields&order=created_at.desc&limit=${SITE_ENQUIRIES_PAGE + 1}`);
  if (!r.ok || !Array.isArray(r.json)) return null;
  return shapeSiteEnquiries(r.json as SiteEnquiryRow[], names, clientOfSite);
}
