// ── The proposal as a page (sales item 178, Nov 29 2026) ─────────────────────────────────
// A proposal was a priced list typed into bare boxes, and the client got the priced list.
// Now it can carry a page, drawn in Figma (file HSP7ScFSz2mg1xGzHRrEZi, page 471:2,
// direction A with C's live total): a cover, short sections (what they asked for, what the
// studio will do, when) and a price table the client chooses from: packages (pick one),
// add-ons (tick any) and lines that are always in.
//
// The page lives in presence_proposals.page (0316). line_items stays the one source of the
// price. When the page is saved, line_items holds the lines of the choice the client starts
// on; when the client accepts, the server checks their choice against what was offered and
// writes the chosen lines in the same guarded write as the status (routes/sales.ts). So the
// deal's value, the agreement's price, the deposit, the parts, the invoices, Documents, the
// export and the PDF all read the chosen price, with no change to any of them. A proposal
// without a page reads exactly as it did. Pure: no database, no network. proposal-page.js
// mirrors the choice and total rules for the page (tests/presence/proposal_page_test.mjs).
import { quarterQty, readQty, packLineItems, splitLineItems, computeProposalTotals, normalizeRecurring, type LineItem, type ProposalMeta, type ProposalTotals } from './sales_lifecycle.ts';
/** Sales item 291: how often a package is paid. A monthly care plan read "one time". */
export type Every = 'once' | 'month' | 'year';
export const everyOf = (v: unknown): Every => (v === 'month' || v === 'year' ? v : 'once');

export const PAGE_VERSION = 1;

// ── the saved designs a proposal starts from ──
export const DESIGNS = ['photo', 'colour', 'letter'] as const;
export type DesignKey = typeof DESIGNS[number];
export const SECTION_KINDS = ['asked', 'do', 'when', 'price', 'letter', 'about', 'work', 'quotes', 'questions'] as const;
export type SectionKind = typeof SECTION_KINDS[number];
export const DESIGN_INFO: Record<DesignKey, { name: string; blurb: string; sections: SectionKind[] }> = {
  photo: { name: 'Photo cover', blurb: 'Their business in a big photo, editorial words, numbered sections.', sections: ['asked', 'do', 'when', 'price'] },
  colour: { name: 'Studio colour', blurb: 'Your colour across the top, big type, bold cards.', sections: ['asked', 'do', 'when', 'price'] },
  letter: { name: 'Simple letter', blurb: 'A short letter from you, then the price. Calm and quick.', sections: ['letter', 'price'] },
};
/** What each ready-made section is called on the studio's Add a section menu. */
export const SECTION_NAMES: Record<SectionKind, string> = {
  asked: 'What you asked for', do: 'What I’ll do', when: 'When', price: 'Your choice',
  letter: 'A short letter', about: 'About me', work: 'Work I’ve done', quotes: 'Words from past clients', questions: 'Questions people ask',
};

// ── limits (a page is a few kilobytes; these keep it that way) ──
export const LIMITS = {
  sections: 12, items: 8, lines: 30, packages: 4, addons: 8, points: 6,
  title: 160, sectionTitle: 120, body: 3000, itemTitle: 120, itemText: 600, date: 40, who: 120, liveBy: 60,
  eyebrow: 80, sub: 240, name: 80, blurb: 240, point: 140, badge: 30, detail: 240, label: 200,
  cents: 1_000_000_00,
} as const;

export interface PageItem { title: string; text: string; date: string }
export interface PageSection { id: string; kind: SectionKind; title: string; body: string; who: string; live_by: string; items: PageItem[] }
export interface PagePackage { id: string; name: string; blurb: string; cents: number; every: Every; points: string[]; badge: string; starts: boolean }
export interface PageAddon { id: string; name: string; detail: string; cents: number; starts: boolean; in: string[] }
export interface PagePrice { lines: LineItem[]; packages: PagePackage[]; addons: PageAddon[] }
export interface PageCover { eyebrow: string; title: string; sub: string; photo_id: string }
export interface Chosen { package: string | null; addons: string[]; at: string }
export interface ProposalPage { v: number; design: DesignKey; cover: PageCover; sections: PageSection[]; price: PagePrice; chosen?: Chosen }
export interface Choice { package: string | null; addons: string[] }

