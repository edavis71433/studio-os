// ── Which accepted proposals an agreement covers, and what they come to (sales item 373) ──
// With two proposals accepted before any agreement was signed, the agreement described, priced and asked the
// deposit of the newest alone. An agreement now covers every accepted proposal that has no signed agreement yet,
// and records which when it is written (terms_snapshot.covers), so its price, its one deposit and its later parts
// stay those of the work its words describe, whatever is accepted after. An unsigned agreement covers nothing for
// good: sending a newer one replaces it, so the newer one has to carry its work too. Pure.
import { agreedProposals, proposalForAgreement, versionsOf, splitLineItems, proposalTotals, acceptedValueCents, normalizeRecurring } from './sales_lifecycle.ts';
import { formatMoney } from './doc_placeholders.ts';
import { normalizeSchedule, scheduleAmounts, presetSchedule, type SchedulePart } from './proposal_schedule.ts';

type Prop = { id?: unknown; status?: unknown; line_items?: unknown; deleted_at?: unknown; created_at?: unknown; decided_at?: unknown };
type Agreement = { status?: unknown; deleted_at?: unknown; created_at?: unknown; signed_at?: unknown; proposal_id?: unknown; terms_snapshot?: unknown };
const time = (v: unknown): number => Date.parse(String(v || ''));
const newestFirst = (a: Prop, b: Prop): number => String(b.created_at || '').localeCompare(String(a.created_at || ''));

/** The proposals an agreement recorded when it was written; none on one written before sales item 373. */
export function recordedCovers(agreement: Agreement | null | undefined): string[] {
  const c = (agreement?.terms_snapshot as { covers?: unknown } | null | undefined)?.covers;
  return Array.isArray(c) ? [...new Set(c.map(String))].slice(0, 50) : [];
}

/** The proposals one agreement goes with, newest first: the ones it recorded, each at its newest version (a revised
 *  one counts at its revised price), else the one its age points to. Empty when neither says: the caller's own pick
 *  stands. `list` needs the replaced versions too. */
export function proposalsOfAgreement<T extends Prop>(list: T[] | null | undefined, agreement: Agreement | null | undefined): T[] {
  const all = (list || []).filter((x) => !!x && !x.deleted_at);
  const out = new Map<string, T>();
  for (const id of recordedCovers(agreement)) {
    const p = all.find((x) => String(x.id) === id);
    if (!p) continue;
    const { ids } = versionsOf(all, p);
    const now = all.filter((x) => ids.has(String(x.id)) && (x.status === 'accepted' || x.status === 'sent') && !splitLineItems(x.line_items).meta?.superseded_by).sort(newestFirst)[0] || p;
    out.set(String(now.id), now);
  }
  if (out.size) return [...out.values()].sort(newestFirst);
  const one = proposalForAgreement(all, agreement);
  return one ? [one] : [];
}

/** The accepted proposals with no signed agreement yet, newest first: what an agreement written now covers. A signed
 *  one from before it recorded this covers the proposal it names, else the newest it could have been written from. */
export function proposalsToAgree<T extends Prop>(list: T[] | null | undefined, agreements: Agreement[] | null | undefined): T[] {
  const all = (list || []).filter((x) => !!x && !x.deleted_at), agreed = agreedProposals(all);
  const done = new Set<string>();
  const cover = (p: T | undefined) => { if (p) for (const id of versionsOf(all, p).ids) done.add(id); };
  for (const k of agreements || []) {
    if (!k || k.deleted_at || k.status !== 'signed') continue;
    const said = recordedCovers(k);
    if (said.length) { for (const id of said) cover(all.find((x) => String(x.id) === id)); continue; }
    if (k.proposal_id && all.some((x) => String(x.id) === String(k.proposal_id))) { cover(all.find((x) => String(x.id) === String(k.proposal_id))); continue; }
    const written = time(k.created_at), signed = time(k.signed_at);
    cover(agreed.filter((p) => {
      const { ids, first } = versionsOf(all, p);
      const made = time(first.created_at), yes = Math.min(...all.filter((x) => ids.has(String(x.id)) && x.status === 'accepted').map((x) => time(x.decided_at)).filter(Number.isFinite));
      return !(made > written) && !(yes > signed);   // a time that can't be read rules nothing out
    }).sort(newestFirst)[0]);
  }
  return agreed.filter((p) => !done.has(String(p.id))).sort(newestFirst);
}

/** Sales item 399: what they accepted, split by whether an agreement for it is out: `out` has one that is with them or
 *  signed, `left` still waits for the studio to send one. An unsigned one that names no proposal goes with the only
 *  proposal they accepted, whichever was drafted first, as the deal's own page has it. Pure. */
