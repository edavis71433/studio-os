// ── The trash, emptied (builder list item 154, Nov 2026 review) ──────────────
// Once a site has been in a studio's Trash for 90 days (lib/site_trash.ts), the
// daily hygiene sweep lets it go, one site at a time, each step safe to repeat.
// Item 204 (Nov 12 review, finding 94): what happens depends on whose it is.
//   · A site with no owner (made with "+ New site" and never invited: no email, no
//     sign-in) has no one else to keep it, so it is deleted for good: its website comes
//     down (the hosting is removed; a failure stops here and the next run tries again, so
//     a "deleted" site can never stay up), the site row is marked 'deleting' with no host
//     and no domain, and its account follows the account-deletion path
//     (commerce/deletion.ts: billing stopped, records anonymised, the money kept).
//   · A site with an owner is theirs: nothing on it is deleted. The studio lets go of it,
//     and the owner is emailed that their website, sign-in and files are still theirs;
//     only for a site published here (builder item 615: a Hosted elsewhere workspace's
//     owner never hears about a trash of ours).
//   · Builder item 676 (Dec 13 review, 06 #4): a site that belongs to one of a studio's
//     customers (an active link on Customers) and holds nothing that is someone else's
//     (nobody signs in to it, or it never had a website here, like the four Hosted elsewhere
//     workspaces of Nov 30) has only its workspace removed: its hosting first when it has any,
//     then the workspace row. The customer record, its contacts, deals, invoices, documents,
//     files and history stay on Customers, the link stays with no website on it, and nobody
//     is emailed. Before this, such a customer's record was closed with the site.
// Either way it then leaves the studio for good (the portfolio row is removed). When it
// can't be told whose a site is, nothing happens to it and the next run asks again.
// Nothing here runs for a site that was restored: the claim below only takes a row
// that is still in the trash and past its 90 days, and it is asked again just before
// anything that can't be undone.
import { svc } from '../lib/db.ts';
import { deleteSite, netlifyConfigured } from '../lib/netlify.ts';
import { requestDeletion } from '../commerce/deletion.ts';
import { TRASH_DAYS, letGoEmail, letGoKind, trashOwnerNotice } from '../lib/site_trash.ts';
import { sendEmail } from '../commerce/account.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';
import { ownerFacts, ownerEmailsOf } from '../lib/site_transfer.ts';
import { studioZone } from '../lib/studio_clock.ts';   // builder item 735
import { domainStillPointsHere } from '../lib/hosting_guard.ts';
import { releaseHostingName } from '../lib/hosting_name.ts';   // builder item 550   // builder item 534: never under a domain that points here

const rowsOf = <T,>(r: { ok?: boolean; json?: unknown }): T[] => (r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);
const hasOwner = (c: { email?: string | null; contact_email?: string | null; contact_id?: string | null } | undefined) => !!c && !!(String(c.email || '').trim() || String(c.contact_email || '').trim() || c.contact_id);

/** Let go of up to `limit` sites that have been in a trash for 90 days: delete the ones
 *  nobody owns, hand back the ones somebody does, and of a customer's only the workspace
 *  (builder item 676). */