const CTRL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
/** One line of words: control characters out, spaces squeezed, cut to `max`. */
const line = (v: unknown, max: number): string => String(v ?? '').replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Words that may run to paragraphs: line breaks kept (at most one blank line), cut to `max`. */
const para = (v: unknown, max: number): string => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const ID_RE = /^[a-z0-9]{1,16}$/;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** A cover photo is one of the studio's own photos (Files), kept by its id. The library is
 *  private, so the page is handed a short-lived signed link each time it is shown
 *  (photo_url, never stored: routes/proposal_pages.ts photoUrlFor). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const photoIdOk = (v: unknown): boolean => UUID.test(String(v ?? ''));

/** A price in cents: whole, 0 to $1,000,000; null when it isn't one. */
function centsOf(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > LIMITS.cents) return null;
  return Math.round(n);
}

/** Check and tidy a page the studio sends. Words are trimmed to their limits; a price that
 *  isn't one, or a quantity that isn't a whole, a half or a quarter, is refused out loud.
 *  Ids that are missing or repeated are made fresh. `chosen` is never taken from the
 *  studio: only the client's accept writes it. Pure. */
export function normalizePage(raw: unknown): { ok: true; page: ProposalPage } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'The page didn’t come through. Try again.' };
  const r = raw as Record<string, unknown>;
  const design: DesignKey = (DESIGNS as readonly string[]).includes(String(r.design)) ? r.design as DesignKey : 'photo';
  const c = obj(r.cover);
  const cover: PageCover = { eyebrow: line(c.eyebrow, LIMITS.eyebrow), title: line(c.title, LIMITS.title), sub: line(c.sub, LIMITS.sub), photo_id: photoIdOk(c.photo_id) ? String(c.photo_id).toLowerCase() : '' };
  const used = new Set<string>();
  const idFor = (v: unknown, prefix: string, i: number): string => {
    let id = ID_RE.test(String(v ?? '')) ? String(v) : `${prefix}${i + 1}`;
    for (let k = 2; used.has(id); k++) id = `${prefix}${i + 1}x${k}`;
    used.add(id); return id;
  };
  const sections: PageSection[] = [];
  for (const [i, sv] of arr(r.sections).slice(0, LIMITS.sections).entries()) {
    const s = obj(sv);
    if (!(SECTION_KINDS as readonly string[]).includes(String(s.kind))) continue;
    const kind = s.kind as SectionKind;
    if (kind === 'price' && sections.some((x) => x.kind === 'price')) continue;   // one price table on a page
    sections.push({
      id: idFor(s.id, 's', i), kind,
      title: line(s.title, LIMITS.sectionTitle), body: para(s.body, LIMITS.body), who: line(s.who, LIMITS.who), live_by: line(s.live_by, LIMITS.liveBy),
      items: arr(s.items).slice(0, LIMITS.items).map((it) => { const o = obj(it); return { title: line(o.title, LIMITS.itemTitle), text: para(o.text, LIMITS.itemText), date: line(o.date, LIMITS.date) }; }),
    });
  }
  const p = obj(r.price);
  const lines: LineItem[] = [];
  for (const lv of arr(p.lines).slice(0, LIMITS.lines)) {
    const o = obj(lv);
    const label = line(o.label, LIMITS.label);
    if (!label) continue;
    const qty = quarterQty(o.qty === undefined || o.qty === '' ? 1 : o.qty);
    if (qty === null || qty < 0 || qty > 1_000_000) return { ok: false, error: `The quantity for “${label}” must be a whole number, a half or a quarter, like 2, 2.5 or 0.25.` };
    const cents = centsOf(o.unit_cents);
    if (cents === null) return { ok: false, error: `The price for “${label}” must be between $0 and $1,000,000.` };
    lines.push({ label, qty, unit_cents: cents });
  }
  const packages: PagePackage[] = [];
  for (const [i, pv] of arr(p.packages).slice(0, LIMITS.packages).entries()) {
    const o = obj(pv);
    const name = line(o.name, LIMITS.name);
    const cents = centsOf(o.cents);
    if (cents === null) return { ok: false, error: `The price for “${name || 'a package'}” must be between $0 and $1,000,000.` };
    packages.push({ id: idFor(o.id, 'p', i), name: name || `Package ${i + 1}`, blurb: line(o.blurb, LIMITS.blurb), cents, every: everyOf(o.every),
      points: arr(o.points).map((x) => line(x, LIMITS.point)).filter(Boolean).slice(0, LIMITS.points), badge: line(o.badge, LIMITS.badge), starts: o.starts === true });
  }
  // exactly one package is chosen when they open the page: the one marked, else the first
  if (packages.length) { const first = packages.findIndex((x) => x.starts); packages.forEach((x, i) => { x.starts = i === (first < 0 ? 0 : first); }); }
  const pkgIds = new Set(packages.map((x) => x.id));
  const addons: PageAddon[] = [];
  for (const [i, av] of arr(p.addons).slice(0, LIMITS.addons).entries()) {
    const o = obj(av);
    const name = line(o.name, LIMITS.name);
    if (!name) continue;
    const cents = centsOf(o.cents);
    if (cents === null) return { ok: false, error: `The price for “${name}” must be between $0 and $1,000,000.` };
    addons.push({ id: idFor(o.id, 'a', i), name, detail: line(o.detail, LIMITS.detail), cents, starts: o.starts === true,
      in: [...new Set(arr(o.in).map(String).filter((id) => pkgIds.has(id)))] });
  }
  // a page with something to choose has a price table to choose it in
  if ((lines.length || packages.length || addons.length) && !sections.some((x) => x.kind === 'price')) {
    sections.push({ id: idFor('', 's', sections.length + 50), kind: 'price', title: '', body: '', who: '', live_by: '', items: [] });
  }
  return { ok: true, page: { v: PAGE_VERSION, design, cover, sections, price: { lines, packages, addons } } };
}

