// ── The trash for sites, and deleted pages kept 30 days (builder list item 154) ──
// Wix's way, on our own rows: "Move to trash" on a site's menu takes it offline and
// out of every list; for TRASH_DAYS one press restores it (still offline until it is
// published or brought back online), then it is deleted for good (ops/site_trash.ts).
// Deleted pages: every page that leaves a draft is kept PAGE_KEEP_DAYS by a database
// trigger (migration 0154), and Versions lists them with Put back
// (routes/deleted_pages.ts). Pure: the routes and the job do the reads and writes.

import { dayWords, LONG_DAY } from './day_in.ts';

export const TRASH_DAYS = 90;
export const PAGE_KEEP_DAYS = 30;
const DAY = 86_400_000;

/** When something put away at `at` goes for good, `days` later. Null for no date. Pure. */
export function goesAt(at: string | null | undefined, days: number): string | null {
  const t = Date.parse(String(at || ''));
  return Number.isFinite(t) ? new Date(t + days * DAY).toISOString() : null;
}

/** Whole days left before `at + days`, never below 0. Null for no date. Pure. */
export function daysLeft(nowIso: string, at: string | null | undefined, days: number): number | null {
  const end = goesAt(at, days);
  if (!end) return null;
  return Math.max(0, Math.ceil((Date.parse(end) - Date.parse(nowIso)) / DAY));
}

/** Is this trashed site due to be deleted for good? Pure. */
export function trashDue(nowIso: string, trashedAt: string | null | undefined): boolean {
  const end = goesAt(trashedAt, TRASH_DAYS);
  return !!end && Date.parse(end) <= Date.parse(nowIso);
}

// ── Item 204: the owner is told (Nov 12 review, finding 94) ──
// A studio's Move to trash took a client's live site offline, and 90 days later its hosting
// was deleted, even when the client had their own sign-in; nobody told them. Now the owner
// of a site with an owner gets an email when it goes in the trash, and the 90-day job only
// lets go of it: the site, the sign-in and the files stay the owner's, and they get a
// second email. Only a site with no owner (made with "+ New site", never invited) is
// deleted for good by itself (ops/site_trash.ts).
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const longDate = (iso: string | null | undefined, tz?: string | null) => dayWords(iso, tz, LONG_DAY);   // builder item 735: `tz` is the reader's own zone, the site's

/** The owner's email when their studio moves the site to its trash. Pure. */
export function trashedEmail(o: { studio: string; site: string; wasLive: boolean; goesAt: string | null; studioEmail?: string; tz?: string | null }): { subject: string; html: string } {
  const when = longDate(o.goesAt, o.tz);
  return {
    subject: `${o.studio} moved ${o.site} to its trash`,
    html: `<p>${esc(o.studio)} moved your website, ${esc(o.site)}, to its trash in Studio OS${o.wasLive ? ' and took it offline' : ''}.</p>` +
      `<p>Nothing has been deleted. ${esc(o.studio)} can bring it back with one click${when ? ` until ${esc(when)}` : ''}.</p>` +
      `<p>${when ? `After that, ${esc(o.studio)}` : `Later, ${esc(o.studio)}`} stops looking after it, but your website, your sign-in and your files stay yours. Nothing of yours is deleted without you.</p>` +
      `<p>Didn’t expect this? Ask ${esc(o.studio)}${o.studioEmail ? ` at ${esc(o.studioEmail)}` : ''}, or reply to this email.</p>`,
  };
}

/** The owner's email when, 90 days on, the studio lets go of the site. Pure. */
export function letGoEmail(o: { studio: string; site: string; wasLive: boolean; since: string | null; tz?: string | null }): { subject: string; html: string } {
  const since = longDate(o.since, o.tz);
  return {
    subject: `${o.studio} no longer looks after ${o.site}`,
    html: `<p>${esc(o.studio)} put your website, ${esc(o.site)}, in its trash${since ? ` on ${esc(since)}` : ''} and didn’t bring it back, so it no longer looks after it.</p>` +
      `<p>Nothing was deleted: your website, your sign-in and your files are still yours.${o.wasLive ? ' The website is offline.' : ''}</p>` +
      `<p>To put it back online or take it somewhere else, reply to this email and we’ll help.</p>`,
  };
}

