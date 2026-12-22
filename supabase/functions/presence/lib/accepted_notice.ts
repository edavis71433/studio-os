// ── "Proposal accepted, prepare the agreement" (sales item 399) ─────────────
// The notice raised when a client says yes went only when they signed or became a customer, so every deal told the
// studio to send the agreement from the day it went out until the day it was signed. It is answered once everything
// they accepted has its agreement out (or is billed already): the send clears it, Home settles any the send couldn't,
// and taking the agreement back asks again. When the agreement went first, in the same link, the notice says so.
import { svc, mustRows, readAll } from './db.ts';
import { clearNotice } from './notice.ts';
import { agreementsOut, notBilled } from './agreement_covers.ts';

const UUID = /^[0-9a-f-]{36}$/i, period = (dealId: string): string => `accepted:${dealId}`;

/** The notice's words while it asks for the agreement, and once that is with them (routes/sales.ts raiseDealReady
 *  writes them). The first pair that fits is the one, so the longer sentences come first. */
const WORDS: Array<[asks: string, out: string]> = [
  ['Prepare the agreement to sign, and set up the retainer', 'The agreement is with them to sign. Set up the retainer'],
  ['(its amount is filled in), and prepare the agreement to sign.', '(its amount is filled in). The agreement is with them to sign.'],
  ['Prepare the agreement to sign when you’re ready.', 'The agreement is with them to sign.'],
  ['Bill it, or send its agreement, when you’re ready.', 'Its agreement is with them to sign.'],
];
const swap = (body: string, from: 0 | 1): string => { const w = WORDS.find((x) => body.includes(x[from])); return w ? body.replace(w[from], () => w[from ? 0 : 1]) : body; };
export const saysItIsOut = (body: string): string => { const s = swap(body, 0); return s === body ? `${body} ${WORDS[3][1]}` : s; };   // a second plan's words are about its amount alone
export const asksForIt = (body: string): string => swap(body, 1);

/** Of these deals, the ones with nothing left to send: each proposal they accepted has its agreement with them or
 *  signed, or is billed. Throws when that can't be read. */
export async function agreementsAllOut(siteId: string, dealIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(dealIds.map((d) => String(d).toLowerCase()))].filter((d) => UUID.test(d)), done = new Set<string>();
  if (!ids.length) return done;
  const read = async (table: string, cols: string, of: string[]) => { const m = new Map<string, any[]>();
    for (const r of (await readAll<any>(`${table}?site_id=eq.${siteId}&deal_id=in.(${of.join(',')})&deleted_at=is.null&select=deal_id,${cols}`, { order: 'created_at.desc', what: table })).rows) { const k = String(r.deal_id).toLowerCase(); m.set(k, [...(m.get(k) || []), r]); }
    return m; };
  const [props, cons] = await Promise.all([read('presence_proposals', 'id,status,line_items,created_at,decided_at,deleted_at', ids), read('presence_contracts', 'id,status,created_at,signed_at,proposal_id,terms_snapshot,deleted_at', ids)]);
  const split = ids.map((id) => ({ id, ...agreementsOut(props.get(id), cons.get(id)) })).filter((x) => x.out.length);
  const some = split.filter((x) => x.left.length).map((x) => x.id);   // one is out and another isn't: billed work needs none
  const inv = some.length ? await read('presence_invoices', 'id,status,purpose,created_at,payment_for,deleted_at', some) : new Map<string, any[]>();
  for (const x of split) if (!notBilled(props.get(x.id) || [], x.left, inv.get(x.id) || []).length) done.add(x.id);
  return done;
}
/** The same for one deal, as the notice is raised. Not known: it asks, and Home puts it right once it can be read. */
export const agreementOut = (siteId: string, dealId: string): Promise<boolean> => agreementsAllOut(siteId, [dealId]).then((s) => s.has(dealId.toLowerCase())).catch(() => false);

/** An agreement went out: the notice goes, unless something else they accepted still waits for one. */
export async function agreementWentOut(site: { id: string; client_id: string }, dealId: string): Promise<void> {
  if (site.client_id && await agreementOut(site.id, dealId)) await clearNotice(site.client_id, 'deal_signed', period(dealId));
}
/** It was taken back: the same notice asks again, dated the day they said yes. No tap on the phone, since the studio
 *  did this itself, and nothing for a deal that is over or a yes from before they became a customer (settled then). */
export async function agreementTakenBack(site: { id: string; client_id: string }, dealId: string): Promise<void> {
  if (!site.client_id) return;
  try {
    const n = mustRows<any>(await svc(`presence_plan_notices?client_id=eq.${site.client_id}&kind=eq.deal_signed&period=eq.${encodeURIComponent(period(dealId))}&select=id,kind,period,body,created_at&limit=1`), 'notices')[0];
    if (!n) return;
    const [out, deals, { staleDealNotices }] = await Promise.all([agreementsAllOut(site.id, [dealId]), svc(`presence_deals?id=eq.${dealId}&site_id=eq.${site.id}&select=stage,converted_client_id,converted_at,deleted_at&limit=1`).then((r) => mustRows<any>(r, 'deal')), import('../agency/needs_you.ts')]);
    if (out.size || staleDealNotices([n], deals[0] ? { [dealId.toLowerCase()]: deals[0] } : {}).length) return;
    const up = await svc(`presence_plan_notices?id=eq.${n.id}&client_id=eq.${site.client_id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', body: asksForIt(String(n.body || '')) }) });
    if (!up.ok) throw new Error(`status ${up.status}`);
  } catch (e) { console.error(`[accepted-notice] not brought back for ${dealId}: ${String((e as Error)?.message || e)} (non-fatal)`); }   // Home still lists the deal's own next step
}

/** Home: marks each of these deals whose notice asks for an agreement that is already out, so it is settled for good
 *  (needs_you.ts staleDealNotices). `listed` already have their next job on Home. Not known: the notice stays. */
export async function markAgreementsOut(siteId: string, notices: Array<{ kind?: string | null; period?: string | null }>, deals: Record<string, { stage?: string | null; agreement_out?: boolean | null }>, listed: string[]): Promise<void> {
  const ids = notices.filter((n) => n.kind === 'deal_signed' && String(n.period || '').startsWith('accepted:')).map((n) => String(n.period).slice(9).toLowerCase()).filter((d) => deals[d] && !listed.some((l) => l.toLowerCase() === d));
  try { for (const d of await agreementsAllOut(siteId, ids)) deals[d].agreement_out = true; }
  catch (e) { console.error(`[accepted-notice] the agreements couldn’t be read: ${String((e as Error)?.message || e)} (non-fatal)`); }
}