export async function runSiteTrashPurge(limit = 10): Promise<{ due: number; deleted: number; kept: number; failed: number; held?: number; removed?: number; unavailable?: boolean }> {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86_400_000).toISOString();
  const q = await svc(`presence_agency_clients?status=eq.trashed&trashed_at=lte.${encodeURIComponent(cutoff)}&select=site_id,agency_id,trashed_at,trashed_was_live&order=trashed_at.asc&limit=${Math.max(1, Math.min(50, limit))}`);
  if (!q.ok) return { due: 0, deleted: 0, kept: 0, failed: 0, unavailable: true };   // before migration 0154: no trash yet
  const due = rowsOf<{ site_id: string; agency_id: string; trashed_at: string; trashed_was_live?: boolean | null }>(q);
  let deleted = 0, kept = 0, failed = 0, held = 0, removed = 0;   // removed: builder item 676, a customer's workspace (the customer stays)
  for (const d of due) {
    try {
      const sr = await svc(`presence_sites?id=eq.${d.site_id}&select=id,client_id,edition,netlify_site_id,status,custom_domain,domain_serving,domain_registered_name,last_published_at&limit=1`);
      if (!sr.ok) { failed++; continue; }
      const site = rowsOf<{ id: string; client_id: string | null; edition?: string | null; netlify_site_id: string | null; status: string; custom_domain?: string | null; domain_serving?: string | null; domain_registered_name?: string | null; last_published_at?: string | null }>(sr)[0];
      // whose is it? A read that fails leaves the site exactly as it is until the next run
      let client: { name?: string | null; email?: string | null; contact_email?: string | null; contact_id?: string | null } | undefined;
      let customer = false;
      if (site?.client_id) {
        const [cr, lr] = await Promise.all([
          svc(`clients?id=eq.${site.client_id}&select=name,email,contact_email,contact_id&limit=1`),
          // builder item 676: is it one of a studio's customers? (Customers is made of these links)
          svc(`presence_service_links?customer_client_id=eq.${site.client_id}&status=eq.active&select=id&limit=1`),
        ]);
        if (!cr.ok || !lr.ok) { failed++; continue; }
        client = rowsOf<NonNullable<typeof client>>(cr)[0];
        customer = rowsOf(lr).length > 0;
      }
      const owned = hasOwner(client);
      const kind = site ? letGoKind({ owned, customer, edition: site.edition, published: !!site.last_published_at }) : 'delete';
      if (site && kind !== 'hand_back') {
        // asked again just before anything that can't be undone: a Restore pressed since the list
        // was read keeps the site exactly as it is
        const still = await svc(`presence_agency_clients?site_id=eq.${d.site_id}&agency_id=eq.${d.agency_id}&status=eq.trashed&select=site_id&limit=1`);
        if (!still.ok) { failed++; continue; }
        if (!rowsOf(still).length) continue;
        // 1. the website comes down, hosting first, and only then the pointer to it.
        //    Builder item 534: never while its own domain still points at the hosting (a stranger
        //    could take the name); it stays in the Trash, offline, and the next run looks again.
        if (site.netlify_site_id) {
          if (!netlifyConfigured()) { failed++; continue; }
          if ((await domainStillPointsHere(site)).held) { held++; continue; }
          // builder item 550: its name on the studio's domain goes first (record, then hold), or the next run tries again
          if (!(await releaseHostingName(site).catch(() => false))) { failed++; continue; }
          const del = await deleteSite(site.netlify_site_id).catch(() => ({ ok: false }));
          if (!(del as { ok?: boolean }).ok) { failed++; continue; }
        }
      }
      if (site && kind === 'remove_workspace') {
        // 2. builder item 676: a customer's workspace goes, the customer stays. A workspace nobody
        //    signs in to that had a website here first loses what it stored (its photos and what
        //    visitors sent: commerce/erase.ts), so no file outlives its row; a Hosted elsewhere one
        //    stored none, and an owner's sign-in and its spare codes are never touched.
        if (!owned && site.edition !== 'monitor') {
          const { eraseSiteData } = await import('../commerce/erase.ts');
          const er = await eraseSiteData(site.id);
          if (!er.ok) { failed++; console.error('site trash purge: the workspace kept its files:', d.site_id, er.step); continue; }
        }
        // the row goes, and its own rows with it; the database keeps the customer's link, deals and
        // documents and only forgets which workspace they pointed at (on delete set null)
        const gone = await svc(`presence_sites?id=eq.${site.id}&client_id=eq.${site.client_id}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
        if (!gone.ok) { failed++; console.error('site trash purge: the workspace stayed:', d.site_id, gone.status); continue; }
        await svc(`presence_agency_clients?site_id=eq.${d.site_id}&agency_id=eq.${d.agency_id}&status=eq.trashed`, { method: 'DELETE' }).catch(() => null);   // gone with the workspace already; belt and braces
        removed++;
        console.log(JSON.stringify({ evt: 'site_trash_workspace_removed', site_id: d.site_id, agency_id: d.agency_id, trashed_at: d.trashed_at, customer_kept: true }));
        continue;
      }
      if (site && kind === 'delete') {
        // round nine, root cause R1b: a mark that didn't save stops here; the next run deletes the hosting
        // again (a host that has it gone already counts as done) and tries the mark again
        const marked = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'deleting', netlify_site_id: null, custom_domain: null }) });
        if (!marked.ok) { failed++; continue; }
        // 2. an owner who was never invited leaves nobody to keep the account
        if (site.client_id && client) await requestDeletion(site.client_id, site.id, 'site trash (90 days)');
      }
      // 3. out of the studio for good — only the row that is still in the trash
      const gone = await svc(`presence_agency_clients?site_id=eq.${d.site_id}&agency_id=eq.${d.agency_id}&status=eq.trashed`, { method: 'DELETE' });
      if (!gone.ok) { failed++; continue; }
      if (site && kind === 'hand_back') {
        // 4. somebody's site: it stays theirs, and they hear the studio let go (once: the row above is gone);
        //    builder item 615: not about a site never published here
        kept++;
        if (trashOwnerNotice(site).tell) await tellOwnerLetGo(site.id, d).catch(() => false);
        console.log(JSON.stringify({ evt: 'site_trash_let_go', site_id: d.site_id, agency_id: d.agency_id, trashed_at: d.trashed_at }));
      } else {
        deleted++;
        console.log(JSON.stringify({ evt: 'site_trash_deleted', site_id: d.site_id, agency_id: d.agency_id, trashed_at: d.trashed_at }));
      }
    } catch (e) {
      failed++;
      console.error('site trash purge failed:', d.site_id, (e as Error)?.message);
    }
  }
  return { due: due.length, deleted, kept, failed, ...(held ? { held } : {}), ...(removed ? { removed } : {}) };
}

/** Item 204: the owner's "no longer looks after" email, on the site's own brand. A reply
 *  reaches the platform, which can put the site back online or help move it. */
async function tellOwnerLetGo(siteId: string, d: { agency_id: string; trashed_at: string; trashed_was_live?: boolean | null }): Promise<boolean> {
  const facts = await ownerFacts(siteId);
  const to = ownerEmailsOf(facts)[0];
  if (!to) return false;
  const [ag, brand, tz] = await Promise.all([svc(`presence_agencies?id=eq.${d.agency_id}&select=name&limit=1`).catch(() => null), loadEmailBrand(siteId), studioZone(siteId).catch(() => '')]);
  const studio = String((ag && rowsOf<{ name?: string }>(ag)[0]?.name) || 'Your studio').trim();
  const mail = letGoEmail({ studio, site: String(facts?.client?.name || '').trim() || 'your website', wasLive: d.trashed_was_live === true, since: d.trashed_at, tz });
  // to the owner, about their own website: it always arrives (critical)
  return await sendEmail(to, mail.subject, mail.html, brand, { critical: true });
}
