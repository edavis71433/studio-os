// ── Custom form builder — typed, structured, safe (Phase FB / MVP) ───────────
// THE MOAT: an owner builds any form (contact / quote / application / booking-
// intake) out of TYPED, WHITELISTED fields — never a code box. Every form this
// module can produce renders responsive + accessible + XSS-safe AUTOMATICALLY,
// and its conditional logic is a WHITELISTED DECLARATIVE rule model evaluated by
// a pure function (no expressions, no eval, no scripting). That is the whole
// difference from a custom-code trapdoor.
//
// Reuse-first: this GENERALIZES the survey `Question` spine (lib/intake.ts) —
// same normalization style (cap, slug unique keys, per-type validation) — and
// reuses the escape/safe-href helpers (lib/markdown.ts) that the render pipeline
// already trusts. Form definitions are stored as JSON on the site (inside the
// existing `presence_settings.blocks` array, as blocks of type 'form'), exactly
// like structured content blocks — NO new table, NO new pipeline.
//
// Pure: no I/O, no clock, no randomness. The runtime (routes/commercial.ts) adds
// honeypot + rate-limit + IP-hash + spam on top; submissions still land in
// presence_form_submissions and flow to the leads inbox + CRM + follow-up nudge.
//
// DEFERRED (reserved, NOT half-built): a PDF-of-record. Multi-step forms and
// prefill came with FB-2; `file` (a photo or a PDF) with builder list item 147, through
// its own safe path (lib/form_files.ts checks each file's bytes and keeps it privately).

import { esc, attr, safeHref } from './markdown.ts';
import { cutAt } from './cut_at.ts';
import { FORM_PRIVACY_LINE, CALL_BACK_ID, CALL_TIMES } from './health_practice.ts';
import { answerLine, withAnswers } from './form_answers.ts';   // builder item 1277

// ── field types ──────────────────────────────────────────────────────────────
export type FormFieldType =
  | 'text' | 'textarea' | 'email' | 'phone' | 'number'
  | 'select' | 'radio' | 'checkbox' | 'date' | 'consent' | 'rating' | 'file';
export const FORM_FIELD_TYPES: readonly FormFieldType[] = [
  'text', 'textarea', 'email', 'phone', 'number',
  'select', 'radio', 'checkbox', 'date', 'consent', 'rating', 'file',
];
// Names held back for a later field type (none now: `file` arrived with item 147).
export const RESERVED_FIELD_TYPES: readonly string[] = [];
/** Item 147: what a "Photo or file" field takes. lib/form_files.ts holds the same limits
 *  (the media library's kinds and size) and checks each file's bytes when it is kept.
 *  Builder item 554: Word files too (a .docx, or an old .doc), for a "send us your résumé" form.
 *  `types` is what a browser may say a file is; `accept` is the box's list, the names' endings too,
 *  for a browser that doesn't know a Word file's kind. */
const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'] as const;
// The names' endings sit on a line of their own: the walls check reads a quoted string on an `export` line as a
// path to follow (tests/workflows/isolation_scope_test.mjs), as lib/client_files.ts notes for its own list.
const WORD_ENDINGS = ['.docx', '.doc'];
export const FILE_FIELD = { perField: 3, mb: 10, types: FILE_TYPES, accept: [...FILE_TYPES, ...WORD_ENDINGS].join(',') } as const;
const FILE_HELP = `Photos, PDFs or Word files: up to ${FILE_FIELD.perField}, ${FILE_FIELD.mb} MB each.`;
/** A file the browser named no kind for, or a kind it guessed, still counts when its name ends in .doc or
 *  .docx (some computers know no Word); its bytes decide when it is kept (lib/form_files.ts sniffType). */
const takesFile = (x: SentFile) => (FILE_FIELD.types as readonly string[]).includes(String(x.type || '')) || /\.docx?$/i.test(String(x.name || ''));
/** A file as the route hands it to validateFormValues: its name, size and the kind the browser said. */
export interface SentFile { name: string; size: number; type: string }
const CHOICE_TYPES: readonly FormFieldType[] = ['select', 'radio', 'checkbox'];

export interface FormField {
  key: string;
  label: string;
  type: FormFieldType;
  required?: boolean;
  choices?: string[];          // select / radio / checkbox
  min?: number | string;       // number (numeric) · date (YYYY-MM-DD) · rating (scale floor)
  max?: number | string;       // number (numeric) · date (YYYY-MM-DD) · rating (scale ceiling)
  multiple?: boolean;          // checkbox — allow more than one choice
  help?: string;
  placeholder?: string;
  // Multi-step (Phase FB-2): the page/step this field belongs to. Presentation-only
  // grouping — the server validates ALL visible fields regardless of step, so steps
  // add no validation surface. Present ONLY on a genuinely multi-step form (a single-
  // step form carries no `step` key, so its render stays byte-identical).
  step?: number;
  // Prefill (Phase FB-2): this field MAY be filled from a matching URL query param
  // (?<key>=…). A WHITELIST — only fields the owner opted in can ever be prefilled,
  // and the value is written via the DOM `.value`/`.checked` property (never HTML),
  // so a hostile query string can't inject markup.
  prefill?: boolean;
}

// ── whitelisted declarative rules (no expressions, no eval) ──────────────────
export type RuleOp = 'equals' | 'notEquals' | 'isEmpty' | 'notEmpty' | 'contains' | 'gt' | 'lt';
export const RULE_OPS: readonly RuleOp[] = ['equals', 'notEquals', 'isEmpty', 'notEmpty', 'contains', 'gt', 'lt'];
export type RuleActionKind = 'show' | 'hide' | 'require' | 'optional';
export const RULE_ACTIONS: readonly RuleActionKind[] = ['show', 'hide', 'require', 'optional'];
export interface RuleCondition { field: string; op: RuleOp; value?: string | number }
export interface RuleAction { action: RuleActionKind; target: string }
export interface FieldRule { when: RuleCondition; then: RuleAction }

// ── form-level ────────────────────────────────────────────────────────────────
export type FormKind = 'contact' | 'quote' | 'booking';   // maps to presence_form_submissions.form_kind
export interface FormDefinition {
  type: 'form';
  id: string;
  title: string;
  kind: FormKind;
  fields: FormField[];
  rules: FieldRule[];
  confirmation_text?: string;
  redirect_url?: string;
  submit_label?: string;
  step_titles?: string[];      // optional per-step heading (index 0 = step 1) — multi-step only
  // Builder item 543: who this form's alerts go to, up to three addresses, in place of the site's
  // usual one (the careers form to the manager, the catering form to the events person). Never
  // drawn on the page: renderForm doesn't read it, and the server reads it from the stored form.
  notify?: string[];
}
/** Builder item 543: the most addresses one form's alerts go to. */
export const MAX_NOTIFY = 3;
/** Builder item 543: a form's alert addresses, from a list or from words with commas: plain
 *  addresses only, lower case, no repeats, at most three. Pure. */
