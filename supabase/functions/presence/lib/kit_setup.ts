// ── A template's set-up: what it brings besides its pages (builder list item 512) ──
// The Nov 29 review (file 11, finding 1): a template copied a site's pages, look,
// services, FAQs, voice and colors, and nothing of how the business runs, where
// HighLevel's snapshots copy forms, calendars, follow-ups, task lists, documents and
// review settings. "Save as a template" now keeps the rest of the set-up too:
//   · its booking types, and how booking works: the slot length, the gap between,
//     the notice needed, how far ahead, confirming by hand or not, the intro words;
//     never its hours, closed dates or time zone (the business's own), and never the
//     owner's private calendar address;
//   · its follow-up words and days, its review ask, and which of them were on;
//   · its saved to-do lists and project checklists;
//   · its proposal templates.
// Its forms already travel inside its pages; their own alert addresses and thank-you
// links stay behind (lib/site_layout.ts formsForCopy).
//
// Three rules, test-locked (tests/presence/kit_setup_512_test.mjs and
// tests/presence/starter_kit_walls_512_test.mjs):
//   1. NOTHING IS SENT AND NOTHING GOES LIVE. Landing a template never turns a switch
//      on and never turns booking on. What the template had on waits, listed on the
//      new site's Do next list for the studio to turn on. Booking types land switched
//      off on a site that already takes bookings.
//   2. FILL-ONLY-EMPTY, as a kit always was: words and days land only where the site
//      still has the standard ones; a to-do list, checklist or proposal template only
//      under a name the site doesn't use; booking types only on a site with none.
//   3. SET-UP ONLY, NEVER RECORDS: no contacts, enquiries, bookings, reviews, deals,
//      invoices or sent proposals, and none of Studio OS's own settings rows (the
//      reserved __names__, which hold private addresses). The old business's name in
//      the words becomes the new one's.
// What landed is printed part by part (setupBase, formPrints) and kept on the new
// site, so a later change to the template can tell which parts are still as they
// landed there.
// Pure: agency/kit_io.ts does the reads and writes.

import { normalizeAppointmentType, normalizeBookingConfig } from './booking.ts';
import { followupDays, followupWords } from './follow_ups.ts';
import { savedTodoLists, MAX_TODO_LISTS, type TodoList, type TodoListItem } from './todo_templates.ts';
import { savedTemplates, MAX_SAVED_PROJECT_TEMPLATES, type SavedProjectTemplate } from './project_templates.ts';
import { splitLineItems, packLineItems, normalizeDiscount, normalizeTaxPct } from './sales_lifecycle.ts';
import { normalizeSchedule } from './proposal_schedule.ts';
import { formsIn } from './forms.ts';
import { swapName, print53, formsForCopy } from './site_layout.ts';

// ── the switches and the words around them (presence_settings, migrations 0134, 0137, 0175) ──
export const SETUP_SWITCHES = ['auto_ack_enquiries', 'enquiry_followups', 'invoice_reminders', 'invoice_overdue_repeat', 'quote_expiry_reminders', 'review_requests', 'deal_nudges'] as const;
export type SetupSwitch = typeof SETUP_SWITCHES[number];
/** What waits to be turned on: a switch, or online booking. */
export type Waiting = SetupSwitch | 'booking';
/** The two a studio turns on inside a client (their website's replies; the rest are the office's). */
export const WEBSITE_SWITCHES: readonly SetupSwitch[] = ['auto_ack_enquiries', 'enquiry_followups'];
/** Each one in the words the New site sheet and the client's Do next list use. */
export const WAITING_WORDS: Record<Waiting, string> = {
  auto_ack_enquiries: 'the reply to each new enquiry',
  enquiry_followups: 'follow-ups to quiet enquiries',
  invoice_reminders: 'reminders for unpaid invoices',
  invoice_overdue_repeat: 'one more invoice reminder a week later',
  quote_expiry_reminders: 'the note a week before a quote runs out',
  review_requests: 'the review ask when a project is done',
  deal_nudges: 'the nudge when a deal goes quiet',
  booking: 'online booking',
};
export const SETUP_WORDS = ['auto_ack_message', 'enquiry_followup_1_message', 'enquiry_followup_2_message'] as const;
export type SetupWord = typeof SETUP_WORDS[number];
/** The days, with each column's standard value: a site still on it has none of its own. */
export const SETUP_DAYS = { enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, invoice_remind_after_days: 2, deal_nudge_days: 3, review_request_after_days: 3 } as const;
export type SetupDay = keyof typeof SETUP_DAYS;
const DAY_KEYS = Object.keys(SETUP_DAYS) as SetupDay[];
/** The settings columns a template reads, and lands (the words and days only). */
export const SETUP_COLUMNS: readonly string[] = [...SETUP_SWITCHES, ...SETUP_WORDS, ...DAY_KEYS];
export const MAX_SETUP_TYPES = 60;       // as the booking desk lists them
export const MAX_SETUP_PROPOSALS = 20;

