// ── Sales lifecycle — pure decision logic (Presence CMS Phase 2, P2-C) ───────
// The stage ladder, proposal math, contract version-integrity, and the
// idempotent convert decision — all pure (no DB, no network) so the commercial
// rules are unit-testable and deterministic. routes/sales.ts wires these to the
// site-scoped tables.

import { centsSent, amountSays, MOST_CENTS } from './amount.ts';   // builder item 996
export type Stage = 'lead' | 'qualified' | 'proposal' | 'contract' | 'won' | 'lost';
export const STAGES: Stage[] = ['lead', 'qualified', 'proposal', 'contract', 'won', 'lost'];

// Bounded transitions: forward one, back one, →lost from any active, reopen lost→lead.
// 'won' is terminal (reached only via convert). No arbitrary jumps.
const NEXT: Record<Stage, Stage[]> = {
  lead: ['qualified', 'lost'],
  qualified: ['proposal', 'lead', 'lost'],
  proposal: ['contract', 'qualified', 'lost'],
  contract: ['won', 'proposal', 'lost'],
  won: [],
  lost: ['lead'],
};
export function isStage(s: unknown): s is Stage { return typeof s === 'string' && (STAGES as string[]).includes(s); }
/** May a deal move from → to? Pure. 'won' is reachable only via convert (not here). */
export function canTransition(from: Stage, to: Stage): boolean {
  if (from === to) return false;
  if (to === 'won') return false; // won is set by convert, not a manual stage move
  return (NEXT[from] || []).includes(to);
}

/** Builder item 75: may an Undo put a Not a fit deal straight back to `to`? Only when its
 *  newest stage move (`last`, a stage_change row) took it from `to` into Not a fit within
 *  UNDO_LOST_MS. Any later move, or an older one, and the way back is the ladder's (reopen
 *  as a new lead). Pure. */
export const UNDO_LOST_MS = 30 * 60_000;
export function undoLostAllowed(last: { from_stage?: string; to_stage?: string; created_at?: string } | null | undefined, to: string, nowMs: number): boolean {
  if (!last || last.to_stage !== 'lost' || !isStage(to) || to === 'won' || to === 'lost' || last.from_stage !== to) return false;
  const at = Date.parse(String(last.created_at || ''));
  return Number.isFinite(at) && nowMs - at >= -60_000 && nowMs - at <= UNDO_LOST_MS;
}

// ── proposals ──
export interface LineItem { label: string; qty: number; unit_cents: number; }
// The proposal's optional discount, flat tax rate, and revise/supersede trail
// ride ONE reserved element in the line_items jsonb array (presence_proposals has
// no spare detail column and adding one to a LIVE table is avoidable). The marker
// key can never collide with a real line item ({label, qty, unit_cents}), and
// splitLineItems() is the single choke point every reader unpacks through, so the
// stored subtotal, the rendered total, and the invoice can never disagree.
export const PROPOSAL_META_KEY = '__meta__';
export const isProposalMetaEl = (el: unknown): boolean =>
  !!el && typeof el === 'object' && !Array.isArray(el) && PROPOSAL_META_KEY in (el as Record<string, unknown>);
/** Validate + normalize line items; returns cleaned items or an error. Pure.
 *  A reserved meta element (discount/tax/trail) is transparently ignored, so a
 *  proposal cloned from a template or a prior version validates cleanly. */
export function normalizeLineItems(raw: unknown): { ok: true; items: LineItem[]; subtotal_cents: number } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'line_items must be a list' };
  const onlyItems = raw.filter((el) => !isProposalMetaEl(el));
  if (onlyItems.length > 100) return { ok: false, error: 'too many line items (max 100)' };
  const items: LineItem[] = [];
  for (const r of onlyItems) {
    const label = String((r && (r as any).label) || '').trim().slice(0, 200);
    // sales item 185: halves and quarters (2.5 hours), refused out loud otherwise, never cut down
    const qty = quarterQty((r as any)?.qty);
    const unit = centsSent((r as any)?.unit_cents);   // sales item 349 (L08 #14g): rounded, never cut ($19.99 sent as 1998.9999 stored $19.98)
    if (!label) return { ok: false, error: 'each line item needs a label' };
    if (qty === null || qty < 0 || qty > 1_000_000) return { ok: false, error: `The quantity for “${label}” must be a whole number, a half or a quarter, like 2, 2.5 or 0.25.` };
    if (unit == null) return { ok: false, error: amountSays(MOST_CENTS, label) };   // builder item 996: a line with no price sent was $0
    items.push({ label, qty, unit_cents: unit });
  }
  return { ok: true, items, subtotal_cents: subtotalOf(items) };
}
/** Sales item 185: a quantity in whole quarters (2, 2.5, 0.25), or null when it isn't one.
 *  A tiny float error (0.1 + 0.15) still counts as the quarter it means. Pure. */
export function quarterQty(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const q = Math.round(n * 4);
  return Math.abs(n * 4 - q) > 1e-6 ? null : q / 4;
}
/** A stored quantity as it is read back: its quarter, never below 0 (rows were checked when saved). Pure. */
export const readQty = (raw: unknown): number => Math.max(0, quarterQty(raw) ?? (Math.round((Number(raw) || 0) * 4) / 4));
/** Sales item 185: one line's price, quantity × the price each, rounded to the cent once, here and
 *  nowhere else; a subtotal adds the rounded lines. Pure. */
export function lineCents(qty: unknown, unitCents: unknown): number {
  return Math.max(0, Math.round(readQty(qty) * Math.max(0, Math.trunc(Number(unitCents)) || 0)));
}
/** "2.5" and "0.25": a quantity as it prints. Pure. */
export const qtyWords = (qty: unknown): string => String(readQty(qty));
/** Deterministic subtotal in cents: the lines, each rounded once (lineCents). Pure. */
export function subtotalOf(items: LineItem[]): number {
  return (items || []).reduce((n, i) => n + lineCents(i.qty, i.unit_cents), 0);
}
export type ProposalStatus = 'draft' | 'sent' | 'accepted' | 'declined';
/** A proposal decision is only valid from 'sent'. Pure (idempotent-safe). */
export function canDecideProposal(current: ProposalStatus, decision: 'accepted' | 'declined'): boolean {
  return current === 'sent' && (decision === 'accepted' || decision === 'declined');
}

