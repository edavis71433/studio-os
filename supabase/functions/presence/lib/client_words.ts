// ── What a client reads for the work (sales item 273, the full hands-on test of Nov 30 2026) ──
// A deal's title is the studio's own label for it ("Smith, cheap"), and it reached the client:
// the one link's page read "AGREEMENT · Proposal Tester", invoices were named "Deposit — Proposal
// Tester" on the client's Stripe page and printable, and a printable invoice said "For Proposal
// Tester". What a client reads is the proposal's own headline: a page proposal's cover headline,
// else the proposal's own title when it is more than the word "Proposal". The accepted proposal
// first, then the one out with them. With none, nothing: the line reads well on its own
// ("Deposit"), and the studio's label never stands in.
import { svc } from './db.ts';
import { UUID_RE } from './uuid.ts';
import { splitLineItems } from './sales_lifecycle.ts';

const GENERIC = /^(proposal|estimate|agreement|service agreement|invoice)$/i;

/** A proposal's own headline for its client, or '' when it has none of its own. Pure. */
export function proposalHeadline(p: { title?: unknown; page?: any } | null | undefined): string {
  if (!p) return '';
  const head = String(p.page?.cover?.title || '').trim();
  if (head) return head.slice(0, 200);
  const own = String(p.title || '').trim();
  return own && !GENERIC.test(own) ? own.slice(0, 200) : '';
}

/** Of a deal's proposals (any order), the one the client reads the work by: accepted first, else
 *  one still out with them, never one a newer version replaced. Pure. */
export function workProposal<T extends { status?: unknown; line_items?: unknown; created_at?: unknown }>(proposals: T[] | null | undefined): T | null {
  const live = (Array.isArray(proposals) ? proposals : []).filter((p) => (p?.status === 'accepted' || p?.status === 'sent') && !splitLineItems(p.line_items).meta.superseded_by)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return live.find((p) => p.status === 'accepted') || live.find((p) => p.status === 'sent') || null;
}

/** "Deposit — A new website for Corner Café", or just "Deposit" when the work has no name of its
 *  own for the client. Pure. */
export function withWork(label: string, work: string): string {
  const l = String(label || '').trim() || 'Invoice', w = String(work || '').trim();
  return w ? `${l} — ${w}` : l;
}

/** The work's name for the client, read from the deal's proposals. '' when there is none, or the
 *  read fails (a name is never worth a failed invoice). */
export async function clientWorkName(siteId: string, dealId: unknown): Promise<string> {
  if (!UUID_RE.test(String(dealId || '')) || !UUID_RE.test(String(siteId || ''))) return '';
  try {
    const r = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&status=in.(accepted,sent)&select=title,status,page,line_items,created_at&order=created_at.desc&limit=20`);
    if (!r.ok || !Array.isArray(r.json)) return '';
    return proposalHeadline(workProposal(r.json as any[]));
  } catch { return ''; }
}