export interface SetupBookingType { name: string; duration_min: number; price_cents: number | null; description: string; active: boolean; sort_order: number }
export interface SetupBookingWindow { slot_interval_min: number; buffer_min: number; lead_time_hours: number; max_days_ahead: number; auto_confirm: boolean; intro: string }
export interface SetupProposal { name: string; title: string; body: string; line_items: unknown[] }
export interface KitSetup {
  v: 1;
  booking: { types: SetupBookingType[]; window: SetupBookingWindow | null; on: boolean };
  followups: { on: SetupSwitch[]; words: Record<SetupWord, string>; days: Record<SetupDay, number> } | null;
  todo_lists: TodoList[];
  project_templates: SavedProjectTemplate[];
  proposals: SetupProposal[];
}
/** How much a template's set-up carries, for its row on Templates and the New site sheet. */
export interface SetupSummary { forms: number; booking_types: number; booking_on: boolean; followups: boolean; review_ask: boolean; switches_on: number; todo_lists: number; project_templates: number; proposals: number }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v: unknown, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').slice(0, max);
/** Studio OS keeps its own settings as rows named __like_this__ (lib/reserved_store.ts):
 *  a calendar's private address, a domain's notes. None is ever a template's. Pure. */
export const isReservedName = (n: unknown): boolean => /^__.*__$/.test(String(n ?? '').trim());
const dayIn = (v: unknown, d: number) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 90 ? n : d; };
const lower = (s: string) => s.trim().toLowerCase();

/** A proposal template's lines as they travel: the lines and any discount, tax and payment
 *  parts; never the trail to the proposals it was saved from (another client's records). Pure. */
export function proposalItems(raw: unknown): unknown[] {
  const sp = splitLineItems(raw);
  const items = sp.items.map((i) => ({ label: clean(i.label, 200), qty: i.qty, unit_cents: Math.min(100_000_000, Math.max(0, i.unit_cents)) })).filter((i) => i.label).slice(0, 100);
  const sched = normalizeSchedule(sp.meta.schedule ?? null);
  return packLineItems(items, { discount: normalizeDiscount(sp.meta.discount), tax_pct: normalizeTaxPct(sp.meta.tax_pct), schedule: sched.ok ? sched.parts : null });
}

/** A site's set-up from its rows, cleaned and capped. Takes only what it names: a row's
 *  other columns never travel. Pure. */