/** The choice the client starts on: the package marked to start (else the first) and the
 *  add-ons marked to start ticked, less any the package already includes. Pure. */
export function defaultChoice(page: ProposalPage): Choice {
  const pk = page.price.packages.find((x) => x.starts) || page.price.packages[0] || null;
  const id = pk ? pk.id : null;
  return { package: id, addons: page.price.addons.filter((a) => a.starts && !(id && a.in.includes(id))).map((a) => a.id) };
}

/** Check a client's choice against what the page offered. A package must be picked when the
 *  page has packages; every add-on must be one offered; an add-on the chosen package already
 *  includes is dropped, never charged twice. Pure. */
export function checkChoice(page: ProposalPage, raw: unknown): { ok: true; choice: Choice } | { ok: false; error: string; message: string } {
  const r = obj(raw);
  const pkgs = page.price.packages;
  let pkg: string | null = null;
  if (pkgs.length) {
    pkg = typeof r.package === 'string' && pkgs.some((x) => x.id === r.package) ? r.package : null;
    if (!pkg) return { ok: false, error: 'pick_package', message: 'Pick a package first.' };
  } else if (r.package !== undefined && r.package !== null && r.package !== '') {
    return { ok: false, error: 'bad_choice', message: 'That choice isn’t on this proposal. Reload the page and choose again.' };
  }
  const want = arr(r.addons);
  if (want.length > LIMITS.addons) return { ok: false, error: 'bad_choice', message: 'That choice isn’t on this proposal. Reload the page and choose again.' };
  const offered = new Map(page.price.addons.map((a) => [a.id, a]));
  const addons: string[] = [];
  for (const v of want) {
    const a = offered.get(String(v));
    if (!a) return { ok: false, error: 'bad_choice', message: 'That choice isn’t on this proposal. Reload the page and choose again.' };
    if (pkg && a.in.includes(pkg)) continue;
    if (!addons.includes(a.id)) addons.push(a.id);
  }
  // in the page's own order, so the same choice always makes the same lines
  addons.sort((x, y) => page.price.addons.findIndex((a) => a.id === x) - page.price.addons.findIndex((a) => a.id === y));
  return { ok: true, choice: { package: pkg, addons } };
}

