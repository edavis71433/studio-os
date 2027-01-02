// ── A proposal paid in parts (sales item 106, borrowed from Wix's proposals) ──
// "Payment 1 of 3, 2 of 3 …" set on the proposal itself, so the client sees how
// they'll pay before they accept, and the parts become invoices on their own:
// part 1 "when you sign" is the deposit the agreement's send already makes (the
// sign page hands it straight over), and signing makes the rest, each with its
// due date. The schedule rides the proposal's reserved meta element
// (lib/sales_lifecycle.ts packLineItems) — no new column — as whole percents, so
// the amounts always follow the total, discount and tax included.
//   when: 'sign'  when they sign the agreement (part 1 only)
//         'date'  on a date
//         'days'  N days after they sign
//         'done'  when the work is done (no date; the studio sends it)
// Pure. pipeline.html (the editor's preview) and sign.html (the client's page)
// carry mirrors that tests/presence/proposal_schedule_test.mjs runs against these.
import type { StageInput } from './sales_lifecycle.ts';
import { formatMoney, formatLongDate } from './doc_placeholders.ts';

export type PayWhen = 'sign' | 'date' | 'days' | 'done';
// Sales item 238: `auto` on a dated part ('date' or 'days'): signing makes its invoice ready to go by
// itself, a few days before its date (commerce/lifecycle.ts runPlanPartsByThemselves), instead of
// waiting for the studio's Send. A part with no date never goes by itself.
// Sales item 373: `cents` on every part when an agreement adds up proposals paid in different ways (lib/agreement_covers.ts):
// the amounts are then the sums themselves, not percents of a total. Never read from a proposal or a request.
export interface SchedulePart { pct: number; when: PayWhen; date?: string; days?: number; auto?: true; cents?: number }
export const MAX_PARTS = 6;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WHENS: ReadonlySet<string> = new Set(['sign', 'date', 'days', 'done']);

/** Clean a schedule from the editor. null = paid in one go. Pure. */
export function normalizeSchedule(raw: unknown): { ok: true; parts: SchedulePart[] | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || (Array.isArray(raw) && raw.length === 0)) return { ok: true, parts: null };
  if (!Array.isArray(raw)) return { ok: false, error: 'Send the payment parts as a list.' };
  // sales item 634: all of it when they sign, the only schedule with a single part
  const only = raw.length === 1 ? raw[0] as any : null;
  if (Number(only?.pct) === 100 && only.when === 'sign') return { ok: true, parts: [{ pct: 100, when: 'sign' }] };
  if (raw.length < 2) return { ok: false, error: 'Paid in parts means two parts or more.' };
  if (raw.length > MAX_PARTS) return { ok: false, error: `A proposal can be paid in up to ${MAX_PARTS} parts.` };
  const parts: SchedulePart[] = [];
  let lastDate = '';
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i] && typeof raw[i] === 'object' ? raw[i] as Record<string, unknown> : {};
    const pct = Number(r.pct);
    if (!Number.isInteger(pct) || pct < 1 || pct > 99) return { ok: false, error: `Part ${i + 1} needs a whole percent between 1 and 99.` };
    const when = String(r.when || '');
    if (!WHENS.has(when)) return { ok: false, error: `Say when part ${i + 1} is paid.` };
    if (when === 'sign' && i > 0) return { ok: false, error: 'Only the first part can be paid when they sign.' };
    const p: SchedulePart = { pct, when: when as PayWhen };
    if (when === 'date') {
      const d = String(r.date || '');
      if (!DATE_RE.test(d) || !Number.isFinite(Date.parse(d + 'T00:00:00Z'))) return { ok: false, error: `Pick a date for part ${i + 1}.` };
      if (lastDate && d < lastDate) return { ok: false, error: `Part ${i + 1} is dated before the part above it.` };
      lastDate = d; p.date = d;
    }
    if (when === 'days') {
      const n = Number(r.days);
      if (!Number.isInteger(n) || n < 1 || n > 365) return { ok: false, error: `Part ${i + 1}: how many days after they sign (1 to 365)?` };
      p.days = n;
    }
    if (r.auto === true && (when === 'date' || when === 'days')) p.auto = true;   // sales item 238
    parts.push(p);
  }
  const sum = parts.reduce((n, p) => n + p.pct, 0);
  if (sum !== 100) return { ok: false, error: `The parts add up to ${sum}%. Make them 100%.` };
  return { ok: true, parts };
}

