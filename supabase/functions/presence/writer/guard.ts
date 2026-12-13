// ── The Fact Guard + Self-Check (M9.5A) — pure, deterministic, model-blind ──
// The Fact Law's teeth. Whatever the model wrote, THIS decides what survives:
//   • no phone / address / hours / prices / years-in-business the fact sheet
//     doesn't contain — placeholders like [your phone number] are the legal
//     way to say "missing"
//   • no awards, licenses, guarantees, superlatives, invented reviews or
//     customer quotes, no invented staff
//   • the client's never_claim list is a hard denylist
// Violations are reported per option; a violating option is marked and the
// engine drops it. The guard runs on EVERY generation — trust is not a path.
import type { WriterPayload, SelfCheck } from './contract.ts';
import { FIELD_CAPS } from './contract.ts';
import type { FactSheet } from './facts.ts';

const PLACEHOLDER_RE = /\[(?:your |the )?[a-z0-9 '&-]{2,40}\]/gi;

// Review Dec 13 (L16 #2, 25 #2): a claim the owner made themselves (facts, answers, instructions, the words
// being improved) is theirs to repeat (claimOwned). "since/founded/opened 1998" count as history, as a plain
// year is no longer a number on its own.
const CLAIM_DENYLIST: Array<[RegExp, string]> = [
  [/\b(award[- ]winning|prize[- ]winning|winner of)\b/i, 'claims an award'],
  [/\b(licensed|certified|accredited|insured and bonded)\b/i, 'claims a license/certification'],
  [/\b(guarantee[ds]?|money[- ]back|refund promise)\b/i, 'makes a guarantee'],
  [/\b(best in (?:town|the city|the area)|#1|number one|five[- ]star)\b/i, 'claims a superlative/rating'],
  [/\b(est\.?|established(?: in)?|founded(?: in)?|opened(?: in)?|since|family[- ]owned (?:for|since))\s+(?:19|20)\d{2}\b/i, 'invents business history'],
  [/["“][^"”]{12,}["”]\s*[—-]\s*[A-Z][a-z]+/, 'fabricates a customer quote'],
  [/\b[Oo]ur (?:chef|founder|owner|team member) [A-Z][a-z]+\b/, 'invents a named person'],
];
const YEAR = /^(?:19|20)\d{2}$/;
const NEGATED = /\b(?:not|no|never|can['’]?t|cannot|won['’]?t|don['’]?t|doesn['’]?t|isn['’]?t|aren['’]?t|without)\b/i;
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Did the owner say these words themselves, whole, and not after "not", "no", "never" or "can't"
 *  in the same clause? `owned` is only their own positive words (review of PR 698: never-claim text,
 *  "not licensed", "Business license" and "Gift certificates" had let claims through). */
function ownerSaid(re: RegExp, owned: string): boolean {
  for (const m of owned.matchAll(re)) {
    const before = owned.slice(0, m.index ?? 0);
    if (!NEGATED.test(before.slice(before.search(/[^.;:!?\n]*$/)))) return true;
  }
  return false;
}
// Review of PR 698 (coordinator, Dec 13): a "free" offer is an offer, like a discount: "is free", "free <thing>",
// "free of charge", "buy one get one", "complimentary", "at no cost". Not "feel free", "toll-free", "hands-free".
const FREE_OFFER_SRC = String.raw`(?<![\w-])(?<!\b(?:feel|toll|duty|tax|interest|risk|stress|worry|hassle|care|fee)\s)(?:(?:is|are|it['’]s|comes?|for)\s+free\b(?!-)|free\s+of\s+charge|free(?!\s+(?:to|time|up|of|from|will|rein|hand|range|style|lance|way|speech)\b)\s+[a-z][a-z-]*|buy\s+one,?\s+get\s+one|\bbogo\b|complimentary\b|at\s+no\s+(?:extra\s+)?(?:cost|charge))`;
const freeOffers = () => new RegExp(FREE_OFFER_SRC, 'gi');
/** The owner makes this free offer in their own positive words: "free estimates" for "a free estimate"; for "is
 *  free", "complimentary" and the like, any free offer of theirs. */
function freeOwned(found: string, owned: string): boolean {
  const m = /^free\s+(?!of\b)([a-z][a-z-]*)$/i.exec(found.trim());
  if (m) { const w = m[1].toLowerCase().replace(/s$/, ''); return ownerSaid(new RegExp(`(?<![\\w-])free\\s+${escRe(w)}s?(?![\\w-])`, 'gi'), owned); }
  return ownerSaid(freeOffers(), owned);
}
const wholeWords = (phrase: string) => new RegExp(`(?<![\\w-])${escRe(phrase.trim()).replace(/\s+/g, '\\s+')}(?![\\w-])`, 'gi');
/** A claim is the owner's when they said the same words; a year in business only when they gave a
 *  year in business ("since", "established", "founded" or "opened" and that year); a named person
 *  when they named them. */
function claimOwned(found: string, label: string, owned: string): boolean {
  if (label === 'invents business history') {
    const y = found.match(/(?:19|20)\d{2}/);
    return !!y && ownerSaid(new RegExp(`\\b(?:since|established|est\\.?|founded|opened)(?:\\s+in)?\\s+${y[0]}(?!\\d)`, 'gi'), owned);
  }
  if (label === 'invents a named person') { const n = found.match(/[A-Z][a-z]+$/); return !!n && ownerSaid(wholeWords(n[0]), owned); }
  return ownerSaid(wholeWords(found), owned);
}

const text = (p: WriterPayload): string => JSON.stringify(p);
const digitsIn = (s: string) => s.match(/\d[\d\-.,() ]{2,}\d/g) || [];
const stripPlaceholders = (s: string) => s.replace(PLACEHOLDER_RE, '');

export function factGuard(payload: WriterPayload, facts: FactSheet, extraAllowed = ''): { ok: boolean; violations: string[]; placeholders: string[] } {
  const violations: string[] = [];
  const body = text(payload);
  const placeholders = (body.match(PLACEHOLDER_RE) || []).map((p) => p.toLowerCase());
  const clean = stripPlaceholders(body);
  const allowed = JSON.stringify(facts) + '|' + extraAllowed;
  const allowedDigits = allowed.replace(/\D/g, '');   // once, not once per number (L16 optimize)
  // the owner's own positive words, for claims: never the never-claim list or anything else on the sheet
  const owned = [facts.description, facts.story, facts.tagline, ...(facts.faqs_full || []).map((f) => f.answer), extraAllowed].filter(Boolean).join('\n');
  const thisYear = new Date().getUTCFullYear();

  // numeric-fact invention: any multi-digit run absent from the fact sheet. A year near today, or a
  // run of them ("2026-2027"), is no fact about the business; "over 2000 customers" still is.
  for (const d of digitsIn(clean)) {
    const groups = d.match(/\d+/g) || [];
    if (groups.length && groups.every((g) => YEAR.test(g) && Math.abs(Number(g) - thisYear) <= 1)) continue;
    const norm = d.replace(/\D/g, '');
    if (norm.length >= 3 && !allowedDigits.includes(norm)) {
      violations.push(`invents a number/fact: "${d.trim()}"`);
    }
  }
  // price invention: $ amounts not on the sheet. A full stop or comma after the price ends the
  // sentence; it isn't part of the price ("A haircut is $45." was refused for "$45.").
  const sheetPrices = new Set([...allowed.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g)].map((p) => Number(p[1].replace(/,/g, ''))));
  for (const m of clean.match(/\$\s?\d[\d.,]*/g) || []) {
    const price = m.replace(/\s/g, '').replace(/[.,]+$/, '');
    if (!sheetPrices.has(Number(price.slice(1).replace(/,/g, '')))) violations.push(`invents a price: "${price}"`);   // whole amounts: "$12" is not "$120"
  }
  // percentage/discount invention: any % or discount language not on the sheet
  for (const m of clean.match(/\d{1,3}\s?%/g) || []) {
    if (!allowed.includes(m.replace(/\s/g, ''))) violations.push(`invents a percentage: "${m}"`);
  }
  // "off" is an offer only beside an amount ("20% off"), never "drop off your keys"
  if (/(?:\d{1,3}\s?%|\d+\s?percent|\$\s?\d[\d.,]*|\b(?:half|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?:[\s-](?:percent|dollars?|bucks|pounds?|euros?))?)\s+off\b|\bdiscount(?:s|ed)?\b/i.test(clean) && !/\b(off|discount(?:s|ed)?)\b/i.test(allowed)) {   // a whole word: "offerings" on the sheet is no offer
    violations.push('invents an offer/discount');
  }
  for (const m of clean.matchAll(freeOffers())) { if (!freeOwned(m[0], owned)) { violations.push('invents a free offer'); break; } }
  // hour-like claims when the sheet has no hours
  if (!facts.hours_text && /\b(open (?:daily|from|until)|\d{1,2}\s?(?:am|pm)\s?[-–]\s?\d{1,2}\s?(?:am|pm))\b/i.test(clean)) {
    violations.push('states hours the business has not provided');
  }
  // claim classes: refused unless the owner made the claim themselves (claimOwned)
  for (const [re, label] of CLAIM_DENYLIST) {
    const all = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const m of clean.matchAll(all)) { if (!claimOwned(m[0], label, owned)) { violations.push(label); break; } }
  }
  // the client's own never-claim list (comma/newline separated phrases)
  const never = (facts.voice.never_claim || '').split(/[,\n;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.length > 2);
  for (const phrase of never) {
    if (clean.toLowerCase().includes(phrase)) violations.push(`uses a never-claim phrase: "${phrase}"`);
  }
  // testimonials/faq answers must not fabricate reviewers
  if (payload.faqs) for (const f of payload.faqs) {
    if (/customers say|reviews say|people rave/i.test(f.answer)) violations.push('cites reviews that were not provided');
  }
  return { ok: violations.length === 0, violations: [...new Set(violations)], placeholders: [...new Set(placeholders)] };
}

/** Review Dec 13 (25 #2, 11 #2): a first draft is one option, so one sentence the guard can't check threw
 *  it all away. Each refused sentence is taken out, and a field left empty goes. Never adds a word; the
 *  caller checks what's left whole again. Pure. */
export function withoutUncheckable(payload: WriterPayload, facts: FactSheet, extraAllowed = ''): WriterPayload {
  const passes = (s: string) => factGuard({ identity: { description: s } } as WriterPayload, facts, extraAllowed).ok;
  const scrub = (v: string | undefined): string => {
    if (!v) return '';
    const parts = v.match(/[^.!?\n]+(?:[.!?]+["”’)]*|\n+|$)/g) || [v];
    return parts.filter((part) => !part.trim() || passes(part)).join('').replace(/[ \t]+\n/g, '\n').trim();
  };
  const out: WriterPayload = structuredClone(payload);
  if (out.identity) {
    const id = out.identity as Record<string, string | undefined>;
    for (const k of Object.keys(id)) { if (typeof id[k] === 'string') { const v = scrub(id[k]); if (v) id[k] = v; else delete id[k]; } }
    if (!Object.keys(id).length) delete out.identity;
  }
  if (out.faqs) out.faqs = out.faqs.map((f) => ({ question: f.question, answer: scrub(f.answer) })).filter((f) => f.answer && passes(f.question));
  if (out.faqs && !out.faqs.length) delete out.faqs;
  if (out.offerings_new) out.offerings_new = out.offerings_new.map((o) => { const d = scrub(o.description); const { description: _d, ...rest } = o; return d ? { ...rest, description: d } : rest; });
  if (out.post) {
    const body = scrub(out.post.body_md), title = passes(out.post.title) ? out.post.title : '';
    if (body && title) out.post = { title, body_md: body, ...(out.post.excerpt && scrub(out.post.excerpt) ? { excerpt: scrub(out.post.excerpt) } : {}) };
    else delete out.post;
  }
  return out;
}

/* ── the self-check: quality signals, deterministic ── */
function flesch(t: string): number {
  const s = Math.max(1, (t.match(/[.!?]+/g) || []).length);
  const words = t.split(/\s+/).filter(Boolean);
  if (!words.length) return 100;
  const syll = words.reduce((n, w) => n + Math.max(1, (w.toLowerCase().match(/[aeiouy]+/g) || []).length), 0);
  return Math.round(206.835 - 1.015 * (words.length / s) - 84.6 * (syll / words.length));
}
const JARGON = /\b(synergy|leverage|utilize|best-in-class|cutting[- ]edge|state[- ]of[- ]the[- ]art|solutions|paradigm)\b/i;
const WEAK_CTA = /\b(click here|learn more|submit|read more)\b/i;

function mainProse(p: WriterPayload): string {
  return [
    p.identity?.description, p.identity?.story,
    ...(p.faqs || []).map((f) => f.answer),
    ...(p.offering_descriptions || []).map((o) => o.description),
    p.post?.body_md, p.document?.body,
  ].filter(Boolean).join(' ');
}

export function selfCheck(p: WriterPayload, facts: FactSheet): SelfCheck {
  const prose = mainProse(p);
  const read = prose ? flesch(prose) : 100;
  const seo: string[] = [];
  if (p.identity?.seo_title && (p.identity.seo_title.length < 15 || p.identity.seo_title.length > FIELD_CAPS.seo_title)) seo.push('search title outside 15-70 chars');
  if (p.identity?.seo_description && (p.identity.seo_description.length < 50 || p.identity.seo_description.length > FIELD_CAPS.seo_description)) seo.push('search description outside 50-170 chars');

  const limits: Array<[string | undefined, number]> = [
    [p.identity?.tagline, FIELD_CAPS.tagline], [p.identity?.description, FIELD_CAPS.description],
    [p.identity?.story, FIELD_CAPS.story], [p.post?.title, FIELD_CAPS.post_title],
    [p.post?.body_md, FIELD_CAPS.post_body], [p.document?.body, FIELD_CAPS.document_body],
    ...(p.faqs || []).flatMap((f) => [[f.question, FIELD_CAPS.question], [f.answer, FIELD_CAPS.answer]] as Array<[string, number]>),
    ...(p.offering_descriptions || []).map((o) => [o.description, FIELD_CAPS.offering_description] as [string, number]),
  ];
  const fieldLimitsOk = limits.every(([v, cap]) => !v || v.length <= cap);

  const existing = (facts.description + ' ' + facts.story + ' ' + facts.faq_questions.join(' ')).toLowerCase();
  const dup = prose.length > 80 && existing.length > 80 &&
    existing.includes(prose.slice(0, 80).toLowerCase());

  const grammar: string[] = [];
  if (/\s{2,}/.test(prose)) grammar.push('double spaces');
  if (/\b(\w+) \1\b/i.test(prose)) grammar.push('repeated word');

  return {
    readability: read,
    reading_ok: read >= 50,
    seo,
    weak_cta: WEAK_CTA.test(text(p)),
    duplicate_of_existing: dup,
    plain_language_ok: !JARGON.test(prose),
    field_limits_ok: fieldLimitsOk,
    grammar_notes: grammar,
  };
}
