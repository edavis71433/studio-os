// ── Starter kits — pure core (Phase CP-1) ────────────────────────────────────
// The reuse engine for agencies & freelancers. Two laws shape everything here:
//   1. A kit carries STRUCTURE + HOUSE STYLE, never another business's facts —
//      no names/contact/story/social, no testimonials (never transplant another
//      business's reviews), no posts, no media, no verification tokens.
//   2. Applying a kit is FILL-ONLY-EMPTY — it can add to a fresh site but can
//      NEVER overwrite or delete existing work (no-data-loss, test-locked).
// Builder list item 145 adds one exception to law 1, on purpose: a kit saved as
// "my template" also carries its site's pages, with their words and copies of
// their photos (payload.layout). Business details still never travel, and every
// copy is recorded on the new site, so publishing lists whatever is still exactly
// as copied until it is changed or kept (lib/site_layout.ts). Item 512 adds the rest
// of the set-up to "my template": booking types, follow-ups, the review ask, to-do
// lists, project checklists and proposal templates (payload.setup, lib/kit_setup.ts),
// landing switched off and fill-only-empty.
// Pure functions; routes do the I/O and agency fencing.

import { validateThemeTokens } from './devmode.ts';
import { LIST_LIMITS } from './site_limits.ts';
import { swapName, type SiteLayout, type PhotosLeft } from './site_layout.ts';
import { SENTENCE, reachesThem, type OwnPlace } from './contact_words.ts';
import type { KitSetup, SetupSummary } from './kit_setup.ts';

export interface KitOffering { name: string; category: string; description: string; price_text: string; sort_order: number }
export interface KitFaq { question: string; answer: string; sort_order: number }
export interface KitPayload {
  version: 1;
  // item 1190: whose words these are, so their name becomes the new business's as they land (kitFor)
  from_name?: string;
  industry_key: string;
  template_slug: string;
  category_order: string[];
  offerings: KitOffering[];
  faqs: KitFaq[];
  voice: { tone_notes: string; preferred_vocabulary: string; never_claim: string };
  voice_left?: true;   // item 1190: a line of it held a phone number, an email or an address, and stayed behind
  theme_tokens: Record<string, string>;
  seo_defaults: { seo_title_pattern: string };   // reserved seam; V1 keeps it empty
  // builder list item 145: a kit saved as "my template" also carries its site's
  // pages, sections, menu and photos (lib/site_layout.ts), and how much of each
  layout?: SiteLayout;
  layout_summary?: { pages: number; sections: number; photos: number } & PhotosLeft;
  // builder list item 512: the rest of its site's set-up, and how much of each
  setup?: KitSetup;
  setup_summary?: SetupSummary;
  whole?: true;    // builder item 1238: made since a kit keeps every setting of the look, and the voice
  save?: string;   // the last update's own number (savedAfterAll, lib/db.ts)
}

const s = (v: unknown, max: number): string => {
  let out = '';
  for (const ch of String(v ?? '')) { const c = ch.codePointAt(0)!; if (c === 10 || c >= 32) out += ch; }
  return out.trim().slice(0, max);
};

// item 1190: numbered as they stand. Two that share a place are drawn in the order they were made, and a copy makes
// them all at once, so there they came out in any order.
const inPlace = <T extends { sort_order: number }>(list: T[]): T[] => list.slice().sort((a, b) => a.sort_order - b.sort_order).map((x, i) => ({ ...x, sort_order: i }));

// ── how a business sounds, for another one (item 1190) ──
// It is written freely, about one business. Its name changes as it lands (kitFor); a line or a sentence that holds a
// phone number, an email, a web address or a street (lib/contact_words.ts) never goes along, and the answer says that
// one stayed behind.
/** The voice without the lines that reach the business it came from, and whether there were any. Pure. */
export function voiceForCopy(voice: KitPayload['voice'], own: OwnPlace = {}): { voice: KitPayload['voice']; left: boolean } {
  let left = false;
  const keep = (words: string) => String(words || '').split('\n').map((line) => {
    const said = line.split(SENTENCE), ok = said.filter((x) => !reachesThem(x, own));
    if (ok.length === said.length) return line;
    left = true; return ok.length ? ok.join(' ') : null;
  }).filter((x) => x !== null).join('\n').trim();
  return { voice: { tone_notes: keep(voice?.tone_notes), preferred_vocabulary: keep(voice?.preferred_vocabulary), never_claim: keep(voice?.never_claim) }, left };
}
/** A kit as it lands on one business: the name of the one it came from becomes the new one's in its services, questions
 *  and voice, as it does in the pages' own words. Pure. */
export function kitFor(kit: KitPayload, to: string): KitPayload {
  const from = String(kit.from_name || kit.layout?.from_name || '').trim(), sw = <T>(v: T): T => swapName(v, from, to);
  return {
    ...kit,
    category_order: sw(kit.category_order || []).map((c) => c.slice(0, 60)),
    offerings: sw(kit.offerings || []).map((o) => ({ ...o, name: o.name.slice(0, 120), category: o.category.slice(0, 60), description: o.description.slice(0, 500) })),
    faqs: sw(kit.faqs || []).map((f) => ({ ...f, question: f.question.slice(0, 200), answer: f.answer.slice(0, 2000) })),
    voice: sw(kit.voice),
  };
}