// ── proposal pricing: honest discount + tax, and the revise trail (no migration) ──
// Total = subtotal − discount + tax(on the post-discount amount). All the state
// beyond the raw line items lives in the reserved PROPOSAL_META_KEY element (see
// above): the owner-entered discount (percent or fixed cents), a flat tax %, and
// the revise trail (`revised_from` on the new version, `superseded_by` stamped on
// the one it replaced). Everything here is pure so the math is deterministic and
// unit-testable; routes/sales.ts and lib/documents.ts read through these helpers.
export interface Discount { mode: 'percent' | 'fixed'; value: number; }   // percent 0..100, or fixed cents
export interface ProposalMeta {
  discount?: Discount | null;
  tax_pct?: number | null;        // flat % 0..100
  revised_from?: string | null;   // the proposal id THIS one revised
  superseded_by?: string | null;  // the proposal id that replaced this one
  schedule?: Array<{ pct: number; when: string; date?: string; days?: number }> | null;   // sales item 106: paid in parts (lib/proposal_schedule.ts)
  // sales item 291: a package paid each month or year (lib/proposal_page.ts). Never a line: the lines,
  // the total, the parts and the invoices are the one-time price; this is what follows it.
  recurring?: { label: string; cents: number; every: 'month' | 'year' } | null;
}
/** A recurring price as kept: a label, whole cents, and a month or a year; null otherwise. Pure. */
export function normalizeRecurring(raw: unknown): ProposalMeta['recurring'] {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const every = r.every === 'month' || r.every === 'year' ? r.every : null;
  const cents = Math.trunc(Number(r.cents));
  if (!every || !Number.isFinite(cents) || cents < 0 || cents > 1_000_000_00) return null;
  return { label: String(r.label ?? '').slice(0, 120), cents, every };
}
export interface ProposalTotals { subtotal_cents: number; discount_cents: number; tax_cents: number; total_cents: number; }

/** Separate the real line items from the single reserved meta element. Pure. */
export function splitLineItems(raw: unknown): { items: LineItem[]; meta: ProposalMeta } {
  const arr = Array.isArray(raw) ? raw : [];
  const items: LineItem[] = arr.filter((el) => !isProposalMetaEl(el))
    .map((i: any) => ({ label: String(i?.label ?? ''), qty: readQty(i?.qty), unit_cents: Math.trunc(Number(i?.unit_cents)) || 0 }));
  const metaEl = arr.find(isProposalMetaEl) as Record<string, unknown> | undefined;
  const m = metaEl && metaEl[PROPOSAL_META_KEY] && typeof metaEl[PROPOSAL_META_KEY] === 'object' ? metaEl[PROPOSAL_META_KEY] as ProposalMeta : {};
  return { items, meta: m || {} };
}

/** Clean + bound an owner-entered discount. Returns null when there is none. Pure. */
export function normalizeDiscount(raw: unknown): Discount | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const mode = r.mode === 'fixed' ? 'fixed' : r.mode === 'percent' ? 'percent' : null;
  if (!mode) return null;
  let value = Number(r.value);
  if (!Number.isFinite(value) || value <= 0) return null;
  value = mode === 'percent' ? Math.min(100, value) : Math.min(1_000_000_00, Math.round(value));  // % 0..100 · cents bounded like a line item; rounded, never cut (sales item 349)
  return { mode, value };
}
/** Clean + bound a flat tax %. Returns null when none. Pure. */
export function normalizeTaxPct(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(100, n);   // a sane 0..100 flat rate
}
/** Build the discount+tax meta from owner input (the revise trail is added separately). Pure. */
export function normalizeProposalMeta(b: unknown): ProposalMeta {
  const src = (b && typeof b === 'object') ? b as Record<string, unknown> : {};
  const meta: ProposalMeta = {};
  const d = normalizeDiscount(src.discount);
  if (d) meta.discount = d;
  const t = normalizeTaxPct(src.tax_pct);
  if (t !== null) meta.tax_pct = t;
  return meta;
}
const metaHasContent = (m: ProposalMeta): boolean =>
  !!(m && (m.discount || m.tax_pct != null || m.revised_from || m.superseded_by || (Array.isArray(m.schedule) && m.schedule.length) || m.recurring));
/** Re-assemble line_items for storage: the real items + (only if it carries
 *  anything) the reserved meta element. Pure. */
export function packLineItems(items: Array<Partial<LineItem>>, meta: ProposalMeta): unknown[] {
  const clean: ProposalMeta = {};
  if (meta?.discount) clean.discount = meta.discount;
  if (meta?.tax_pct != null) clean.tax_pct = meta.tax_pct;
  if (meta?.revised_from) clean.revised_from = meta.revised_from;
  if (meta?.superseded_by) clean.superseded_by = meta.superseded_by;
  if (Array.isArray(meta?.schedule) && meta.schedule.length) clean.schedule = meta.schedule;   // sales item 106 (already normalized by the route)
  const rec = normalizeRecurring(meta?.recurring); if (rec) clean.recurring = rec;   // sales item 291
  const packed: unknown[] = items.map((i) => ({ label: String(i?.label ?? ''), qty: readQty(i?.qty), unit_cents: Math.trunc(Number(i?.unit_cents)) || 0 }));
  if (metaHasContent(clean)) packed.push({ [PROPOSAL_META_KEY]: clean });
  return packed;
}

/** The honest breakdown. Discount is clamped to the subtotal and tax to ≥0, so
 *  the total is NEVER negative; rounding is deterministic (Math.round). Pure. */
export function computeProposalTotals(items: LineItem[], meta: ProposalMeta): ProposalTotals {
  const subtotal = subtotalOf(items);
  let discount = 0;
  if (meta?.discount) {
    discount = meta.discount.mode === 'percent'
      ? Math.round(subtotal * Math.min(100, Math.max(0, meta.discount.value)) / 100)
      : Math.round(meta.discount.value);
  }
  discount = Math.max(0, Math.min(discount, subtotal));   // never exceeds the subtotal, never negative
  const postDiscount = subtotal - discount;
  const taxPct = (meta?.tax_pct != null && Number.isFinite(Number(meta.tax_pct))) ? Math.min(100, Math.max(0, Number(meta.tax_pct))) : 0;
  const tax = Math.round(postDiscount * taxPct / 100);
  return { subtotal_cents: subtotal, discount_cents: discount, tax_cents: tax, total_cents: Math.max(0, postDiscount + tax) };
}
/** Convenience: split a stored line_items jsonb and compute its totals. Pure. */
export function proposalTotals(rawLineItems: unknown): ProposalTotals {
  const { items, meta } = splitLineItems(rawLineItems);
  return computeProposalTotals(items, meta);
}
/** Sales item 331: what accepting a proposal makes the deal's value: its one-time total plus the first year of a
 *  plan that follows it (12 times a monthly price, once a yearly one), bounded like every value write. A
 *  monthly-only proposal has no one-time total, so its accept left the value as it was. `plan` is the price a
 *  year was counted of, null when there is none. Pure. */
