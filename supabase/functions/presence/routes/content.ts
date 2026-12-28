// ── Section content CRUD (M7) — additive routes for the Client Room ─────────
// One declarative spec per entity; every write goes through siteDb (the owner's
// JWT, where RLS proves ownership; an authorised scope pinned to its site),
// validates a closed field set, and records exactly one provenance event with
// field NAMES only. Deletes are soft; visibility is
// a toggle ("on the menu", never "gone").
//
//   GET    /offerings|testimonials|faqs|posts        — list (draft view)
//   POST   /offerings|...                            — create
//   PUT    /offerings/{id}|...                       — update fields
//   DELETE /offerings/{id}|...                       — soft delete
//   GET|PUT /location                                — the v1 singleton
//   GET|PUT /settings                                — section order, cover
import { json } from '../../_shared/http.ts';
import { mustRows, svc, type SiteDb } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { guardStaleDraft, lookAgain } from '../lib/optimistic_lock.ts';
import { suggestedBlocksFor, suggestionNoteFor } from '../lib/vertical_presets.ts';
import { REALIZED_BLOCK_TYPES, validateBlocksWithMap, type SectionMapEntry } from '../lib/site_blocks.ts';
import { componentsForIndustry } from '../lib/site_components.ts';
import { listStarterLayouts, starterKeyFor } from '../lib/starter_layouts.ts';
import { normalizeTags } from '../lib/search_index.ts';
import { normalizeAuthors, normalizeCategories, POST_BODY_MAX, postTooLong, scheduleProblem, slugId } from '../lib/blog.ts';
import { normalizeSecondLocation } from '../lib/second_location.ts';
import { cleanSpecialDates, todayIn } from '../lib/special_dates.ts';
import { detectPageRenames, duplicatePageInSettings, pageRefs, PAGE_SLUG_RE, type PageRename } from '../lib/page_ops.ts';
import { lockedEdits, lockedMessage } from '../lib/section_lock.ts';
import { isHealthPractice } from '../lib/health_practice.ts';   // builder item 555
import { publishActorKind } from '../lib/actor_kind.ts';
import { mayHoldVideo, normalizeTools } from '../lib/outside_tools.ts';   // builder items 554, 290
import { OPEN_STAGES } from '../lib/sales_lifecycle.ts';
import { GOOGLE_TAG_RE, META_PIXEL_RE } from '../lib/ad_tags.ts';
import { cleanMailing, mailingLooksFull } from '../lib/mailing_address.ts';   // builder item 531
import { knownZone } from '../lib/business_clock.ts';   // builder item 998
import { zoneSaved } from '../lib/business_zone.ts';
import { isHeroLayout } from '../lib/template_openings.ts';
import { siteHosts } from '../lib/site.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';
import { UUID_LOWER_RE as UUID_RE } from '../lib/uuid.ts';
import { NAV_MAX, PAGES_MAX, SECTIONS_MAX, tooManySections, fullSentence, limitFor, type ListKey } from '../lib/site_limits.ts';   // builder item 527: the limits, said in a sentence
import { pageAddresses, REDIRECT_CAP } from '../lib/forwards.ts';   // builder item 963
import { siteVocab } from '../lib/industry_vocab.ts';

/** FD-T4 / T-STARTER: everything the block library needs to lead with the RIGHT
 *  choices for this site's industry, plus one-click pre-arranged starter layouts —
 *  all read-only guidance (the owner still adds + fills + approves + publishes).
 *  Reuses three existing pure layers, so nothing is duplicated on the client:
 *    · vertical_presets  → the recommended BLOCKS (the "Recommended for you" group)
 *    · site_components    → the industries[] model → an ORDER so recommended blocks
 *                           surface first inside every purpose group (hides nothing)
 *    · starter_layouts    → pre-filled layouts applied through the same /settings save */
export async function handleBlockSuggestions(site: SiteRow, cors: Record<string, string>) {
  let industry = 'generic';
  try {
    const r = await svc(`presence_settings?site_id=eq.${site.id}&select=industry_key&limit=1`);
    if (r.ok && Array.isArray(r.json) && r.json[0]?.industry_key) industry = String(r.json[0].industry_key);
  } catch { /* fall back to generic */ }
  const realized = new Set<string>(REALIZED_BLOCK_TYPES);
  // Recommended-first ordering: vertical_presets suggestions lead, then any other
  // block the site_components industries[] model marks relevant to this industry —
  // realized types only, deduped. The client sorts each group by this; nothing is
  // dropped, so the full library stays reachable below the recommended ones.
  const order: string[] = [];
  const push = (t: string) => { if (realized.has(t) && !order.includes(t)) order.push(t); };
  suggestedBlocksFor(industry).forEach(push);
  componentsForIndustry(industry).forEach((c) => push(c.key));
  return json({ data: {
    blocks: suggestedBlocksFor(industry),
    note: suggestionNoteFor(industry),
    order,
    starters: listStarterLayouts(),
    recommendedStarter: starterKeyFor(industry),
  } }, 200, cors);
}

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// strip control chars except newline
function clean(s: string): string {
  let out = '';
  for (const ch of String(s)) { const c = ch.codePointAt(0)!; if (c === 10 || c >= 32) out += ch; }
  return out.trim();
}

type FieldRule = { max?: number; /** the sentence for a text over `max` */ long?: (n: number) => string; min?: number; required?: boolean; kind?: 'text' | 'bool' | 'int' | 'rate' | 'uuid' | 'date' | 'slug' | 'json' | 'tags' | 'stage_days' | 'google_tag' | 'meta_pixel' | 'ref' | 'post_status' | 'hero_layout' | 'mailing'; json?: JsonShape; blog?: 'categories' | 'authors'; place?: true; say?: string };
// Item 72: a JSON field's limits. Without them a 40 MB pages list was stored and then re-read
// on every load, preview, publish, hash and sweep. The size is the saved text's length; the
// shape checks only what every reader assumes (a list of objects, an object), never a
// section's contents, so an empty section the owner is still filling in saves as before.
type JsonShape = { bytes: number; shape: 'list' | 'object' | 'blocks' | 'pages'; items?: number;
  /** builder item 527: the sentence when there are more than `items` (else the general one) */
  full?: string };
const KB = 1024;
interface EntitySpec {
  table: string;
  entityType: string;           // provenance entity_type
  noun: string;                 // plain-language name for messages/summaries
  fields: Record<string, FieldRule>;
  select: string;
  order: string;
  softDelete: boolean;
  createDefaults?: Record<string, unknown>;
}

// The 0181 columns (builder list item 40). Before the apply pack a read that names them
// 400s, so the list is read again without them and posts keep working.
const POST_BLOG_COLS = ',category,author';
const POST_STATUSES = ['draft', 'scheduled', 'published'];

/** Builder item 583: "a service", "an FAQ", "an update": the article that fits the word, as Recent activity says it. Pure. */
export const aNoun = (noun: string): string => `${/^(?:[aeiou]|FAQ\b|hour)/i.test(noun) ? 'an' : 'a'} ${noun}`;

export const SPECS: Record<string, EntitySpec> = {
  offerings: {
    table: 'presence_offerings', entityType: 'offering', noun: 'service',   // builder item 583: Recent activity's own word ('menu item' on a restaurant: aNoun)
    fields: {
      name: { max: 120, required: true }, category: { max: 60, required: true },
      description: { max: 500 }, price_text: { max: 40 },
      media_id: { kind: 'uuid' }, is_visible: { kind: 'bool' }, sort_order: { kind: 'int' },
    },
    select: 'id,name,category,description,price_text,media_id,is_visible,sort_order,updated_at',
    order: 'sort_order.asc,created_at.asc,id.asc', softDelete: true,   // builder item 740: the site draws a tie in this order too
  },
  testimonials: {
    table: 'presence_testimonials', entityType: 'testimonial', noun: 'testimonial',
    fields: {
      quote: { max: 600, required: true }, author: { max: 120, required: true },
      source: { max: 80 }, quote_date: { kind: 'date' },
      is_visible: { kind: 'bool' }, sort_order: { kind: 'int' },
    },
    select: 'id,quote,author,source,quote_date,is_visible,sort_order,updated_at',
    order: 'sort_order.asc,created_at.asc', softDelete: true,
  },
  faqs: {
    table: 'presence_faqs', entityType: 'faq', noun: 'FAQ',
    fields: {
      question: { max: 200, required: true }, answer: { max: 2000, required: true },
      is_visible: { kind: 'bool' }, sort_order: { kind: 'int' },
    },
    select: 'id,question,answer,is_visible,sort_order,updated_at',
    order: 'sort_order.asc,created_at.asc', softDelete: true,
  },
  posts: {
    table: 'presence_posts', entityType: 'post', noun: 'post',   // builder item 583: "Updated a update"
    fields: {
      title: { max: 160, required: true }, slug: { kind: 'slug', max: 80 },
      body_md: { max: POST_BODY_MAX, long: postTooLong }, excerpt: { max: 300 },   // builder item 1017
      hero_media_id: { kind: 'uuid' }, status: { kind: 'post_status' }, published_at: { kind: 'date' },
      noindex: { kind: 'bool' },   // Phase SD: 'Show this update on Google?'
      tags: { kind: 'tags' },      // Phase SEARCH: flat, normalized update tags
      // Builder list item 40 (0181): a day and time to go live, and one category and author
      // by id from the site's lists (lib/blog.ts)
      category: { kind: 'ref' }, author: { kind: 'ref' },
    },
    select: 'id,title,slug,body_md,excerpt,hero_media_id,status,published_at,noindex,tags,updated_at' + POST_BLOG_COLS,
    order: 'updated_at.desc', softDelete: true,
  },
};