export function agreementsOut<T extends Prop>(list: T[] | null | undefined, agreements: Agreement[] | null | undefined): { out: T[]; left: T[] } {
  const live = (agreements || []).filter((k) => !!k && !k.deleted_at), all = proposalsToAgree(list, []);
  const left = proposalsToAgree(list, live.filter((k) => k.status === 'sent' || k.status === 'signed').map((k) => ({ ...k, status: 'signed' })));
  if (all.length === 1 && live.some((k) => k.status === 'sent' && !k.proposal_id && !recordedCovers(k).length)) return { out: all, left: [] };
  return { out: all.filter((p) => !left.includes(p)), left };
}

export interface AgreementPlan { label: string; cents: number; every: 'month' | 'year'; also?: { cents: number; every: 'year' } }
export interface AgreementFigures { ids: string[]; count: number; total_cents: number; value_cents: number; parts: SchedulePart[] | null; plan: AgreementPlan | null }

/** What these proposals come to in one agreement: the prices added up, one set of payment parts, and the plans added
 *  up. All paid the same way keep that way, on the added-up price. Paid in different ways, each payment keeps its own
 *  time and amount and the ones due at the same time are added, so what is due at signing is still one deposit; a
 *  proposal with no parts is the standard half to begin, half when the work is done. */
export function agreementFigures(list: Prop[]): AgreementFigures {
  const each = list.map((p) => ({ p, total: Math.min(1_000_000_00, proposalTotals(p.line_items).total_cents), value: acceptedValueCents(p.line_items) }));
  const total = Math.min(1_000_000_00, each.reduce((n, x) => n + x.total, 0));
  const priced = each.filter((x) => x.total > 0).map((x) => { const s = normalizeSchedule(splitLineItems(x.p.line_items).meta?.schedule ?? null); return { total: x.total, parts: s.ok ? s.parts : null }; });
  let parts: SchedulePart[] | null = priced[0]?.parts || null;
  if (priced.some((x) => JSON.stringify(x.parts) !== JSON.stringify(parts))) {
    const due = new Map<string, SchedulePart & { cents: number }>();
    for (const x of priced) {
      const own = x.parts || presetSchedule('half')!, amounts = scheduleAmounts(own, x.total);
      own.forEach((q, i) => {
        if (!(amounts[i] > 0)) return;
        const key = `${q.when}:${q.date || q.days || ''}`, had = due.get(key);
        if (!had) { due.set(key, { ...q, cents: amounts[i] }); return; }
        had.cents += amounts[i];
        if (!q.auto) delete had.auto;   // it goes by itself only when every payment in it was set to
      });
    }
    const order = { sign: 0, days: 1, date: 2, done: 3 };
    const merged = [...due.values()].sort((a, b) => order[a.when] - order[b.when] || (a.days || 0) - (b.days || 0) || String(a.date || '').localeCompare(String(b.date || '')));
    if (merged.length > 1) parts = merged.map((q) => ({ ...q, pct: Math.max(1, Math.round(q.cents * 100 / total)) }));
  }
  const plans = each.filter((x) => x.value.plan).map((x) => normalizeRecurring(splitLineItems(x.p.line_items).meta?.recurring)).filter((r) => !!r) as AgreementPlan[];
  const sum = (every: string) => plans.filter((r) => r.every === every).reduce((n, r) => n + r.cents, 0);
  const month = sum('month'), year = sum('year');
  const plan: AgreementPlan | null = plans.length < 2 ? (plans[0] || null)
    : month && year ? { label: 'monthly and yearly total', cents: month, every: 'month', also: { cents: year, every: 'year' } }
    : { label: month ? 'monthly total' : 'yearly total', cents: month || year, every: month ? 'month' : 'year' };
  return { ids: list.map((p) => String(p.id)), count: list.length, total_cents: total, value_cents: Math.min(1_000_000_00, total + month * 12 + year), parts, plan };
}

type Invoice = { status?: unknown; purpose?: unknown; amount_cents?: unknown; created_at?: unknown; deleted_at?: unknown; payment_for?: unknown };
/** The invoices that may already bill a proposal's work: not void, not the deposit, and made after the first yes to it
 *  (its earlier versions' yes counts, since the work was agreed then). A payment toward an invoice isn't one itself. */