export function acceptedValueCents(rawLineItems: unknown): { value_cents: number; one_time_cents: number; plan: { cents: number; every: 'month' | 'year' } | null } {
  const { items, meta } = splitLineItems(rawLineItems);
  const once = computeProposalTotals(items, meta).total_cents;
  const rec = normalizeRecurring(meta?.recurring);
  const plan = rec && rec.cents > 0 ? { cents: rec.cents, every: rec.every } : null;
  const year = plan ? (plan.every === 'year' ? plan.cents : plan.cents * 12) : 0;
  return { value_cents: Math.min(1_000_000_00, once + year), one_time_cents: once, plan };
}

// ── contracts: version integrity ──
/** SHA-256 hex over the EXACT bytes a signer sees (body + terms). Signing binds
 *  to this hash, so a signature can never apply to a different version. */
export async function contractHash(body: string, terms: unknown): Promise<string> {
  const material = `${String(body || '')}\n \n${JSON.stringify(terms ?? null)}`;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export type ContractStatus = 'draft' | 'sent' | 'signed' | 'voided';
/** Signing is valid only from 'sent' AND only when the presented hash matches the
 *  stored one (version integrity — cannot sign a stale/edited version). Pure. */
export function canSignContract(current: ContractStatus, storedHash: string, presentedHash: string): { ok: boolean; reason?: string } {
  if (current === 'signed') return { ok: false, reason: 'already_signed' };
  if (current !== 'sent') return { ok: false, reason: 'not_sent' };
  if (!storedHash || storedHash !== presentedHash) return { ok: false, reason: 'version_mismatch' };
  return { ok: true };
}

/** The SIGNED fact for a deal, derived from its contract rows. Stage 'contract'
 *  CONFLATES "agreement out" and "agreement signed" — the stage ladder has no
 *  signed step (won is convert-only), so anything that words itself off the
 *  stage alone will call a signed deal "waiting to be signed". This is the ONE
 *  place that decides the fact: the drawer guidance (lib/pipeline_guidance.ts)
 *  and the follow-up sweep (commerce/lifecycle.ts) both read it, so the copy on
 *  screen and the copy in a nudge email can never disagree. A soft-deleted
 *  contract row doesn't count. Pure. */
// ── The deal's CURRENT proposal, as the one-link page should see it ──────────
// (benchmark 2026-10, item 5). Pure, so the revise window is unit-testable:
// Revise marks v1 superseded and creates v2 as a DRAFT, so for a while the deal
// has no sendable version at all. That window must read as PENDING ("your
// studio is updating the proposal"), never as "no proposal → go straight to the
// agreement" — the client could otherwise sign with nothing accepted, and the
// accept-side value backfill and stage move would never run.
//   proposal : the newest non-superseded proposal the client was actually sent
//              (sent / accepted / declined; an accepted one wins); never a draft.
//              With none of those, the newest one the studio withdrew (sales item 321)
//   pending  : no current proposal, but one WAS in play (a superseded version
//              exists) — the studio is between versions
export interface CurrentProposal<T> { proposal: T | null; pending: boolean }
export function currentProposal<T extends { status?: unknown; line_items?: unknown; deleted_at?: unknown }>(rows: unknown): CurrentProposal<T> {
  const live = (Array.isArray(rows) ? rows : []).filter((r) => !!r && typeof r === 'object' && !(r as T).deleted_at) as T[];
  const superseded = (r: T) => !!splitLineItems(r.line_items).meta.superseded_by;
  const sentOnce = live.filter((r) => !superseded(r) && (r.status === 'sent' || r.status === 'accepted' || r.status === 'declined'));
  const proposal = sentOnce.find((r) => r.status === 'accepted') || sentOnce[0] || null;
  const pending = !proposal && live.some(superseded);
  // sales item 321: nothing else in play and the studio withdrew the one they had, so it shows, closed
  // (the page says whom to ask), never "The agreement is on its way" as if nothing had been sent
  const withdrawn = !proposal && !pending ? (live.find((r) => !superseded(r) && r.status === 'withdrawn') || null) : null;
  return { proposal: proposal || withdrawn, pending };
}
/** Sales item 320 (live check, Dec 7): a link sent for one proposal opens THAT proposal. The deal's
 *  one link names the deal, and its page showed the deal's current proposal, where an accepted one
 *  wins: so a new proposal sent on a deal that already had an accepted one opened the old one's
 *  "The agreement is on its way", and the client never saw the new one. A link made for a proposal
 *  now names it too (the flow token's `p`), and the page shows it: its newest version when it was
 *  revised (a version still in draft reads as pending, like the revise window), and closed when the
 *  studio withdrew it. A link with no `p` (sent before this, or for the agreement) reads the deal's
 *  current proposal, as before, and so does a `p` that isn't on the deal. Pure. */
export function linkedProposal<T extends { id?: unknown; status?: unknown; line_items?: unknown; deleted_at?: unknown }>(rows: unknown, linkedId: unknown): CurrentProposal<T> {
  const live = (Array.isArray(rows) ? rows : []).filter((r) => !!r && typeof r === 'object' && !(r as T).deleted_at) as T[];
  const byId = (id: unknown) => (typeof id === 'string' && id ? live.find((r) => r.id === id) : undefined);
  let at = byId(linkedId);
  if (!at) return currentProposal<T>(rows);
  // Follow Revise, v1 to v2 and on. The newer version names the one it revised (revised_from), and
  // the older one is stamped superseded_by, a best-effort write (sales item 160), so either leads on.
  const seen = new Set<unknown>([at.id]);
  for (;;) {
    const from: T = at;
    const next = byId(splitLineItems(from.line_items).meta.superseded_by)
      || live.find((r) => !seen.has(r.id) && splitLineItems(r.line_items).meta.revised_from === from.id);
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    at = next;
  }
  // still stamped replaced, by a version that is gone: between versions, as currentProposal says
  if (splitLineItems(at.line_items).meta.superseded_by) return { proposal: null, pending: true };
  if (at.status === 'sent') {
    // A newer proposal on the deal, accepted, sent or declined after this one (rows come newest
    // first, as currentProposal reads them), replaced it: the link opens that newest one, as the
    // Documents list says Replaced (routes/documents_list.ts replacedBy). An OLDER accepted one
    // replaces nothing: a proposal sent after it is new work for the client to answer.
    const answerable = (r: T) => !splitLineItems(r.line_items).meta.superseded_by && (r.status === 'sent' || r.status === 'accepted' || r.status === 'declined');
    const newest = live.find(answerable);
    if (newest && newest !== at && live.indexOf(newest) < live.indexOf(at)) return { proposal: newest, pending: false };
  }
  if (at.status === 'sent' || at.status === 'accepted' || at.status === 'declined' || at.status === 'withdrawn') return { proposal: at, pending: false };
  return { proposal: null, pending: true };   // the newest version is a draft: the studio is updating it
}
/** May a FLOW-token signature proceed, given the deal's current proposal? Null
 *  when it may; otherwise the 409 the sign route answers with. The order is
 *  choose → sign, so an unaccepted, declined or in-between proposal locks the
 *  agreement. A deal that never had a proposal in play starts at the agreement. */
export function flowSignGate(cur: CurrentProposal<{ status?: unknown }>): { error: string; message: string } | null {
  if (cur.pending) return { error: 'accept_first', message: 'Your studio is updating the proposal — the agreement unlocks once you accept the new version.' };
  if (!cur.proposal) return null;
  if (cur.proposal.status === 'accepted') return null;
  if (cur.proposal.status === 'declined') return { error: 'accept_first', message: 'This proposal was declined — ask your studio for an updated one before signing.' };
  // sales item 320: the proposal this link was sent for was withdrawn, so its page shows it closed
  if (cur.proposal.status === 'withdrawn') return { error: 'withdrawn', message: 'Your studio withdrew this proposal, so there’s nothing to sign from this link. Ask them if you have questions.' };
  return { error: 'accept_first', message: 'Accept the proposal first — the agreement unlocks right after.' };
}

export function agreementSigned(contracts: unknown): boolean {
  return Array.isArray(contracts) && contracts.some((c) =>
    !!c && typeof c === 'object'
    && (c as { status?: unknown }).status === 'signed'
    && !(c as { deleted_at?: unknown }).deleted_at);
}

/** Does the agreement TEXT state an operative engagement term? Returns the term
 *  in months, or null when the document doesn't say. Feeds the renewal-date
 *  default on a signed agreement (the reminder in commerce/lifecycle.ts only
 *  arms off terms_snapshot.term_end): a detected term lets the drawer PREFILL
 *  signed_at + N months for a one-tap confirm — never a silent write.
 *
 *  HONESTY GUARD: only operative term language counts — "12-month term",
 *  "a term of twelve (12) months", "for a term/period of N months". The shipped
 *  agreements' ONLY twelve-month wording is §10's liability lookback ("fees
 *  paid … in the twelve (12) months immediately preceding"), which is a damages
 *  window, not an engagement term — none of these patterns match it, so no date
 *  is ever invented from it. Pure; pipeline.html mirrors this by hand. */
export function impliedTermMonths(body: unknown): number | null {
  const text = String(body ?? '');
  const pats = [
    /\b(\d{1,2})[-\s]month\s+(?:term|engagement)\b/i,                                                    // "12-month term"
    /\b(?:term|period)\s+of\s+(?:this\s+agreement\s+)?(?:is\s+|shall\s+be\s+)?(?:[a-z]+\s+)?\((\d{1,2})\)\s*months?\b/i, // "term of twelve (12) months"
    /\bfor\s+a\s+(?:term|period)\s+of\s+(?:[a-z]+\s+)?\(?(\d{1,2})\)?\s*months?\b/i,                     // "for a term of 12 months"
  ];
  for (const re of pats) {
    const m = text.match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n >= 1 && n <= 60) return n;
    }
  }
  return null;
}

