// ── Money in four states — ONE formula (Oct 2026 benchmark, item 2) ──────────
// HoneyBook and the other leaders show an invoice in one of four words:
// Paid · Processing · Upcoming · Overdue. Studio OS stores open|paid|void and
// used to derive "overdue" in three different places with three different
// todays. This is the single definition. Every surface that names an invoice's
// state — the client's Invoices tab and Needs-you row, Today's money band, the
// record's Billing tab, /client/billing, /sales/receivables and the deal read —
// runs THIS function, so two surfaces can never disagree about the same row.
//
//   paid        the server says so (status 'paid')
//   processing  a payment is in flight: Stripe told the webhook the charge is
//               still settling (processing_since — ACH and the like), or this
//               browser just came back from Stripe for it (`pending` ids) and
//               the webhook has not landed yet. Never "Paid" before the server
//               says paid; never "open" either — the client did pay.
//   upcoming    open, due in the future or undated
//   overdue     open, due_date before `todayYmd`. due_date is a DATE-ONLY
//               string, compared as y-m-d text against the CALLER's today —
//               the client's local calendar on the portal (PS2's rule), the
//               studio's local day on Today and the record, UTC on the server.
//   ''          a voided/canceled row — no money state (nothing owed, nothing
//               awaited). Callers render those as "Voided" and count nothing.
//
// A paid invoice can come back through Stripe (sales items 126, 127; migration
// 0233). Three more words, none of them a bucket:
//   refunded    paid, and refunded in full (refunded_cents reaches the amount).
//               Paid with part refunded stays `paid`, and its bucket counts only
//               what was kept; the rows name what was refunded.
//   disputed    paid, and the client's card company or bank is asking for it back
//               (dispute_status 'open'). Stripe has taken the money for now.
//   lost        the dispute went the client's way: the money went back.
// A dispute won reads `paid` again.
// Sales item 234 (Nov 29 2026 review): a part payment recorded by hand is its own paid row, and the
// invoice keeps only what was left, so "refunded in full" compared the refund with the last part. A
// $1,000 invoice paid $400 then $600, with the $600 given back, read Refunded though $400 was kept.
// A row that was paid in parts carries `parts_cents` (what those parts came to, sent by the server),
// and the refund is compared with the whole invoice: the row plus its parts.
//
// Sales item 141 (Nov 22 2026 review): an invoice nobody has sent yet is a
//   draft       open, and it never went to the client: no pay link, no first-sent
//               day, no earlier link (link_gen 0) and no payment settling. The
//               later parts of a payment plan, an estimate billed as an invoice and
//               a plan set up on the deal all start this way. A draft counts
//               nowhere (not Owed, never Overdue) and the client's portal leaves it
//               out. The SERVER decides it from the row (invoiceNotSent below) and
//               ships `not_sent: true`; the formula only reads that flag, so a page
//               row that never carried those columns is never mistaken for a draft.
//
// The pages (client.html, today.html, crm.html) carry a VERBATIM JS mirror of
// moneyState / MONEY_WORD / MONEY_TONE / moneyBuckets (no bundler to import
// from). tests/presence/money_state_test.mjs imports this module AND extracts
// each page's copy, then runs one case table against all four — keep every
// copy byte-identical to the JS below (types aside).
export type MoneyState = 'paid' | 'processing' | 'upcoming' | 'overdue' | 'refunded' | 'disputed' | 'lost' | 'draft' | '';
export interface MoneyRow { id?: unknown; status?: unknown; due_date?: unknown; processing_since?: unknown; amount_cents?: unknown; amount?: unknown; refunded_cents?: unknown; dispute_status?: unknown; not_sent?: unknown; parts_cents?: unknown; payment_for?: unknown }
export interface MoneyBucket { count: number; cents: number }
export interface MoneyBuckets { paid: MoneyBucket; processing: MoneyBucket; upcoming: MoneyBucket; overdue: MoneyBucket }

export function moneyState(i: MoneyRow | null | undefined, todayYmd: string, pending?: string[] | null): MoneyState {
  if(!i)return'';
  const s=String(i.status||'open');
  if(s==='paid'){const d=String(i.dispute_status||'');if(d==='open')return'disputed';if(d==='lost')return'lost';const a=typeof i.amount_cents==='number'?i.amount_cents:Math.round((Number(i.amount)||0)*100);const r=Number(i.refunded_cents)||0;return r>0&&r>=a+(Number(i.parts_cents)||0)?'refunded':'paid';}
  if(s==='void'||s==='canceled')return'';
  if(i.processing_since||(pending&&pending.indexOf(String(i.id))>=0))return'processing';
  if(i.not_sent===true)return'draft';
  const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(i.due_date||''));
  return(m&&todayYmd&&m[0]<String(todayYmd))?'overdue':'upcoming';
}
/** The one word per state, as the chips print it. */
export const MONEY_WORD: Record<string, string> = {paid:'Paid',processing:'Processing',upcoming:'Upcoming',overdue:'Overdue',refunded:'Refunded',disputed:'Disputed',lost:'Dispute lost',draft:'Not sent yet'};
/** The one colour family per state: good (green) · info (blue) · '' (neutral) · bad (red). */
export const MONEY_TONE: Record<string, string> = {paid:'good',processing:'info',upcoming:'',overdue:'bad',refunded:'',disputed:'bad',lost:'bad',draft:''};
/** Count + cents per state over a list of invoice rows (amount_cents, or
 *  dollars in `amount` as /client/billing ships them). Voided rows count nowhere.
 *  Dec 13 2026 review, 04 #6: money given back on an invoice paid in parts is written on its last
 *  part's row and may be more than that row (up to everything kept). The part rows were counted in
 *  full beside it, so $1,000 paid as $400 and $600 with $800 given back read $400 Paid; what is over
 *  now comes off the parts counted beside it ($200). Only when those part rows are in the list. */