/** Build a kit from a site's rows. Deliberately IGNORES identity facts,
 *  testimonials, posts, media, announcements, and verification tokens.
 *  Builder item 1190: it carries as many services and questions as a site may hold, and
 *  every setting of the look the app knows (lib/devmode.ts holds the one list and the rule
 *  for each value), never a first few of them. */
export function buildKitPayload(input: {
  industry_key?: string; template_slug?: string; category_order?: unknown;
  offerings?: Array<Record<string, unknown>>; faqs?: Array<Record<string, unknown>>;
  voice?: Record<string, unknown> | null; theme_tokens?: Record<string, unknown> | null;
  from_name?: unknown; own?: OwnPlace;
}): KitPayload {
  const heard = voiceForCopy({ tone_notes: s(input.voice?.tone_notes, 1000), preferred_vocabulary: s(input.voice?.preferred_vocabulary, 1000), never_claim: s(input.voice?.never_claim, 1000) }, input.own);
  return {
    version: 1, whole: true,
    ...(s(input.from_name, 200) ? { from_name: s(input.from_name, 200) } : {}),
    industry_key: s(input.industry_key || 'generic', 40) || 'generic',
    template_slug: s(input.template_slug || '', 60),
    category_order: Array.isArray(input.category_order) ? input.category_order.slice(0, LIST_LIMITS.offerings).map((c) => s(c, 60)).filter(Boolean) : [],
    offerings: inPlace((input.offerings || []).slice(0, LIST_LIMITS.offerings).map((o, i) => ({
      name: s(o.name, 120), category: s(o.category, 60) || 'General',
      description: s(o.description, 500), price_text: s(o.price_text, 40),
      sort_order: Number.isFinite(Number(o.sort_order)) ? Number(o.sort_order) : i,
    })).filter((o) => o.name)),
    faqs: inPlace((input.faqs || []).slice(0, LIST_LIMITS.faqs).map((f, i) => ({
      question: s(f.question, 200), answer: s(f.answer, 2000),
      sort_order: Number.isFinite(Number(f.sort_order)) ? Number(f.sort_order) : i,
    })).filter((f) => f.question && f.answer)),
    voice: heard.voice, ...(heard.left ? { voice_left: true as const } : {}),
    theme_tokens: validateThemeTokens(input.theme_tokens).tokens,
    seo_defaults: { seo_title_pattern: '' },
  };
}

export interface ApplyState {
  offerings_count: number; faqs_count: number;
  has_voice: boolean; has_tokens: boolean;
  industry_key: string; category_order_count: number;
  there?: KitThere;
}
/** Builder item 1231: what an earlier press of the same copy, cut off before it finished, had brought already. */
export interface KitThere { offerings: number; faqs: number; voice: boolean; tokens: boolean }
export interface ApplyPlan {
  insert_offerings: KitOffering[];
  insert_faqs: KitFaq[];
  set_voice: KitPayload['voice'] | null;
  set_tokens: Record<string, string> | null;
  set_industry: string | null;
  set_category_order: string[] | null;
  skipped: string[];   // honest report of what was NOT applied and why
}

/** Said where the voice came along without one of its lines. */
export const VOICE_LEFT = 'a line of the voice (it has a phone number, an email or an address in it)';

/** Fill-only-empty: every section applies ONLY when the target has nothing there. */
export function applyPlan(kit: KitPayload, state: ApplyState): ApplyPlan {
  const skipped: string[] = [];
  const plan: ApplyPlan = {
    insert_offerings: [], insert_faqs: [], set_voice: null, set_tokens: null, set_industry: null, set_category_order: null, skipped,
  };
  if (state.offerings_count === 0 && kit.offerings.length) plan.insert_offerings = kit.offerings;
  else if (kit.offerings.length && !state.there?.offerings) skipped.push('the services (this site has its own)');
  if (state.faqs_count === 0 && kit.faqs.length) plan.insert_faqs = kit.faqs;
  else if (kit.faqs.length && !state.there?.faqs) skipped.push('the FAQs (this site has its own)');
  const { voice, left } = voiceForCopy(kit.voice), kitHasVoice = !!(voice.tone_notes || voice.preferred_vocabulary || voice.never_claim);   // read again here: an earlier kit was kept without the rule
  if (!state.has_voice && kitHasVoice) plan.set_voice = voice;
  else if (kitHasVoice && !state.there?.voice) skipped.push('the voice (this site has its own)');
  if ((!state.has_voice || state.there?.voice) && (left || kit.voice_left)) skipped.push(VOICE_LEFT);
  // item 1190: by the app's own rules here too, since an earlier kit was kept without them
  const look = validateThemeTokens(kit.theme_tokens).tokens;
  if (!state.has_tokens && Object.keys(look).length) plan.set_tokens = look;
  else if (Object.keys(look).length && !state.there?.tokens) skipped.push('the colors, fonts and buttons (this site has its own)');
  if ((state.industry_key === 'generic' || !state.industry_key) && kit.industry_key !== 'generic') plan.set_industry = kit.industry_key;
  if (state.category_order_count === 0 && kit.category_order.length && (state.offerings_count === 0 || state.there?.offerings)) plan.set_category_order = kit.category_order;
  return plan;
}