/** The priced lines a choice makes, as the agreement, the invoices and the PDF print them:
 *  the lines that are always in, then the package, then each add-on. Pure. */
export function choiceLines(page: ProposalPage, choice: Choice): LineItem[] {
  const out: LineItem[] = page.price.lines.map((l) => ({ label: l.label, qty: readQty(l.qty), unit_cents: Math.max(0, Math.trunc(Number(l.unit_cents)) || 0) }));
  const pk = choice.package ? page.price.packages.find((x) => x.id === choice.package) : null;
  if (pk && everyOf(pk.every) === 'once') out.push({ label: pk.name, qty: 1, unit_cents: pk.cents });   // sales item 291: a monthly or yearly one follows the total
  for (const id of choice.addons) { const a = page.price.addons.find((x) => x.id === id); if (a && !(pk && a.in.includes(pk.id))) out.push({ label: a.name, qty: 1, unit_cents: a.cents }); }
  return out;
}

/** Sales item 291: the chosen package when it is paid each month or year: its name, price and how
 *  often. null for a one-time package, or none. Pure. */
export function choiceRecurring(page: ProposalPage, choice: Choice): { label: string; cents: number; every: 'month' | 'year' } | null {
  const pk = choice.package ? page.price.packages.find((x) => x.id === choice.package) : null;
  const every = pk ? everyOf(pk.every) : 'once';
  return pk && every !== 'once' ? { label: pk.name, cents: pk.cents, every } : null;
}

/** line_items for a choice, keeping the stored discount, tax, parts and revise trail; a monthly or
 *  yearly package rides along in the meta, never as a line (sales item 291). Pure. */
export function lineItemsFor(page: ProposalPage, choice: Choice, rawLineItems: unknown): { line_items: unknown[]; items: LineItem[]; meta: ProposalMeta } {
  const { meta: kept } = splitLineItems(rawLineItems);
  const items = choiceLines(page, choice);
  const meta: ProposalMeta = { ...kept, recurring: choiceRecurring(page, choice) };
  if (!meta.recurring) delete meta.recurring;
  return { line_items: packLineItems(items, meta), items, meta };
}

/** Sales item 329 (Dec 14 live check): the plan the page's starting package is paid by, read from the
 *  page's price alone (a list can ask for just `page->price`): its name, price and how often, or null
 *  for a one-time package or none. The same answer as choiceRecurring(page, defaultChoice(page)) on a
 *  page as it is stored. Pure. */
export function startingPlan(price: unknown): { label: string; cents: number; every: 'month' | 'year' } | null {
  const pk = Array.isArray((price as { packages?: unknown })?.packages) ? (price as { packages: any[] }).packages : [];
  const start = pk.find((x) => x && x.starts) || pk[0];
  const every = start ? everyOf(start.every) : 'once';
  if (!start || every === 'once') return null;
  return normalizeRecurring({ label: String(start.name ?? ''), cents: start.cents, every }) || null;
}

/** Sales item 329: a page proposal's lines with the plan its starting package is paid by. A page saved
 *  before Dec 19 2026 kept only its one-time lines, and the plan reached them only when the client
 *  accepted, so a proposal priced only by the month read $0 while it was out: on the deal's Billing
 *  row, the record's Proposals list, Documents and its printed copy, and the agreement sent with it
 *  asked a deposit of the deal's typed value. An accepted one keeps what the client chose, as the
 *  accept wrote it; a proposal without a page, or one whose lines already say a plan, is as it was.
 *  `page_price` is the page's price alone, as a list reads it; `page` the whole page. Pure. */
export function linesWithPlan(p: { status?: unknown; line_items?: unknown; page?: unknown; page_price?: unknown } | null | undefined): unknown {
  const raw = p?.line_items;
  if (!p || p.status === 'accepted') return raw;
  const { items, meta } = splitLineItems(raw);
  if (normalizeRecurring(meta?.recurring)) return raw;
  const price = p.page_price !== undefined && p.page_price !== null ? p.page_price : (p.page && typeof p.page === 'object' ? (p.page as { price?: unknown }).price : null);
  const plan = startingPlan(price);
  return plan ? packLineItems(items, { ...meta, recurring: plan }) : raw;
}

