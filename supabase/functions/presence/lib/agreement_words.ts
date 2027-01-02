// ── A proposal's payment parts and its plan, in the agreement's own words (sales items 106, 349, 370, 373) ──
// Out of proposal_schedule.ts on Dec 21: only the sales code writes an agreement, and that file loads at every wake
// of the function (a template's set-up checks a schedule). Pure.
import { formatMoney, formatLongDate } from './doc_placeholders.ts';
import { scheduleAmounts, type SchedulePart } from './proposal_schedule.ts';

// ── the agreement says the same as the parts ──
// The standard agreement (pipeline.html's packages) promises half to begin and half
// before launch in four places: the cover's Payment line, the fee table, the Project
// fee clause and the legal Payment terms. For a proposal paid in parts each is
// rewritten from the parts, so the agreement, the proposal and the invoices agree.
// These are the passages exactly as the packages write them, before the placeholders
// are filled; tests/presence/proposal_schedule_test.mjs proves every package carries
// them. pipeline.html mirrors this for the agreement it drafts.
export const HALF_PASSAGES = {
  cover: 'Payment:        50% deposit ({{deposit_amount}}) to begin · 50% ({{balance_amount}}) due before launch',
  table: 'Deposit due at signing, 50 percent                      {{deposit_amount}}\nBalance due at launch, 50 percent                       {{balance_amount}}',
  fee: 'The project fee of {{deal_value}} is paid in two parts. Fifty percent, or {{deposit_amount}} , is due at signing and before work begins. The remaining fifty percent, or {{balance_amount}} , is due at launch. The site goes live once the balance is received.',
  terms: 'A non-refundable deposit of 50% of the total project fee is due before work begins. The remaining 50% is due upon project completion, prior to live site launch, DNS transfer, or handoff of final files.',
} as const;
type PassageKey = keyof typeof HALF_PASSAGES;
/** Text that still promises half and half, drafted or filled in. */
export const HALF_AND_HALF_RE = /50% deposit|deposit of 50%|Fifty percent, or|Deposit due at signing, 50 percent|Balance due at launch, 50 percent/;

const COUNT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
// When a part is paid, as each passage says it: the cover and fee table, the clause, the legal terms
function partPhrases(p: SchedulePart): { short: string; clause: string; terms: string } {
  if (p.when === 'sign') return { short: 'when you sign', clause: 'at signing and before work begins', terms: 'upon signing' };
  if (p.when === 'date' && p.date) { const d = 'by ' + formatLongDate(new Date(p.date + 'T00:00:00Z')); return { short: d, clause: d, terms: d }; }
  if (p.when === 'days' && p.days) { const n = `${p.days} day${p.days === 1 ? '' : 's'}`; return { short: `${n} after you sign`, clause: `${n} after signing`, terms: `${n} after signing` }; }
  return { short: 'when the work is done', clause: 'at launch', terms: 'upon project completion, prior to live site launch, DNS transfer, or handoff of final files' };
}

/** The four passages for a schedule, its money from the proposal's total. Pure. */
export function partsPassages(parts: SchedulePart[], totalCents: number): Record<PassageKey, string> {
  const total = Math.max(0, Math.trunc(Number(totalCents)) || 0);
  const amounts = scheduleAmounts(parts, total);
  const wc = [total, ...amounts].some((c) => c % 100 !== 0);   // the figures agree on cents, as the placeholders do
  const m = (c: number) => formatMoney(c, wc);
  const n = parts.length;
  const ph = parts.map(partPhrases);
  const pad = (label: string) => label + ' '.repeat(Math.max(2, 56 - label.length));
  const sums = parts.length > 0 && parts.every((p) => Number.isInteger(p.cents));   // sales item 373: sums, not percents
  const terms = parts.map((p, i) => `${sums ? m(amounts[i]) : p.pct + '%'} ${ph[i].terms}`);
  const sep = terms.some((t) => t.includes(',')) ? '; ' : ', ';
  // sales item 634: all of it when they sign
  if (n === 1) return {
    cover: `Payment:        ${m(total)} in full when you sign`,
    table: pad('Paid in full at signing') + m(total),
    fee: `The project fee of ${m(total)} is paid in full at signing and before work begins.`,
    terms: 'The total project fee is due in full upon signing, before work begins.',
  };
  return {
    cover: `Payment:        In ${n} parts: ` + parts.map((p, i) => `${sums ? m(amounts[i]) : `${p.pct}% (${m(amounts[i])})`} ${ph[i].short}`).join(' · '),
    table: parts.map((p, i) => pad(`Part ${i + 1} of ${n}, ${ph[i].short}${sums ? '' : `, ${p.pct} percent`}`) + m(amounts[i])).join('\n'),
    fee: `The project fee of ${m(total)} is paid in ${COUNT_WORDS[n] || n} parts. ` + parts.map((p, i) => `Part ${i + 1}, ${sums ? '' : `${p.pct} percent or `}${m(amounts[i])}, is due ${ph[i].clause}.`).join(' ') + ' The site goes live once every part due by launch is received.',
    terms: `The total project fee is paid in ${n} parts: ` + (n === 2 ? terms.join(' and ') : terms.slice(0, -1).join(sep) + sep + 'and ' + terms[n - 1]) + '.'
      + (parts[0].when === 'sign' ? ' The first part is a non-refundable deposit due before work begins.' : ''),
  };
}