export function buildSetup(input: {
  types?: unknown; booking?: unknown; settings?: unknown;
  todo_lists?: unknown; project_templates?: unknown; proposals?: unknown;
}): KitSetup {
  const types: SetupBookingType[] = [];
  for (const t of Array.isArray(input.types) ? input.types : []) {
    if (types.length >= MAX_SETUP_TYPES) break;
    if (!isObj(t) || t.deleted_at) continue;
    const n = normalizeAppointmentType({ name: t.name, duration_min: t.duration_min, price_cents: t.price_cents, description: t.description, active: t.active, sort_order: t.sort_order });
    if (!n.ok) continue;
    types.push({ name: n.type.name, duration_min: n.type.duration_min, price_cents: n.type.price_cents ?? null, description: n.type.description || '', active: n.type.active, sort_order: n.type.sort_order });
  }
  const b = isObj(input.booking) ? input.booking : null;
  const cfg = b ? normalizeBookingConfig({ slot_interval_min: b.slot_interval_min, buffer_min: b.buffer_min, lead_time_hours: b.lead_time_hours, max_days_ahead: b.max_days_ahead, auto_confirm: b.auto_confirm }) : null;
  const window: SetupBookingWindow | null = b && cfg ? { slot_interval_min: cfg.slot_interval_min, buffer_min: cfg.buffer_min, lead_time_hours: cfg.lead_time_hours, max_days_ahead: cfg.max_days_ahead, auto_confirm: cfg.auto_confirm, intro: clean(b.intro, 400) } : null;
  const st = isObj(input.settings) ? input.settings : null;
  let followups: KitSetup['followups'] = null;
  if (st) {
    const [f1, f2] = followupDays(st.enquiry_followup_1_days, st.enquiry_followup_2_days);
    followups = {
      on: SETUP_SWITCHES.filter((k) => st[k] === true),
      words: { auto_ack_message: followupWords(st.auto_ack_message), enquiry_followup_1_message: followupWords(st.enquiry_followup_1_message), enquiry_followup_2_message: followupWords(st.enquiry_followup_2_message) },
      days: { enquiry_followup_1_days: f1, enquiry_followup_2_days: f2, invoice_remind_after_days: dayIn(st.invoice_remind_after_days, SETUP_DAYS.invoice_remind_after_days), deal_nudge_days: dayIn(st.deal_nudge_days, SETUP_DAYS.deal_nudge_days), review_request_after_days: dayIn(st.review_request_after_days, SETUP_DAYS.review_request_after_days) },
    };
  }
  const proposals: SetupProposal[] = [];
  const seen = new Set<string>();
  for (const p of Array.isArray(input.proposals) ? input.proposals : []) {
    if (proposals.length >= MAX_SETUP_PROPOSALS) break;
    if (!isObj(p) || p.deleted_at || p.kind !== 'proposal' || isReservedName(p.name)) continue;
    const name = clean(p.name, 120);
    if (!name || seen.has(lower(name))) continue;
    seen.add(lower(name));
    proposals.push({ name, title: clean(p.title, 200), body: text(p.body, 50_000), line_items: proposalItems(p.line_items) });
  }
  return {
    v: 1,
    booking: { types, window, on: b?.enabled === true },
    followups,
    // the saved lists' own cleaning; their ids are made again where they land
    todo_lists: savedTodoLists(input.todo_lists),
    project_templates: savedTemplates(input.project_templates),
    proposals,
  };
}

/** A stored set-up, read safely: anything malformed is left out. Pure. */
export function normalizeSetup(raw: unknown): KitSetup | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const bk = isObj(raw.booking) ? raw.booking : {};
  const fu = isObj(raw.followups) ? raw.followups : null;
  const rebuilt = buildSetup({
    types: bk.types,
    booking: isObj(bk.window) ? { ...bk.window, enabled: bk.on === true } : null,
    settings: fu ? { ...Object.fromEntries((Array.isArray(fu.on) ? fu.on : []).filter((k): k is SetupSwitch => (SETUP_SWITCHES as readonly unknown[]).includes(k)).map((k) => [k, true])), ...(isObj(fu.words) ? fu.words : {}), ...(isObj(fu.days) ? fu.days : {}) } : null,
    todo_lists: raw.todo_lists, project_templates: raw.project_templates,
    proposals: (Array.isArray(raw.proposals) ? raw.proposals : []).map((p) => (isObj(p) ? { ...p, kind: 'proposal' } : p)),
  });
  // a template saved with booking on but no hours row still says so
  if (!isObj(bk.window)) rebuilt.booking.on = bk.on === true;
  return rebuilt;
}

/** Every form in a layout's sections, Home's and each page's, keyed by where it sits
 *  ('' is Home): `form:<page>#<form id>`. Pure. */
export function formsOf(settings: unknown): Array<{ key: string; form: Record<string, unknown> }> {
  const s = isObj(settings) ? settings : {};
  const out: Array<{ key: string; form: Record<string, unknown> }> = [];
  const add = (blocks: unknown, slug: string) => { for (const f of formsIn(blocks)) out.push({ key: `form:${slug}#${f.id}`, form: f as unknown as Record<string, unknown> }); };
  add(s.blocks, '');
  for (const p of Array.isArray(s.pages) ? s.pages : []) if (isObj(p)) add(p.blocks, String(p.slug || ''));
  return out;
}

/** What a template's set-up carries, in numbers and yes-or-no. `forms`: how many forms its
 *  pages hold (they travel with the pages). Pure. */
