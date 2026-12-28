// ── Send a template's change to the sites made from it (builder list item 512, part two) ──
// HighLevel pushes a refreshed snapshot to every account linked to it. Ours never pushes
// by itself: the studio updates a template from the site it was saved from, then sees each
// site made from it and, for each one, every part the template changed: a form, the
// booking types, how booking works, a follow-up's words or day, a to-do list, a project
// checklist, a proposal template. Nothing is written until the studio ticks it.
//
// Each site keeps a print of every part as it landed there (lib/kit_setup.ts FromTemplate
// base). Three prints decide what each change is:
//   update   the template changed it, and the site still has it as it landed: safe to send;
//   add      the template has a part the site never got, and the site has nothing there;
//   theirs   the template changed it, and so did the site: both are shown, and sending
//            replaces the site's own only when the studio ticks it, having seen it;
//   gone     the template no longer has it: the site keeps its copy (said, never sent);
//   missing  the site took it away and the template changed it: never put back by this.
// A part where the site and the template already agree is no change at all, and a part
// the site had of its own (it never came from the template) is never offered over.
// The switches never travel this way: what is on is each client's own choice, and the
// template's choices reach a new site only as Do next suggestions (part one).
// Sending writes the site's draft (forms) or its settings and lists; a changed form goes
// live with the site's next publish. A part that changed after the studio looked at it is
// refused, never written over (agency/kit_send.ts compares the print it was shown).
// Pure.

import { formsOf, printOf, typePrint, partKey, proposalItems, normalizeSetup, SETUP_WORDS, SETUP_DAYS, type KitSetup, type SetupDay, type SetupWord } from './kit_setup.ts';
import { formsForCopy, swapName } from './site_layout.ts';
import { normalizeBookingConfig } from './booking.ts';
import { followupDays, followupWords } from './follow_ups.ts';
import { savedTodoLists, MAX_TODO_LISTS } from './todo_templates.ts';
import { savedTemplates, MAX_SAVED_PROJECT_TEMPLATES } from './project_templates.ts';
import { splitLineItems } from './sales_lifecycle.ts';
import { wayPrints } from './copied_words.ts';
import type { KitPayload } from './kits.ts';