const LOCATION_FIELDS: Record<string, FieldRule> = {
  address_line1: { max: 160 }, address_line2: { max: 160 }, city: { max: 80 },
  region: { max: 40 }, postal_code: { max: 16 }, country: { max: 2 }, phone: { max: 32 },
  timezone: { max: 60 }, hours: { kind: 'json', json: { bytes: 32 * KB, shape: 'list', items: 14 } }, holiday_exceptions: { kind: 'json', json: { bytes: 64 * KB, shape: 'list', items: 400 } },
  temporarily_closed: { kind: 'bool' }, temporarily_closed_note: { max: 200 },
  // builder list item 127 (0182): a second location, made safe as it's saved; null removes it
  second_location: { kind: 'json', json: { bytes: 8 * KB, shape: 'object' }, place: true },
  // builder list item 334 (0255): "We go to our customers"; the service area shows instead of the address
  goes_to_customers: { kind: 'bool' },
  // builder item 472 (0441): '' weekly hours, 'appointment' or 'always' (the database holds it to those three)
  hours_mode: { max: 12 },
};
const SETTINGS_FIELDS: Record<string, FieldRule> = {
  category_order: { kind: 'json', json: { bytes: 64 * KB, shape: 'list', items: 200 } }, cover_media_id: { kind: 'uuid' },
  // Phase V no-code essentials: logo (FD-N2), share image (FD-N3), announcement bar (FD-N4)
  logo_media_id: { kind: 'uuid' }, og_media_id: { kind: 'uuid' },
  icon_media_id: { kind: 'uuid' },   // builder list item 158 (0184): the site's own small icon in a browser tab
  announcement_text: { max: 140 }, announcement_url: { max: 300 }, announcement_expires_at: { kind: 'date' },
  popup: { kind: 'json', json: { bytes: 8 * KB, shape: 'object' } },   // builder list item 148 (0161): made safe at publish (lib/popup.ts)
  message_bubble: { kind: 'json', json: { bytes: 1 * KB, shape: 'object' } },
  outside_tools: { kind: 'json', json: { bytes: 8 * KB, shape: 'list', items: 6 } },   // builder item 554 (0390): the outside tools the studio names for this site (lib/outside_tools.ts)   // builder item 514 (0389): the "Message us" button, made safe at publish (lib/message_bubble.ts)
  industry_key: { max: 40 },   // Phase T3: drives template vocabulary + schema
  // Three switches, not a workflow builder (benchmark 2026-10, item 6) + the
  // per-stage stale threshold (item 13). Migration 0134; every switch default off.
  auto_ack_enquiries: { kind: 'bool' }, invoice_reminders: { kind: 'bool' }, invoice_remind_after_days: { kind: 'int', min: 1, max: 90 },
  deal_nudges: { kind: 'bool' }, deal_nudge_days: { kind: 'int', min: 1, max: 90 },
  review_requests: { kind: 'bool' }, review_request_after_days: { kind: 'int', min: 1, max: 90 },   // list item 29 (0137)
  // sales item 87 (0175): the recipes — the owner's own words, the two follow-ups, the second
  // overdue reminder and the week-before-it-runs-out note (lib/follow_ups.ts)
  auto_ack_message: { max: 1200 }, enquiry_followups: { kind: 'bool' },
  enquiry_followup_1_days: { kind: 'int', min: 1, max: 14 }, enquiry_followup_2_days: { kind: 'int', min: 3, max: 30 },
  enquiry_followup_1_message: { max: 1200 }, enquiry_followup_2_message: { max: 1200 },
  invoice_overdue_repeat: { kind: 'bool' }, quote_expiry_reminders: { kind: 'bool' },
  // sales item 239 (0451): the four invoice reminders in the owner's own words ('' keeps ours)
  invoice_reminder_before_message: { max: 1200 }, invoice_reminder_due_message: { max: 1200 }, invoice_reminder_after_message: { max: 1200 }, invoice_reminder_again_message: { max: 1200 },
  invoice_reminders_asked: { kind: 'bool' },   // sales item 166 (0249): asked once, whichever way it was answered
  // sales items 167, 168 (0250): the "On every invoice" card: how else to pay, a tax number, the next number, the late fee
  invoice_pay_other: { max: 600 }, invoice_tax_id: { max: 80 }, invoice_tax_rate: { kind: 'rate', max: 30 }, invoice_number_start: { kind: 'int', min: 1, max: 999999 },
  late_fee_mode: { max: 8 }, late_fee_value: { kind: 'int', min: 0, max: 1000000, say: 'Write one amount up to $10,000, like 60 or 1,200.' }, late_fee_days: { kind: 'int', min: 1, max: 90 },
  // sales item 88 (0176): who signs agreements for the studio — added beside the client's signature
  signs_as_name: { max: 120 }, signs_as_title: { max: 80 },
  mailing_address: { kind: 'mailing', max: 200 },   // builder item 531 (0333): the street address or P.O. box at the foot of marketing email
  visit_counter: { kind: 'bool' },   // list item 61 (0139): the published site's visit counter, on unless switched off
  ai_crawlers: { kind: 'bool' },     // list item 175 (0159): let AI assistants read the published site, on unless switched off
  search_hidden: { kind: 'bool' }, llms_txt: { max: 4000 },   // list item 124 (0171): hide the site from search; the owner's llms.txt
  google_tag_id: { kind: 'google_tag' }, meta_pixel_id: { kind: 'meta_pixel' },   // list item 152 (0155): ad tags, behind a cookie notice; empty = none
  stage_stale_days: { kind: 'stage_days' },   // { lead?: 1–365, qualified?: …, proposal?: …, contract?: … } — a shaped map, not free json
  google_site_verification: { max: 100 }, bing_site_verification: { max: 100 },   // Phase Z: Search Console / Bing ownership
  // Phase CP-2 Design Studio: structured layout choices (never raw CSS)
  // builder item 330: one of the front-page layouts (lib/template_openings.ts HERO_LAYOUTS), '' for Classic
  hero_layout: { kind: 'hero_layout' }, nav_style: { max: 12 },
  sections_hidden: { kind: 'json', json: { bytes: 16 * KB, shape: 'list', items: 200 } }, sections_order: { kind: 'json', json: { bytes: 16 * KB, shape: 'list', items: 200 } },
  footer_hours: { kind: 'bool' }, footer_social: { kind: 'bool' },
  footer_columns: { kind: 'json', json: { bytes: 16 * KB, shape: 'list', items: 3 } },   // builder item 622 (0401): made safe at publish, lib/footer_columns.ts
  // builder item 529 (0645): the footer's own line and links, the privacy page's own words and own page; handleSettings
  // checks them first, saying what to change (lib/footer_words.ts cleanFooterWords)
  footer_line: { max: 140 }, footer_links: { kind: 'json', json: { bytes: 4 * KB, shape: 'list', items: 3 } }, privacy_words: { max: 4000 }, privacy_url: { max: 500 },
  // Phase SD: search visibility as human questions
  pages_noindex: { kind: 'json', json: { bytes: 16 * KB, shape: 'list', items: 200 } }, page_seo: { kind: 'json', json: { bytes: 256 * KB, shape: 'object' } },
  // Phase T-BLOCKS: structured content blocks (validated + capped at serialize time)
  blocks: { kind: 'json', json: { bytes: 1024 * KB, shape: 'blocks', items: SECTIONS_MAX, full: tooManySections('Home') } },
  // Multi-page: owner-created pages [{slug,title,blocks}] (validated at serialize time)
  // builder item 527: the save refuses page 41 with a sentence (the publish drew only 20 of the 40 the save took)
  pages: { kind: 'json', json: { bytes: 2048 * KB, shape: 'pages', items: PAGES_MAX, full: fullSentence(PAGES_MAX, 'pages of its own') } },
  // Editable GLOBAL nav [{label,href,children?}] (validated at serialize time)
  nav: { kind: 'json', json: { bytes: 64 * KB, shape: 'list', items: NAV_MAX, full: `The menu holds ${NAV_MAX} items. Take one off first.` } },
  // Builder list item 40 (0181): the blog's categories and authors, made safe as they're saved
  post_categories: { kind: 'json', json: { bytes: 16 * KB, shape: 'list', items: 60 }, blog: 'categories' },
  post_authors: { kind: 'json', json: { bytes: 32 * KB, shape: 'list', items: 40 }, blog: 'authors' },
};