/** The total a choice comes to, after the stored discount and tax. Pure. */
export function choiceTotals(page: ProposalPage, choice: Choice, meta: ProposalMeta): ProposalTotals {
  return computeProposalTotals(choiceLines(page, choice), meta || {});
}

/** Can the client change the price? Two or more packages, or any add-on. Then the agreement
 *  goes out after they accept, priced from their choice (routes/sales.ts). Pure. */
export const hasChoices = (page: ProposalPage | null | undefined): boolean => !!page && (page.price.packages.length > 1 || page.price.addons.length > 0);

/** The lowest total on offer ("Three packages from $2,400"): the always-in lines and the
 *  cheapest package, after the stored discount and tax (sales item 292: the cover said "From
 *  $2,550" beside a package that totals $2,530.24 once they're taken in). Pure. */
export function fromCents(page: ProposalPage, meta?: ProposalMeta | null): number {
  return fromPrice(page, meta).cents;
}
/** Sales item 291: the cover's "From" with its period. The cheapest total among the one-time
 *  packages; when every package is paid each month or year, the cheapest of those prices and how
 *  often ("From $150 a month"). Pure. */
export function fromPrice(page: ProposalPage, meta?: ProposalMeta | null): { cents: number; every: Every } {
  const tot = (pkg: string | null) => computeProposalTotals(choiceLines(page, { package: pkg, addons: [] }), meta || {}).total_cents;
  const pk = page.price.packages, once = pk.filter((x) => everyOf(x.every) === 'once');
  if (!pk.length) return { cents: tot(null), every: 'once' };
  if (once.length) return { cents: Math.min(...once.map((x) => tot(x.id))), every: 'once' };
  const low = pk.reduce((a, b) => (b.cents < a.cents ? b : a));
  return { cents: low.cents, every: everyOf(low.every) };
}

/** What they chose, in words, for the deal's history and the studio's notice:
 *  "Growth and Online ordering for pickup". Pure. */
export function choiceWords(page: ProposalPage, choice: Choice): string {
  const names = [
    ...(choice.package ? [page.price.packages.find((x) => x.id === choice.package)?.name || ''] : []),
    ...choice.addons.map((id) => page.price.addons.find((a) => a.id === id)?.name || ''),
  ].filter(Boolean);
  return names.length < 2 ? (names[0] || '') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

/** A page as it is stored once the client accepts: the choice and when, kept with it. */
export function withChosen(page: ProposalPage, choice: Choice, atIso: string): ProposalPage {
  return { ...page, chosen: { package: choice.package, addons: [...choice.addons], at: atIso } };
}

/** Read a stored page (null when there is none or it doesn't read), with its `chosen`
 *  kept: the client's page shows what they accepted. Pure. */
export function readPage(raw: unknown): ProposalPage | null {
  if (!raw || typeof raw !== 'object') return null;
  const n = normalizePage(raw);
  if (!n.ok) return null;
  const ch = obj((raw as Record<string, unknown>).chosen);
  if (typeof ch.at === 'string' && ch.at) {
    const c = checkChoice(n.page, { package: ch.package ?? null, addons: arr(ch.addons) });
    if (c.ok) return withChosen(n.page, c.choice, String(ch.at).slice(0, 40));
  }
  return n.page;
}

// ── a fresh page from a saved design ──
export interface SeedInput {
  design?: unknown;
  dealTitle?: string; dealValueCents?: number;
  client?: { name?: string; business?: string } | null;
  studio?: { name?: string; person?: string } | null;
  services?: Array<{ name: string; price_cents: number }>;
  dateWords?: string;   // "November 30, 2026", in the studio's own day
  /** sales item 275: what the price starts from. 'deal': one package at the deal's value;
   *  'picked': the services the studio ticked on Start become the packages (no add-ons);
   *  left out: the first services, as before (an older page). */
  start?: 'deal' | 'picked';
  picked?: Array<{ name: string; price_cents: number }>;
}
/** The package a page starts with when it starts from the deal (sales item 275). */
export const DEAL_PACKAGE_NAME = 'The project';
/** The studio's services named on Start, matched to its list by name (any capitals), in the order
 *  ticked, each once, at most four (a page holds four packages). Pure. */
export function pickServices(services: Array<{ name: string; price_cents: number }>, names: unknown): Array<{ name: string; price_cents: number }> {
  const want = (Array.isArray(names) ? names : []).map((n) => String(n ?? '').trim().toLowerCase()).filter(Boolean);
  const out: Array<{ name: string; price_cents: number }> = [];
  for (const n of want) {
    const s = (services || []).find((x) => String(x?.name || '').trim().toLowerCase() === n);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 4) break;
  }
  return out;
}
const blankSection = (id: string, kind: SectionKind): PageSection => ({ id, kind, title: '', body: '', who: '', live_by: '', items: [] });
/** A page to start from: the design's sections, the cover in the deal's words, and the
 *  price table from the studio's services: the first three as packages (the middle one
 *  starts chosen and is marked Most chosen), the next three as add-ons. With no services,
 *  one line at the deal's value. The words are left for the studio (or the AI first draft)
 *  to fill; an empty section never shows to the client. Pure. */