function billsSince<T extends Prop>(all: T[], p: T, invoices: Invoice[]): Invoice[] {
  const { ids } = versionsOf(all, p);
  const said = Math.min(...all.filter((x) => ids.has(String(x.id)) && x.status === 'accepted').map((x) => time(x.decided_at || x.created_at)).filter(Number.isFinite));
  return invoices.filter((v) => !!v && !v.deleted_at && v.status !== 'void' && v.purpose !== 'deposit' && !v.payment_for && time(v.created_at) > said);
}
/** Of these accepted proposals, the ones no invoice bills yet (sales item 399). */
export const notBilled = <T extends Prop>(all: T[], some: T[], invoices: Invoice[]): T[] => some.filter((p) => !billsSince(all, p, invoices).length);
const billedWords = (list: Invoice[], after: string): string => {
  const cents = list.reduce((n, v) => n + (Math.round(Number(v.amount_cents)) || 0), 0);
  return !list.length ? '' : list.length === 1 ? `An invoice for ${formatMoney(cents)} was made after ${after}.` : `${list.length} invoices, ${formatMoney(cents)} in all, were made after ${after}.`;
};
const priceWords = (f: AgreementFigures): string => {
  const plan = f.plan ? `${formatMoney(f.plan.cents)} a ${f.plan.every}${f.plan.also ? ` and ${formatMoney(f.plan.also.cents)} a year` : ''}` : '';
  return f.total_cents > 0 || !plan ? formatMoney(f.total_cents) + (plan ? `, then ${plan}` : '') : plan;
};
export interface AgreementTick { id: string; price: string; ticked: boolean; billed: string }
export type ToAgree = AgreementFigures & { price: string; choices?: AgreementTick[] };

/** What an agreement written now is for: the `open` proposals (proposalsToAgree) the studio ticked, else every one that
 *  isn't billed already, since a client can accept, be invoiced and pay with no agreement, and the next agreement asked
 *  for that money again. The newest stays when all are billed: one always is ticked. `invoices` null when they couldn't
 *  be read: each says so, and only the newest is ticked. With two or more to choose from, `choices` lists them. */
export function toAgree<T extends Prop>(all: T[], open: T[], invoices: Invoice[] | null, picked?: string[]): ToAgree {
  const why = new Map(open.map((p) => [p, invoices ? billedWords(billsSince(all, p, invoices), 'they accepted this') : 'We couldn’t check its invoices just now. See whether it is billed before you tick it.']));
  const on = open.filter((p) => (picked ? picked.includes(String(p.id)) : !why.get(p)));
  const covers = on.length ? on : open.slice(0, 1), sum = agreementFigures(covers);
  return { ...sum, price: priceWords(sum), ...(open.length > 1 ? { choices: open.map((p) => ({ id: String(p.id), price: priceWords(agreementFigures([p])), ticked: covers.includes(p), billed: why.get(p) ? why.get(p) + (!invoices ? '' : on.includes(p) || !covers.includes(p) ? ' Tick it only if that was for something else.' : ' Check that it isn’t billed twice.') : '' })) } : {}) };
}
/** For a draft that waited: what was invoiced after it was written and may bill the same work. Empty when nothing was,
 *  or when it was there already, and the studio ticked the work knowing it. */
export function billedSinceDraft<T extends Prop>(all: T[], covers: T[], invoices: Invoice[], draft: Agreement): string {
  const late = new Set(covers.flatMap((p) => billsSince(all, p, invoices)).filter((v) => time(v.created_at) > time(draft.created_at)));
  return billedWords([...late], 'this agreement was written');
}
/** Whether an agreement covers work accepted after `since` (the moment the deal's last deposit request was made): that
 *  request never asked for it, so once it is voided the agreement asks a fresh one. */
export function coversWorkAfter<T extends Prop>(list: T[], agreement: Agreement, since: unknown): boolean {
  return proposalsOfAgreement(list, agreement).some((p) => p.status === 'accepted' && time(p.decided_at || p.created_at) > time(since));
}

/** Sales item 328: the deal's payment schedule, when one was made (a proposal's later parts, or one set up from the
 *  deal's value: "Deposit" and "Balance", or "Payment 1 of 2"). A schedule's payments are written together, in one
 *  insert, so they share the moment they were made; invoices made one at a time never do, and a deposit with a stray
 *  invoice is no plan. How many of its payments still stand, or null. Pure. */
export function paymentPlanOf(invoices: Array<{ created_at?: unknown; status?: unknown; payment_for?: unknown; recurring_id?: unknown; deleted_at?: unknown }> | null | undefined): { count: number } | null {
  const made = new Map<string, { all: number; live: number }>();
  for (const v of Array.isArray(invoices) ? invoices : []) {
    if (!v || v.payment_for || v.recurring_id || v.deleted_at || !v.created_at) continue;
    const k = String(v.created_at), g = made.get(k) || { all: 0, live: 0 };
    g.all++; if (v.status !== 'void') g.live++;
    made.set(k, g);
  }
  const best = [...made.values()].filter((g) => g.all > 1 && g.live > 0).sort((a, b) => b.live - a.live)[0];
  return best ? { count: best.live } : null;
}