/** Item 72: why a JSON value can't be saved, in a sentence, or null when it can. Pure. */
export function jsonFieldProblem(v: unknown, limit: JsonShape): string | null {
  if (v === null || v === undefined) return null;
  let text = '';
  try { text = JSON.stringify(v); } catch { return 'That couldn’t be read. Nothing was changed.'; }
  if (text.length > limit.bytes) return 'That’s more than one save can hold. Try removing a few sections or pages, then save again.';
  const isObj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (limit.shape === 'object') return isObj(v) ? null : 'That couldn’t be read. Nothing was changed.';
  if (!Array.isArray(v)) return 'That couldn’t be read. Nothing was changed.';
  if (limit.items && v.length > limit.items) return limit.full || `That’s more than ${limit.items} at once. Remove a few, then save again.`;
  if (limit.shape === 'blocks' && !v.every((b) => isObj(b) && typeof (b as { type?: unknown }).type === 'string')) return 'A section couldn’t be read. Nothing was changed.';
  const pageOk = (p: unknown) => { if (!isObj(p)) return false; const b = (p as { blocks?: unknown }).blocks; return b === undefined || Array.isArray(b); };
  if (limit.shape === 'pages' && !v.every(pageOk)) return 'A page couldn’t be read. Nothing was changed.';
  const long = limit.shape === 'pages' && (v as Array<{ title?: unknown; slug?: unknown; blocks?: unknown[] }>).find((p) => (p.blocks?.length || 0) > SECTIONS_MAX);
  if (long) return tooManySections(String(long.title || long.slug || 'A page').slice(0, 60));   // builder item 1193: which page, and what to do
  return null;
}

/** { stage: days } for the OPEN stages only, each a whole number 1–365; null when
 *  the value is not that shape (an array, a string, an unknown stage, 0, 400, 'soon'). */
export function stageDaysMap(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, number> = {};
  for (const [stage, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!(OPEN_STAGES as string[]).includes(stage)) return null;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 365) return null;
    out[stage] = n;
  }
  return out;
}

function validateFields(payload: Record<string, unknown>, spec: Record<string, FieldRule>, requireRequired: boolean) {
  const errors: Array<{ field: string; message: string; plain?: boolean }> = [];
  const cleanBody: Record<string, unknown> = {};
  const fields: string[] = [];
  for (const key of Object.keys(payload || {})) {
    const rule = spec[key];
    if (!rule) continue; // closed set: unknown keys ignored
    const v = payload[key];
    if (rule.kind === 'bool') { cleanBody[key] = !!v; fields.push(key); continue; }
    // builder item 531: one line; empty clears it; a town alone (no street or box number, no ZIP) isn't one
    if (rule.kind === 'mailing') {
      const m = cleanMailing(v);
      if (m && !mailingLooksFull(m)) { errors.push({ field: key, plain: true, message: 'Add the street address or P.O. box, with the town, state and ZIP.' }); continue; }
      cleanBody[key] = m || null; fields.push(key); continue;
    }
    // builder item 839: a percent with up to three decimals; blank is off
    if (rule.kind === 'rate') { const blank = v === null || String(v).trim() === ''; const n = blank ? 0 : Math.round(Number(v) * 1000) / 1000; if (!Number.isFinite(n) || n < 0 || n > (rule.max ?? 100)) { errors.push({ field: key, message: `Enter a rate from 0 to ${rule.max ?? 100}, like 9.5.`, plain: true }); continue; } cleanBody[key] = n; fields.push(key); continue; }
    if (rule.kind === 'int') { const n = Number(v); if (!Number.isFinite(n)) { errors.push(rule.say ? { field: key, plain: true, message: rule.say } : { field: key, message: `${key} must be a number.` }); continue; } const t = Math.trunc(n); if ((rule.min !== undefined && t < rule.min) || (rule.max !== undefined && t > rule.max)) { errors.push(rule.say ? { field: key, plain: true, message: rule.say } : { field: key, message: `${key} must be between ${rule.min ?? '…'} and ${rule.max ?? '…'}.` }); continue; } cleanBody[key] = t; fields.push(key); continue; }
    if (rule.kind === 'uuid') { if (v === null || v === '') { cleanBody[key] = null; fields.push(key); continue; } if (!UUID_RE.test(String(v))) { errors.push({ field: key, message: `${key} isn’t a valid reference.` }); continue; } cleanBody[key] = v; fields.push(key); continue; }
    if (rule.kind === 'json') {
      const problem = rule.json ? jsonFieldProblem(v, rule.json) : null;
      if (problem) { errors.push({ field: key, message: problem, plain: true }); continue; }
      // item 40: the blog's lists are made safe here, so only clean values are stored
      if (rule.blog) { cleanBody[key] = rule.blog === 'categories' ? normalizeCategories(v) : normalizeAuthors(v); fields.push(key); continue; }
      // item 127: a second location needs a street and a town; anything less is no second location
      if (rule.place) { cleanBody[key] = normalizeSecondLocation(v); fields.push(key); continue; }
      cleanBody[key] = v ?? (key === 'hours' || key === 'holiday_exceptions' || key === 'category_order' ? [] : null); fields.push(key); continue;
    }
    if (rule.kind === 'stage_days') {   // the per-stage "stale after N days" map (lib/sales_lifecycle.ts staleDaysFor): open stages only, whole days 1–365
      if (v === null || v === undefined) { cleanBody[key] = null; fields.push(key); continue; }
      const shaped = stageDaysMap(v);
      if (!shaped) { errors.push({ field: key, message: `${key} must map a stage (${OPEN_STAGES.join(', ')}) to a number of days between 1 and 365.` }); continue; }
      cleanBody[key] = shaped; fields.push(key); continue;
    }
    if (rule.kind === 'tags') { cleanBody[key] = normalizeTags(v); fields.push(key); continue; }   // Phase SEARCH: the ONE tag gate — normalized to a clean text[]
    if (rule.kind === 'ref') {   // item 40: one of the site's categories or authors by id, or '' for none
      const s = clean(String(v ?? '')).toLowerCase();
      if (s && !(s.length <= 40 && SLUG_RE.test(s))) { errors.push({ field: key, message: 'That isn’t one of your choices.', plain: true }); continue; }
      cleanBody[key] = s; fields.push(key); continue;
    }
    if (rule.kind === 'hero_layout') {   // builder item 330: only a layout the site can draw is saved
      const s = clean(String(v ?? ''));
      if (!isHeroLayout(s)) { errors.push({ field: key, message: 'That isn’t one of the front-page layouts.', plain: true }); continue; }
      cleanBody[key] = s; fields.push(key); continue;
    }
    if (rule.kind === 'post_status') {   // item 40: a draft, a post waiting for its time, or a published one
      const s = String(v ?? '');
      if (!POST_STATUSES.includes(s)) { errors.push({ field: key, message: 'A post is a draft, scheduled or published.', plain: true }); continue; }
      cleanBody[key] = s; fields.push(key); continue;
    }
    if (rule.kind === 'google_tag' || rule.kind === 'meta_pixel') {   // list item 152: an ad tag's ID goes into a script on the live site, so only its exact shape passes
      const id = String(v ?? '').replace(/\s+/g, '').toUpperCase();
      if (id && !(rule.kind === 'google_tag' ? GOOGLE_TAG_RE : META_PIXEL_RE).test(id)) {
        errors.push({ field: key, plain: true, message: rule.kind === 'google_tag' ? 'A Google tag ID looks like G-XXXXXXXXXX or AW-XXXXXXXXX.' : 'A Meta Pixel ID is the 15 or 16 digits Meta Events Manager shows.' });
        continue;
      }
      cleanBody[key] = id; fields.push(key); continue;
    }
    if (rule.kind === 'date') { if (v === null || v === '') { cleanBody[key] = null; fields.push(key); continue; } cleanBody[key] = String(v); fields.push(key); continue; }
    if (rule.kind === 'slug') { const s = clean(String(v ?? '')).toLowerCase(); if (s && !SLUG_RE.test(s)) { errors.push({ field: key, message: 'Links use lowercase letters, numbers, and dashes.' }); continue; } cleanBody[key] = s; fields.push(key); continue; }
    const s = clean(String(v ?? ''));
    if (rule.max && s.length > rule.max) { errors.push(rule.long ? { field: key, message: rule.long(s.length), plain: true } : { field: key, message: `${key} is too long (max ${rule.max} characters).` }); continue; }
    cleanBody[key] = s; fields.push(key);
  }
  if (requireRequired) {
    for (const [key, rule] of Object.entries(spec)) {
      if (rule.required && !String(cleanBody[key] ?? '').trim()) errors.push({ field: key, message: `${key} is required.` });
    }
  }
  return { ok: errors.length === 0, errors, cleanBody, fields };
}

