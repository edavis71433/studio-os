// ── Builder item 546: "Deleted" goes after 30 days, as Recently deleted says ─────────────
// Whole-product check of Nov 29 2026: a contact, deal or to-do that left Recently deleted after
// 30 days stayed in the database for good, so "deleted" meant hidden. Once a day this removes, a
// few at a time and safe to repeat, what has been deleted for 30 days or more:
//   · enquiries kept in Recently deleted, with the files sent with them (lib/deleted_rows.ts);
//   · to-dos, and the calls, emails and notes removed from a timeline;
//   · deals, except one that carries an invoice or a signed agreement: those are the business's
//     money and legal records, so they stay hidden instead;
//   · contacts, once no deal points at them (a deal kept for its invoice still names them).
// The database takes with a deal its proposals, estimates and activity, and with a contact their
// to-dos and timeline. Customers have their own sweep (ops/customer_trash.ts). Counts only: never
// a bare false, since the tick reads every field as a number.
import { svc } from './db.ts';
import { DELETED_KEEP_DAYS } from './deleted_rows.ts';
import { removeFormFiles } from './form_files.ts';

const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);

export interface DeletedSweep { enquiries: number; todos: number; logs: number; deals: number; deals_kept: number; contacts: number; contacts_waiting: number; failed: number; unavailable: number }

/** Sales item 351: how many pages of the oldest deleted rows one day's sweep reads past the ones it keeps. */
export const SWEEP_PAGES = 10;
export async function runDeletedSweep(nowIso = new Date().toISOString(), limit = 50): Promise<DeletedSweep> {
  const out: DeletedSweep = { enquiries: 0, todos: 0, logs: 0, deals: 0, deals_kept: 0, contacts: 0, contacts_waiting: 0, failed: 0, unavailable: 0 };
  const cutoff = encodeURIComponent(new Date(Date.parse(nowIso) - DELETED_KEEP_DAYS * 86_400_000).toISOString());
  const n = Math.max(1, Math.min(200, limit));
  const del = async (path: string) => { const r = await svc(path, { method: 'DELETE', headers: { Prefer: 'return=representation' } }).catch(() => null); if (!r || !r.ok) { out.failed++; return 0; } return rows(r).length; };

  // enquiries in Recently deleted: their files first, so no file outlives its row
  const kept = await svc(`presence_deleted_rows?kind=eq.enquiry&deleted_at=lte.${cutoff}&select=id,files&order=deleted_at.asc&limit=${n}`).catch(() => null);
  if (!kept || !kept.ok) out.unavailable++;   // before 0358
  else for (const k of rows(kept)) {
    if (!(await removeFormFiles(Array.isArray(k.files) ? k.files.map(String) : []))) { out.failed++; continue; }
    out.enquiries += await del(`presence_deleted_rows?id=eq.${k.id}`);
  }

  // to-dos, and timeline entries removed by hand: the ids first, then those rows
  const byIds = async (table: string, filter: string) => {
    const q = await svc(`${table}?${filter}&select=id&limit=${n}`).catch(() => null);
    if (!q || !q.ok) { out.failed++; return 0; }
    const ids = rows(q).map((x) => String(x.id));
    return ids.length ? await del(`${table}?id=in.(${ids.join(',')})`) : 0;
  };
  out.todos += await byIds('presence_deal_tasks', `deleted_at=lte.${cutoff}`);
  out.logs += await byIds('presence_person_events', `deleted_at=lte.${cutoff}`);
  out.logs += await byIds('presence_deal_events', `kind=eq.note&detail->>activity_kind=eq.removed&detail->>removed_at=lte.${cutoff}`);

  // Sales item 351 (review L05 #8): past the ones it keeps. It read the 50 oldest deleted deals (and contacts) each
  // day, and a kept one stays first in line for good, so once 50 were kept no newer deleted one was ever removed.
  // Each page starts after the rows still there (`left`): a removed row drops out of the order, a kept one doesn't.
  // deals: kept when they carry an invoice or a signed agreement
  for (let page = 0, left = 0; page < SWEEP_PAGES; page++) {
    const deals = await svc(`presence_deals?deleted_at=lte.${cutoff}&select=id,site_id&order=deleted_at.asc,id.asc&limit=${n}&offset=${left}`).catch(() => null);
    if (!deals || !deals.ok) { out.failed++; break; }
    const list = rows(deals);
    for (const d of list) {
      const [inv, signed, ev] = await Promise.all([
        svc(`presence_invoices?deal_id=eq.${d.id}&select=id&limit=1`),
        svc(`presence_contracts?deal_id=eq.${d.id}&status=eq.signed&select=id&limit=1`),
        svc(`presence_sign_evidence?deal_id=eq.${d.id}&select=id&limit=1`),
      ].map((p) => p.catch(() => null)));
      if (![inv, signed, ev].every((r) => r && r.ok)) { out.failed++; left++; continue; }   // a failed read keeps the deal: nothing is guessed
      if (rows(inv).length || rows(signed).length || rows(ev).length) { out.deals_kept++; left++; continue; }
      const gone = await del(`presence_deals?id=eq.${d.id}&deleted_at=lte.${cutoff}`);
      out.deals += gone;
      if (!gone) left++;
    }
    if (list.length < n) break;
  }

  // contacts: once no deal points at them
  for (let page = 0, left = 0; page < SWEEP_PAGES; page++) {
    const contacts = await svc(`presence_contacts?deleted_at=lte.${cutoff}&select=id&order=deleted_at.asc,id.asc&limit=${n}&offset=${left}`).catch(() => null);
    if (!contacts || !contacts.ok) { out.failed++; break; }
    const list = rows(contacts);
    for (const c of list) {
      const onDeal = await svc(`presence_deals?contact_id=eq.${c.id}&select=id&limit=1`).catch(() => null);
      if (!onDeal || !onDeal.ok) { out.failed++; left++; continue; }
      if (rows(onDeal).length) { out.contacts_waiting++; left++; continue; }
      const gone = await del(`presence_contacts?id=eq.${c.id}&deleted_at=lte.${cutoff}`);
      out.contacts += gone;
      if (!gone) left++;
    }
    if (list.length < n) break;
  }
  return out;
}