export function seedPage(input: SeedInput): ProposalPage {
  const design: DesignKey = (DESIGNS as readonly string[]).includes(String(input.design)) ? input.design as DesignKey : 'photo';
  const who = line(input.client?.business || input.client?.name || '', 80);
  const person = line(input.client?.name || '', 80);
  const studio = line(input.studio?.name || '', 80);
  const by = line(input.studio?.person || '', 80);
  const cover: PageCover = {
    eyebrow: who ? `A proposal for ${who}` : 'A proposal',
    title: line(input.dealTitle || (who ? `A new website for ${who}` : 'Your proposal'), LIMITS.title),
    sub: [person ? `Prepared for ${person}` : 'Prepared', by || studio ? ` by ${[by, studio].filter(Boolean).join(', ')}` : '', '.', input.dateWords ? ` ${line(input.dateWords, 40)}.` : ''].join(''),
    photo_id: '',
  };
  const sections = DESIGN_INFO[design].sections.map((k, i) => blankSection(`s${i + 1}`, k));
  const when = sections.find((s) => s.kind === 'when');
  if (when) when.items = [1, 2, 3, 4].map((n) => ({ title: `Week ${n}`, text: '', date: '' }));
  const doS = sections.find((s) => s.kind === 'do');
  if (doS) doS.items = [1, 2, 3].map(() => ({ title: '', text: '', date: '' }));
  const letter = sections.find((s) => s.kind === 'letter');
  if (letter) { letter.title = person ? `Dear ${person.split(/\s+/)[0]},` : 'Hello,'; letter.who = [by, studio].filter(Boolean).join(', '); }
  const svc = (input.services || []).filter((s) => s && line(s.name, LIMITS.name)).slice(0, 7);
  const price: PagePrice = { lines: [], packages: [], addons: [] };
  const cents = (v: unknown) => Math.max(0, Math.min(LIMITS.cents, Math.trunc(Number(v)) || 0));
  const picked = (input.picked || []).filter((s) => s && line(s.name, LIMITS.name)).slice(0, 4);
  // sales item 275: a new proposal started from the first six services in the catalogue, whatever the
  // deal was for, and ignored its value; six names and six prices were changed on every proposal
  if (input.start === 'deal' || (input.start === 'picked' && !picked.length)) {
    price.packages = [{ id: 'p1', name: DEAL_PACKAGE_NAME, blurb: '', cents: cents(input.dealValueCents), every: 'once' as Every, points: [], badge: '', starts: true }];
  } else if (input.start === 'picked') {
    const mid = picked.length === 3 ? 1 : 0;
    price.packages = picked.map((s, i) => ({ id: `p${i + 1}`, name: line(s.name, LIMITS.name), blurb: '', cents: cents(s.price_cents), every: 'once' as Every, points: [], badge: picked.length > 2 && i === mid ? 'Most chosen' : '', starts: i === mid }));
  } else if (svc.length) {
    const pk = svc.slice(0, 3);
    const mid = pk.length === 3 ? 1 : 0;
    price.packages = pk.map((s, i) => ({ id: `p${i + 1}`, name: line(s.name, LIMITS.name), blurb: '', cents: Math.max(0, Math.min(LIMITS.cents, Math.trunc(Number(s.price_cents)) || 0)), every: 'once' as Every, points: [], badge: pk.length > 1 && i === mid ? 'Most chosen' : '', starts: i === mid }));
    price.addons = svc.slice(3, 6).map((s, i) => ({ id: `a${i + 1}`, name: line(s.name, LIMITS.name), detail: '', cents: Math.max(0, Math.min(LIMITS.cents, Math.trunc(Number(s.price_cents)) || 0)), starts: false, in: [] }));
  } else {
    price.lines = [{ label: line(input.dealTitle || 'The work', LIMITS.label), qty: 1, unit_cents: Math.max(0, Math.min(LIMITS.cents, Math.trunc(Number(input.dealValueCents)) || 0)) }];
  }
  return { v: PAGE_VERSION, design, cover, sections, price };
}