/** Each part's amount: its percent of the total, whole cents, the last taking what
 *  rounding left so they always add up exactly. Pure. */
export function scheduleAmounts(parts: SchedulePart[], totalCents: number): number[] {
  if (parts.length && parts.every((p) => Number.isInteger(p.cents))) return parts.map((p) => p.cents as number);
  const total = Math.max(0, Math.trunc(Number(totalCents)) || 0);
  const out = parts.map((p) => Math.floor(total * p.pct / 100));
  if (out.length) out[out.length - 1] = total - out.slice(0, -1).reduce((n, x) => n + x, 0);
  return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return `${MONTHS[(m || 1) - 1]} ${d}, ${y}`; };
/** When a part is paid, in the client's words. Pure. */
export function partWhen(p: SchedulePart): string {
  if (p.when === 'sign') return 'When you sign the agreement';
  if (p.when === 'date' && p.date) return 'Due ' + dayWords(p.date);
  if (p.when === 'days' && p.days) return `Due ${p.days} day${p.days === 1 ? '' : 's'} after you sign`;
  return 'Due when the work is done';
}

export interface ScheduleRow { n: number; of: number; pct: number; amount_cents: number; when: PayWhen; words: string; date: string | null; days: number | null }
/** The parts as the pages show them, from a proposal's meta and its total; null
 *  when it is paid in one go. Pure. */
export function scheduleView(schedule: unknown, totalCents: number): ScheduleRow[] | null {
  const s = normalizeSchedule(schedule);
  if (!s.ok || !s.parts) return null;
  const amounts = scheduleAmounts(s.parts, totalCents);
  return s.parts.map((p, i) => ({ n: i + 1, of: s.parts!.length, pct: p.pct, amount_cents: amounts[i], when: p.when, words: partWhen(p), date: p.date || null, days: p.days || null }));
}

/** "Paid in 3 parts · $1,600 when you sign" — the line under the total. Pure. */
export function scheduleSummary(rows: ScheduleRow[] | null, money: (c: number) => string): string {
  if (!rows || !rows.length) return '';
  const first = rows[0];
  return (rows.length === 1 ? 'Paid in one payment' : `Paid in ${rows.length} parts`) + (first.when === 'sign' ? ` · ${money(first.amount_cents)} when you sign` : '');
}

/** Sales item 634: "All of it when they sign" waits for the lawyer's words about a deposit in the rest of the agreement. true here
 *  turns it on: the two pages where a proposal is priced show it, and the server takes it. */
export const payAll = { on: false };
/** A schedule being saved on a proposal: a good one, and one that is offered today. */
export function offeredSchedule(raw: unknown): ReturnType<typeof normalizeSchedule> {
  const s = normalizeSchedule(raw);
  return s.ok && s.parts?.length === 1 && !payAll.on ? { ok: false, error: '“All of it when they sign” isn’t offered yet. Pick another way for them to pay.' } : s;
}

/** What a part is called: the whole sum is no part. Pure. */
export const partName = (n: number, of: number): string => (of === 1 ? 'Full payment' : `Part ${n} of ${of}`);

/** Ready-made splits for the editor. Pure. */
export function presetSchedule(kind: string): SchedulePart[] | null {
  if (kind === 'all') return [{ pct: 100, when: 'sign' }];   // sales item 634
  if (kind === 'half') return [{ pct: 50, when: 'sign' }, { pct: 50, when: 'done' }];
  if (kind === 'thirds') return [{ pct: 34, when: 'sign' }, { pct: 33, when: 'days', days: 30 }, { pct: 33, when: 'done' }];
  return null;
}