/** same-site media guard: a media reference must belong to this site */
async function mediaBelongs(siteId: string, mediaId: unknown): Promise<boolean> {
  if (!mediaId) return true;
  const r = await svc(`presence_media?id=eq.${mediaId}&site_id=eq.${siteId}&deleted_at=is.null&select=id&limit=1`);
  return Array.isArray(r.json) && r.json.length > 0;
}

const slugify = (s: string): string => slugId(clean(s), 80) || 'update';

/** Builder item 527: the words for each list the site holds a number of, and how the row counts.
 *  Updates aren't here: a new one is a draft, and the site shows the newest ones. */
const LIST_WORDS: Record<string, { key: ListKey; many: string }> = {
  offerings: { key: 'offerings', many: 'services' },   // said in the site's own trade's words below
  testimonials: { key: 'testimonials', many: 'reviews' },
  faqs: { key: 'faqs', many: 'questions' },
};
/** Builder item 527: the sentence that refuses one more shown item when the list already holds the
 *  site's number, or null when there is room (or the count couldn't be read: the publish then says it). */
export async function listFull(site: SiteRow, entity: string, shown: boolean): Promise<string | null> {
  const w = LIST_WORDS[entity];
  if (!w || !shown) return null;
  const { getTemplate } = await import('../lib/render.ts');
  const max = limitFor(getTemplate(site.template_slug, site.template_version)?.manifest, w.key);
  // a read of at most `max` ids (never a write: the walls' suites count every other call as one)
  const r = await svc(`${SPECS[entity].table}?site_id=eq.${site.id}&deleted_at=is.null&is_visible=is.true&select=id&limit=${max}`).catch(() => null);
  const n = r && r.ok && Array.isArray(r.json) ? r.json.length : null;
  if (n === null || n < max) return null;
  // what the business offers, in its own trade's words (builder item 464), as its site says them
  let many = w.many;
  if (entity === 'offerings') {
    const { siteVocab, tradeWords } = await import('../lib/industry_vocab.ts');
    const st = await svc(`presence_settings?site_id=eq.${site.id}&select=industry_key&limit=1`).catch(() => null);
    const industry = st && Array.isArray(st.json) && st.json[0] ? String(st.json[0].industry_key || '') : '';
    many = tradeWords(siteVocab(industry, site.template_slug)).many;
  }
  return fullSentence(max, many);
}

/** Builder item 921: the post that has the address another asks for, and the first free one after it. A removed post keeps
 *  its address: it can be brought back, it is on the live site until the next publish, and older versions name it.
 *  Null when no post has it, or the posts couldn't be read: the write failed for another reason. */
async function takenAddress(site: SiteRow, slug: string, id: string | null): Promise<{ free: string; removed: boolean } | null> {
  const [h, u] = await Promise.all([
    svc(`presence_posts?site_id=eq.${site.id}&slug=eq.${slug}&select=id,deleted_at&limit=1`).catch(() => null),
    svc(`presence_posts?site_id=eq.${site.id}&slug=like.${slug.slice(0, 70)}*&select=slug&limit=1000`).catch(() => null),
  ]);
  const holder = h && h.ok && h.json?.[0];
  if (!holder || holder.id === id || !u || !u.ok || !Array.isArray(u.json)) return null;
  const used = new Set(u.json.map((p: { slug: string }) => p.slug));
  for (let n = 2; n < 1000; n++) {
    const free = `${slug.slice(0, 79 - String(n).length).replace(/-+$/, '')}-${n}`;
    if (!used.has(free)) return { free, removed: !!holder.deleted_at };
  }
  return null;
}
const addressTaken = (t: { free: string; removed: boolean }, cors: Record<string, string>) => json({ error: 'address_taken', message: `${t.removed ? 'A post you removed had' : 'Another post already has'} that web address. Pick a different one.`, free: t.free }, 409, cors);