// ── sales item 349 (review 04 #2): a plan by the month or the year, in the agreement ──
/** The agreement made from a proposal priced by the month or year says so. A plan alone (no
 *  one-time fee): the cover's "Project fee … (flat)", the half-and-half passages and a $0 fee row
 *  become the plan, and no deposit is promised; it printed "[project fee]" and "50% deposit ([50%
 *  deposit])" and never named the $150 a month they accepted. A one-time fee and a plan: the cover
 *  and the fee clause add "then $150 a month". Only those exact passages change, after the parts
 *  (partsIntoAgreement) and before the placeholders. pipeline.html mirrors this for the agreement it
 *  drafts. Pure. */
export function planIntoAgreement(text: string | null | undefined, plan: { label?: unknown; cents?: unknown; every?: unknown; also?: { cents?: unknown } } | null | undefined, oneTimeCents: number): { text: string; changed: number } {
  let out = String(text ?? '');
  const cents = Math.max(0, Math.round(Number(plan?.cents) || 0));
  const every = plan?.every === 'year' ? 'year' : plan?.every === 'month' ? 'month' : '';
  if (!cents || !every) return { text: out, changed: 0 };
  // sales item 373: several proposals' plans added up, one sum by the month and one by the year
  const yearly = Math.max(0, Math.round(Number(plan?.also?.cents) || 0)), each = yearly ? 'month and year' : every;
  const m = formatMoney(cents, cents % 100 !== 0) + (yearly ? ` a month and ${formatMoney(yearly, yearly % 100 !== 0)} a year` : '');
  const label = String(plan?.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || (every === 'year' ? 'yearly plan' : 'monthly plan');
  const Label = label.charAt(0).toUpperCase() + label.slice(1);
  // sales item 370: a plan named "The project" (a deal's own package) read "The The project"
  const the = 'the ' + label.replace(/^the\s+/i, ''), The = 'T' + the.slice(1);
  const per = yearly ? m : `${m} a ${every}`;
  const pad = (l: string) => l + ' '.repeat(Math.max(2, 56 - l.length));
  let changed = 0;
  const swap = (a: string | RegExp, b: (hit: string) => string) => { const was = out; out = typeof a === 'string' ? out.split(a).join(b(a)) : out.replace(a, (hit) => b(hit)); if (out !== was) changed++; };
  if (!(Math.round(Number(oneTimeCents) || 0) > 0)) {
    swap(/^Project fee: {4}\{\{deal_value\}\} \(flat\)$/m, () => `Plan:           ${per} (${label})`);
    swap(HALF_PASSAGES.cover, () => `Payment:        ${per}, from when the plan starts. No deposit.`);
    swap(HALF_PASSAGES.table, () => pad(`${Label}, each ${each}`) + m);
    swap(HALF_PASSAGES.fee, () => `There is no one-time project fee and no deposit. ${The} is ${per}, paid each ${each} from when it starts.`);
    swap(HALF_PASSAGES.terms, () => `There is no deposit. ${The} of ${per} is paid each ${each} in advance.`);
    swap(/^Project fee {2,}\$0(\.00)?$/m, () => pad(`${Label}, each ${each}`) + m);
    // sales item 370 (Dec 14 live check): the ending terms and the kickoff still named a deposit, though the
    // agreement says three times there is none. Plain facts only; the lawyer's pass has the wording
    // (reports/lawyer-review-2026-11-30/proposed-changes-dec-13.md)
    swap('(b) the initial deposit is non-refundable;', () => '(b) plan payments already made are non-refundable;');
    swap(' If Studio terminates without cause, Client receives a pro-rata refund of any unused deposit.', () => ` If Studio terminates without cause, Client receives a pro-rata refund of the plan payment for the rest of the current ${yearly ? 'month or year' : every}.`);
    swap(/Agreement signed, deposit received,/g, () => 'Agreement signed, plan started,');
  } else {
    swap(/^Project fee: {4}\{\{deal_value\}\} \(flat\)$/m, (hit) => `${hit}, then ${per}`);
    swap(' The site goes live once the balance is received.', (hit) => `${hit} Then ${the} is ${per}, paid each ${each} from when it starts.`);
    swap(' is paid in full at signing and before work begins.', (hit) => `${hit} Then ${the} is ${per}, paid each ${each} from when it starts.`);
    swap(' The site goes live once every part due by launch is received.', (hit) => `${hit} Then ${the} is ${per}, paid each ${each} from when it starts.`);
  }
  return { text: out, changed };
}

/** An agreement's text with its half-and-half passages rewritten from the parts. Only
 *  those exact passages change, so the studio's own wording is left as written; `left`
 *  says a half-and-half promise is still in it (the deal page asks before sending).
 *  No parts, or no total yet, changes nothing. Pure. */
export function partsIntoAgreement(text: string | null | undefined, parts: SchedulePart[] | null | undefined, totalCents: number): { text: string; changed: number; left: boolean } {
  let out = String(text ?? '');
  if (!parts || !parts.length || !(Math.trunc(Number(totalCents)) > 0)) return { text: out, changed: 0, left: false };
  const next = partsPassages(parts, totalCents);
  let changed = 0;
  for (const k of Object.keys(HALF_PASSAGES) as PassageKey[]) {
    if (out.includes(HALF_PASSAGES[k])) { out = out.split(HALF_PASSAGES[k]).join(next[k]); changed++; }
  }
  return { text: out, changed, left: HALF_AND_HALF_RE.test(out) };
}
