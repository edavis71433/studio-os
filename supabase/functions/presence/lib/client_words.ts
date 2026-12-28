// ── What a client reads for the work (sales item 273, the full hands-on test of Nov 30 2026) ──
// A deal's title is the studio's own label for it ("Smith, cheap"), and it reached the client:
// the one link's page read "AGREEMENT · Proposal Tester", invoices were named "Deposit — Proposal
// Tester" on the client's Stripe page and printable, and a printable invoice said "For Proposal
// Tester". What a client reads is the proposal's own headline: a page proposal's cover headline,
// else the proposal's own title when it is more than the word "Proposal". The accepted proposal
// first, then the one out with them. With none, nothing: the line reads well on its own
// ("Deposit"), and the studio's label never stands in.
import { mustRows, svc } from './db.ts';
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
 *  read fails (a name is never worth a failed invoice). With `covers` (sales item 488), the names of
 *  the accepted proposals an agreement is for, oldest first; '' when one of them has none. */
export async function clientWorkName(siteId: string, dealId: unknown, covers: string[] = []): Promise<string> {
  if (!UUID_RE.test(String(dealId || '')) || !UUID_RE.test(String(siteId || ''))) return '';
  try {
    if (covers.length) {
      const c = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&id=in.(${covers.join(',')})&deleted_at=is.null&select=title,page&order=created_at.asc&limit=100`);
      const l = c.ok && Array.isArray(c.json) && c.json.length === covers.length ? (c.json as any[]).map(proposalHeadline) : [''];
      return l.some((x) => !x) ? '' : l.length < 3 ? l.join(' and ') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
    }
    const r = await svc(`presence_proposals?deal_id=eq.${dealId}&site_id=eq.${siteId}&deleted_at=is.null&status=in.(accepted,sent)&select=title,status,page,line_items,created_at&order=created_at.desc&limit=20`);
    if (!r.ok || !Array.isArray(r.json)) return '';
    return proposalHeadline(workProposal(r.json as any[]));
  } catch { return ''; }
}

/** One name against another, whatever the capitals and spaces. Pure. */
export const sameName = (a: unknown, b: unknown): boolean => {
  const n = (v: unknown) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return !!n(a) && n(a) === n(b);
};

/** Sales item 476: what a project started from a deal is called. Its client reads that name in their portal, on
 *  their bell and in the emails about it, so it is the work as their proposal names it; with no such name, their
 *  own ("Harbor Bakery"), as a project made with Add a customer has; else "New project". Never the deal's title.
 *  A customer saved before sales item 495 from a deal with nobody on it is called by that title too, so a customer
 *  whose name is the title is asked for by the person the studio has for them. `known`: the name they were saved
 *  under on this very press, so it is theirs whatever the deal is called. A failed read names nothing. */
export async function projectNameForDeal(siteId: string, deal: { id: string; title?: unknown }, clientId: string | null, known = ''): Promise<string> {
  const work = await clientWorkName(siteId, deal.id);
  if (work || known) return work || known.slice(0, 200);
  const first = async (path: string) => { try { const r = await svc(path); return r.ok && Array.isArray(r.json) ? (r.json as any[]) : []; } catch { return []; } };
  if (UUID_RE.test(String(clientId || ''))) {
    const own = String((await first(`clients?id=eq.${clientId}&select=name&limit=1`))[0]?.name || '').trim();
    if (own && !sameName(own, deal.title)) return own.slice(0, 200);
    if (own && (await first(`presence_contacts?site_id=eq.${siteId}&client_id=eq.${clientId}&select=name,company&limit=20`)).some((c) => sameName(c.company, own) || sameName(c.name, own))) return own.slice(0, 200);
  }
  return 'New project';
}

/** Sales item 495: the name a client gave themselves on this deal: under the agreement they signed, else the
 *  proposal or the estimate they said yes to, the newest first. '' when they gave none; a read that fails stops,
 *  since a customer is about to be saved under what it says. */
export async function signedName(siteId: string, dealId: string): Promise<string> {
  const of = (table: string, state: string, name: string, at: string) => svc(`${table}?deal_id=eq.${dealId}&site_id=eq.${siteId}&status=eq.${state}&deleted_at=is.null&select=${name}&order=${at}.desc.nullslast&limit=20`)
    .then((r) => mustRows(r, 'the name they signed with').map((x) => String(x[name] || '').trim()).find(Boolean) || '');
  const names = await Promise.all([of('presence_contracts', 'signed', 'signer_name', 'signed_at'), of('presence_proposals', 'accepted', 'decided_name', 'decided_at'), of('presence_estimates', 'accepted', 'decided_name', 'decided_at')]);
  return names.find(Boolean) || '';
}