// ═══ collections ═══
export async function handleCollection(req: Request, db: SiteDb, site: SiteRow, principal: Principal, entity: string, id: string | null, cors: Record<string, string>) {
  const spec = SPECS[entity];
  if (!spec) return null;
  const method = req.method.toUpperCase();

  // M9 optimistic lock: refuse a mutation whose If-Match no longer matches the
  // current draft (opt-in; no header → unchanged). These entities are all part
  // of the published snapshot, so the M3 draft hash is the right version token.
  if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    const stale = await guardStaleDraft(req, site, cors);
    if (stale) return stale;
  }

  // Item 40: before APPLY-0181 a read or a write that names the blog's new columns 400s;
  // it's asked again without them, so posts keep working ahead of the pack.
  const stepDown = async (go: (select: string) => Promise<{ ok: boolean; status: number; json?: any; text?: string }>) => {
    const r = await go(spec.select);
    return (r.ok || r.status !== 400 || entity !== 'posts') ? r : go(spec.select.replace(POST_BLOG_COLS, ''));
  };

  if (method === 'GET' && !id) {
    const r = await stepDown((select) => db(`${spec.table}?site_id=eq.${site.id}&deleted_at=is.null&select=${select}&order=${spec.order}`));
    if (!r.ok) return json({ error: 'read_failed', message: `We couldn’t load your ${spec.noun}s just now.` }, 502, cors);
    return json({ data: r.json ?? [] }, 200, cors);
  }

  if (method === 'POST' && !id) {
    let payload: Record<string, unknown> = {};
    try { payload = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); }
    const v = validateFields(payload, spec.fields, true);
    if (!v.ok) return json({ error: 'validation_failed', message: v.errors.find((e) => e.plain)?.message || 'Some fields need a second look.', fields: v.errors }, 422, cors);
    if ('media_id' in v.cleanBody && !(await mediaBelongs(site.id, v.cleanBody.media_id))) return json({ error: 'bad_media', message: 'That photo isn’t in your library.' }, 422, cors);
    if ('hero_media_id' in v.cleanBody && !(await mediaBelongs(site.id, v.cleanBody.hero_media_id))) return json({ error: 'bad_media', message: 'That photo isn’t in your library.' }, 422, cors);
    // builder item 527: the service, review or question past the site's limit is refused here, with a
    // sentence, never silently cut later (updates are kept as drafts; the site shows the newest ones)
    const full = await listFull(site, entity, v.cleanBody.is_visible !== false);
    if (full) return json({ error: 'list_full', message: full }, 422, cors);
    if (entity === 'posts') {
      if (!v.cleanBody.slug) v.cleanBody.slug = slugify(String(v.cleanBody.title || ''));
      if (v.cleanBody.status === 'scheduled') {   // item 40: it goes out at its time, which must be ahead
        const problem = scheduleProblem(v.cleanBody.published_at, new Date().toISOString());
        if (problem) return json({ error: 'bad_time', message: problem, fields: [{ field: 'published_at', message: problem }] }, 422, cors);
      }
      if (v.cleanBody.status === 'published' && !v.cleanBody.published_at) v.cleanBody.published_at = new Date().toISOString();
    }
    const add = () => stepDown((select) => db(`${spec.table}?select=${select}`, {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ site_id: site.id, ...v.cleanBody }),
    }));
    let w = await add();
    if (w.status === 409 && entity === 'posts') {
      const t = await takenAddress(site, String(v.cleanBody.slug), null);
      if (t && payload.slug) return addressTaken(t, cors);
      if (t) { v.cleanBody.slug = t.free; w = await add(); }   // made from the title: the next free one will do
    }
    if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }, 502, cors);
    await writeChangeEvent({ siteId: site.id, entityType: spec.entityType, entityId: w.json[0].id, action: 'create', summary: `Added ${aNoun(spec.noun)}`, principal, provenance: 'human', fields: v.fields });
    return json({ data: w.json[0] }, 201, cors);
  }

  if ((method === 'PUT' || method === 'PATCH') && id) {
    if (!UUID_RE.test(id)) return json({ error: 'bad_request', message: 'Invalid reference.' }, 400, cors);
    let payload: Record<string, unknown> = {};
    try { payload = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); }
    const v = validateFields(payload, spec.fields, false);
    if (!v.ok) return json({ error: 'validation_failed', message: v.errors.find((e) => e.plain)?.message || 'Some fields need a second look.', fields: v.errors }, 422, cors);
    if (v.fields.length === 0) return json({ error: 'empty_update', message: 'No editable fields were provided.' }, 400, cors);
    if ('media_id' in v.cleanBody && !(await mediaBelongs(site.id, v.cleanBody.media_id))) return json({ error: 'bad_media', message: 'That photo isn’t in your library.' }, 422, cors);
    if ('hero_media_id' in v.cleanBody && !(await mediaBelongs(site.id, v.cleanBody.hero_media_id))) return json({ error: 'bad_media', message: 'That photo isn’t in your library.' }, 422, cors);
    // Item 300: a published update whose address changes keeps the old one working: a forward is added after the save
    let oldSlug = '', comesOut = false, wasDue = false;
    if (entity === 'posts' && typeof v.cleanBody.slug === 'string' && v.cleanBody.slug) {
      const cur = await svc(`presence_posts?id=eq.${id}&site_id=eq.${site.id}&select=slug,published_at&limit=1`);
      const row = cur.json?.[0];
      if (row?.published_at && row.slug && row.slug !== v.cleanBody.slug) oldSlug = String(row.slug);
    }
    if (entity === 'posts' && v.cleanBody.status) {
      const cur = await svc(`presence_posts?id=eq.${id}&site_id=eq.${site.id}&select=status,published_at&limit=1`);
      const row = cur.json?.[0];
      // builder item 701: its time has come and it is on its way to the site: a cancel now would call it a draft as it goes live
      wasDue = row?.status === 'scheduled' && Date.parse(row.published_at) <= Date.now();
      if (wasDue && mustRows(await svc(`presence_publishes?site_id=eq.${site.id}&status=in.(queued,deploying)&idempotency_key=like.${encodeURIComponent('post-on/')}*&select=id&limit=1`), 'the publishes on their way')[0]) {
        return json({ error: 'publish_in_progress', message: 'This post is going on your site right now. Try again in a minute.' }, 409, cors);
      }
      if (v.cleanBody.status === 'published' && !row?.published_at && !v.cleanBody.published_at) { v.cleanBody.published_at = new Date().toISOString(); v.fields.push('published_at'); }
      comesOut = v.cleanBody.status === 'published' && !!row && row.status !== 'published';
      if (v.cleanBody.status === 'scheduled') {   // item 40: the time it goes out, as sent or as kept, must be ahead
        const problem = scheduleProblem('published_at' in v.cleanBody ? v.cleanBody.published_at : row?.published_at, new Date().toISOString());
        if (problem) return json({ error: 'bad_time', message: problem, fields: [{ field: 'published_at', message: problem }] }, 422, cors);
      }
      // a scheduled post taken back to a draft forgets its time; a published one keeps its date
      if (v.cleanBody.status === 'draft' && row?.status === 'scheduled' && !('published_at' in v.cleanBody)) { v.cleanBody.published_at = null; v.fields.push('published_at'); }
    }
    const w = await stepDown((select) => db(`${spec.table}?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=${select}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(v.cleanBody),
    }));
    if (w.status === 409 && entity === 'posts' && v.cleanBody.slug) {
      const t = await takenAddress(site, String(v.cleanBody.slug), id);
      if (t) return addressTaken(t, cors);
    }
    if (!w.ok) return json({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }, 502, cors);
    if (!w.json?.[0]) return json({ error: 'not_found', message: `We couldn’t find that ${spec.noun}.` }, 404, cors);
    const action = v.fields.length === 1 && v.fields[0] === 'is_visible' ? (v.cleanBody.is_visible ? 'show' : 'hide')
      : v.fields.length === 1 && v.fields[0] === 'sort_order' ? 'reorder' : 'update';
    await writeChangeEvent({ siteId: site.id, entityType: spec.entityType, entityId: id, action, summary: `Updated ${aNoun(spec.noun)}`, principal, provenance: 'human', fields: v.fields });
    if (oldSlug) await forwardPostRename(site, principal, oldSlug, String(v.cleanBody.slug), w.json[0].status === 'published');
    // builder item 963: put on the site with the date it had, an update is what its address shows. An older forward from there
    // steps aside by itself (lib/forwards.ts); a newer one would hide it, so that one goes
    else if (comesOut && w.json[0].published_at) await svc(`presence_redirects?site_id=eq.${site.id}&from_path=eq.${encodeURIComponent(`/updates/${w.json[0].slug}/`)}&created_at=gte.${encodeURIComponent(w.json[0].published_at)}`, { method: 'DELETE' }).catch(() => null);
    if (wasDue) await (await import('../lib/post_settle.ts')).notWaiting(site, id, 'post-on');   // "we try again" isn't so any more
    return json({ data: w.json[0] }, 200, cors);
  }

  if (method === 'DELETE' && id) {
    if (!UUID_RE.test(id)) return json({ error: 'bad_request', message: 'Invalid reference.' }, 400, cors);
    const w = await db(`${spec.table}?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id`, {
      // builder item 885: only a list with a visible mark is hidden too; an update has none, and the database refused every Remove
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: new Date().toISOString(), ...('is_visible' in spec.fields ? { is_visible: false } : {}) }),
    });
    if (!w.ok) return json({ error: 'write_failed', message: 'That didn’t work — nothing was changed.' }, 502, cors);
    if (!w.json?.[0]) return json({ error: 'not_found', message: `We couldn’t find that ${spec.noun}.` }, 404, cors);
    await writeChangeEvent({ siteId: site.id, entityType: spec.entityType, entityId: id, action: 'delete', summary: `Removed a ${spec.noun}`, principal, provenance: 'human' });
    if (entity === 'posts') await (await import('../lib/post_settle.ts')).notWaiting(site, id, 'post-on');
    return json({ data: { ok: true } }, 200, cors);
  }

  return null;
}

// ═══ singletons ═══
async function singleton(req: Request, db: SiteDb, site: SiteRow, principal: Principal, cors: Record<string, string>, cfg: {
  table: string; entityType: string; noun: string; fields: Record<string, FieldRule>; select: string; conflict: string; summary: string;
}, preParsed?: Record<string, unknown>) {
  const method = req.method.toUpperCase();
  if (method === 'GET') {
    let r = await db(`${cfg.table}?site_id=eq.${site.id}&select=${cfg.select}&limit=1`);
    for (const select of selectSteps(cfg.select).slice(1)) {   // pre-0159, pre-0155, pre-0139, pre-0137, pre-0134
      if (r.ok || r.status !== 400) break;
      r = await db(`${cfg.table}?site_id=eq.${site.id}&select=${select}&limit=1`);
    }
    if (!r.ok) return json({ error: 'read_failed', message: `We couldn’t load your ${cfg.noun} just now.` }, 502, cors);
    return json({ data: r.json?.[0] ?? null }, 200, cors);
  }
  if (method === 'PUT') {
    // M9 optimistic lock (location + settings are part of the published snapshot)
    const stale = await guardStaleDraft(req, site, cors);
    if (stale) return stale;
    let payload: Record<string, unknown> = {};
    if (preParsed !== undefined) payload = preParsed;   // G7: handleSettings pre-reads the body (a Request body reads once)
    else { try { payload = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); } }
    // builder item 998: any words were taken for a time zone, and one the clock doesn't know stops everything that writes a date
    if (cfg.table === 'presence_locations' && payload && 'timezone' in payload && !knownZone(payload.timezone)) { const message = 'Pick a time zone from the list.'; return json({ error: 'validation_failed', message, fields: [{ field: 'timezone', message }] }, 422, cors); }
    const v = validateFields(payload, cfg.fields, false);
    if (!v.ok) return json({ error: 'validation_failed', message: v.errors.find((e) => e.plain)?.message || 'Some fields need a second look.', fields: v.errors }, 422, cors);
    if (v.fields.length === 0) return json({ error: 'empty_update', message: 'No editable fields were provided.' }, 400, cors);
    if ('cover_media_id' in v.cleanBody && !(await mediaBelongs(site.id, v.cleanBody.cover_media_id))) return json({ error: 'bad_media', message: 'That photo isn’t in your library.' }, 422, cors);
    // location upsert must include NOT NULL columns on first insert — merge over existing
    let body: Record<string, unknown> = { site_id: site.id, ...v.cleanBody }, zoneWas = '';
    if (cfg.table === 'presence_locations') {
      const cur = await svc(`presence_locations?site_id=eq.${site.id}&limit=1`);
      // Round eight (Dec 13 review, L12 #1): blanks only when the read worked and found no row. A
      // refused read was taken as "no row yet", and the save wrote the street, town, state and ZIP
      // as '' over the saved address, then answered 200.
      if (!cur.ok || !Array.isArray(cur.json)) return json({ error: 'read_failed', message: 'That didn’t save: we couldn’t read your saved address just now, so nothing was changed. Please try again.' }, 502, cors);
      const base = cur.json[0] || { address_line1: '', city: '', region: '', postal_code: '' };
      zoneWas = String(base.timezone || '');
      const { id: _i, created_at: _c, updated_at: _u, ...baseFields } = base;
      body = { ...baseFields, site_id: site.id, ...v.cleanBody };
      // builder item 432: special dates are kept from today on, today in the site's own time zone
      if ('holiday_exceptions' in v.cleanBody) {
        const sd = cleanSpecialDates(v.cleanBody.holiday_exceptions, todayIn(new Date().toISOString(), String(body.timezone || '')));
        if (!sd.ok) return json({ error: 'validation_failed', message: sd.message, fields: [{ field: 'holiday_exceptions', message: sd.message }] }, 422, cors);
        body.holiday_exceptions = sd.list;
      }
    }
    const upsert = (select: string) => db(`${cfg.table}?on_conflict=${cfg.conflict}&select=${select}`, {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(body),
    });
    let w = await upsert(cfg.select);
    // Before an apply pack the answer can't name its columns. Any save that doesn't set them still lands.
    for (const select of selectSteps(cfg.select).slice(1)) {
      if (w.ok || w.status !== 400) break;
      w = await upsert(select);
    }
    if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }, 502, cors);
    await writeChangeEvent({ siteId: site.id, entityType: cfg.entityType, entityId: null, action: 'update', summary: cfg.summary, principal, provenance: 'human', fields: v.fields });
    // builder item 998: one time zone for the business. Bookings' own record follows, and the answer says what that did
    const clock = cfg.table === 'presence_locations' && 'timezone' in v.cleanBody ? { clock: await zoneSaved(site, zoneWas, w.json[0]) } : {};
    return json({ data: w.json[0], ...clock }, 200, cors);
  }
  return null;
}

export const handleLocation = (req: Request, db: SiteDb, site: SiteRow, principal: Principal, cors: Record<string, string>) =>
  singleton(req, db, site, principal, cors, {
    table: 'presence_locations', entityType: 'location', noun: 'address & hours', fields: LOCATION_FIELDS,
    select: 'id,address_line1,address_line2,city,region,postal_code,country,phone,timezone,hours,holiday_exceptions,temporarily_closed,temporarily_closed_note,updated_at,' + PLACE_SETTINGS_COLS + ',' + GOES_SETTINGS_COLS + ',' + HOURS_SETTINGS_COLS,
    conflict: 'site_id', summary: 'Updated hours & location',
  });

// The 0134 columns (the three switches + the per-stage stale threshold). A
// database without them 400s the widened select; `singleton` retries the read
// without them, so Settings never goes dark ahead of the apply pack.
const AUTOMATION_SETTINGS_COLS = 'auto_ack_enquiries,invoice_reminders,invoice_remind_after_days,deal_nudges,deal_nudge_days,stage_stale_days';
// The 0137 columns (list item 29's switch). Their own step down, so a database with 0134
// and not 0137 still reads and saves the other three switches, and every other setting.
const REVIEW_SETTINGS_COLS = 'review_requests,review_request_after_days';
// The 0139 column (list item 61's switch).
const VISIT_SETTINGS_COLS = 'visit_counter';
// The 0155 columns (list item 152's ad tags).
const AD_SETTINGS_COLS = 'google_tag_id,meta_pixel_id';
// The 0159 column (list item 175's AI crawler switch).
const CRAWLER_SETTINGS_COLS = 'ai_crawlers';
// The 0161 column (builder list item 148's pop-up).
const POPUP_SETTINGS_COLS = 'popup';
// The 0171 columns (list item 124's Hide from search and llms.txt).
const SEARCH_SETTINGS_COLS = 'search_hidden,llms_txt';
// The 0175 columns (sales item 87's recipes).
const RECIPE_SETTINGS_COLS = 'auto_ack_message,enquiry_followups,enquiry_followup_1_days,enquiry_followup_2_days,enquiry_followup_1_message,enquiry_followup_2_message,invoice_overdue_repeat,quote_expiry_reminders';
// The 0176 columns (sales item 88: who signs agreements for the studio).
const SIGNER_SETTINGS_COLS = 'signs_as_name,signs_as_title';
// The 0181 columns (builder list item 40's categories and authors).
const BLOG_SETTINGS_COLS = 'post_categories,post_authors';
// The 0182 column on presence_locations (builder list item 127's second location). The
// location's read and save step down past it the same way.
const PLACE_SETTINGS_COLS = 'second_location';
// The 0184 column (builder list item 158's site icon).
const ICON_SETTINGS_COLS = 'icon_media_id';
// The 0249 column (sales item 166: the reminders question, asked once).
const ASKED_SETTINGS_COLS = 'invoice_reminders_asked';
// The 0250 columns (sales items 167, 168: the "On every invoice" card and the late fee).
const INVOICE_SETTINGS_COLS = 'invoice_pay_other,invoice_tax_id,invoice_number_start,late_fee_mode,late_fee_value,late_fee_days';
// The 0670 column (builder item 839: the studio's own sales tax rate, 0 = off).
const TAX_SETTINGS_COLS = 'invoice_tax_rate';
// The 0255 column on presence_locations (builder list item 334's "We go to our customers").
// Business details shows the switch only when a read returns it, so before the pack the
// switch stays hidden and every other field reads and saves as before.
const GOES_SETTINGS_COLS = 'goes_to_customers';
// The 0441 column on presence_locations (builder item 472: Set hours, By appointment, Open 24 hours).
const HOURS_SETTINGS_COLS = 'hours_mode';
// The 0333 column (builder item 531: the mailing address at the foot of marketing email).
const MAILING_SETTINGS_COLS = 'mailing_address';
// The 0389 column (builder item 514: the "Message us" button).
const BUBBLE_SETTINGS_COLS = 'message_bubble';
// The 0390 column (builder item 554: the outside tools the studio names; the same pack's own_fonts is read by
// the font routes and the publish, never here).
const TOOLS_SETTINGS_COLS = 'outside_tools';
// The 0451 columns (sales item 239: the four invoice reminders in the owner's own words).
const REMINDER_WORDS_SETTINGS_COLS = 'invoice_reminder_before_message,invoice_reminder_due_message,invoice_reminder_after_message,invoice_reminder_again_message';
// The 0401 column (builder item 622: up to three titled columns of links in the footer).
const FOOTER_SETTINGS_COLS = 'footer_columns';
// The 0645 columns (builder item 529: the footer's own line and links, the privacy page's own words and page).
const FOOTER_WORDS_SETTINGS_COLS = 'footer_line,footer_links,privacy_words,privacy_url';
// Newest apply pack first. A database without a pack's columns 400s the widened select,
// so a read or a save steps down one pack at a time; Settings never goes dark ahead of one.
// (0255's column sits right after 0184's: it is only ever in the location's read, which holds no icon or invoice column, so it steps down first there all the same)
const OPTIONAL_SETTINGS_COLS = [TAX_SETTINGS_COLS, FOOTER_WORDS_SETTINGS_COLS, REMINDER_WORDS_SETTINGS_COLS, HOURS_SETTINGS_COLS, FOOTER_SETTINGS_COLS, TOOLS_SETTINGS_COLS, BUBBLE_SETTINGS_COLS, MAILING_SETTINGS_COLS, ICON_SETTINGS_COLS, GOES_SETTINGS_COLS, INVOICE_SETTINGS_COLS, ASKED_SETTINGS_COLS, PLACE_SETTINGS_COLS, BLOG_SETTINGS_COLS, SIGNER_SETTINGS_COLS, RECIPE_SETTINGS_COLS, SEARCH_SETTINGS_COLS, POPUP_SETTINGS_COLS, CRAWLER_SETTINGS_COLS, AD_SETTINGS_COLS, VISIT_SETTINGS_COLS, REVIEW_SETTINGS_COLS, AUTOMATION_SETTINGS_COLS];
function selectSteps(select: string): string[] {
  const out = [select];
  let s = select;
  for (const cols of OPTIONAL_SETTINGS_COLS) {
    if (!s.includes(',' + cols)) continue;
    s = s.replace(',' + cols, '');
    out.push(s);
  }
  return out;
}
const SETTINGS_CFG = {
  table: 'presence_settings', entityType: 'settings', noun: 'site settings', fields: SETTINGS_FIELDS,
  select: 'site_id,category_order,cover_media_id,logo_media_id,og_media_id,announcement_text,announcement_url,announcement_expires_at,industry_key,google_site_verification,bing_site_verification,hero_layout,nav_style,sections_hidden,sections_order,footer_hours,footer_social,pages_noindex,page_seo,blocks,pages,nav,updated_at'
    + ',' + TAX_SETTINGS_COLS + ',' + AUTOMATION_SETTINGS_COLS + ',' + REVIEW_SETTINGS_COLS + ',' + VISIT_SETTINGS_COLS + ',' + AD_SETTINGS_COLS + ',' + CRAWLER_SETTINGS_COLS + ',' + POPUP_SETTINGS_COLS + ',' + SEARCH_SETTINGS_COLS + ',' + RECIPE_SETTINGS_COLS + ',' + BLOG_SETTINGS_COLS + ',' + SIGNER_SETTINGS_COLS + ',' + ICON_SETTINGS_COLS + ',' + ASKED_SETTINGS_COLS + ',' + INVOICE_SETTINGS_COLS + ',' + MAILING_SETTINGS_COLS + ',' + BUBBLE_SETTINGS_COLS + ',' + TOOLS_SETTINGS_COLS + ',' + FOOTER_SETTINGS_COLS + ',' + REMINDER_WORDS_SETTINGS_COLS + ',' + FOOTER_WORDS_SETTINGS_COLS,
  conflict: 'site_id', summary: 'Updated site settings',
} as const;

// Item 300: an update's address changed after it went live: the old address forwards to the new
// one, through the same redirects manager a page rename uses (below). Best-effort after the save.
// Builder item 963: an update that is `out` is what its new address shows, so a forward from there goes, wherever it led. One
// that waits for its day, or was taken off the site, leaves that forward in force until it is out; only its own way back goes.
async function forwardPostRename(site: SiteRow, principal: Principal, fromSlug: string, toSlug: string, out: boolean): Promise<void> {
  try {
    const from = `/updates/${fromSlug}/`, to = `/updates/${toSlug}/`;
    await svc(`presence_redirects?site_id=eq.${site.id}&from_path=eq.${encodeURIComponent(to)}${out ? '' : `&to_path=eq.${encodeURIComponent(from)}`}`, { method: 'DELETE' });
    await svc(`presence_redirects?site_id=eq.${site.id}&to_path=eq.${encodeURIComponent(from)}`, { method: 'PATCH', body: JSON.stringify({ to_path: to }) });
    const w = await forwardFrom(site, from, to, async () => {
      const post = (await svc(`presence_posts?site_id=eq.${site.id}&slug=eq.${encodeURIComponent(toSlug)}&deleted_at=is.null&select=id,created_at,published_at&limit=1`)).json?.[0];
      const live = await (await import('../lib/post_dates.ts')).livePosts(site.id);
      return live.get(post?.id)?.slug === fromSlug ? Math.max(time(post.created_at), time(post.published_at)) : 0;
    });
    if (w?.ok) await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Changed an update's address ${from} → ${to} and added a forward so old links keep working`, principal, provenance: 'human', fields: ['posts', 'redirect'] });
  } catch { /* best-effort — the rename itself already succeeded */ }
}