export function setupSummary(setup: KitSetup | null | undefined, forms: number): SetupSummary {
  const fu = setup?.followups || null;
  const ownWords = !!fu && SETUP_WORDS.some((k) => fu.words[k]);
  const ownDays = !!fu && DAY_KEYS.some((k) => k !== 'review_request_after_days' && fu.days[k] !== SETUP_DAYS[k]);
  return {
    forms: Math.max(0, Math.trunc(forms) || 0),
    booking_types: setup?.booking.types.length || 0,
    booking_on: !!setup?.booking.on,
    followups: !!fu && (ownWords || ownDays || fu.on.some((k) => k !== 'review_requests')),
    review_ask: !!fu && (fu.on.includes('review_requests') || fu.days.review_request_after_days !== SETUP_DAYS.review_request_after_days),
    switches_on: (fu?.on.length || 0) + (setup?.booking.on ? 1 : 0),
    todo_lists: setup?.todo_lists.length || 0,
    project_templates: setup?.project_templates.length || 0,
    proposals: setup?.proposals.length || 0,
  };
}

// ── landing it ───────────────────────────────────────────────────────────────
/** What the site already has, as read just before landing. A part read as null couldn't
 *  be read, and is left alone (fill-only-empty can't be sure it's empty). */
export interface SetupState {
  types: number | null;                                 // its own booking types, not removed
  booking: { row: boolean; on: boolean } | null;        // its booking settings, and whether it takes bookings
  settings: Record<string, unknown> | null;             // its follow-up columns
  todo_lists: unknown;                                  // its saved lists as stored (undefined: unread)
  project_templates: unknown;
  proposal_names: string[] | null;                      // its own proposal templates
}
export interface SetupPlan {
  types: SetupBookingType[];                            // to add, off when the site already takes bookings
  window: SetupBookingWindow | null;                    // to add as its booking settings, with booking off
  settings: Partial<Record<SetupWord | SetupDay, string | number>>;   // words and days, never a switch
  todo_lists: Array<{ name: string; items: TodoListItem[] }>;
  project_templates: Array<{ name: string; milestones: SavedProjectTemplate['milestones'] }>;
  proposals: SetupProposal[];
  waiting: Waiting[];                                   // what the template had on, off here
  skipped: string[];                                    // what didn't land, and why
}

/** Fill-only-empty, nothing turned on (the three rules above). `names`: the old business's
 *  name in the words becomes the new one's. Pure. */