export function cleanNotify(raw: unknown): string[] {
  const parts = (Array.isArray(raw) ? raw : String(raw ?? '').split(/[,;\s]+/)).map((x) => String(x ?? '').trim().toLowerCase());
  const out: string[] = [];
  for (const e of parts) {
    if (!e || e.length > 254 || !/^[^\s@<>()[\]",;:]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(e) || out.includes(e)) continue;
    out.push(e);
    if (out.length === MAX_NOTIFY) break;
  }
  return out;
}

// ── caps (bounded, never unbounded) ──────────────────────────────────────────
const MAX_FIELDS = 30;
const MAX_RULES = 40;
const MAX_CHOICES = 30;
const MAX_STEPS = 12;
const CAP = { title: 120, label: 200, help: 300, placeholder: 100, choice: 120, confirm: 500, submit: 40, id: 40 };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Builder item 747 (review Dec 13, L06 #14): a day that exists ("2026-02-31" and "2026-99-99" passed). */
const realDate = (v: string): boolean => { if (!ISO_DATE_RE.test(v)) return false; const t = Date.parse(`${v}T00:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v; };
const s = (x: unknown, n: number): string => cutAt(String(x ?? '').replace(/\s+/g, ' ').trim(), n);
const slug = (x: unknown, n: number): string =>
  String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, n);
const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const numOrUndef = (x: unknown): number | undefined => { const n = Number(x); return Number.isFinite(n) ? n : undefined; };

const choicesOf = (f: any): string[] => arr(f?.choices).map((c) => s(c, CAP.choice)).filter(Boolean).slice(0, MAX_CHOICES);
// FB-2 multi-step: a whole step number of 1 or more (capped); anything else is step 1.
const stepOf = (f: any): number | undefined => { const n = numOrUndef(f?.step); return n !== undefined && n >= 1 ? Math.min(MAX_STEPS, Math.trunc(n)) : undefined; };
/** Builder item 1242: what a question still waits for: its words, or a list's choices. '' when it is finished. Pure. */
const heldFor = (f: any): '' | 'words' | 'choices' => (!s(f?.label, CAP.label) ? 'words' : CHOICE_TYPES.includes(f?.type) && !choicesOf(f).length ? 'choices' : '');
/** Builder item 1242: one unfinished question of a section's forms, for the publish list: `form` its form's
 *  name, `q` its place there (from 0), `label` its words when only its choices are missing. `none` says the
 *  form has no finished question at all, `mute` that nobody can send the form without this one. */
export interface HeldQuestion { form: string; q: number; label?: string; none?: true; mute?: true }
/** Builder item 1242: the unfinished questions of a stored section: a Form's own, or those of the forms in a
 *  Blocks section. Pure. */
export function heldQuestions(block: unknown): HeldQuestion[] {
  const b = block as any, forms = b?.type === 'form' ? [b] : b?.type === 'stack' ? arr(b.items).filter((it) => it?.kind === 'form').map((it) => it.form) : [];
  return forms.flatMap((f: any): HeldQuestion[] => {
    const fields = arr(f?.fields), waits = fields.map(heldFor), form = s(f?.title, CAP.title) || 'Contact form';
    if (!waits.some(Boolean)) return [];
    if (waits.every(Boolean)) return [{ form, q: 0, none: true }];
    const reply = (x: any) => x?.type === 'email' || x?.type === 'phone', mute = !fields.some((x, i) => reply(x) && !waits[i]);
    return fields.flatMap((x, q): HeldQuestion[] => (waits[q] ? [{ form, q, ...(waits[q] === 'choices' ? { label: s(x.label, CAP.label) } : {}), ...(mute && reply(x) ? { mute: true as const } : {}) }] : []));
  });
}

// ═════════ normalizeFormDefinition — THE SAFETY GATE ═════════
// Clones the normalizeQuestions pattern: caps field count, slugs unique keys,
// validates per type. An unknown type is REJECTED
// (whitelist enforcement — an owner can only ever produce whitelisted fields).
// Returns a fully-normalized, render-ready definition or a plain-language error.
// Builder item 1242: a question that isn't finished (heldFor, above) is left out by itself, and the
// form stays. `keep` leaves it in its place, for a copy somebody goes on with (lib/content_library.ts).
export function normalizeFormDefinition(raw: unknown, keep = false):
  { ok: true; form: FormDefinition } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'A form needs at least one field.' };
  const r = raw as any;

  const title = s(r.title, CAP.title) || 'Contact form';
  const kind: FormKind = (r.kind === 'quote' || r.kind === 'booking') ? r.kind : 'contact';
  let id = slug(r.id, CAP.id) || slug(title, CAP.id) || 'form';

  const rawFields = arr(r.fields);
  if (rawFields.length === 0) return { ok: false, error: 'A form needs at least one field.' };
  const most = keep ? rawFields.length : rawFields.filter((f) => !heldFor(f)).length;
  if (most > MAX_FIELDS) return { ok: false, error: `A form can have at most ${MAX_FIELDS} fields.` };

  const fields: FormField[] = [];
  const seen = new Set<string>(), held = new Set<string>(), stepsHeld: number[] = [];
  for (let i = 0; i < rawFields.length; i++) {
    const f = rawFields[i] || {};
    const label = s(f.label, CAP.label), waits = heldFor(f);

    // whitelist: an explicit type MUST be one we know — never fall through to code.
    const rawType = f.type == null ? 'text' : String(f.type);
    if (!(FORM_FIELD_TYPES as readonly string[]).includes(rawType)) {
      return { ok: false, error: RESERVED_FIELD_TYPES.includes(rawType)
        ? `The “${rawType}” field type isn’t available yet.`
        : `“${rawType}” isn’t a field type you can add.` };
    }
    const type = rawType as FormFieldType;

    let key = slug(f.key, CAP.id) || slug(label, CAP.id) || `field_${i + 1}`;
    // item 747: a repeated key stays within 40 characters, so a rule can name it
    for (let n = i; seen.has(key); n++) key = `${key.slice(0, CAP.id - String(n).length - 1)}_${n}`;
    seen.add(key);
    if (waits && !keep) { held.add(key); stepsHeld.push(stepOf(f) ?? 1); continue; }

    const field: FormField = { key, label, type };
    if (f.required) field.required = true;
    const help = s(f.help, CAP.help); if (help) field.help = help;
    const placeholder = s(f.placeholder, CAP.placeholder); if (placeholder) field.placeholder = placeholder;
    // FB-2 multi-step: an integer step ≥ 1 (capped). Non-numeric/absent → step 1.
    const st = stepOf(f); if (st !== undefined) field.step = st;
    // FB-2 prefill: opt-in whitelist (consent is never prefillable — a checkbox that
    // legally records agreement must be a deliberate act, never pre-ticked by a link).
    if (f.prefill && type !== 'consent' && type !== 'file') field.prefill = true;   // nor a file box (item 147): a page can't choose a visitor's files

    if (CHOICE_TYPES.includes(type)) {
      field.choices = choicesOf(f);
      if (type === 'checkbox' && f.multiple) field.multiple = true;
    } else if (type === 'number') {
      const mn = numOrUndef(f.min); if (mn !== undefined) field.min = mn;
      const mx = numOrUndef(f.max); if (mx !== undefined) field.max = mx;
    } else if (type === 'date') {
      const mn = s(f.min, 10); if (ISO_DATE_RE.test(mn)) field.min = mn;
      const mx = s(f.max, 10); if (ISO_DATE_RE.test(mx)) field.max = mx;
    } else if (type === 'rating') {
      const mx = numOrUndef(f.max); field.max = (mx && mx >= 2 && mx <= 10) ? Math.trunc(mx) : 5;
    }
    fields.push(field);
  }
  if (!fields.length) return { ok: false, error: 'A form needs at least one finished field.' };
  for (const k of held) seen.delete(k);   // a rule about a question that isn't there isn't there either

  // FB-2 multi-step normalization: remap the step numbers ACTUALLY used to a
  // contiguous 1..N (so "Step X of N" is always honest and a gap never leaves an
  // empty page). A form that ends up with a single step carries NO `step` key on
  // any field — its render then stays byte-identical to a plain form.
  const usedSteps = [...new Set(fields.map((f) => f.step ?? 1))].sort((a, b) => a - b);
  const multiStep = usedSteps.length > 1;
  if (multiStep) {
    const remap = new Map(usedSteps.map((v, i) => [v, i + 1]));
    for (const f of fields) f.step = remap.get(f.step ?? 1)!;
  } else {
    for (const f of fields) delete f.step;
  }

  // rules: keep only whitelisted ops/actions that reference real sibling keys.
  const rules: FieldRule[] = [];
  for (const rr of arr(r.rules).slice(0, MAX_RULES)) {
    const wf = slug(rr?.when?.field, CAP.id);
    const op = String(rr?.when?.op || '');
    const action = String(rr?.then?.action || '');
    const target = slug(rr?.then?.target, CAP.id);
    if (!seen.has(wf) || !seen.has(target)) continue;
    if (!(RULE_OPS as readonly string[]).includes(op)) continue;
    if (!(RULE_ACTIONS as readonly string[]).includes(action)) continue;
    const when: RuleCondition = { field: wf, op: op as RuleOp };
    if (op !== 'isEmpty' && op !== 'notEmpty') when.value = s(rr?.when?.value, 200);
    rules.push({ when, then: { action: action as RuleActionKind, target } });
  }

  const form: FormDefinition = { type: 'form', id, title, kind, fields, rules };
  // FB-2 per-step headings — only meaningful (and only kept) on a multi-step form.
  if (multiStep) {
    // builder item 1242: a step whose only question waits is no step, and the others keep their own headings
    const all = [...new Set([...usedSteps, ...stepsHeld])].sort((a, b) => a - b), named = arr(r.step_titles);
    const titles = usedSteps.map((v) => named[all.indexOf(v)]).slice(0, named.length).map((t) => s(t, CAP.label));
    if (titles.some(Boolean)) form.step_titles = titles;
  }
  const confirm = s(r.confirmation_text, CAP.confirm); if (confirm) form.confirmation_text = confirm;
  const submit = s(r.submit_label, CAP.submit); if (submit) form.submit_label = submit;
  const redirect = safeHref(String(r.redirect_url ?? '')); if (redirect) form.redirect_url = redirect;   // https/mailto/tel only
  const notify = cleanNotify(r.notify); if (notify.length) form.notify = notify;   // builder item 543
  return { ok: true, form };
}

// ═════════ evaluateRules — the PURE conditional-logic engine ═════════
// References ONLY sibling field values (a declarative when → then). No formula
// strings, no eval. Returns which fields are visible + which are required AFTER
// the rules apply. The runtime re-runs this server-side so hidden-field values
// can never be smuggled in, and the inline enhancer runs the SAME algorithm.
export type FormValues = Record<string, string | string[] | boolean | number | null | undefined>;

function asText(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => String(x)).join(',');
  if (v === true) return 'true'; if (v === false || v == null) return '';
  return String(v);
}
function isEmptyVal(v: unknown): boolean {
  if (Array.isArray(v)) return v.length === 0;
  if (v === false || v == null) return true;
  return String(v).trim() === '';
}
function conditionHolds(cond: RuleCondition, values: FormValues): boolean {
  const raw = values[cond.field];
  const target = cond.value == null ? '' : String(cond.value);
  switch (cond.op) {
    case 'isEmpty': return isEmptyVal(raw);
    case 'notEmpty': return !isEmptyVal(raw);
    case 'equals': return asText(raw) === target || (Array.isArray(raw) && raw.map(String).includes(target));
    case 'notEquals': return !(asText(raw) === target || (Array.isArray(raw) && raw.map(String).includes(target)));
    case 'contains':
      return Array.isArray(raw) ? raw.map(String).includes(target) : asText(raw).toLowerCase().includes(target.toLowerCase());
    case 'gt': { const a = Number(asText(raw)), b = Number(target); return Number.isFinite(a) && Number.isFinite(b) && a > b; }
    case 'lt': { const a = Number(asText(raw)), b = Number(target); return Number.isFinite(a) && Number.isFinite(b) && a < b; }
    default: return false;
  }
}

export function evaluateRules(def: { fields: FormField[]; rules?: FieldRule[] }, values: FormValues):
  { visible: Set<string>; required: Set<string> } {
  const keys = def.fields.map((f) => f.key);
  const visible = new Set<string>(keys);
  const required = new Set<string>(def.fields.filter((f) => f.required).map((f) => f.key));
  for (const rule of def.rules || []) {
    if (!conditionHolds(rule.when, values)) continue;
    const t = rule.then.target;
    switch (rule.then.action) {
      case 'show': visible.add(t); break;
      case 'hide': visible.delete(t); break;
      case 'require': required.add(t); break;
      case 'optional': required.delete(t); break;
    }
  }
  // a field the rules hid can't also be required
  for (const k of [...required]) if (!visible.has(k)) required.delete(k);
  return { visible, required };
}

// ═════════ validateFormValues — the runtime gate for a submission ═════════
// Per-field required/type validation DRIVEN BY THE DEFINITION. Re-runs
// evaluateRules so hidden fields are ignored (not smuggled) and only rule-
// required fields are enforced. Honeypot/rate-limit/IP-hash/spam stay in the
// route. Returns cleaned string answers (the submissions `fields` bag) plus the
// derived contact bits so the lead still reaches the inbox + CRM.
export interface CleanFormSubmission {
  values: Record<string, string>;
  name: string; email: string; phone: string;
  message: string;   // their own words and every other answer with its question (builder item 1277): what the business reads
  words: string;     // their own words alone: what the automatic reply quotes back to them
  judge: { name: string; said: string[] };   // what the spam check reads (builder item 1442): the name box, if the form has one, and their long text, or else each answer by itself
}
export function validateFormValues(def: FormDefinition, raw: FormValues, files: Record<string, SentFile[]> = {}):
  { ok: true; sub: CleanFormSubmission } | { ok: false; error: string; field?: string } {
  const byKey = new Map(def.fields.map((f) => [f.key, f]));
  const { visible, required } = evaluateRules(def, raw);
  const out: Record<string, string> = {};

  for (const field of def.fields) {
    if (!visible.has(field.key)) continue;             // hidden → ignore any value entirely
    const rawVal = raw[field.key];
    const req = required.has(field.key);

    if (field.type === 'checkbox') {
      const picked = (Array.isArray(rawVal) ? rawVal : (rawVal == null || rawVal === '' ? [] : [rawVal])).map((x) => String(x));
      const allowed = new Set(field.choices || []);
      const chosen = picked.filter((p) => allowed.has(p));
      if (req && chosen.length === 0) return { ok: false, error: `Please choose ${field.label}.`, field: field.key };
      if (chosen.length) out[field.key] = chosen.join(', ');
      continue;
    }
    if (field.type === 'file') {   // item 147: the count, size and kind; lib/form_files.ts checks the bytes
      const got = (files[field.key] || []).filter((x) => x && x.size > 0);
      if (req && !got.length) return { ok: false, error: `Please add ${field.label}.`, field: field.key };
      if (got.length > FILE_FIELD.perField) return { ok: false, error: `${field.label}: up to ${FILE_FIELD.perField} files, please.`, field: field.key };
      for (const x of got) {
        const nm = String(x.name || 'That file').split(/[\\/]/).pop()!.slice(0, 80);
        if (x.size > FILE_FIELD.mb * 1024 * 1024) return { ok: false, error: `“${nm}” is bigger than ${FILE_FIELD.mb} MB. Try a smaller one.`, field: field.key };
        if (!takesFile(x)) return { ok: false, error: `“${nm}” isn’t a photo, a PDF or a Word file.`, field: field.key };
      }
      if (got.length) out[field.key] = got.map((x) => String(x.name || 'file').split(/[\\/]/).pop()!.slice(0, 120)).join(', ');
      continue;
    }
    if (field.type === 'consent') {
      const on = rawVal === true || ['on', 'yes', 'true', '1', 'checked'].includes(String(rawVal ?? '').toLowerCase());
      if (req && !on) return { ok: false, error: `Please confirm: ${field.label}.`, field: field.key };
      if (on) out[field.key] = 'Yes';
      continue;
    }

    const val = String(rawVal ?? '').trim();
    if (!val) {
      if (req) return { ok: false, error: `${field.label} is required.`, field: field.key };
      continue;
    }
    switch (field.type) {
      case 'email':
        if (!EMAIL_RE.test(val)) return { ok: false, error: `That email doesn’t look right.`, field: field.key };
        out[field.key] = val.slice(0, 200); break;
      case 'phone':
        if (!/\d/.test(val)) return { ok: false, error: `That phone number doesn’t look right.`, field: field.key };
        out[field.key] = val.slice(0, 40); break;
      case 'number': {
        const n = Number(val);
        if (!Number.isFinite(n)) return { ok: false, error: `${field.label} must be a number.`, field: field.key };
        if (typeof field.min === 'number' && n < field.min) return { ok: false, error: `${field.label} must be at least ${field.min}.`, field: field.key };
        if (typeof field.max === 'number' && n > field.max) return { ok: false, error: `${field.label} must be at most ${field.max}.`, field: field.key };
        out[field.key] = String(n); break;
      }
      case 'date':
        if (!realDate(val)) return { ok: false, error: `Please pick a valid date for ${field.label}.`, field: field.key };
        if (/^0/.test(val)) return { ok: false, error: `Please type all four digits of the year for ${field.label}.`, field: field.key };   // builder item 992: "26" arrives as 0026, and a birthday's century isn't ours to guess
        if (typeof field.min === 'string' && val < field.min) return { ok: false, error: `${field.label} is too early.`, field: field.key };
        if (typeof field.max === 'string' && val > field.max) return { ok: false, error: `${field.label} is too late.`, field: field.key };
        out[field.key] = val; break;
      case 'select': case 'radio':
        if (!(field.choices || []).includes(val)) return { ok: false, error: `Please choose a valid option for ${field.label}.`, field: field.key };
        out[field.key] = val; break;
      case 'rating': {
        const n = Math.trunc(Number(val));
        const scale = typeof field.max === 'number' ? field.max : 5;
        if (!Number.isFinite(n) || n < 1 || n > scale) return { ok: false, error: `Please rate ${field.label}.`, field: field.key };
        out[field.key] = String(n); break;
      }
      case 'textarea': out[field.key] = val.slice(0, 4000); break;
      default: out[field.key] = val.slice(0, 500); break;    // text
    }
    if (!byKey.has(field.key)) continue;
  }

  // derive contact/message so the lead still reaches the inbox + CRM unchanged.
  const firstOf = (types: FormFieldType[]) => def.fields.find((f) => types.includes(f.type) && visible.has(f.key) && out[f.key]);
  const emailF = firstOf(['email']); const phoneF = firstOf(['phone']);
  // item 747 (L06 #14): the person's own name box, not the first with "name" in it ("Business name",
  // "Pet's name" came first on some forms and became the contact's name)
  const isText = (f: FormField) => f.type === 'text' && visible.has(f.key) && !!out[f.key];
  const said = (f: FormField) => `${f.key.replace(/_/g, ' ')} ${f.label}`.toLowerCase();
  const OTHER_NAME = /\b(?:business|company|organi[sz]ation|shop|store|brand|pet|dog|cat|horse|child|kid|baby|son|daughter|student|patient|event|team|school|venue|project|domain|site|website|street|user)\b/;
  const nameF = def.fields.find((f) => isText(f) && /^(?:your |full |first |contact |customer )?name\b/.test(f.label.trim().toLowerCase()))
    || def.fields.find((f) => isText(f) && /\bname\b/.test(said(f)) && !OTHER_NAME.test(said(f)))
    || def.fields.find((f) => isText(f) && /name/.test(said(f)) && !OTHER_NAME.test(said(f)))
    || def.fields.find((f) => isText(f) && !/name/.test(said(f)))
    || def.fields.find((f) => isText(f));
  const msgF = firstOf(['textarea']);
  const email = emailF ? out[emailF.key] : '';
  const phone = phoneF ? out[phoneF.key] : '';
  const name = nameF ? out[nameF.key] : '';
  // Builder item 1277: the message the business reads. The long text first, when there is one, and under it every other
  // answer with its question; who wrote (their name, email and phone) stands beside it already. Without a long text it is
  // the list of all the answers, and what they said themselves is that list without a tick of consent.
  const lines = (list: FormField[]) => list.map((f) => answerLine(f.label, out[f.key]));
  const answered = def.fields.filter((f) => out[f.key]);
  const isWho = (f: FormField) => f === emailF || f === phoneF || (f === nameF && /name/.test(said(f)) && !OTHER_NAME.test(said(f)));
  const words = msgF ? out[msgF.key] : lines(answered.filter((f) => f.type !== 'consent')).join('\n');
  const message = msgF ? withAnswers(words, lines(answered.filter((f) => f !== msgF && !isWho(f)))) : lines(answered).join('\n');

  if (!email && !phone) return { ok: false, error: 'need_contact', field: emailF?.key || phoneF?.key };
  if (Object.keys(out).length === 0) return { ok: false, error: 'empty' };
  const judge = { name: nameF && isWho(nameF) ? name : '', said: msgF ? [words] : answered.map((f) => out[f.key]) };
  return { ok: true, sub: { values: out, name, email, phone, message, words, judge } };
}

// ═════════ renderForm — typed fields → accessible, responsive, safe HTML ═════════
// Every label/help/choice is escaped through the same helpers the render
// pipeline trusts. Controls are LABELED, required-aware (`required`+aria), and
// grouped (fieldset/legend for radio/checkbox). Conditional logic DEGRADES
// GRACEFULLY: all fields render server-side; a MINIMAL first-party inline script
// (consistent with the injected analytics beacon posture — same 'unsafe-inline'
// CSP, zero external origins) applies show/hide/require. With JS off every field
// is visible and the server validates. No external origins, ever.
export interface FormRenderCtx { esc: (s: string) => string; attr: (s: string) => string; safeHref: (s: string) => string | null; formEndpoint?: string; sourcePage?: string }

// Builder item 589: the quote form's "What do you need?" offered four general choices on every site.
// While the owner keeps those four, the site's own services stand in for the first three (the page
// draws them, and the form route reads the same list when a request arrives); choices the owner
// wrote themselves stand as they are.
export const QUOTE_SERVICE_CHOICES = ['General enquiry', 'A new project', 'Ongoing work', 'Something else'];
/** Whether a form still has the starter "What do you need?" choices. Pure. */
export const hasStarterServiceChoices = (def: FormDefinition): boolean => def.fields.some((f) => f.type === 'select' && (f.choices || []).join('\u0000') === QUOTE_SERVICE_CHOICES.join('\u0000'));
/** A form with its starter "What do you need?" choices made the site's services, plus "Something else". Pure. */
export function withServiceChoices(def: FormDefinition, services: Array<string | null | undefined>): FormDefinition {
  const names = [...new Set(services.map((x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, CAP.choice)).filter(Boolean))].slice(0, MAX_CHOICES - 1);
  const starter = (c?: string[]) => !!c && c.length === QUOTE_SERVICE_CHOICES.length && c.every((x, k) => x === QUOTE_SERVICE_CHOICES[k]);
  if (!names.length || !def.fields.some((f) => f.type === 'select' && starter(f.choices))) return def;
  return { ...def, fields: def.fields.map((f) => (f.type === 'select' && starter(f.choices) ? { ...f, choices: [...names.filter((n) => n !== 'Something else'), 'Something else'] } : f)) };
}

// Self-contained, scoped styles emitted WITH the form (so the shared template
// stylesheet — and every golden — stays byte-stable when no form is present).
// Item 260: the block carries its own complete field styles (label above, full-width field,
// the page's font), since the template's form.card rules never reach it. Zero external assets.
export const FORM_CSS = `<style>.presence-form{max-width:560px}.presence-form .ff{margin:0 0 14px}.presence-form label{display:block;font-weight:600;font-size:.94rem}.presence-form input:not([type=checkbox]):not([type=radio]):not([type=file]),.presence-form select,.presence-form textarea{display:block;width:100%;margin-top:5px}.presence-form textarea{min-height:120px;resize:vertical}.presence-form .ff[hidden]{display:none}.presence-form .ff-req{color:#b42318}.presence-form .ff-help{display:block;font-size:.85rem;color:var(--soft,#666);margin-top:4px}.presence-form fieldset.ff-group{border:1px solid var(--line,#ddd);border-radius:9px;padding:12px 14px;margin-bottom:14px}.presence-form .ff-group legend{font-weight:600;font-size:.94rem;padding:0 6px}.presence-form :is(.ff-opt,.ff-consent label){font-size:.94rem;letter-spacing:normal;text-transform:none;overflow-wrap:anywhere}.presence-form .ff-opt{display:flex;align-items:center;gap:8px;font-weight:400;margin-top:6px}.presence-form .ff-opt input{width:auto;margin:0}.presence-form .ff-rating .ff-opt{display:inline-flex;margin-right:2px;position:relative;cursor:pointer;min-height:44px;align-items:center}.presence-form .ff-star input{position:absolute;opacity:0;width:1px;height:1px;margin:0}.presence-form .ff-star-g{display:inline-flex;color:var(--line,#cfcfcf)}.presence-form .ff-star:has(input:checked) .ff-star-g,.presence-form .ff-star:has(~.ff-star input:checked) .ff-star-g{color:var(--accent,#5b3fa0)}.presence-form .ff-rating:hover .ff-star .ff-star-g{color:var(--line,#cfcfcf)}.presence-form .ff-star:hover .ff-star-g,.presence-form .ff-star:has(~.ff-star:hover) .ff-star-g{color:var(--accent-dark,var(--accent,#5b3fa0))}.presence-form .ff-star:has(input:focus-visible) .ff-star-g{outline:2px solid var(--dds-ring,var(--accent,#5b3fa0));outline-offset:2px;border-radius:4px}.presence-form .ff-star-n{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.presence-form select{appearance:none;-webkit-appearance:none;padding-right:40px;background-image:url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23666' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 14px center;background-size:16px}.presence-form .ff-noscript{margin:10px 0 0;font-size:.92rem;color:var(--soft,#666)}.presence-form .ff-consent label{display:flex;align-items:flex-start;gap:8px;font-weight:400}.presence-form .ff-consent input{width:auto;margin-top:4px}.presence-form .hp{position:absolute;left:-9999px;height:1px;overflow:hidden}.presence-form .ff-step[hidden]{display:none}.presence-form .ff-step-title{font-weight:600;font-size:1.02rem;margin:0 0 10px}.presence-form .ff-progress{font-size:.85rem;color:var(--soft,#666);font-weight:600;margin:0 0 8px}.presence-form .ff-bar{display:block;height:5px;border-radius:999px;background:var(--line,#e5e5e5);overflow:hidden;margin:0 0 16px}.presence-form .ff-bar-in{display:block;height:100%;width:0;background:var(--accent,#5b3fa0);transition:width .2s ease}.presence-form .ff-nav{display:flex;gap:10px;margin-top:2px}</style>`;

/** Builder item 57: every form a page's section list holds, in page order: its Form
 *  sections and the Form blocks inside its Blocks sections. Reads a stored, validated or
 *  published list alike (they share the keys), so the form sender, the answers page and
 *  the pop-ups find a form wherever the owner put it. Pure. */
export function formsIn(list: unknown): FormDefinition[] {
  const out: FormDefinition[] = [];
  const isForm = (f: unknown): f is FormDefinition => !!f && typeof f === 'object' && typeof (f as FormDefinition).id === 'string' && Array.isArray((f as FormDefinition).fields);
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || typeof b !== 'object') continue;
    if ((b as { type?: unknown }).type === 'form') { if (isForm(b)) out.push(b); continue; }
    if ((b as { type?: unknown }).type !== 'stack') continue;
    const items = (b as { items?: unknown }).items;
    for (const it of Array.isArray(items) ? items : []) if (it && typeof it === 'object' && (it as { kind?: unknown }).kind === 'form' && isForm((it as { form?: unknown }).form)) out.push((it as { form: FormDefinition }).form);
  }
  return out;
}

// Item 301: a rating draws as stars (the same radios underneath; the number stays for screen readers)
const STAR = '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
/** Item 305: the one line a visitor with scripts off needs: their message would be filed as spam
 *  (the check wants the page's time ticket), so the form says to call or email instead. */
export const NOSCRIPT_LINE = '<noscript><p class="ff-noscript">Please call or email us; this form needs scripts turned on.</p></noscript>';

export function renderForm(def: FormDefinition, ctx?: FormRenderCtx): string {
  const E = ctx?.esc || esc; const A = ctx?.attr || attr;
  const dom = `presence-form-${def.id}`;
  const fid = (k: string) => `f-${def.id}-${k}`;

  const fieldHtml = (f: FormField): string => {
    const id = fid(f.key);
    const reqAttr = f.required ? ' required aria-required="true"' : '';
    const reqMark = f.required ? ` <span class="ff-req" aria-hidden="true">*</span>` : '';
    const helpText = f.help || (f.type === 'file' ? FILE_HELP : '');
    const helpId = helpText ? `${id}-help` : '';
    const describe = helpText ? ` aria-describedby="${A(helpId)}"` : '';
    const help = helpText ? `<span class="ff-help" id="${A(helpId)}">${E(helpText)}</span>` : '';
    const ph = f.placeholder ? ` placeholder="${A(f.placeholder)}"` : '';
    const labelTop = `<label for="${A(id)}">${E(f.label)}${reqMark}</label>`;
    let control = '';

    switch (f.type) {
      case 'textarea':
        control = `${labelTop}<textarea id="${A(id)}" name="${A(f.key)}" rows="5" maxlength="4000"${reqAttr}${describe}${ph}></textarea>`;
        break;
      case 'select':
        control = `${labelTop}<select id="${A(id)}" name="${A(f.key)}"${reqAttr}${describe}>` +
          `<option value="">Choose…</option>` +
          (f.choices || []).map((c) => `<option value="${A(c)}">${E(c)}</option>`).join('') + `</select>`;
        break;
      case 'radio':
        return `<fieldset class="ff ff-group" data-field="${A(f.key)}">` +
          `<legend>${E(f.label)}${reqMark}</legend>${help}` +
          (f.choices || []).map((c, i) => `<label class="ff-opt"><input type="radio" name="${A(f.key)}" value="${A(c)}"${i === 0 ? reqAttr : ''}> ${E(c)}</label>`).join('') +
          `</fieldset>`;
      case 'checkbox':
        return `<fieldset class="ff ff-group" data-field="${A(f.key)}">` +
          `<legend>${E(f.label)}${reqMark}</legend>${help}` +
          (f.choices || []).map((c) => `<label class="ff-opt"><input type="checkbox" name="${A(f.key)}" value="${A(c)}"> ${E(c)}</label>`).join('') +
          `</fieldset>`;
      case 'consent':
        return `<div class="ff ff-consent" data-field="${A(f.key)}">` +
          `<label><input type="checkbox" id="${A(id)}" name="${A(f.key)}" value="yes"${reqAttr}${describe}> ${E(f.label)}${reqMark}</label>${help}</div>`;
      case 'rating': {
        const scale = typeof f.max === 'number' ? f.max : 5;
        const opts = Array.from({ length: scale }, (_, i) => i + 1).map((n, i) =>
          `<label class="ff-opt ff-star"><input type="radio" name="${A(f.key)}" value="${n}"${i === 0 ? reqAttr : ''}><span class="ff-star-g" aria-hidden="true">${STAR}</span><span class="ff-star-n">${n}${n === 1 ? ' star' : ' stars'}</span></label>`).join('');
        return `<fieldset class="ff ff-group ff-rating" data-field="${A(f.key)}"><legend>${E(f.label)}${reqMark}</legend>${help}${opts}</fieldset>`;
      }
      case 'email':
        control = `${labelTop}<input type="email" id="${A(id)}" name="${A(f.key)}" maxlength="200" autocomplete="email"${reqAttr}${describe}${ph}>`;
        break;
      case 'file':   // item 147: photos or PDFs, sent with the form and kept privately
        control = `${labelTop}<input type="file" id="${A(id)}" name="${A(f.key)}" accept="${A(FILE_FIELD.accept)}" multiple${reqAttr}${describe}>`;
        break;
      case 'phone':
        control = `${labelTop}<input type="tel" id="${A(id)}" name="${A(f.key)}" maxlength="40" autocomplete="tel"${reqAttr}${describe}${ph}>`;
        break;
      case 'number': {
        const mn = typeof f.min === 'number' ? ` min="${f.min}"` : '';
        const mx = typeof f.max === 'number' ? ` max="${f.max}"` : '';
        control = `${labelTop}<input type="number" id="${A(id)}" name="${A(f.key)}"${mn}${mx}${reqAttr}${describe}${ph}>`;
        break;
      }
      case 'date': {
        const mn = typeof f.min === 'string' ? ` min="${A(f.min)}"` : '';
        const mx = typeof f.max === 'string' ? ` max="${A(f.max)}"` : '';
        control = `${labelTop}<input type="date" id="${A(id)}" name="${A(f.key)}"${mn}${mx}${reqAttr}${describe}>`;
        break;
      }
      default:   // text
        control = `${labelTop}<input type="text" id="${A(id)}" name="${A(f.key)}" maxlength="500"${reqAttr}${describe}${ph}>`;
    }
    return `<div class="ff" data-field="${A(f.key)}"><p>${control}${help}</p></div>`;
  };

  // FB-2 multi-step: the distinct step numbers, in order. Multi-step ONLY when the
  // definition genuinely carries >1 step (normalize strips the key otherwise), so a
  // plain form renders byte-identically (no ff-steps wrapper, no step enhancer).
  const stepNums = [...new Set(def.fields.map((f) => f.step).filter((n): n is number => typeof n === 'number'))].sort((a, b) => a - b);
  const multi = stepNums.length > 1;

  let fieldsHtml: string;
  if (multi) {
    const groups = stepNums.map((n) => {
      const inner = def.fields.filter((f) => (f.step ?? 1) === n).map(fieldHtml).join('');
      const t = def.step_titles?.[n - 1];
      const title = t ? `<p class="ff-step-title">${E(t)}</p>` : '';
      return `<div class="ff-step" data-step="${n}">${title}${inner}</div>`;
    }).join('');
    fieldsHtml = `<div class="ff-steps" data-steps="${stepNums.length}">${groups}</div>`;
  } else {
    fieldsHtml = def.fields.map(fieldHtml).join('');
  }

  const action = ctx?.formEndpoint ? ` action="${A(ctx.formEndpoint)}"` : '';
  // item 147: a form with a file field posts its files too, scripts or not
  const enctype = def.fields.some((f) => f.type === 'file') ? ' enctype="multipart/form-data"' : '';
  const submit = E(def.submit_label || 'Send');
  const body =
    FORM_CSS +
    `<form id="${A(dom)}" class="card presence-form" method="post"${action}${enctype} novalidate>` +
    `<input type="hidden" name="form_id" value="${A(def.id)}">` +
    `<input type="hidden" name="form_kind" value="${A(def.kind)}">` +
    `<input type="hidden" name="source_page" value="${A(ctx?.sourcePage || '/')}">` +
    `<p class="hp" aria-hidden="true"><label for="${A(dom)}-hp">Leave this field empty</label>` +
    `<input id="${A(dom)}-hp" name="_hp" tabindex="-1" autocomplete="off"></p>` +
    fieldsHtml +
    `<p style="font-size:.85rem;color:var(--soft)">${FORM_PRIVACY_LINE}</p>` +
    `<button class="btn" type="submit">${submit}</button>${NOSCRIPT_LINE}</form>`;

  const prefillKeys = def.fields.filter((f) => f.prefill).map((f) => f.key);
  return body + ruleScript(def, dom) + stepScript(dom, multi) + prefillScript(dom, prefillKeys);
}

// The owner's words ride into these scripts as JSON, with each "<" written \u003c, so a
// label like "</script>" can't end the tag early. Item 131 found that the whole script
// used to go through that replace: every "<" in the code itself (i<n) became \u003c,
// which is not code, so all three scripts stopped on their first line and a published
// form's show-or-hide rules, steps and prefill never ran. The code has no "</" of its own.
const jsData = (x: unknown): string => JSON.stringify(x).replace(/</g, '\\u003c');
const inlineScript = (js: string): string => `<script>${js.replace(/<\//g, '<\\/')}</script>`;

/** FB-2 multi-step enhancer: PROGRESSIVE — the static HTML shows every step (so with
 *  JS off the whole form is a single scrollable page the server still validates). This
 *  scoped, first-party inline script (same zero-external-origin posture as the rule
 *  enhancer) reveals one step at a time, adds a progress bar + Back/Next, validates the
 *  current step before advancing, and hides the submit until the last step.
 *  Builder item 1234: Enter in a step is its Next button, and only the last step sends. Enter used to send the whole form
 *  from its first step. It is read at the box (Safari presses no hidden button), except in a long text box, on a button,
 *  on a file box and on a list, where Enter has its own work; a press held down goes one step on and no further. What a
 *  browser sends by itself before the last step is Next as well. */
function stepScript(dom: string, multi: boolean): string {
  if (!multi) return '';
  const js =
    `(function(){var F=document.getElementById(${jsData(dom)});if(!F)return;` +
    `var W=F.querySelector('.ff-steps');if(!W)return;` +
    `var steps=[].slice.call(W.querySelectorAll('.ff-step'));var total=steps.length;if(total<2)return;` +
    `var submit=F.querySelector('button[type=submit]');var cur=0;` +
    `var prog=document.createElement('p');prog.className='ff-progress';prog.setAttribute('aria-live','polite');` +
    `var bar=document.createElement('span');bar.className='ff-bar';bar.setAttribute('aria-hidden','true');` +
    `var barIn=document.createElement('span');barIn.className='ff-bar-in';bar.appendChild(barIn);` +
    `var nav=document.createElement('div');nav.className='ff-nav';` +
    `var back=document.createElement('button');back.type='button';back.className='btn btn-outline';back.textContent='Back';` +
    `var next=document.createElement('button');next.type='button';next.className='btn';next.textContent='Next';` +
    `nav.appendChild(back);nav.appendChild(next);` +
    `W.parentNode.insertBefore(prog,W);W.parentNode.insertBefore(bar,W);W.parentNode.insertBefore(nav,W.nextSibling);` +
    `function valid(i){var b=null,el=steps[i].querySelectorAll('input,select,textarea');for(var j=0;j<el.length;j++){var e=el[j];var w=e.closest?e.closest('[data-field]'):null;if(w&&w.hidden)continue;if(e.disabled)continue;if(!e.checkValidity())b=b||e;}if(b)b.reportValidity();return !b;}` +
    `function show(i,f){cur=Math.max(0,Math.min(total-1,i));for(var k=0;k<total;k++)steps[k].hidden=(k!==cur);` +
    `back.style.display=cur===0?'none':'';var last=cur===total-1;next.style.display=last?'none':'';if(submit)submit.style.display=last?'':'none';` +
    `prog.textContent='Step '+(cur+1)+' of '+total;barIn.style.width=Math.round(((cur+1)/total)*100)+'%';` +
    `if(f){var g=[].slice.call(steps[cur].querySelectorAll('input,select,textarea')).filter(function(e){return e.offsetParent;})[0]||(last?submit:next);if(g)g.focus();}}` +
    `function go(){if(valid(cur))show(cur+1,true);}` +
    `back.addEventListener('click',function(){show(cur-1,true);});` +
    `next.addEventListener('click',go);` +
    `F.addEventListener('keydown',function(e){var t=e.target;if(e.key!=='Enter'||e.isComposing||e.keyCode===229||t.tagName!=='INPUT'||t.type==='file'||(cur===total-1&&!e.repeat))return;e.preventDefault();if(!e.repeat)go();});` +
    `F.addEventListener('submit',function(e){if(cur<total-1){e.preventDefault();e.stopPropagation();go();}},true);` +
    `show(0,false);})();`;
  return inlineScript(js);
}

/** FB-2 prefill enhancer: fills WHITELISTED fields from a matching URL query param
 *  (?<key>=…). Values are written via the DOM `.value`/`.checked` property — never
 *  HTML — so a hostile query string can only ever set a plain value, never inject
 *  markup. Scoped to this form; zero external origins; a no-op with no prefill fields. */
function prefillScript(dom: string, keys: string[]): string {
  if (!keys.length) return '';
  const js =
    `(function(){var F=document.getElementById(${jsData(dom)});if(!F)return;` +
    `var K=${jsData(keys)};var q;try{q=new URLSearchParams(location.search);}catch(_){return;}` +
    `for(var i=0;i<K.length;i++){var k=K[i];if(!q.has(k))continue;var v=(q.get(k)||'').slice(0,500);` +
    `var el=F.querySelectorAll('[name=\"'+k+'\"]');` +
    `for(var j=0;j<el.length;j++){var e=el[j];` +
    `if(e.type==='checkbox'||e.type==='radio'){if(e.value===v)e.checked=true;}` +
    `else if(e.tagName==='SELECT'){for(var o=0;o<e.options.length;o++){if(e.options[o].value===v){e.selectedIndex=o;break;}}}` +
    `else{e.value=v;}}}})();`;
  return inlineScript(js);
}

/** The minimal inline enhancer: applies the SAME whitelisted rules client-side.
 *  Zero external origins; scoped to this form; a no-op when there are no rules.
 *  Review Dec 13, L06 #2: a shown box's "required" is set both ways, from the rules as they stand
 *  (a radio group on its first choice; a group of tick boxes never, the server checks it). It was
 *  only ever turned on, so a box a rule made optional, or that a rule had required before the
 *  answer changed back, stayed required and the page refused to send what the server takes.
 *  Builder item 856: the red star goes with it. It was drawn once, from the question's own setting. */
function ruleScript(def: FormDefinition, dom: string): string {
  if (!def.rules || def.rules.length === 0) return '';
  const rules = jsData(def.rules);
  const baseReq = jsData(def.fields.filter((f) => f.required).map((f) => f.key));
  const js =
    `(function(){var F=document.getElementById(${jsData(dom)});if(!F)return;` +
    `var R=${rules},BR=${baseReq};` +
    `function gv(k){var e=F.querySelectorAll('[name=\"'+k+'\"]');if(!e.length)return '';` +
    `if(e[0].type==='checkbox'){var a=[];for(var i=0;i<e.length;i++)if(e[i].checked)a.push(e[i].value);return e.length>1?a:(a.length?a[0]:'');}` +
    `if(e[0].type==='radio'){for(var j=0;j<e.length;j++)if(e[j].checked)return e[j].value;return '';}return e[0].value;}` +
    `function T(v){return Array.isArray(v)?v.map(String).join(','):(v==null?'':String(v));}` +
    `function empt(v){return Array.isArray(v)?v.length===0:(v==null||String(v).trim()==='');}` +
    `function hold(c){var v=gv(c.field),t=c.value==null?'':String(c.value);` +
    `switch(c.op){case 'isEmpty':return empt(v);case 'notEmpty':return !empt(v);` +
    `case 'equals':return T(v)===t||(Array.isArray(v)&&v.map(String).indexOf(t)>=0);` +
    `case 'notEquals':return !(T(v)===t||(Array.isArray(v)&&v.map(String).indexOf(t)>=0));` +
    `case 'contains':return Array.isArray(v)?v.map(String).indexOf(t)>=0:T(v).toLowerCase().indexOf(t.toLowerCase())>=0;` +
    `case 'gt':return +T(v)> +t;case 'lt':return +T(v)< +t;}return false;}` +
    `function apply(){var vis={},req={};var w=F.querySelectorAll('[data-field]');` +
    `for(var i=0;i<w.length;i++){var k=w[i].getAttribute('data-field');vis[k]=true;}` +
    `for(var b=0;b<BR.length;b++)req[BR[b]]=true;` +
    `for(var r=0;r<R.length;r++){if(!hold(R[r].when))continue;var a=R[r].then;` +
    `if(a.action==='show')vis[a.target]=true;else if(a.action==='hide')vis[a.target]=false;` +
    `else if(a.action==='require')req[a.target]=true;else if(a.action==='optional')req[a.target]=false;}` +
    `for(var m=0;m<w.length;m++){var wf=w[m],key=wf.getAttribute('data-field'),show=vis[key]!==false;` +
    `wf.hidden=!show;var ins=wf.querySelectorAll('input,select,textarea');` +
    `var L=wf.querySelector('legend')||wf.querySelector('label'),st=wf.querySelector('.ff-req');` +
    `if(req[key]&&L&&!st){st=document.createElement('span');st.className='ff-req';st.setAttribute('aria-hidden','true');st.textContent='*';L.appendChild(document.createTextNode(' '));L.appendChild(st);}` +
    `if(st)st.hidden=!req[key];` +
    `for(var n=0;n<ins.length;n++){var e=ins[n];if(!show){e.required=false;continue;}if(e.type==='checkbox'&&ins.length>1)continue;` +
    `var on=!!req[key]&&(e.type!=='radio'||n===0);e.required=on;if(on)e.setAttribute('aria-required','true');else e.removeAttribute('aria-required');}}}` +
    `F.addEventListener('input',apply);F.addEventListener('change',apply);apply();})();`;
  return inlineScript(js);
}

// ═════════ starter presets — the owner never faces a blank canvas ═════════
// Five ready-made forms (raw defs → normalizeFormDefinition on save). Plain
// language, sensible required fields, one always-reachable contact field each.
export interface FormPreset { key: string; name: string; note: string; def: unknown }
export const FORM_PRESETS: FormPreset[] = [
  {
    key: 'contact', name: 'Contact form', note: 'Name, email or phone, and a message — the classic.',
    def: {
      type: 'form', id: 'contact', title: 'Contact us', kind: 'contact', submit_label: 'Send message',
      confirmation_text: 'Thanks — we’ll be in touch soon.',
      fields: [
        { key: 'name', label: 'Your name', type: 'text', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
        { key: 'phone', label: 'Phone (optional)', type: 'phone' },
        { key: 'message', label: 'How can we help?', type: 'textarea', required: true },
      ],
    },
  },
  {
    key: 'quote', name: 'Quote request', note: 'Ask what they need and their budget before you reply.',
    def: {
      type: 'form', id: 'quote', title: 'Request a quote', kind: 'quote', submit_label: 'Request a quote',
      confirmation_text: 'Got it — we’ll send your quote shortly.',
      fields: [
        { key: 'name', label: 'Your name', type: 'text', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
        { key: 'phone', label: 'Phone', type: 'phone' },
        { key: 'service', label: 'What do you need?', type: 'select', required: true, choices: [...QUOTE_SERVICE_CHOICES] },   // builder item 589: the site's services, when drawn
        { key: 'budget', label: 'Rough budget', type: 'select', choices: ['Not sure yet', 'Under $1,000', '$1,000–$5,000', '$5,000+'] },
        { key: 'details', label: 'Tell us more', type: 'textarea', required: true },
      ],
    },
  },
  {
    key: 'application', name: 'Application', note: 'Collect applicants — role, experience, and consent to contact.',
    def: {
      type: 'form', id: 'application', title: 'Apply now', kind: 'quote', submit_label: 'Submit application',
      confirmation_text: 'Thanks for applying — we’ll review and get back to you.',
      fields: [
        { key: 'name', label: 'Full name', type: 'text', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
        { key: 'phone', label: 'Phone', type: 'phone', required: true },
        { key: 'position', label: 'Position you’re applying for', type: 'text', required: true },
        { key: 'experience', label: 'Relevant experience', type: 'textarea', required: true },
        { key: 'start_date', label: 'Earliest start date', type: 'date' },
        { key: 'consent', label: 'I agree to be contacted about my application.', type: 'consent', required: true },
      ],
    },
  },
  {
    key: 'booking', name: 'Booking intake', note: 'Take a booking request — date, party size, and details.',
    def: {
      type: 'form', id: 'booking', title: 'Request a booking', kind: 'booking', submit_label: 'Request booking',
      confirmation_text: 'Thanks — we’ll confirm your booking soon.',
      fields: [
        { key: 'name', label: 'Your name', type: 'text', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
        { key: 'phone', label: 'Phone', type: 'phone', required: true },
        { key: 'date', label: 'Preferred date', type: 'date', required: true },
        { key: 'party_size', label: 'How many people?', type: 'number', min: 1, max: 100 },
        { key: 'notes', label: 'Anything we should know?', type: 'textarea' },
      ],
    },
  },
  // Builder item 555: a health practice asks for a call back, never for a message: a name, a phone
  // and the best time to call, with no box to type in (lib/health_practice.ts). The form a health
  // practice's Contact page, its "Message us" button and its estimate card draw, and a starter for any site.
  {
    key: CALL_BACK_ID, name: 'Request a call back', note: 'A name, a phone and the best time to call, with no box to type in. Health practices use this one.',
    def: {
      type: 'form', id: CALL_BACK_ID, title: 'Request a call back', kind: 'contact', submit_label: 'Call me back',
      confirmation_text: 'Thank you. We’ll call you back soon.',
      fields: [
        { key: 'name', label: 'Your name', type: 'text', required: true },
        { key: 'phone', label: 'Phone', type: 'phone', required: true },
        { key: 'best_time', label: 'Best time to call', type: 'radio', choices: [...CALL_TIMES] },
      ],
    },
  },
];
export function getFormPreset(key: string): FormPreset | undefined {
  return FORM_PRESETS.find((p) => p.key === key);
}
/** Builder item 555: the built-in call back form, as the form route checks a send against it when
 *  the site keeps no form of that id (the Contact page and the "Message us" button carry it). */
export const CALL_BACK_FORM: FormDefinition = (() => {
  const n = normalizeFormDefinition(getFormPreset(CALL_BACK_ID)!.def);
  if (!n.ok) throw new Error('the call back form must normalize');
  return n.form;
})();