const time = (d: unknown) => Date.parse(String(d ?? '')) || 0;
/** Forward `from` to `to`; null when nothing was written. A forward already there is somebody's own, or was made for the page
 *  that was here before, and stays, unless this page has been live here since after it was made (`since`: from when; 0 when it
 *  isn't live here). Then the forward only waited (lib/forwards.ts), and the address is this page's to point on (builder item
 *  963). A site at its most gets none. */
async function forwardFrom(site: SiteRow, from: string, to: string, since: () => number | Promise<number>) {
  const here = (await svc(`presence_redirects?site_id=eq.${site.id}&from_path=eq.${encodeURIComponent(from)}&select=id,created_at&limit=1`)).json?.[0];
  if (here && !(time(here.created_at) && time(here.created_at) < await since())) return null;
  // written as made now, so the next change of address reads it as this page's
  if (here) return svc(`presence_redirects?id=eq.${here.id}&site_id=eq.${site.id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ to_path: to, created_at: new Date().toISOString() }) });
  const cnt = await svc(`presence_redirects?site_id=eq.${site.id}&select=id&limit=${REDIRECT_CAP}`);
  if ((cnt.json ?? []).length >= REDIRECT_CAP) return null;   // the manager's cap — never blow past it silently
  return svc('presence_redirects', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ site_id: site.id, from_path: from, to_path: to }) });
}

// Wave-1 G7 (SC-7): a page-slug RENAME automatically forwards the old address —
// through the EXISTING redirects manager (presence_redirects; same rows the
// snapshot has always shipped). The client marks a rename with `prev_slug` on the
// page it renamed; the marker is stripped before the draft is stored. Best-effort
// AFTER a successful save (a redirect hiccup never fails the rename), provenance-
// logged, and skipped when the old address was never on the live site (nothing to
// forward). Existing forwards that pointed AT the old address follow the page, so
// a rename never leaves a redirect chain behind.
async function redirectsForRenames(site: SiteRow, principal: Principal, renames: PageRename[]): Promise<void> {
  try {
    const pub = await svc(`presence_publishes?site_id=eq.${site.id}&status=eq.live&select=snapshot_id&order=created_at.desc&limit=1`);
    const snapId = pub.json?.[0]?.snapshot_id;
    let liveSlugs: Set<string> | null = null, livePages: string[] = [], liveSince = 0;   // null = never published → skip every forward
    if (snapId) {
      const s = await svc(`presence_snapshots?id=eq.${snapId}&site_id=eq.${site.id}&select=content,template_slug,created_at&limit=1`);
      const live = s.json?.[0]?.content, liveForwards = live?.redirects;
      // builder item 963: the page of what they offer is on the live site too, where its kind of business and its design had it
      if (live) livePages = pageAddresses(live.settings?.pages, siteVocab(live.settings?.industry, s.json[0].template_slug).offeringPath);
      liveSlugs = new Set(livePages.map((p) => p.slice(1, -1)));
      liveSince = time(s.json?.[0]?.created_at);
      // a live forward answers at its old address too, so it counts as being on the live site
      if (Array.isArray(liveForwards)) for (const f of liveForwards) liveSlugs.add(String(f?.from_path ?? '').replace(/^\/|\/$/g, ''));
    }
    for (const rn of renames.slice(0, 5)) {
      const from = `/${rn.from}/`, to = `/${rn.to}/`;
      // A rename taken back left a forward away from this address, which is the page's
      // again. Publishing would write it over the page, and the next line would point it at itself.
      await svc(`presence_redirects?site_id=eq.${site.id}&from_path=eq.${encodeURIComponent(to)}&to_path=eq.${encodeURIComponent(from)}`, { method: 'DELETE' });
      // reference adjust: forwards that landed on the old address follow the page (no chains)
      await svc(`presence_redirects?site_id=eq.${site.id}&to_path=eq.${encodeURIComponent(from)}`, { method: 'PATCH', body: JSON.stringify({ to_path: to }) });
      if (!liveSlugs || !liveSlugs.has(rn.from)) continue;   // never live under the old address → no forward needed
      const w = await forwardFrom(site, from, to, () => (livePages.includes(from) ? liveSince : 0));
      if (w?.ok) await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Changed a page address ${from} → ${to} and added a forward so old links keep working`, principal, provenance: 'human', fields: ['pages', 'redirect'] });
    }
  } catch { /* best-effort — the rename itself already succeeded */ }
}
/** Builder item 963: the page of what they offer has its address from the kind of business and the design (/menu/, /services/),
 *  so a change of either can move it. When it was live, its old address forwards to the new one, as a renamed page's does. */