/** An older draft (lines only) opened in the page editor: the simple letter design, its
 *  lines kept as lines that are always in, its title on the cover. Pure. */
export function pageFromLines(rawLineItems: unknown, title: string, input: SeedInput = {}): ProposalPage {
  const page = seedPage({ ...input, design: 'letter', services: [] });
  page.cover.title = line(title && title !== 'Proposal' ? title : page.cover.title, LIMITS.title);
  page.price = { lines: splitLineItems(rawLineItems).items.map((i) => ({ label: line(i.label, LIMITS.label), qty: readQty(i.qty), unit_cents: Math.max(0, Math.trunc(Number(i.unit_cents)) || 0) })).filter((i) => i.label), packages: [], addons: [] };
  return page;
}

/** Words the AI first draft may fill (lib/sales_ai.ts proposalWordsMessages), put into a
 *  page where the studio hasn't written anything yet. Never a price, never a date. Pure. */
export interface PageWords { title?: string; asked?: { quote: string; who: string }; do?: Array<{ title: string; text: string }>; when?: Array<{ title: string; text: string }>; letter?: string }
export function fillWords(page: ProposalPage, w: PageWords, onlyEmpty = true): ProposalPage {
  const out: ProposalPage = JSON.parse(JSON.stringify(page));
  const put = (cur: string, next: unknown, max: number) => (onlyEmpty && cur.trim() ? cur : (line(next, max) || cur));
  if (w.title) out.cover.title = put(out.cover.title, w.title, LIMITS.title);
  for (const s of out.sections) {
    if (s.kind === 'asked' && w.asked) { s.body = onlyEmpty && s.body.trim() ? s.body : (para(w.asked.quote, LIMITS.body) || s.body); s.who = put(s.who, w.asked.who, LIMITS.who); }
    if (s.kind === 'do' && Array.isArray(w.do) && w.do.length && (!onlyEmpty || s.items.every((i) => !i.title.trim() && !i.text.trim()))) s.items = w.do.slice(0, LIMITS.items).map((i) => ({ title: line(i.title, LIMITS.itemTitle), text: para(i.text, LIMITS.itemText), date: '' }));
    if (s.kind === 'when' && Array.isArray(w.when) && w.when.length && (!onlyEmpty || s.items.every((i) => !i.text.trim()))) s.items = w.when.slice(0, LIMITS.items).map((i, k) => ({ title: line(i.title, LIMITS.itemTitle) || `Week ${k + 1}`, text: para(i.text, LIMITS.itemText), date: s.items[k]?.date || '' }));
    if (s.kind === 'letter' && w.letter) s.body = onlyEmpty && s.body.trim() ? s.body : para(w.letter, LIMITS.body);
  }
  return out;
}