// ── convert-to-customer (idempotent decision) ──
export interface ConvertibleDeal { stage: Stage; converted_client_id?: string | null; }
export type ConvertOutcome = 'ready' | 'already_converted' | 'blocked_stage' | 'blocked_lost';
/** Decide whether a deal may convert. Idempotent: an already-converted deal
 *  returns `already_converted` (the caller returns the existing result, never a
 *  duplicate). Requires a contract-stage (or already-won) deal. Pure. */
export function convertOutcome(deal: ConvertibleDeal): ConvertOutcome {
  if (deal.converted_client_id) return 'already_converted';
  if (deal.stage === 'lost') return 'blocked_lost';
  if (deal.stage !== 'contract' && deal.stage !== 'won') return 'blocked_stage';
  return 'ready';
}

// ── payment schedules (deposit + balance / staged installments) ──────────────
// A payment schedule is an ORDERED set of staged invoices for one deal — a
// deposit now + balance on completion, or N milestone installments. It is pure
// COMPOSITION over the existing invoice model: each stage becomes one ordinary
// presence_invoices row (label=title, amount_cents, due_date, its own Stripe
// link + reminder sweep), grouped by deal_id and ordered by due_date. No new
// table, column, or migration. This module does the money+date math so the
// stages can never disagree with the deal total; routes/sales.ts mints the rows.
export const MAX_SCHEDULE_STAGES = 12;    // a sane cap — no runaway 500-stage plans
export const MIN_STAGE_CENTS = 50;        // Stripe's ~$0.50 floor (matches the single-invoice route)
export const MAX_TOTAL_CENTS = 1_000_000_00;   // mirrors the presence_invoices amount check
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export interface StageInput {
  label?: string;
  amount_cents?: number;   // explicit cents (wins over percent)
  percent?: number;        // % of the total (0<pct<100), used when amount_cents is absent
  due_date?: string | null;// 'YYYY-MM-DD' or null (= due now)
  purpose?: 'deposit' | 'service';
}
export interface ScheduleStage {
  label: string;
  amount_cents: number;
  due_date: string | null;
  purpose: 'deposit' | 'service';
}
export type ScheduleResult =
  | { ok: true; stages: ScheduleStage[]; total_cents: number }
  | { ok: false; error: string };

/** Default a stage label when the caller gives none. */
function defaultStageLabel(i: number, n: number, purpose?: string): string {
  if (i === 0 && purpose === 'deposit') return 'Deposit';
  if (i === n - 1) return 'Balance';
  return `Payment ${i + 1}`;
}