export async function offeringMoved(site: SiteRow, principal: Principal, was: string, now: string): Promise<void> {
  if (was !== now) await redirectsForRenames(site, principal, [{ from: was.slice(1, -1), to: now.slice(1, -1) }]);
}

// ── G13 · the editor-facing sidecar (design doc §1.4) ────────────────────────
// GET and PUT /settings responses are decorated with `data.section_meta` — the
// {sid, key, src_index} map from validateBlocksWithMap over the just-read /
// just-written row (home blocks + each custom page), with validateBlocks' drop
// rules applied by the SERVER — never imitated client-side. CONTRACT: this is
// STORED-LIST meta (per-block labels/sids/keys for the panel + badges). It is
// deliberately validate-only — it lacks the render's resolve context (library
// payloads, media refs, approved reviews), so its sids can diverge from the
// canvas stamps on a page where a resolve step changed the list. Canvas INDEX
// joins therefore read the DOM's `data-dds-src` stamps (the render's own
// provenance); the sid→src_index join here is only the degrade fallback for a
// render without src stamps. Recomputed per response, never stored: the row,
// the snapshots, and the draft hash are untouched.
function settingsSectionMeta(row: Record<string, unknown>): { blocks: SectionMapEntry[]; pages: Record<string, SectionMapEntry[]> } {
  const pages: Record<string, SectionMapEntry[]> = {};
  for (const p of (Array.isArray(row.pages) ? row.pages : [])) {
    const slug = String((p as { slug?: unknown } | null)?.slug ?? '');
    if (slug) pages[slug] = validateBlocksWithMap((p as { blocks?: unknown }).blocks).map;
  }
  return { blocks: validateBlocksWithMap(row.blocks).map, pages };
}
async function withSectionMeta(resp: Response | null, cors: Record<string, string>, more?: Record<string, unknown>): Promise<Response | null> {
  if (!resp || resp.status !== 200) return resp;
  try {
    const body = await resp.clone().json();
    if (!body || typeof body !== 'object' || !body.data || typeof body.data !== 'object') return resp;
    Object.assign(body.data, more);
    body.data.section_meta = settingsSectionMeta(body.data as Record<string, unknown>);
    // builder item 555: the editor adds a health practice's contact form as the call back form
    if (isHealthPractice((body.data as Record<string, unknown>).industry_key)) body.data.health_practice = true;
    return json(body, 200, cors);
  } catch { return resp; }   // decoration is additive — never break the save/read itself
}