export function moneyBuckets(list: MoneyRow[] | null | undefined, todayYmd: string, pending?: string[] | null): MoneyBuckets {
  const b: MoneyBuckets={paid:{count:0,cents:0},processing:{count:0,cents:0},upcoming:{count:0,cents:0},overdue:{count:0,cents:0}};
  const rows=Array.isArray(list)?list:[];const parted=new Set(rows.filter((q)=>q&&q.payment_for).map((q)=>String(q.payment_for)));
  for(const i of rows){const st=moneyState(i,todayYmd,pending);if(st!=='paid'&&st!=='processing'&&st!=='upcoming'&&st!=='overdue'&&st!=='refunded')continue;const c=typeof i.amount_cents==='number'?i.amount_cents:Math.round((Number(i.amount)||0)*100);if((st==='paid'||st==='refunded')&&parted.has(String(i.id)))b.paid.cents-=Math.min(Math.max(0,(Number(i.refunded_cents)||0)-c),Number(i.parts_cents)||0);if(st==='refunded')continue;b[st].count++;b[st].cents+=st==='paid'?Math.max(0,c-(Number(i.refunded_cents)||0)):c;}
  return b;
}

/** Sales item 141: has this open invoice never gone to the client? True only when
 *  the row says so on every count: no pay link, no first-sent day (APPLY-0188), no
 *  earlier link cleared by a bounce, a part payment or an Undo (link_gen 0), and no
 *  payment settling. A row from before 0188 that was sent always holds a link, so
 *  it is never read as unsent. Pure. */
/** The same rule as a PostgREST filter, for the reads that only count money owed: an
 *  invoice that went out (a link, a first-sent day, an earlier link, or a payment
 *  settling). Columns from APPLY-0188, so a read before it is refused and falls back. */
export const SENT_INVOICE_FILTER = 'or=(stripe_url.not.is.null,first_sent_at.not.is.null,link_gen.gt.0,processing_since.not.is.null)';
export function invoiceNotSent(i: { status?: unknown; stripe_url?: unknown; first_sent_at?: unknown; link_gen?: unknown; processing_since?: unknown } | null | undefined): boolean {
  if (!i || String(i.status || 'open') !== 'open') return false;
  return !invoiceWentOut(i);
}
/** Did this invoice ever go to the client, whatever its status is now? Sales item 376: whoever clears a pay link or
 *  makes a fresh one asks this first. Recording part of an invoice nobody had sent made it a link, and everything that
 *  goes by the link (Resend, Remind now, "awaiting payment", the reminders) then took it for sent. Pure. */
export function invoiceWentOut(i: { stripe_url?: unknown; first_sent_at?: unknown; link_gen?: unknown; processing_since?: unknown }): boolean {
  return !!(i.stripe_url || i.first_sent_at || Number(i.link_gen) > 0 || i.processing_since);
}
/** Builder item 818: the one sentence about such an invoice, on Home, Plan my week, the bell and the Inbox. Home
 *  said "send your invoice: $2,600, written but not sent yet", Plan my week "an invoice to send" and the Inbox
 *  "Week of Dec 7 to 11 is due Wednesday. Send it?". `name` is the invoice's own title; a plain "Invoice" names
 *  nothing. The amount comes first, so a row that cuts the sentence short still shows it. `due` is its date in words
 *  ("Dec 23"), so the sentence stays true on a later day. Pure. */
export function notSentWords(v: { amount: string; name?: string | null; due?: string | null }): string {
  const name = String(v.name ?? '').trim();
  return `send your invoice: ${v.amount}${name && !/^(an )?invoice$/i.test(name) ? `, ${name}` : ''}, written but not sent yet${v.due ? `, due ${v.due}` : ''}`;
}
/** Sales item 234: what the part payments recorded toward each invoice came to, by the invoice's id,
 *  from a list holding both (a part payment is a paid row whose payment_for names its invoice). The
 *  rows that ship to a page carry it as parts_cents. Pure. */
export function partsCentsById(list: Array<{ payment_for?: unknown; status?: unknown; amount_cents?: unknown }> | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || !p.payment_for || String(p.status || '') !== 'paid') continue;
    const k = String(p.payment_for);
    out.set(k, (out.get(k) || 0) + Math.max(0, Math.round(Number(p.amount_cents) || 0)));
  }
  return out;
}