export type ChangeKind = 'update' | 'add' | 'theirs' | 'gone' | 'missing';
/** One part, as the template or a site has it now. `lines`: what the review shows of it. */
export interface Part { key: string; label: string; value: unknown; print: string; lines: string[] }
export interface Change {
  key: string;
  kind: ChangeKind;
  label: string;
  template: string[] | null;   // what the template has now, in this site's name
  site: string[] | null;       // what the site has now
  seen: string | null;         // the site's print the studio is shown ('' = nothing there)
  sendable: boolean;
  reach?: boolean;             // it has a phone number, an email or an address in it (builder item 1205)
}
export const SENDABLE: ReadonlySet<ChangeKind> = new Set(['update', 'add', 'theirs']);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const lower = (s: string) => s.trim().toLowerCase();
const clip = (s: unknown, n = 140) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const money = (c: unknown) => (c === null || c === undefined || c === '' ? '' : `$${(Number(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Number(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

const WORD_LABEL: Record<SetupWord, string> = { auto_ack_message: 'The reply to a new enquiry', enquiry_followup_1_message: 'The first follow-up to a quiet enquiry', enquiry_followup_2_message: 'The second follow-up to a quiet enquiry' };
const DAY_LABEL: Record<SetupDay, string> = { enquiry_followup_1_days: 'When the first follow-up goes', enquiry_followup_2_days: 'When the second follow-up goes', invoice_remind_after_days: 'When the last invoice reminder goes', deal_nudge_days: 'When a quiet deal nudges you', review_request_after_days: 'When the review ask goes' };
const DAY_WORDS: Record<SetupDay, (n: number) => string> = {
  enquiry_followup_1_days: (n) => `${plural(n, 'day')} after the enquiry`, enquiry_followup_2_days: (n) => `${plural(n, 'day')} after the enquiry`,
  invoice_remind_after_days: (n) => `${plural(n, 'day')} after the due date`, deal_nudge_days: (n) => `after ${plural(n, 'quiet day')}`, review_request_after_days: (n) => `${plural(n, 'day')} after the project is done`,
};

// ── how each part reads in the review ──
function formLines(f: Record<string, unknown>): string[] {
  const fields = (Array.isArray(f.fields) ? f.fields : []).filter(isObj);
  const head = `${clip(f.title || 'A form', 80)}: ${plural(fields.length, 'question')}`;
  return [head, ...fields.slice(0, 12).map((x) => `${clip(x.label, 80)}${x.required ? ' (needed)' : ''}`), ...(fields.length > 12 ? [`and ${fields.length - 12} more`] : []), ...(f.submit_label ? [`Button: ${clip(f.submit_label, 40)}`] : []), ...(f.confirmation_text ? [`After sending: “${clip(f.confirmation_text)}”`] : [])];
}
function typeLines(types: Array<Record<string, unknown>>): string[] {
  return types.slice().sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)).map((t) => [clip(t.name, 60), `${Number(t.duration_min) || 0} min`, money(t.price_cents)].filter(Boolean).join(', '));
}
function windowLines(w: Record<string, unknown>): string[] {
  return [`${w.slot_interval_min}-minute slots${Number(w.buffer_min) ? `, ${w.buffer_min} minutes between` : ''}`, `At least ${plural(Number(w.lead_time_hours) || 0, 'hour')}’ notice, up to ${plural(Number(w.max_days_ahead) || 0, 'day')} ahead`, w.auto_confirm ? 'Confirmed straight away' : 'Confirmed by hand', ...(w.intro ? [`“${clip(w.intro)}”`] : [])];
}
function listLines(items: Array<Record<string, unknown>>): string[] {
  return items.slice(0, 15).map((i) => `${clip(i.title, 100)}${Number.isInteger(i.days) ? `, day ${i.days}` : ''}`).concat(items.length > 15 ? [`and ${items.length - 15} more`] : []);
}
function checklistLines(ms: Array<Record<string, unknown>>): string[] {
  return ms.slice(0, 10).map((m) => `${clip(m.title, 80)}: ${plural(Array.isArray(m.tasks) ? m.tasks.length : 0, 'step')}`);
}
function proposalLines(p: Record<string, unknown>): string[] {
  const items = splitLineItems(p.line_items).items;
  return [`${clip(p.title || 'Untitled', 100)}`, ...items.slice(0, 8).map((i) => `${clip(i.label, 80)}, ${i.qty} × ${money(i.unit_cents)}`), ...(items.length > 8 ? [`and ${items.length - 8} more lines`] : []), ...(p.body ? [`Terms: ${clip(p.body)}`] : [])];
}
function pageTitles(settings: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = { '': 'Home' };
  for (const p of Array.isArray(settings.pages) ? settings.pages : []) if (isObj(p)) out[String(p.slug || '')] = clip(p.title || p.slug, 40);
  return out;
}
const formLabel = (key: string, f: Record<string, unknown>, titles: Record<string, string>) => { const slug = key.slice(5, key.indexOf('#')); return `The “${clip(f.title || 'Form', 60)}” form on ${titles[slug] || clip(slug, 40) || 'Home'}`; };

/** Every part of a template, as it would land on a site called `to` (the words in that
 *  name), printed without the name. Pure. */
export function templateParts(kit: Pick<KitPayload, 'layout' | 'setup'>, to: string): Map<string, Part> {
  const out = new Map<string, Part>();
  const from = String(kit.layout?.from_name || '');
  const sw = <T,>(v: T): T => swapName(v, from, to);
  const add = (key: string, label: string, raw: unknown, lines: (v: any) => string[], print?: string) => {
    const value = sw(raw);
    out.set(key, { key, label, value, print: print ?? printOf(raw, from), lines: lines(value) });
  };
  const settings = isObj(kit.layout?.settings) ? kit.layout!.settings as Record<string, unknown> : {};
  const titles = pageTitles(settings);
  for (const f of formsOf(formsForCopy(settings))) add(f.key, formLabel(f.key, sw(f.form), titles), f.form, formLines);
  const setup: KitSetup | null = normalizeSetup(kit.setup);
  if (!setup) return out;
  if (setup.booking.types.length) add('booking:types', 'Booking types', setup.booking.types, typeLines, typePrint(setup.booking.types, from));
  if (setup.booking.window) add('booking:window', 'How booking works', setup.booking.window, windowLines);
  const fu = setup.followups;
  if (fu) {
    for (const k of SETUP_WORDS) if (fu.words[k]) add(`followups:${k}`, WORD_LABEL[k], fu.words[k], (v) => [`“${clip(v, 400)}”`]);
    for (const k of Object.keys(SETUP_DAYS) as SetupDay[]) if (fu.days[k] !== SETUP_DAYS[k]) add(`followups:${k}`, DAY_LABEL[k], fu.days[k], (v) => [DAY_WORDS[k](v)]);
  }
  // a named part keeps its name, in this site's name, to be found or added under
  for (const l of setup.todo_lists) add(partKey('todo', l.name, from), `The “${clip(sw(l.name), 60)}” to-do list`, { name: l.name, items: l.items }, (v) => listLines(v.items), printOf(l.items, from));
  for (const t of setup.project_templates) add(partKey('project', t.name, from), `The “${clip(sw(t.name), 60)}” project checklist`, { name: t.name, milestones: t.milestones }, (v) => checklistLines(v.milestones), printOf(t.milestones, from));
  for (const p of setup.proposals) add(partKey('proposal', p.name, from), `The “${clip(sw(p.name), 60)}” proposal template`, { name: p.name, title: p.title, body: p.body, line_items: p.line_items }, proposalLines, printOf({ title: p.title, body: p.body, line_items: p.line_items }, from));
  return out;
}

/** What a site has now, read just before the review or a send. */
export interface SiteNow {
  name: string;                                  // its business name now
  settings: Record<string, unknown> | null;      // presence_settings: blocks, pages and the follow-up columns
  types: Array<Record<string, unknown>> | null;  // its booking types, not removed
  booking: Record<string, unknown> | null;       // its booking settings row (null: none)
  todo_lists: unknown; project_templates: unknown;
  proposals: Array<Record<string, unknown>> | null;   // its own proposal templates (never a __reserved__ row)
}
/** Every part a site has now, under the keys its record uses, printed without its name.
 *  A part the site has nothing of (no form there, the standard words or day, no list by
 *  that name) is left out. Pure. */
export function siteParts(site: SiteNow): Map<string, Part> {
  const out = new Map<string, Part>();
  const name = site.name;
  const add = (key: string, label: string, value: unknown, lines: (v: any) => string[], print?: string) => out.set(key, { key, label, value, print: print ?? printOf(value, name), lines: lines(value) });
  const st = isObj(site.settings) ? site.settings : null;
  if (st) {
    const titles = pageTitles(st);
    for (const f of formsOf(st)) { const plain = formsForCopy(f.form); add(f.key, formLabel(f.key, f.form, titles), f.form, formLines, printOf(plain, name)); }
    for (const k of SETUP_WORDS) { const w = followupWords(st[k]); if (w) add(`followups:${k}`, WORD_LABEL[k], w, (v) => [`“${clip(v, 400)}”`]); }
    const [f1, f2] = followupDays(st.enquiry_followup_1_days, st.enquiry_followup_2_days);
    const day = (k: SetupDay, v: unknown) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 90 ? n : SETUP_DAYS[k]; };
    const days: Record<SetupDay, number> = { enquiry_followup_1_days: f1, enquiry_followup_2_days: f2, invoice_remind_after_days: day('invoice_remind_after_days', st.invoice_remind_after_days), deal_nudge_days: day('deal_nudge_days', st.deal_nudge_days), review_request_after_days: day('review_request_after_days', st.review_request_after_days) };
    for (const k of Object.keys(SETUP_DAYS) as SetupDay[]) if (days[k] !== SETUP_DAYS[k]) add(`followups:${k}`, DAY_LABEL[k], days[k], (v) => [DAY_WORDS[k](v)]);
  }
  const types = (site.types || []).filter((t) => isObj(t) && !t.deleted_at);
  if (types.length) add('booking:types', 'Booking types', types, typeLines, typePrint(types as never, name));
  if (isObj(site.booking)) {
    const cfg = normalizeBookingConfig(site.booking);
    add('booking:window', 'How booking works', { slot_interval_min: cfg.slot_interval_min, buffer_min: cfg.buffer_min, lead_time_hours: cfg.lead_time_hours, max_days_ahead: cfg.max_days_ahead, auto_confirm: cfg.auto_confirm, intro: String(site.booking.intro ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400) }, windowLines);
  }
  for (const l of savedTodoLists(site.todo_lists)) add(partKey('todo', l.name, name), `The “${clip(l.name, 60)}” to-do list`, { id: l.id, name: l.name, items: l.items }, (v) => listLines(v.items), printOf(l.items, name));
  for (const t of savedTemplates(site.project_templates)) add(partKey('project', t.name, name), `The “${clip(t.name, 60)}” project checklist`, { id: t.id, name: t.name, milestones: t.milestones }, (v) => checklistLines(v.milestones), printOf(t.milestones, name));
  for (const p of site.proposals || []) {
    if (!isObj(p) || p.deleted_at || /^__.*__$/.test(String(p.name || '').trim()) || !String(p.name || '').trim()) continue;
    const key = partKey('proposal', String(p.name), name);
    if (out.has(key)) continue;   // two by one name: the newest (read first) is the one
    const doc = { title: String(p.title ?? ''), body: String(p.body ?? ''), line_items: Array.isArray(p.line_items) ? p.line_items : [] };
    add(key, `The “${clip(p.name, 60)}” proposal template`, { id: p.id, name: String(p.name), ...doc }, proposalLines, printOf(doc, name));
  }
  return out;
}

/** The changes for one site: the template now against the site now, with the site's print
 *  of each part as it landed (`base`). In the template's order, then what it no longer has. Pure. */
export function diffParts(tpl: Map<string, Part>, site: Map<string, Part>, base: Record<string, string>): Change[] {
  const out: Change[] = [];
  const put = (key: string, kind: ChangeKind, t: Part | undefined, s: Part | undefined) => {
    // a form the site never had can't be placed for it: the editor adds one
    const sendable = SENDABLE.has(kind) && !(kind === 'add' && key.startsWith('form:'));
    // never two that read the same: what these lines leave out (a booking type's words, a list's later steps) is said
    const more = t && s && t.lines.join('\n') === s.lines.join('\n') ? ['and a change that isn’t shown here'] : [];
    out.push({ key, kind, label: (t || s)!.label, template: t ? [...t.lines, ...more] : null, site: s ? s.lines : null, seen: s ? s.print : '', sendable, ...(t && sendable && wayPrints(t.value).length ? { reach: true } : {}) });
  };
  for (const [key, t] of tpl) {
    const s = site.get(key), b = base[key];
    if (s && s.print === t.print) continue;                  // they agree already
    if (b) {
      if (t.print === b) continue;                           // the template hasn't changed it
      if (!s) put(key, 'missing', t, undefined);
      else put(key, s.print === b ? 'update' : 'theirs', t, s);
    } else if (!s) put(key, 'add', t, undefined);
    // else: the site's own from the start (it had one when the template landed, or made one
    // since): only what came from the template is ever offered over
  }
  for (const [key, b] of Object.entries(base)) {
    if (tpl.has(key)) continue;
    const s = site.get(key);
    if (s && s.print === b) put(key, 'gone', undefined, s);
  }
  return out;
}

// ── writing a sent part (the reads and writes are agency/kit_send.ts's) ──
/** The site's blocks and pages with the form at `key` replaced by `form`, where it sits
 *  (a Form section, or a Form block inside a Blocks section). The site's own alert
 *  addresses and thank-you link for that form are kept. Null when it isn't there. Pure. */
export function replaceForm(settings: Record<string, unknown>, key: string, form: Record<string, unknown>): { blocks?: unknown[]; pages?: unknown[] } | null {
  const m = /^form:([^#]*)#(.+)$/.exec(key);
  if (!m) return null;
  const [, slug, id] = m;
  let done = false;
  const swapIn = (blocks: unknown): unknown[] => (Array.isArray(blocks) ? blocks : []).map((b) => {
    if (done || !isObj(b)) return b;
    const keep = (own: Record<string, unknown>) => ({ ...formsForCopy(form), id: own.id, type: 'form', ...(own.notify ? { notify: own.notify } : {}), ...(own.redirect_url ? { redirect_url: own.redirect_url } : {}) });
    if (b.type === 'form' && b.id === id && Array.isArray(b.fields)) { done = true; return keep(b); }
    if (b.type === 'stack' && Array.isArray(b.items)) {
      const items = b.items.map((it) => { if (done || !isObj(it) || it.kind !== 'form' || !isObj(it.form) || it.form.id !== id) return it; done = true; return { ...it, form: keep(it.form) }; });
      return done ? { ...b, items } : b;
    }
    return b;
  });
  if (slug === '') { const blocks = swapIn(settings.blocks); return done ? { blocks } : null; }
  const pages = (Array.isArray(settings.pages) ? settings.pages : []).map((p) => (!done && isObj(p) && String(p.slug || '') === slug ? { ...p, blocks: swapIn(p.blocks) } : p));
  return done ? { pages } : null;
}

/** What sending the booking types does to a site's own: a type the template has by the
 *  same name is changed to it (whether it is switched on stays the site's), a new one is
 *  added, and one the template no longer has is taken away (kept, removed, as the desk
 *  removes one). Pure. */
export function bookingTypeOps(site: Array<Record<string, unknown>>, tpl: Array<Record<string, unknown>>): { change: Array<{ id: string; set: Record<string, unknown> }>; add: Array<Record<string, unknown>>; remove: string[] } {
  const mine = new Map(site.filter((t) => isObj(t) && !t.deleted_at).map((t) => [lower(String(t.name || '')), t]));
  const change: Array<{ id: string; set: Record<string, unknown> }> = [], add: Array<Record<string, unknown>> = [];
  const kept = new Set<string>();
  for (const t of tpl) {
    const set = { name: t.name, duration_min: t.duration_min, price_cents: t.price_cents ?? null, description: t.description ?? '', sort_order: t.sort_order ?? 0 };
    const own = mine.get(lower(String(t.name || '')));
    if (own) { kept.add(String(own.id)); change.push({ id: String(own.id), set }); }
    else add.push({ ...set, active: t.active !== false });
  }
  const remove = [...mine.values()].map((t) => String(t.id)).filter((id) => !kept.has(id));
  return { change, add, remove };
}

/** The site's saved lists with the one named `name` given these items (to-do lists) or
 *  milestones (checklists), its id kept; or added under a new id when it has none by that
 *  name and has room. Null when there's no room. Pure. */
export function replaceSaved(current: unknown, kind: 'todo' | 'project', name: string, content: unknown[], newId: () => string, nowIso: string): unknown[] | null {
  const stored = Array.isArray(current) ? current.slice() : [];
  const field = kind === 'todo' ? 'items' : 'milestones';
  const i = stored.findIndex((l) => isObj(l) && lower(String(l.name || '')) === lower(name));
  if (i >= 0) { stored[i] = { ...(stored[i] as Record<string, unknown>), [field]: content }; return stored; }
  const valid = kind === 'todo' ? savedTodoLists(current).length : savedTemplates(current).length;
  if (valid >= (kind === 'todo' ? MAX_TODO_LISTS : MAX_SAVED_PROJECT_TEMPLATES)) return null;
  stored.push({ id: newId(), name, [field]: content, created_at: nowIso });
  return stored;
}

/** A proposal template's words and lines as they are sent: its lines cleaned as a template
 *  keeps them (lib/kit_setup.ts proposalItems). Pure. */
export function proposalForSend(v: unknown): { title: string; body: string; line_items: unknown[] } {
  const p = isObj(v) ? v : {};
  return { title: String(p.title ?? '').slice(0, 200), body: String(p.body ?? '').slice(0, 50_000), line_items: proposalItems(p.line_items) };
}