export async function handleSettings(req: Request, db: SiteDb, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // builder item 1192: a read brings the kinds of business too, for the picker in Business details and in Settings
  if (req.method.toUpperCase() !== 'PUT') return withSectionMeta(await singleton(req, db, site, principal, cors, SETTINGS_CFG), cors, { kinds: (await import('../lib/design_gallery.ts')).kindGroups() });
  let payload: Record<string, unknown> = {};
  try { payload = await req.json(); } catch { return json({ error: 'bad_json', message: 'The request body wasn’t valid JSON.' }, 400, cors); }
  // G7: pull rename markers out of a pages payload (the stored draft never carries them)
  let renames: PageRename[] = [];
  if (payload && Array.isArray(payload.pages)) {
    const d = detectPageRenames(payload.pages);
    payload.pages = d.pages; renames = d.renames;
  }
  // builder item 963: a change of the kind of business can move the page of what they offer, so where it is now is read first
  let offersAt = '';
  if (payload && 'industry_key' in payload) {
    const cur = await db(`presence_settings?site_id=eq.${site.id}&select=industry_key&limit=1`);
    if (!cur.ok) return json({ error: 'read_failed', message: 'We couldn’t check your kind of business just now. Nothing was changed.' }, 502, cors);
    offersAt = siteVocab(cur.json?.[0]?.industry_key, site.template_slug).offeringPath;
  }
  // Item 155: a section the studio locked stays as it is for the client, however the save
  // comes (lib/section_lock.ts); the studio itself and platform staff are never stopped.
  // Builder item 554: only the studio names the outside tools a site may show; each is added to the site's
  // safety rule. Saved made safe (lib/outside_tools.ts), so the list the editor reads back is the one that counts.
  // builder item 529: the footer and privacy words, checked and made as the site keeps them, by the file that draws them
  if (payload && ['footer_line', 'footer_links', 'privacy_words', 'privacy_url'].some((k) => k in payload)) {
    const r = (await import('../lib/footer_words.ts')).cleanFooterWords(payload, siteHosts(site));
    if (r.problem) return json({ error: 'validation_failed', message: r.problem.message, fields: [r.problem] }, 422, cors);
    Object.assign(payload, r.clean);
  }
  if (payload && 'outside_tools' in payload) {
    if (publishActorKind(principal) === 'client') return json({ error: 'forbidden', message: 'Your studio names the outside tools this site may show. Ask them to add one.' }, 403, cors);
    payload.outside_tools = normalizeTools(payload.outside_tools);
  }
  if (publishActorKind(principal) === 'client' && payload && (Array.isArray(payload.blocks) || Array.isArray(payload.pages))) {
    const cur = await db(`presence_settings?site_id=eq.${site.id}&select=blocks,pages&limit=1`);
    if (!cur.ok) return json({ error: 'read_failed', message: 'We couldn’t check your sections just now. Nothing was changed.' }, 502, cors);
    const edits = lockedEdits(cur.json?.[0] ?? {}, payload, Object.fromEntries(renames.map((r) => [r.from, r.to])));
    if (edits.length) return json({ error: 'section_locked', message: lockedMessage(edits), sections: edits }, 403, cors);
  }
  // builder item 716 (review Dec 13, L06 #14g): a form that asks for neither an email nor a phone can
  // never be sent, so a save that adds or changes one is refused; one saved before as it is stays
  if (payload && (Array.isArray(payload.blocks) || Array.isArray(payload.pages))) {
    const { formsWithoutContact } = await import('../lib/forms_contact.ts');
    const bad = formsWithoutContact(payload);
    if (bad.length) {
      const cur = await db(`presence_settings?site_id=eq.${site.id}&select=blocks,pages&limit=1`);
      if (!cur.ok) return json({ error: 'read_failed', message: 'We couldn’t check your forms just now. Nothing was changed.' }, 502, cors);
      const had = new Set(formsWithoutContact(cur.json?.[0] ?? {}).map((f) => f.key));
      const fresh = bad.filter((f) => !had.has(f.key));
      if (fresh.length) return json({ error: 'form_needs_contact', message: `The form “${fresh[0].title}” asks for no email or phone number, so nobody could send it. Add an Email or a Phone question.`, forms: fresh.map((f) => f.id) }, 422, cors);
    }
  }
  // builder item 290: a video with no cover of the owner's own gets its own picture, copied into the site's
  // Files here, once. Last of all, so a save refused above copies nothing in; and the draft is looked at again
  // after it (singleton, below): somebody else's save may have landed in those seconds.
  if (payload && (Array.isArray(payload.blocks) || Array.isArray(payload.pages)) && mayHoldVideo([payload.blocks, payload.pages])) {
    const { ownPictures } = await import('../lib/video_picture.ts');
    let asked = false;
    const stale = await ownPictures(site.id, [payload.blocks, payload.pages], () => { asked = true; return guardStaleDraft(req, site, cors); });
    if (stale) return stale;
    if (asked) lookAgain(req);
  }
  const resp = await singleton(req, db, site, principal, cors, SETTINGS_CFG, payload);
  if (resp && resp.status === 200 && offersAt) await offeringMoved(site, principal, offersAt, siteVocab((await resp.clone().json()).data?.industry_key, site.template_slug).offeringPath);
  if (resp && resp.status === 200 && renames.length) await redirectsForRenames(site, principal, renames);
  return withSectionMeta(resp, cors);
}

// ═══ Wave-1 G7 · page operations ═══

/** POST /pages/duplicate { slug } — duplicate one page ('' = the Home canvas)
 *  into a new custom page: deep-copied block list with REGENERATED stable ids,
 *  title "<Title> copy", slug "<slug>-copy" collision-bumped. One settings.pages
 *  write through siteDb (same proof as any /settings save), one provenance event —
 *  the same shape every pages edit already takes. */
export async function handlePageDuplicate(req: Request, db: SiteDb, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const stale = await guardStaleDraft(req, site, cors);
  if (stale) return stale;
  let payload: Record<string, unknown> = {};
  try { payload = await req.json(); } catch { /* {} → duplicate Home */ }
  const slug = String(payload?.slug ?? '');
  if (slug && !PAGE_SLUG_RE.test(slug)) return json({ error: 'bad_request', message: 'Which page should be duplicated?' }, 400, cors);
  const cur = await db(`presence_settings?site_id=eq.${site.id}&select=blocks,pages&limit=1`);
  if (!cur.ok) return json({ error: 'read_failed', message: 'We couldn’t load your pages just now.' }, 502, cors);
  const row = cur.json?.[0] ?? {};
  const dup = duplicatePageInSettings({ blocks: row.blocks, pages: row.pages }, slug);
  if ('error' in dup) return json({ error: dup.error, message: dup.message }, dup.error === 'not_found' ? 404 : 422, cors);
  const w = await db(`presence_settings?on_conflict=site_id&select=site_id,pages`, {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ site_id: site.id, pages: dup.pages }),
  });
  if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save — nothing was changed. Please try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'create', summary: `Duplicated the “${dup.sourceTitle}” page as “${dup.title}”`, principal, provenance: 'human', fields: ['pages'] });
  return json({ data: { slug: dup.slug, title: dup.title, pages: w.json[0].pages ?? dup.pages } }, 201, cors);
}

/** GET /pages/refs?slug=x — delete-awareness: what points AT this page (menu
 *  items, forwards, other pages' sections, saved library sections). One pass
 *  over three small site-scoped reads; the logic is pure (lib/page_ops.ts). */
export async function handlePageRefs(req: Request, site: SiteRow, cors: Record<string, string>) {
  const slug = String(new URL(req.url).searchParams.get('slug') || '');
  if (!PAGE_SLUG_RE.test(slug)) return json({ error: 'bad_request', message: 'Which page?' }, 400, cors);
  const [setQ, redirQ, libQ] = await Promise.all([
    svc(`presence_settings?site_id=eq.${site.id}&select=blocks,pages,nav&limit=1`),
    svc(`presence_redirects?site_id=eq.${site.id}&select=from_path,to_path&limit=50`),
    svc(`presence_content_library?site_id=eq.${site.id}&select=name,payload&limit=100`),
  ]);
  const refs = pageRefs(slug, setQ.json?.[0] ?? {}, Array.isArray(redirQ.json) ? redirQ.json : [], Array.isArray(libQ.json) ? libQ.json : []);
  return json({ data: refs }, 200, cors);
}
