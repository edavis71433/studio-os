// ── The studio's notes on a client's domain (builder items 162, 174, 193 and 194) ──────────────
// Whose account it is in, whether it renews by itself and when that was confirmed, and a free note: one reserved
// JSON row a site. The domain sheet saves them (agency/sites.ts). Builder item 822: a domain bought, moved in or
// switched at Name.com (routes/domain_shop.ts) says here whether it renews by itself, the same way, so Domains and
// the sheet read one answer. It wrote a column the website's row never had.
import { updateReservedJson, RESERVED_NAMES } from './reserved_store.ts';

export interface DomainNotes { account: string; renews: 'yes' | 'no' | 'unknown'; renews_confirmed_at: string | null; note: string; updated_by?: string | null; updated_at?: string | null }
/** Pure: the studio's notes on a domain, cleaned (review domains finding 10): whose account it
 *  is in, whether it renews by itself (and when that was confirmed), and a free note. */
export function normalizeDomainNotes(raw: unknown): DomainNotes {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const renews = r.renews === 'yes' || r.renews === 'no' ? r.renews : 'unknown';
  const conf = typeof r.renews_confirmed_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.renews_confirmed_at) ? r.renews_confirmed_at : null;
  return {
    account: typeof r.account === 'string' ? r.account.trim().slice(0, 120) : '',
    renews, renews_confirmed_at: renews === 'unknown' ? null : conf,
    note: typeof r.note === 'string' ? r.note.trim().slice(0, 600) : '',
    updated_by: typeof r.updated_by === 'string' ? r.updated_by : null,
    updated_at: typeof r.updated_at === 'string' ? r.updated_at : null,
  };
}

/** Save what is sent and leave the rest, with who and when, merged compare-and-swap so two people saving at once both
 *  land. Null when it couldn't be saved. */
export function saveDomainNotes(siteId: string, sent: Record<string, unknown>, by: string | null, nowIso: string, createdBy: string): Promise<DomainNotes | null> {
  return updateReservedJson(siteId, RESERVED_NAMES.domainNotes, (cur) => ({ ...normalizeDomainNotes({ ...normalizeDomainNotes(cur), ...sent }), updated_by: by, updated_at: nowIso }), createdBy);
}