/** Add whole days to a 'YYYY-MM-DD' date, returning the same format. Pure &
 *  deterministic (UTC arithmetic — no local clock, no timezone drift). */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = String(iso).split('-').map(Number);
  const t = Date.UTC(y, (m || 1) - 1, d || 1) + Math.trunc(Number(days) || 0) * 86400_000;
  const dt = new Date(t);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`;
}

/** Build + validate a payment schedule. Pure. Guarantees: every stage ≥ $0.50,
 *  the LAST stage absorbs any rounding remainder so the stages ALWAYS sum to the
 *  total exactly, due dates are non-decreasing, and 2..MAX_SCHEDULE_STAGES stages.
 *  A spec whose explicit amounts don't add up to the total (or over-runs it) is
 *  rejected — never silently "fixed". */
export function buildPaymentSchedule(totalCentsRaw: unknown, stagesRaw: unknown): ScheduleResult {
  const total = Math.trunc(Number(totalCentsRaw));
  if (!Number.isFinite(total) || total < MIN_STAGE_CENTS) return { ok: false, error: 'Set the total to schedule first.' };
  if (total > MAX_TOTAL_CENTS) return { ok: false, error: 'That total is over $1,000,000 — double-check it.' };
  if (!Array.isArray(stagesRaw)) return { ok: false, error: 'A payment plan needs a list of stages.' };
  if (stagesRaw.length < 2) return { ok: false, error: 'A payment plan needs at least two stages.' };
  if (stagesRaw.length > MAX_SCHEDULE_STAGES) return { ok: false, error: `A payment plan can have at most ${MAX_SCHEDULE_STAGES} stages.` };

  const stages = stagesRaw as StageInput[];
  const n = stages.length;
  const amounts: number[] = new Array(n).fill(0);
  let sumNonLast = 0;
  for (let i = 0; i < n; i++) {
    const s = stages[i] || {};
    const isLast = i === n - 1;
    let amt: number;
    if (s.amount_cents !== undefined && s.amount_cents !== null && String(s.amount_cents) !== '') {
      amt = Math.round(Number(s.amount_cents));   // sales item 349: rounded, never cut
      if (!Number.isFinite(amt)) return { ok: false, error: `Stage ${i + 1} has an invalid amount.` };
    } else if (s.percent !== undefined && s.percent !== null && String(s.percent) !== '') {
      const pct = Number(s.percent);
      if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return { ok: false, error: `Stage ${i + 1} needs a percentage between 0 and 100.` };
      amt = Math.round(total * pct / 100);
    } else if (isLast) {
      amt = total - sumNonLast;   // remainder-on-last (absorbs rounding)
    } else {
      return { ok: false, error: `Stage ${i + 1} needs an amount or a percentage.` };
    }
    amounts[i] = amt;
    if (!isLast) sumNonLast += amt;
  }
  // Reconcile the last stage with the remainder. If the caller gave the last an
  // EXPLICIT amount/percent that disagrees, the stages don't sum to the total → reject.
  const lastSpec = stages[n - 1] || {};
  const lastWasExplicit = (lastSpec.amount_cents !== undefined && lastSpec.amount_cents !== null && String(lastSpec.amount_cents) !== '')
    || (lastSpec.percent !== undefined && lastSpec.percent !== null && String(lastSpec.percent) !== '');
  const remainder = total - sumNonLast;
  // sales item 349 (L08 #13): every stage a percent, adding to 100: the last takes what is left. Each was rounded on
  // its own, so 50% + 50% of $1,234.55 was refused as not adding up
  const pctOf = (x: StageInput | undefined) => x && (x.amount_cents === undefined || x.amount_cents === null || String(x.amount_cents) === '') && x.percent !== undefined && x.percent !== null && String(x.percent) !== '' ? Number(x.percent) : NaN;
  const allPct = stages.every((x) => Number.isFinite(pctOf(x)));
  const pctSum = allPct ? stages.reduce((a, x) => a + pctOf(x), 0) : NaN;
  const pctWhole = allPct && Math.abs(pctSum - 100) <= 0.01;
  if (lastWasExplicit && !pctWhole && amounts[n - 1] !== remainder) return { ok: false, error: 'The stages don’t add up to the total.' };
  amounts[n - 1] = remainder;

  for (let i = 0; i < n; i++) {
    if (amounts[i] < MIN_STAGE_CENTS) return { ok: false, error: 'Each stage must be at least $0.50, and the stages can’t add up to more than the total.' };
    if (amounts[i] > MAX_TOTAL_CENTS) return { ok: false, error: 'A stage is over $1,000,000 — check the split.' };
  }

  const out: ScheduleStage[] = [];
  let prevDate = '';
  for (let i = 0; i < n; i++) {
    const s = stages[i] || {};
    let dd: string | null = null;
    if (s.due_date !== undefined && s.due_date !== null && String(s.due_date).trim() !== '') {
      const d = String(s.due_date).trim();
      if (!DATE_ONLY.test(d)) return { ok: false, error: `Stage ${i + 1} has an invalid due date (use YYYY-MM-DD).` };
      dd = d;
    }
    const cmp = dd || '';                        // null (due now) sorts before any date
    if (cmp < prevDate) return { ok: false, error: 'Each stage’s due date must be on or after the one before it.' };
    if (cmp) prevDate = cmp;
    const label = String(s.label || '').trim().slice(0, 120) || defaultStageLabel(i, n, s.purpose);
    out.push({ label, amount_cents: amounts[i], due_date: dd, purpose: s.purpose === 'deposit' ? 'deposit' : 'service' });
  }
  // Defensive invariant: the stages sum to the total, exactly.
  if (out.reduce((a, b) => a + b.amount_cents, 0) !== total) return { ok: false, error: 'The stages don’t add up to the total.' };
  return { ok: true, stages: out, total_cents: total };
}

/** Friendly builder → stage list: a deposit (percent or $) now + the balance
 *  later. The balance amount is left to the remainder (always exact). Pure. */
export function depositBalanceStages(opts: {
  deposit_type: 'percent' | 'amount'; deposit_value: number;
  deposit_due_date?: string | null; balance_due_date?: string | null;
  deposit_label?: string; balance_label?: string;
}): StageInput[] {
  const dep: StageInput = { label: opts.deposit_label || 'Deposit', purpose: 'deposit', due_date: opts.deposit_due_date ?? null };
  if (opts.deposit_type === 'amount') dep.amount_cents = Math.trunc(Number(opts.deposit_value));
  else dep.percent = Number(opts.deposit_value);
  const bal: StageInput = { label: opts.balance_label || 'Balance', purpose: 'service', due_date: opts.balance_due_date ?? null };
  return [dep, bal];
}

/** Friendly builder → stage list: split a total into N equal installments (the
 *  last takes the remainder), optionally dated from a first due date stepping by
 *  interval_days. Pure. */
export function equalInstallmentStages(opts: {
  total_cents: number; count: number; first_due_date?: string | null; interval_days?: number; label_prefix?: string;
}): StageInput[] {
  const count = Math.max(0, Math.trunc(Number(opts.count)) || 0);
  const total = Math.trunc(Number(opts.total_cents)) || 0;
  const per = count > 0 ? Math.floor(total / count) : 0;
  const base = (opts.first_due_date && DATE_ONLY.test(opts.first_due_date)) ? opts.first_due_date : null;
  const step = Math.max(0, Math.trunc(Number(opts.interval_days)) || 0);
  const out: StageInput[] = [];
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    out.push({
      label: `${opts.label_prefix || 'Payment'} ${i + 1} of ${count}`,
      amount_cents: isLast ? undefined : per,        // last → remainder (kept exact)
      due_date: base ? addDaysISO(base, step * i) : null,
      purpose: 'service',
    });
  }
  return out;
}

// ── pipeline summary (pure rollup — the missing "your numbers") ──────────────
// Per-deal values always existed, but nothing rolled them UP: no open-pipeline
// total, no won-this-month, no win rate. This does that math — PURE, deterministic,
// no DB, no probability weighting, and (the whole point) no fabricated numbers:
// every figure is a plain sum or count of the deals passed in, and an honest zero
// stays zero. routes/sales.ts fetches the deals; pipeline.html renders the result.

/** The deal fields the rollup reads (structural — pass a presence_deals row, or any
 *  matching shape). WON = became a customer (converted) OR stage 'won'/'converted';
 *  LOST = stage 'lost'; OPEN = everything else. */
export interface DealForSummary {
  stage?: string | null;
  expected_value_cents?: number | null;
  converted_client_id?: string | null;
  converted_at?: string | null;
  updated_at?: string | null;
}
export interface StageBreakdown { stage: Stage; label: string; count: number; value_cents: number; }
export interface PipelineSummary {
  open: { count: number; value_cents: number };            // non-won, non-lost
  won_month: { count: number; value_cents: number };       // won in the current calendar month (the caller's when given, else UTC)
  win_rate: { won: number; lost: number; pct: number | null; window_days: number }; // pct null = no closed deals yet
  by_stage: StageBreakdown[];                              // the OPEN stages, in ladder order
  total: number;                                          // deals considered
}

// The active stages that make up "open pipeline" — won/lost are OUTCOMES, not
// pipeline, so they never appear in the per-stage breakdown. Ladder order.
export const OPEN_STAGES: Stage[] = ['lead', 'qualified', 'proposal', 'contract'];
const SUMMARY_STAGE_LABEL: Record<Stage, string> = {
  lead: 'New lead', qualified: 'Qualified', proposal: 'Proposal sent',
  contract: 'Agreement out', won: 'Won', lost: 'Not a fit',
};
export const WIN_RATE_WINDOW_DAYS = 90;    // a sensible rolling window for "win rate"

const summaryCents = (v: unknown): number => Math.max(0, Math.trunc(Number(v) || 0));
/** Builder item 812 (live check Dec 20): a deal with an invoice on it and no value read $0 on Pipeline. Its worth is
 *  its expected value when it has one; with none (empty or 0), the total of its invoices that are not void or
 *  deleted, however they were made, and `from` says the figure comes from its invoice. pipeline.html worthOf says
 *  the same for the page's own lines. Pure. */
export function dealWorth(expectedCents: unknown, invoicedCents: unknown): { cents: number; from: 'value' | 'invoice' | null } {
  const v = summaryCents(expectedCents);
  if (v > 0) return { cents: v, from: 'value' };
  const i = summaryCents(invoicedCents);
  return i > 0 ? { cents: i, from: 'invoice' } : { cents: 0, from: null };
}
/** Sales item 371: what was agreed on a deal is every accepted proposal on it. An accepted extra proposal adds to what
 *  was agreed and never takes its place: a second, smaller one made the deal's $900 into $50 and dropped its monthly plan.
 *  The one exception is a revision: Revise stamps superseded_by on the version it replaced (and revised_from on the new
 *  one), so the replaced version is left out and the revision counts in its place. Removed, declined, sent and draft
 *  proposals never count. Every reader of "the accepted proposal" for money goes through these two. Pure. */
export function agreedProposals<T extends { status?: unknown; line_items?: unknown; deleted_at?: unknown }>(list: T[] | null | undefined): T[] {
  return (list || []).filter((p) => !!p && !p.deleted_at && p.status === 'accepted' && !splitLineItems(p.line_items).meta?.superseded_by);
}
/** A proposal's own versions among these (itself, the ones it revised, the ones that replaced it), and the first of them. */
export function versionsOf<T extends { id?: unknown; line_items?: unknown }>(list: T[], p: T): { ids: Set<string>; first: T } {
  const byId = new Map(list.map((x) => [String(x.id), x]));
  const ids = new Set<string>([String(p.id)]);
  let first: T = p;
  for (let k = 0; k < 50; k++) { const from = splitLineItems(first.line_items).meta?.revised_from; const prev = from ? byId.get(String(from)) : undefined; if (!prev || ids.has(String(prev.id))) break; ids.add(String(prev.id)); first = prev; }
  for (let cur: T = p, k = 0; k < 50; k++) { const to = splitLineItems(cur.line_items).meta?.superseded_by; const next = to ? byId.get(String(to)) : undefined; if (!next || ids.has(String(next.id))) break; ids.add(String(next.id)); cur = next; }
  return { ids, first };
}
/** Sales item 371: when a proposal went out as an extra to work already agreed (another proposal, not one of its own
 *  versions, was accepted before its first version was sent), the time it was sent: agreements sent and deposits
 *  asked before then were for that earlier work, so its own page never asks for them or opens them. Null when it is
 *  no extra, or when the times can't be read. Pure. */
export function extraSentAt<T extends { id?: unknown; status?: unknown; line_items?: unknown; deleted_at?: unknown; sent_at?: unknown; decided_at?: unknown }>(list: T[] | null | undefined, p: T | null | undefined): string | null {
  if (!p) return null;
  const all = (list || []).filter((x) => !!x);
  const { ids, first } = versionsOf(all, p);
  const sent = Date.parse(String(first.sent_at || ''));
  if (!Number.isFinite(sent)) return null;
  const before = all.some((q) => !q.deleted_at && q.status === 'accepted' && !ids.has(String(q.id)) && Date.parse(String(q.decided_at || '')) < sent);
  return before ? new Date(sent).toISOString() : null;
}
/** Sales item 371: an agreement can't go with a proposal first drafted after it was. Its price, its deposit and its
 *  later parts came from the newest accepted proposal on the deal, so the agreement for a $600 job, sent after a $50
 *  extra was accepted, asked a $25 deposit. This is the newest agreed proposal that was already drafted when the
 *  agreement was. Null when nothing can be ruled out (one agreed proposal, or times that can't be read): the caller's
 *  own pick stands. The list needs its replaced versions too, so a revision counts from its first one. Pure. */
export function proposalForAgreement<T extends { id?: unknown; status?: unknown; line_items?: unknown; deleted_at?: unknown; created_at?: unknown }>(list: T[] | null | undefined, contract: { created_at?: unknown } | null | undefined): T | null {
  const at = Date.parse(String(contract?.created_at || ''));
  const all = (list || []).filter((x) => !!x), agreed = agreedProposals(all);
  if (!Number.isFinite(at) || agreed.length < 2) return null;
  const could = agreed.filter((p) => { const made = Date.parse(String(versionsOf(all, p).first.created_at || '')); return !Number.isFinite(made) || made <= at; });
  if (!could.length || could.length === agreed.length) return null;
  return could.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
}
/** What every agreed proposal on a deal comes to: the one-time totals added, the plans added by month and by year, and
 *  the deal's value as accepting sets it (the one-time total plus a first year of each plan, acceptedValueCents's rule,
 *  bounded the same way). `plan` is the monthly plan when there is one, else the yearly. Pure. */
export function agreedValue(list: Array<{ status?: unknown; line_items?: unknown; deleted_at?: unknown }> | null | undefined): { value_cents: number; one_time_cents: number; plans: Array<{ cents: number; every: 'month' | 'year' }>; plan: { cents: number; every: 'month' | 'year' } | null; count: number } {
  const agreed = agreedProposals(list);
  let once = 0, month = 0, year = 0;
  for (const p of agreed) {
    const v = acceptedValueCents(p.line_items);
    once += v.one_time_cents;
    if (v.plan) { if (v.plan.every === 'year') year += v.plan.cents; else month += v.plan.cents; }
  }
  const plans = [...(month > 0 ? [{ cents: month, every: 'month' as const }] : []), ...(year > 0 ? [{ cents: year, every: 'year' as const }] : [])];
  return { value_cents: Math.min(1_000_000_00, once + month * 12 + year), one_time_cents: once, plans, plan: plans[0] || null, count: agreed.length };
}
/** Builder item 812: the invoices that make a deal's worth: not void, not deleted, not a part paid toward another. */
export const DEAL_WORTH_INVOICES = 'deleted_at=is.null&status=neq.void&payment_for=is.null';
/** A deal that became a customer (or was marked won) — the honest "won" set,
 *  matching the convert route (stage 'won' + converted_client_id/converted_at). */
function summaryIsWon(d: DealForSummary): boolean {
  return !!d.converted_client_id || !!d.converted_at || d.stage === 'won' || d.stage === 'converted';
}
/** When a deal closed — its newest move into Won or Not a fit when known (`closedAt`,
 *  lib/deal_closes.ts, bug hunt H1), else won → converted_at, else its last move (updated_at). */
function summaryClosedAt(d: DealForSummary, closedAt: Record<string, string> = {}): string {
  return String(closedAt[String((d as { id?: unknown }).id || '')] || d.converted_at || d.updated_at || '');
}

/** Roll a site's deals into the calm pipeline summary. Pure & deterministic.
 *  `nowIso` fixes "this month" (calendar month, UTC) and the win-rate window, so
 *  the whole result is testable. No probability weighting; no fabricated numbers.
 *  `local` (item 104): the caller's clock (callerOffsetMinutes) and day (callerToday).
 *  With the clock, "this month" is the caller's month now and a deal counts in the month
 *  it was won on the caller's clock; with only the day, the month is the day's. Both were
 *  cut from the UTC time, so at 4pm in Los Angeles on the last day "Won this month"
 *  dropped to zero, and a deal won that evening was counted in the next month. Without
 *  either, the UTC month, as before. */
export function summarizePipeline(deals: unknown, nowIso: string, windowDays = WIN_RATE_WINDOW_DAYS, local: { today?: string; offsetMinutes?: number | null } = {}, closedAt: Record<string, string> = {}): PipelineSummary {
  const list: DealForSummary[] = Array.isArray(deals) ? deals as DealForSummary[] : [];
  const off = typeof local.offsetMinutes === 'number' && Number.isFinite(local.offsetMinutes) ? local.offsetMinutes : null;
  const monthOf = (at: string): string => {                           // 'YYYY-MM' on the caller's clock, else UTC
    if (off === null) return at.slice(0, 7);
    const t = Date.parse(at);
    return Number.isFinite(t) ? new Date(t - off * 60_000).toISOString().slice(0, 7) : at.slice(0, 7);
  };
  const day = typeof local.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(local.today) ? local.today : '';
  const monthKey = off !== null ? monthOf(String(nowIso)) : (day || String(nowIso)).slice(0, 7);
  const windowStart = Date.parse(nowIso) - Math.max(0, windowDays) * 86400_000;

  let openCount = 0, openValue = 0, wonMonthCount = 0, wonMonthValue = 0, wonInWindow = 0, lostInWindow = 0;
  const byStage = new Map<Stage, { count: number; value_cents: number }>();
  for (const s of OPEN_STAGES) byStage.set(s, { count: 0, value_cents: 0 });

  for (const d of list) {
    if (!d || typeof d !== 'object') continue;
    const value = summaryCents(d.expected_value_cents);
    if (summaryIsWon(d)) {
      const at = summaryClosedAt(d, closedAt);
      if (monthOf(at) === monthKey) { wonMonthCount++; wonMonthValue += value; }
      const t = Date.parse(at);
      if (Number.isFinite(t) && t >= windowStart) wonInWindow++;
    } else if (d.stage === 'lost') {
      const t = Date.parse(summaryClosedAt(d, closedAt));
      if (Number.isFinite(t) && t >= windowStart) lostInWindow++;
    } else {
      openCount++; openValue += value;                                // open pipeline
      const bucket = byStage.get(d.stage as Stage);
      if (bucket) { bucket.count++; bucket.value_cents += value; }
    }
  }

  const closed = wonInWindow + lostInWindow;
  return {
    open: { count: openCount, value_cents: openValue },
    won_month: { count: wonMonthCount, value_cents: wonMonthValue },
    win_rate: { won: wonInWindow, lost: lostInWindow, pct: closed > 0 ? Math.round((wonInWindow / closed) * 100) : null, window_days: windowDays },
    by_stage: OPEN_STAGES.map((s) => ({ stage: s, label: SUMMARY_STAGE_LABEL[s], count: byStage.get(s)!.count, value_cents: byStage.get(s)!.value_cents })),
    total: list.length,
  };
}

// ── item 65: "today" is the CALLER's calendar day ──
/** A page sends its browser-local date as ?today=YYYY-MM-DD so an invoice due
 *  today is never counted overdue on the studio's evening (the server's UTC day
 *  turns over at 4pm in Los Angeles). Anything else (missing, malformed, not a
 *  real day, or more than one day from the UTC day, which no time zone is) falls
 *  back to the server's UTC day, so an older page reads exactly as before. */
export function callerToday(raw: unknown, nowIso: string): string {
  const utc = String(nowIso || '').slice(0, 10);
  const s = typeof raw === 'string' ? raw.trim() : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return utc;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return utc;
  const u = Date.parse(utc + 'T00:00:00Z');
  if (!Number.isFinite(u) || Math.abs(t - u) > 86400_000) return utc;
  return s;
}
/** item 104: the caller's clock, as the browser's getTimezoneOffset() gives it — minutes
 *  BEHIND UTC (480 in Los Angeles in winter, -60 in Paris), sent as ?tzo=. Only a whole
 *  number some time zone uses (UTC−12 to UTC+14) is believed; anything else is null, and
 *  the reader keeps the UTC clock, as an older page gets. */
export function callerOffsetMinutes(raw: unknown): number | null {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!/^-?\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= -840 && n <= 720 ? n : null;
}

// ── pagination (bounded list queries — no unbounded scans) ──
export const DEFAULT_PAGE = 25;
export const MAX_PAGE = 100;
export function clampLimit(raw: unknown): number {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_PAGE;
  return Math.min(MAX_PAGE, n);
}

// ── Phase 3: honest numbers + stage-aware next steps ─────────────────────────
/** "Win rate" counts EVERY closed deal, not a rolling 90 days: a studio that
 *  closes three deals a quarter saw "100% (1 of 1)" beside three won deals.
 *  10 years is "all time" for a small studio, and keeps the window math intact. */
export const ALL_TIME_WINDOW_DAYS = 3650;
/** A deal's free-text next step is STALE once the thing it names has happened —
 *  "Sign contract, overdue Aug 6" beside an agreement signed Aug 8. Pure: the
 *  routes clear the field when this says so (contract signed → anything about
 *  signing; converted/won → that, plus closing or the deposit). */
export function nextStepStaleAfter(nextStep: unknown, event: 'signed' | 'won'): boolean {
  const s = String(nextStep ?? '').trim().toLowerCase();
  if (!s) return false;
  const signing = /\b(sign|signs|signed|signing|signature|e-?sign|agreement|contract)\b/;
  if (signing.test(s)) return true;
  if (event === 'won') return /\b(close|closing|convert|deposit|win)\b/.test(s);
  return false;
}

// ── Signature moves the deal (studio audit 2026-10, change 7) ─────────────────
// The leaders move the stage themselves on signature; Studio OS raised a notice
// and left the deal at "Agreement out". The rule, pure so it is testable:
//   · signed, and NO deposit is still waiting on the client → Won. (No deposit
//     was minted, or it is paid / settling — nothing stands between the
//     signature and the work.)
//   · signed, a deposit still OPEN → stays at Agreement out, "ready to convert";
//     the deposit's payment echo moves it to Won (stageAfterDepositPaid).
// 'won' here is the STAGE; convert (the workspace, the portal) stays its own
// step and is still offered on a won-unconverted deal (convertOutcome allows it).
export interface DepositView { status?: unknown; purpose?: unknown; processing_since?: unknown; deleted_at?: unknown }
/** Does an invoice row still WAIT on the client? Open, not settling, not voided. */
export function depositStillOpen(inv: DepositView | null | undefined): boolean {
  if (!inv) return false;
  if (inv.deleted_at) return false;
  return String(inv.status || '') === 'open' && !inv.processing_since;
}
/** The stage a deal lands on the moment its agreement is signed. */
export function stageAfterSignature(opts: { currentStage: Stage | string; deposits: DepositView[] }): Stage {
  const cur = String(opts.currentStage || '');
  if (cur === 'won' || cur === 'lost') return cur as Stage;   // terminal stays terminal (a reopened deal re-signs on its own)
  const waiting = (opts.deposits || []).some((d) => String(d.purpose || '') === 'deposit' && depositStillOpen(d));
  return waiting ? 'contract' : 'won';
}
/** The stage a deal lands on when a DEPOSIT payment lands: Won only once the
 *  agreement is signed (a deposit paid off a proposal alone is not a close);
 *  null = leave the stage alone. */
export function stageAfterDepositPaid(opts: { currentStage: Stage | string; signed: boolean; purpose: unknown }): Stage | null {
  if (String(opts.purpose || '') !== 'deposit') return null;
  if (!opts.signed) return null;
  const cur = String(opts.currentStage || '');
  if (cur === 'won' || cur === 'lost') return null;
  return 'won';
}

// ── Pipeline hygiene (benchmark 2026-10, item 13): stale after N days per stage ─
// A deal with no movement — no logged contact, no edit, no stage change — for N
// days wears the `is-stale` badge on the board. N is per stage (presence_settings
// .stage_stale_days, migration 0134), default 14 everywhere. pipeline.html
// carries a verbatim JS mirror of staleDaysFor / dealStaleAfter (no bundler).
export const DEFAULT_STALE_DAYS = 14;
export function staleDaysFor(stage: unknown, setting: unknown): number {
  const s = (setting && typeof setting === 'object') ? (setting as Record<string, unknown>)[String(stage)] : undefined;
  const n = Math.trunc(Number(s));
  return (Number.isFinite(n) && n >= 1 && n <= 365) ? n : DEFAULT_STALE_DAYS;
}
/** Days since the deal last moved: the later of last contact and last edit. null = unknown. */
export function dealQuietDays(d: { last_contacted_at?: unknown; updated_at?: unknown; created_at?: unknown }, nowMs: number): number | null {
  const ts = [d.last_contacted_at, d.updated_at, d.created_at].map((x) => Date.parse(String(x || ''))).filter((t) => Number.isFinite(t));
  if (!ts.length) return null;
  return Math.floor((nowMs - Math.max(...ts)) / 86400000);
}
/** Stale = an OPEN deal quiet for at least the stage's N days. Won/lost/converted never flag. */
export function dealStaleAfter(d: { stage?: unknown; converted_client_id?: unknown; last_contacted_at?: unknown; updated_at?: unknown; created_at?: unknown }, nowMs: number, setting: unknown): boolean {
  if (d.converted_client_id) return false;
  if (!(OPEN_STAGES as string[]).includes(String(d.stage || ''))) return false;
  const q = dealQuietDays(d, nowMs);
  return q !== null && q >= staleDaysFor(d.stage, setting);
}