export function planSetup(setup: KitSetup, state: SetupState, names: { from: string; to: string }): SetupPlan {
  const sw = (s: string) => swapName(s, names.from, names.to);
  const plan: SetupPlan = { types: [], window: null, settings: {}, todo_lists: [], project_templates: [], proposals: [], waiting: [], skipped: [] };
  const bk = setup.booking;
  if (bk.types.length) {
    if (state.types === null || state.booking === null) plan.skipped.push('booking types (this site’s bookings couldn’t be read)');
    else if (state.types > 0) plan.skipped.push(`booking types (this site has ${state.types === 1 ? 'one' : state.types} of its own)`);
    else plan.types = bk.types.map((t) => ({ name: sw(t.name), duration_min: t.duration_min, price_cents: t.price_cents, description: sw(t.description), active: state.booking!.on ? false : t.active, sort_order: t.sort_order }));
  }
  if (bk.window) {
    if (state.booking === null) plan.skipped.push('how booking works (this site’s bookings couldn’t be read)');
    else if (state.booking.row) plan.skipped.push('how booking works (this site has its own)');
    else plan.window = { ...bk.window, intro: sw(bk.window.intro) };
  }
  if (bk.on && plan.types.length && state.booking && !state.booking.on) plan.waiting.push('booking');
  const fu = setup.followups;
  if (fu) {
    const cur = state.settings;
    if (!cur) plan.skipped.push('the follow-ups and the review ask (this site’s settings couldn’t be read)');
    else {
      for (const k of SETUP_WORDS) if (fu.words[k] && !followupWords(cur[k])) plan.settings[k] = followupWords(sw(fu.words[k]));
      const mine = (k: SetupDay) => (cur[k] === undefined || cur[k] === null ? SETUP_DAYS[k] : Math.trunc(Number(cur[k])));
      // the two follow-up days go as a pair, and only onto a site still on the standard pair,
      // so the second never lands before the first
      const pair = ['enquiry_followup_1_days', 'enquiry_followup_2_days'] as const;
      if (pair.every((k) => mine(k) === SETUP_DAYS[k]) && pair.some((k) => fu.days[k] !== SETUP_DAYS[k])) for (const k of pair) plan.settings[k] = fu.days[k];
      for (const k of ['invoice_remind_after_days', 'deal_nudge_days', 'review_request_after_days'] as const) if (fu.days[k] !== SETUP_DAYS[k] && mine(k) === SETUP_DAYS[k]) plan.settings[k] = fu.days[k];
      for (const k of fu.on) if (cur[k] !== true) plan.waiting.push(k);
    }
  }
  if (setup.todo_lists.length) {
    if (state.todo_lists === undefined) plan.skipped.push('the to-do lists (this site’s couldn’t be read)');
    else {
      const have = savedTodoLists(state.todo_lists);
      const used = new Set(have.map((l) => lower(l.name)));
      let room = MAX_TODO_LISTS - have.length;
      for (const l of setup.todo_lists) {
        const name = clean(sw(l.name), 80);
        if (used.has(lower(name))) { plan.skipped.push(`the “${name}” to-do list (this site has one by that name)`); continue; }
        if (room <= 0) { plan.skipped.push(`the “${name}” to-do list (this site has ${MAX_TODO_LISTS} lists already)`); continue; }
        plan.todo_lists.push({ name, items: l.items.map((i) => ({ title: clean(sw(i.title), 200), days: i.days })) });
        used.add(lower(name)); room--;
      }
    }
  }
  if (setup.project_templates.length) {
    if (state.project_templates === undefined) plan.skipped.push('the project checklists (this site’s couldn’t be read)');
    else {
      const have = savedTemplates(state.project_templates);
      const used = new Set(have.map((t) => lower(t.name)));
      let room = MAX_SAVED_PROJECT_TEMPLATES - have.length;
      for (const t of setup.project_templates) {
        const name = clean(sw(t.name), 80) || 'Project template';
        if (used.has(lower(name))) { plan.skipped.push(`the “${name}” project checklist (this site has one by that name)`); continue; }
        if (room <= 0) { plan.skipped.push(`the “${name}” project checklist (this site has ${MAX_SAVED_PROJECT_TEMPLATES} already)`); continue; }
        plan.project_templates.push({ name, milestones: t.milestones.map((m) => ({ title: clean(sw(m.title), 160), tasks: m.tasks.map((x) => ({ ...x, title: clean(sw(x.title), 200) })) })) });
        used.add(lower(name)); room--;
      }
    }
  }
  if (setup.proposals.length) {
    if (state.proposal_names === null) plan.skipped.push('the proposal templates (this site’s couldn’t be read)');
    else {
      const used = new Set(state.proposal_names.map(lower));
      for (const p of setup.proposals) {
        const name = clean(sw(p.name), 120);
        if (!name || isReservedName(name)) continue;
        if (used.has(lower(name))) { plan.skipped.push(`the “${name}” proposal template (this site has one by that name)`); continue; }
        const lines = proposalItems(p.line_items).map((el) => (isObj(el) && typeof el.label === 'string' ? { ...el, label: clean(sw(el.label), 200) } : el));
        plan.proposals.push({ name, title: clean(sw(p.title), 200), body: sw(text(p.body, 50_000)), line_items: lines });
        used.add(lower(name));
      }
    }
  }
  return plan;
}

/** The site's saved lists with `add` after them, each under a new id, never a second list
 *  of the same name and never past `max` (what a racing save added in between is kept).
 *  For the to-do lists and the project checklists alike. Pure. */
export function mergeSaved<T extends { name: string }>(current: unknown, add: T[], read: (raw: unknown) => Array<{ name: string }>, max: number, newId: () => string, nowIso: string): { list: unknown[]; added: string[] } {
  const stored = Array.isArray(current) ? current.slice() : [];
  const have = read(current);
  const used = new Set(have.map((l) => lower(l.name)));
  let room = max - have.length;
  const added: string[] = [];
  for (const a of add) {
    if (room <= 0 || used.has(lower(a.name))) continue;
    stored.push({ ...a, id: newId(), created_at: nowIso });
    used.add(lower(a.name)); added.push(a.name); room--;
  }
  return { list: stored, added };
}