/** Builder item 615 (Eric, Nov 30): both owner emails above went out even for a site never
 *  published here, as with a Hosted elsewhere workspace whose website lives on another platform,
 *  so its owner read that their website was in a trash. Only a site published here tells its
 *  owner, at Move to trash and at the 90-day let-go alike; otherwise the answer says why. Pure. */
export function trashOwnerNotice(site: { last_published_at?: string | null }): { tell: boolean; reason: string } {
  return site.last_published_at ? { tell: true, reason: '' } : { tell: false, reason: 'Nothing went to its owner: this website was never published here, so nothing of theirs comes down.' };
}

// ── Builder item 676 (Dec 13 review, report 06 #4): the let-go keeps the studio's customers ──
// Eric, Dec 13: "do what you think is best". The coordinator's decision: the four Hosted elsewhere
// workspaces of real clients moved to the Trash on Nov 30 stay removed, with no watching, no sign-in
// and no email to anyone, and when their 90 days end the let-go removes only the workspace. The four
// stay customers: never the customer record, its contacts, deals, invoices, documents, files or
// history. Before this, a workspace with an owner was only taken off the studio's list and kept for
// ever with its plan paused, and a customer's workspace nobody signs in to took the customer record
// with it (the account was closed and its name became "Deleted account").
/** What the 90-day let-go does with one site. Pure.
 *  · remove_workspace: the site belongs to one of a studio's customers (an active link on Customers)
 *    and holds nothing that is someone else's: nobody signs in to it, or it never had a website here
 *    (a Hosted elsewhere workspace never published here). The workspace goes, its hosting first when
 *    it has any; the customer and everything filed under them stays, and nobody is emailed.
 *  · hand_back (item 204): someone signs in to it and it holds their website: it stays theirs.
 *  · delete: nobody's site and nobody's customer: deleted for good, the account with it. */
export type LetGoKind = 'remove_workspace' | 'hand_back' | 'delete';
export function letGoKind(f: { owned: boolean; customer: boolean; edition?: string | null; published?: boolean }): LetGoKind {
  if (f.customer && (!f.owned || (f.edition === 'monitor' && !f.published))) return 'remove_workspace';
  return f.owned ? 'hand_back' : 'delete';
}

export interface TrashLink { site_id: string; trashed_at?: string | null; trashed_by?: string | null; trashed_was_live?: boolean | null }
/** The Trash at the foot of Sites: newest first, each with its day of going and
 *  the days left. Pure. */
export function buildTrash(links: TrashLink[], names: Record<string, string>, nowIso: string) {
  return links
    .filter((l) => l && l.site_id && l.trashed_at)
    .map((l) => ({
      site_id: l.site_id, name: names[l.site_id] || '',
      trashed_at: String(l.trashed_at), trashed_by: String(l.trashed_by || ''),
      was_live: l.trashed_was_live === true,
      goes_at: goesAt(l.trashed_at, TRASH_DAYS), days_left: daysLeft(nowIso, l.trashed_at, TRASH_DAYS),
    }))
    .sort((a, b) => (a.trashed_at < b.trashed_at ? 1 : -1));
}

export interface DeletedPageRow { id: string; slug: string; title?: string | null; page?: unknown; deleted_at: string }
/** Versions' list of recently deleted pages: within PAGE_KEEP_DAYS, newest first,
 *  each with how many sections it held and the days left. Pure. */
export function deletedPagesList(rows: DeletedPageRow[], nowIso: string) {
  return rows
    .filter((r) => r && r.id && (daysLeft(nowIso, r.deleted_at, PAGE_KEEP_DAYS) ?? 0) > 0)
    .map((r) => {
      const p = (r.page && typeof r.page === 'object' ? r.page : {}) as { blocks?: unknown; title?: unknown };
      return {
        id: r.id, slug: r.slug, title: String(r.title || p.title || r.slug).slice(0, 120),
        deleted_at: r.deleted_at, sections: Array.isArray(p.blocks) ? p.blocks.length : 0,
        days_left: daysLeft(nowIso, r.deleted_at, PAGE_KEEP_DAYS),
      };
    })
    .sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : -1));
}

/** The address a page comes back under: its own, or the first free "-2", "-3"… Pure. */
export function freeSlug(slug: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((s) => String(s)));
  const base = String(slug || 'page').slice(0, 36) || 'page';
  if (!used.has(base)) return base;
  for (let n = 2; n < 100; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}