/** The invoices a signed agreement makes from the schedule (lib/sales_lifecycle.ts
 *  StageInput): every part but a "when you sign" first one, which the agreement's
 *  send already made as the deposit (`withFirst` makes that one too, due the day
 *  they sign). `signedYmd` dates the "days after" parts. Pure. */
export function stagesAfterSigning(parts: SchedulePart[], totalCents: number, signedYmd: string, opts: { withFirst?: boolean } = {}): Array<StageInput & { label: string; amount_cents: number; send_on_due?: true }> {
  const amounts = scheduleAmounts(parts, totalCents);
  const n = parts.length;
  const out: Array<StageInput & { label: string; amount_cents: number; send_on_due?: true }> = [];
  parts.forEach((p, i) => {
    if (i === 0 && p.when === 'sign') {
      if (opts.withFirst) out.push({ label: partName(1, n), amount_cents: amounts[0], due_date: DATE_RE.test(signedYmd) ? signedYmd : null, purpose: 'deposit' });
      return;
    }
    let due: string | null = null;
    if (p.when === 'date' && p.date) due = p.date;
    if (p.when === 'days' && p.days && DATE_RE.test(signedYmd)) {
      const t = Date.parse(signedYmd + 'T00:00:00Z') + p.days * 86_400_000;
      due = new Date(t).toISOString().slice(0, 10);
    }
    // a part with no date says when it is due in its own name (the invoice would otherwise read "due now")
    out.push({ label: `Part ${i + 1} of ${n}` + (p.when === 'done' ? ' · when the work is done' : ''), amount_cents: amounts[i], due_date: due, purpose: 'service', ...(p.auto && due ? { send_on_due: true as const } : {}) });   // sales item 238
  });
  return out;
}
/** Is this invoice a part of a payment plan? `all`: every invoice on its deal. No column says so, but the parts signing makes
 *  are made by 'payment-plan'; the parts of one plan are saved in one go, so they share their moment; and a part goes by
 *  itself, or has the name a plan gives it (its first part is the agreement's deposit, made alone). Pure. */
export function isPlanPart(inv: { id?: unknown; created_by?: unknown; created_at?: unknown; send_on_due?: unknown; title?: unknown }, all: Array<{ id?: unknown; created_at?: unknown }>): boolean {
  return inv.created_by === 'payment-plan' || inv.send_on_due === true || /^Part \d+ of \d+\b/.test(String(inv.title || ''))
    || (!!inv.created_at && all.some((o) => String(o.id) !== String(inv.id) && String(o.created_at) === String(inv.created_at)));
}
/** The first part's amount when it is paid at signing (the deposit), else null. Pure. */
export function signingPart(parts: SchedulePart[] | null | undefined, totalCents: number): { amount_cents: number; label: string } | null {
  if (!parts || !parts.length || parts[0].when !== 'sign') return null;
  return { amount_cents: scheduleAmounts(parts, totalCents)[0], label: partName(1, parts.length) };
}

/** What signing makes, given the deposit invoices already on the deal: the later parts
 *  when that deposit is the schedule's part 1, every part when there is none, and
 *  nothing when the deal's deposit is something else (a half-and-half deposit from an
 *  agreement sent before the parts were set, say): the studio bills those by hand, so
 *  the client is never billed more than the total. Pure. */
export function partsAtSigning(parts: SchedulePart[], totalCents: number, signedYmd: string, deposits: Array<{ amount_cents?: unknown }>): Array<StageInput & { label: string; amount_cents: number; send_on_due?: true }> {
  const first = signingPart(parts, totalCents);
  if (!deposits.length) return stagesAfterSigning(parts, totalCents, signedYmd, { withFirst: true });
  if (!first || deposits.length > 1 || Math.trunc(Number(deposits[0].amount_cents)) !== first.amount_cents) return [];
  return stagesAfterSigning(parts, totalCents, signedYmd);
}