// ── what landed, printed (so a later change can tell what is still as it landed) ──
function stable(v: unknown, depth = 0): string {
  if (depth > 16) return 'null';
  if (Array.isArray(v)) return `[${v.map((x) => stable(x, depth + 1)).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k], depth + 1)}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
/** A part's print: the same value prints the same, whatever order its keys are in, and
 *  whatever the business is called: `name` (the business the words are written for) prints
 *  as a mark, so a template's words and a site's copy of them print alike, and a business
 *  that changes its name doesn't make every part look changed. Pure. */
export const NAME_MARK = '\u27e6business\u27e7';
export const printOf = (v: unknown, name = ''): string => print53(stable(name ? swapName(v, name, NAME_MARK) : v));
/** The key a named part is kept under, without the business's name in it either, so "the
 *  Copper Line quote" in a template and "the Ridge Co quote" on a site made from it are one. Pure. */
export const partKey = (kind: 'todo' | 'project' | 'proposal', partName: string, name = ''): string => `${kind}:${lower(name ? swapName(partName, name, NAME_MARK) : partName)}`;
/** Booking types as they print: whether each is switched on is the site's own business. Pure. */
export const typePrint = (types: Array<Partial<SetupBookingType>>, name = ''): string =>
  printOf(types.map((t) => ({ name: t.name ?? '', duration_min: t.duration_min ?? null, price_cents: t.price_cents ?? null, description: t.description ?? '' })).sort((a, b) => String(a.name).localeCompare(String(b.name))), name);
/** The prints of every part a plan lands, keyed as the site's record keeps them. `name`:
 *  the business the plan's words were swapped to. Pure. */
export function setupBase(plan: SetupPlan, name = ''): Record<string, string> {
  const base: Record<string, string> = {};
  if (plan.types.length) base['booking:types'] = typePrint(plan.types, name);
  if (plan.window) base['booking:window'] = printOf(plan.window, name);
  for (const [k, v] of Object.entries(plan.settings)) base[`followups:${k}`] = printOf(v, name);
  for (const l of plan.todo_lists) base[partKey('todo', l.name, name)] = printOf(l.items, name);
  for (const t of plan.project_templates) base[partKey('project', t.name, name)] = printOf(t.milestones, name);
  for (const p of plan.proposals) base[partKey('proposal', p.name, name)] = printOf({ title: p.title, body: p.body, line_items: p.line_items }, name);
  return base;
}
/** The prints of the forms that landed with the pages. A form's own alert addresses and
 *  thank-you link are the site's own, set after it landed, so they never count. Pure. */
export function formPrints(settings: unknown, name = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of formsOf(settings)) out[f.key] = printOf(formsForCopy(f.form), name);
  return out;
}

// ── the record on the new site (a reserved row: RESERVED_NAMES.fromTemplate) ──
export interface FromTemplate {
  v: 1;
  kit_id: string;
  name: string;                    // the template's name when it landed
  at: string;
  by: string;
  to_name: string;                 // this business's name when it landed (the words were swapped to it);
                                   // never the old business's: the template keeps that, not this site
  waiting: Waiting[];              // what the template had on, off here until turned on
  base: Record<string, string>;    // the print of each part as it landed
}
const WAITING_KEYS = new Set<string>([...SETUP_SWITCHES, 'booking']);
/** The stored record, read safely: anything malformed is no record. Pure. */
export function normalizeFromTemplate(raw: unknown): FromTemplate | null {
  if (!isObj(raw) || !/^[0-9a-f-]{36}$/i.test(String(raw.kit_id || ''))) return null;
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(isObj(raw.base) ? raw.base : {}).slice(0, 600)) if (/^(form|booking|followups|todo|project|proposal):/.test(k) && /^[0-9a-f]{1,16}$/.test(String(v))) base[k.slice(0, 300)] = String(v);
  return {
    v: 1, kit_id: String(raw.kit_id).toLowerCase(), name: clean(raw.name, 80), at: String(raw.at || ''), by: clean(raw.by, 200),
    to_name: clean(raw.to_name, 120),
    waiting: [...new Set((Array.isArray(raw.waiting) ? raw.waiting : []).map(String).filter((k) => WAITING_KEYS.has(k)))] as Waiting[],
    base,
  };
}

/** What still waits: what the template had on that is still off here now. Pure. */
export function stillWaiting(rec: FromTemplate | null, now: { settings: Record<string, unknown> | null; bookingOn: boolean | null }): Waiting[] {
  if (!rec) return [];
  return rec.waiting.filter((k) => (k === 'booking' ? now.bookingOn === false : !!now.settings && now.settings[k] !== true));
}

/** "a, b and c". Pure. */
export function listWords(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}
